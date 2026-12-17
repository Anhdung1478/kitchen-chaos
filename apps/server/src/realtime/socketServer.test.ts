import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Server as SocketIOServer } from "socket.io";
import { io as connectClient, type Socket } from "socket.io-client";
import * as msgpackParser from "socket.io-msgpack-parser";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../config/limits";
import { createServices } from "../services";
import { createUnitTestDeps } from "../testing/deps";
import type { ManualClock } from "../time/manualClock";
import { createRealtime, type ConnectionHooks, type Realtime } from "./socketServer";
import type { KcServer } from "./types";

const TOKEN = "a".repeat(43);
const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.restoreAllMocks();
});

/** A realtime layer on port 0 with the given hooks; the session look-up is stubbed (no database). */
async function startRealtime(hooks: ConnectionHooks): Promise<{
  realtime: Realtime;
  url: string;
  clock: ManualClock;
  connect: () => Promise<Socket>;
}> {
  const deps = createUnitTestDeps();
  const services = createServices(deps);
  vi.spyOn(services.sessions, "resolve").mockImplementation((token) =>
    Promise.resolve(
      token === TOKEN
        ? {
            user: {
              sessionId: "s1",
              userId: "u1",
              username: "alice",
              displayName: "Alice",
              chefId: "onion",
            },
            expiresAt: new Date(0),
            refreshed: false,
          }
        : null,
    ),
  );
  const httpServer = createServer();
  const io: KcServer = new SocketIOServer(httpServer, {
    parser: msgpackParser,
    transports: ["websocket"],
    maxHttpBufferSize: LIMITS.socketMaxPayloadBytes,
    serveClient: false,
  });
  const realtime = createRealtime(io, deps, services, hooks);
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  const url = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
  cleanups.push(async () => {
    const closed = io.close();
    realtime.close();
    await closed;
  });
  const connect = (): Promise<Socket> =>
    new Promise((resolve, reject) => {
      const socket = connectClient(url, {
        transports: ["websocket"],
        parser: msgpackParser,
        reconnection: false,
        forceNew: true,
        extraHeaders: { Origin: url, Cookie: `kc_session=${TOKEN}` },
      });
      cleanups.push(() => {
        socket.close();
      });
      socket.once("connect", () => resolve(socket));
      socket.once("connect_error", reject);
    });
  return { realtime, url, clock: deps.clock as ManualClock, connect };
}

describe("createRealtime hooks", () => {
  it("runs connected for each socket and disconnected only for a current one, never a replaced one", async () => {
    const connected = vi.fn<ConnectionHooks["connected"]>();
    const disconnected = vi.fn<ConnectionHooks["disconnected"]>();
    const { realtime, connect } = await startRealtime({ connected, disconnected });

    const first = await connect();
    await vi.waitFor(() => expect(connected).toHaveBeenCalledTimes(1));
    expect(connected.mock.calls[0]?.[1]).toEqual({ replaced: false });

    const second = await connect();
    await vi.waitFor(() => expect(connected).toHaveBeenCalledTimes(2));
    expect(connected.mock.calls[1]?.[1]).toEqual({ replaced: true });
    await vi.waitFor(() => expect(first.connected).toBe(false));
    expect(disconnected).not.toHaveBeenCalled(); // the first socket's disconnect is stale

    second.close();
    await vi.waitFor(() => expect(disconnected).toHaveBeenCalledTimes(1));
    expect(realtime.connections.size()).toBe(0);
    expect(realtime.connections.sessionCount()).toBe(0);
  });

  it("a hook that throws is contained: the socket stays connected", async () => {
    const { realtime, connect } = await startRealtime({
      connected: () => {
        throw new Error("boom");
      },
      disconnected: () => undefined,
    });
    const socket = await connect();
    await vi.waitFor(() => expect(realtime.connections.size()).toBe(1));
    expect(socket.connected).toBe(true);
  });

  it("disconnectSession never throws, and a failing emit still disconnects the socket", async () => {
    const { realtime, connect } = await startRealtime({
      connected: () => undefined,
      disconnected: () => undefined,
    });
    expect(() => realtime.disconnectSession("nope")).not.toThrow();
    const socket = await connect();
    await vi.waitFor(() => expect(realtime.connections.size()).toBe(1));
    const live = realtime.connections.bySession("s1");
    if (live === undefined) throw new Error("not registered");
    vi.spyOn(live, "emit").mockImplementation(() => {
      throw new Error("emit failed");
    });
    expect(() => realtime.disconnectSession("s1")).not.toThrow();
    expect(realtime.connections.size()).toBe(0);
    await vi.waitFor(() => expect(socket.connected).toBe(false));
  });

  it("profileUpdated gives the live socket the new chef and name, and ignores an unknown user", async () => {
    const { realtime, connect } = await startRealtime({
      connected: () => undefined,
      disconnected: () => undefined,
    });
    expect(() =>
      realtime.profileUpdated("nobody", { chefId: "mango", displayName: "X" }),
    ).not.toThrow();
    await connect();
    await vi.waitFor(() => expect(realtime.connections.size()).toBe(1));
    const live = realtime.connections.bySession("s1");
    if (live === undefined) throw new Error("not registered");
    realtime.profileUpdated(live.data.user.userId, { chefId: "mango", displayName: "New Name" });
    expect(live.data.user).toMatchObject({ chefId: "mango", displayName: "New Name" });
  });

  it("a socket of a session logged out just before it connected is ended and never reaches the hooks", async () => {
    const connected = vi.fn<ConnectionHooks["connected"]>();
    const { realtime, connect } = await startRealtime({ connected, disconnected: () => undefined });
    // A logout recorded just before the handshake completes: the socket is ended at once.
    realtime.disconnectSession("s1");
    const socket = await connect();
    await vi.waitFor(() => expect(socket.connected).toBe(false));
    expect(connected).not.toHaveBeenCalled();
    expect(realtime.connections.size()).toBe(0);
  });

  it("a disconnect event while the socket is still connected is ignored", async () => {
    const disconnected = vi.fn<ConnectionHooks["disconnected"]>();
    const { realtime, clock, connect } = await startRealtime({
      connected: () => undefined,
      disconnected,
    });
    const socket = await connect();
    await vi.waitFor(() => expect(realtime.connections.size()).toBe(1));
    const live = realtime.connections.bySession("s1");
    if (live === undefined) throw new Error("not registered");
    // What a forged "disconnect" event would run, if it ever reached the listeners.
    for (const listener of live.listeners("disconnect")) listener("transport close");
    expect(realtime.connections.bySession("s1")).toBe(live);
    expect(clock.pendingTimers()).toBe(1);
    expect(disconnected).not.toHaveBeenCalled();
    socket.close();
    await vi.waitFor(() => expect(disconnected).toHaveBeenCalledTimes(1));
    expect(realtime.connections.size()).toBe(0);
  });

  it("close() clears every re-check and disconnects every socket; it is idempotent", async () => {
    const { realtime, clock, connect } = await startRealtime({
      connected: () => undefined,
      disconnected: () => undefined,
    });
    const socket = await connect();
    await vi.waitFor(() => expect(clock.pendingTimers()).toBe(1));
    realtime.close();
    realtime.close();
    expect(clock.pendingTimers()).toBe(0);
    expect(realtime.connections.size()).toBe(0);
    await vi.waitFor(() => expect(socket.connected).toBe(false));
  });
});
