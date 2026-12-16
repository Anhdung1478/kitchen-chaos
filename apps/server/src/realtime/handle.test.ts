import { describe, expect, it, vi } from "vitest";
import { ManualClock } from "../time/manualClock";
import { silentLogger } from "../util/logger";
import { onLobbyRequest, roomChannel } from "./handle";
import { SocketGuard } from "./socketGuard";
import type { KcSocket } from "./types";

type Listener = (payload: unknown, ack?: unknown) => void;

function setup() {
  const listeners = new Map<string, Listener>();
  const disconnect = vi.fn();
  const socket = {
    id: "s1",
    data: { user: { userId: "u1" } },
    on: (event: string, listener: Listener) => listeners.set(event, listener),
    disconnect,
  } as unknown as KcSocket;
  const guard = new SocketGuard(new ManualClock());
  return { socket, guard, listeners, disconnect };
}

describe("roomChannel", () => {
  it("prefixes the code", () => {
    expect(roomChannel("ABC234")).toBe("room:ABC234");
  });
});

describe("onLobbyRequest", () => {
  it("acks { ok: true, ...result } and passes the parsed payload", () => {
    const { socket, guard, listeners } = setup();
    const handler = vi.fn(() => ({ extra: 1 }));
    onLobbyRequest(socket, guard, silentLogger, "room:join", handler);
    const ack = vi.fn();
    listeners.get("room:join")?.({ code: " abc234 " }, ack);
    expect(handler).toHaveBeenCalledWith({ code: "ABC234" });
    expect(ack).toHaveBeenCalledWith({ ok: true, extra: 1 });
  });

  it("passes an Err through", () => {
    const { socket, guard, listeners } = setup();
    onLobbyRequest(socket, guard, silentLogger, "room:leave", () => ({
      ok: false,
      code: "not_in_room",
    }));
    const ack = vi.fn();
    listeners.get("room:leave")?.({}, ack);
    expect(ack).toHaveBeenCalledWith({ ok: false, code: "not_in_room" });
  });

  it("answers invalid_payload for a bad or missing payload, and a thrown handler", async () => {
    const { socket, guard, listeners } = setup();
    onLobbyRequest(socket, guard, silentLogger, "room:setReady", () => {
      throw new Error("boom");
    });
    const bad = vi.fn();
    listeners.get("room:setReady")?.({ ready: "yes" }, bad);
    listeners.get("room:setReady")?.(undefined, bad);
    expect(bad).toHaveBeenNthCalledWith(1, { ok: false, code: "invalid_payload" });
    expect(bad).toHaveBeenNthCalledWith(2, { ok: false, code: "invalid_payload" });
    const thrown = vi.fn();
    listeners.get("room:setReady")?.({ ready: true }, thrown);
    expect(thrown).toHaveBeenCalledWith({ ok: false, code: "invalid_payload" });
    const rejected = setup();
    onLobbyRequest(rejected.socket, rejected.guard, silentLogger, "room:leave", () =>
      Promise.reject(new Error("boom")),
    );
    const ack = vi.fn();
    rejected.listeners.get("room:leave")?.({}, ack);
    await Promise.resolve();
    await Promise.resolve();
    expect(ack).toHaveBeenCalledWith({ ok: false, code: "invalid_payload" });
  });

  it("ignores a request without an ack function and counts it as invalid", () => {
    const { socket, guard, listeners, disconnect } = setup();
    const handler = vi.fn(() => ({}));
    onLobbyRequest(socket, guard, silentLogger, "room:leave", handler);
    listeners.get("room:leave")?.({});
    listeners.get("room:leave")?.({}, "not a function");
    expect(handler).not.toHaveBeenCalled();
    expect(guard.trackedEvents("s1")).toBe(2);
    expect(disconnect).not.toHaveBeenCalled();
  });

  it("answers rate_limited past 10 requests in a second", () => {
    const { socket, guard, listeners } = setup();
    onLobbyRequest(socket, guard, silentLogger, "room:leave", () => ({}));
    const ack = vi.fn();
    for (let i = 0; i < 11; i += 1) listeners.get("room:leave")?.({}, ack);
    expect(ack).toHaveBeenLastCalledWith({ ok: false, code: "rate_limited" });
  });

  it("disconnects the socket at the 21st invalid payload", () => {
    const { socket, guard, listeners, disconnect } = setup();
    onLobbyRequest(socket, guard, silentLogger, "room:setReady", () => ({}));
    for (let i = 0; i < 20; i += 1) guard.recordInvalid("s1");
    expect(disconnect).not.toHaveBeenCalled();
    listeners.get("room:setReady")?.({ ready: 1 }, vi.fn());
    expect(disconnect).toHaveBeenCalledWith(true);
  });
});
