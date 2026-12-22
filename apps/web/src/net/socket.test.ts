import { afterEach, describe, expect, it, vi } from "vitest";
import { createRoomClient } from "./roomClient";
import { createGameSocket, type GameSocket } from "./socket";

/** The parts of socket.io-client that open, expire and close a connection. */
interface Internals {
  io: { engine: unknown; _packet: (packet: { data: unknown[] }) => void };
  onconnect(id: string): void;
  onclose(reason: string): void;
}

/** A real client socket over a connection that exists only in the test; `sent` is what goes out. */
function connectedSocket() {
  const socket: GameSocket = createGameSocket();
  const inner = socket as unknown as Internals;
  const link = { pingExpired: false };
  const sent: unknown[][] = [];
  inner.io._packet = (packet) => sent.push(packet.data);
  inner.io.engine = {
    transport: { writable: true },
    _hasPingExpired: () => link.pingExpired,
  };
  inner.onconnect("first");
  return {
    socket,
    sent,
    expirePing: () => (link.pingExpired = true),
    close: () => inner.onclose("ping timeout"),
    reconnect: () => {
      link.pingExpired = false;
      inner.onconnect("second");
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("createGameSocket", () => {
  it("never sends an input from before a disconnect on the next connection", () => {
    const c = connectedSocket();
    c.socket.emit("match:input", { seq: 1, mx: 0, my: 0, prep: false });
    expect(c.sent).toHaveLength(1);

    // The browser was frozen or offline: the next emit is what notices the lost connection.
    c.expirePing();
    c.socket.emit("match:input", { seq: 2, mx: 1, my: 0, prep: false });
    c.close();
    c.reconnect();
    expect(c.sent).toHaveLength(1);

    c.socket.emit("match:input", { seq: 1, mx: 0, my: 1, prep: false });
    expect(c.sent.at(-1)).toEqual(["match:input", { seq: 1, mx: 0, my: 1, prep: false }]);
  });

  it("does not carry out a lobby request after the reconnect that was reported as offline", async () => {
    const c = connectedSocket();
    const left = vi.fn();
    const client = createRoomClient(() => c.socket, left);
    c.expirePing();
    const answers = [
      client.leave(),
      client.setReady(true),
      client.start(),
      client.setChef("basil"),
    ];
    c.close();
    expect(await Promise.all(answers)).toEqual(answers.map(() => ({ ok: false, code: "offline" })));

    c.reconnect();
    expect(c.sent).toEqual([]);
    expect(left).not.toHaveBeenCalled();
  });
});
