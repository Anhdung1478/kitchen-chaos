import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import { roomServerPayloadSchemas, SESSION_COOKIE_NAME } from "../../packages/shared/src";
import type { ResolvedSession, SessionService } from "../../apps/server/src/auth/sessionService";
import type { AppConfig } from "../../apps/server/src/config/env";
import { LIMITS } from "../../apps/server/src/config/limits";
import type { Logger } from "../../apps/server/src/util/logger";
import { getTestPrisma, resetDatabase } from "./helpers/db";
import {
  closeSockets,
  connectAsUser,
  connectError,
  connectSocket,
  nextEvent,
  openSocket,
  PACKET_TYPE,
  pendingEvents,
  sendRawPacket,
  settle,
  waitForDisconnect,
  type ClientSocket,
} from "./helpers/sockets";
import { startTestServer, type TestServer } from "./helpers/testServer";
import { createSession, seedUser } from "./helpers/users";

const prisma = getTestPrisma();
const RECHECK = LIMITS.socketSessionRecheckMs;

/** A logger that keeps every line, to check what is (and is not) logged. */
function recordingLogger(): Logger & { lines: string[] } {
  const lines: string[] = [];
  const write = (level: string) => (msg: string, fields?: Record<string, unknown>) => {
    lines.push(JSON.stringify({ level, msg, ...fields }));
  };
  return { lines, info: write("info"), warn: write("warn"), error: write("error") };
}

/** A database error as Prisma throws it: a code, and a message that must never be logged. */
function databaseError(): Error {
  return Object.assign(new Error("Invalid `prisma.session.findUnique()` SECRET-QUERY-ARGS"), {
    code: "P1001",
  });
}

let server: TestServer;
let logger: ReturnType<typeof recordingLogger>;
const sockets: ClientSocket[] = [];

async function start(config: Partial<AppConfig> = {}): Promise<void> {
  logger = recordingLogger();
  server = await startTestServer({ logger, config });
}

/** Remembers a socket so it is closed after the test. */
function track<T extends ClientSocket>(socket: T): T {
  sockets.push(socket);
  return socket;
}

async function connectUser(username?: string) {
  const connected = await connectAsUser(server, { username });
  track(connected.socket);
  return connected;
}

function expectRegistrySizes(live: number): void {
  expect(server.realtime.connections.size()).toBe(live);
  expect(server.realtime.connections.sessionCount()).toBe(live);
}

async function logout(cookie: string): Promise<number> {
  const response = await fetch(`${server.url}/api/auth/logout`, {
    method: "POST",
    headers: { Cookie: cookie, Origin: server.origin },
  });
  return response.status;
}

/**
 * Advances one re-check interval, waits until the spy has seen `upTo` calls in all, and returns the
 * settled results of the calls this interval started: proof that the re-check really ran.
 */
async function runRecheck(
  resolve: MockInstance<SessionService["resolve"]>,
  upTo: number,
): Promise<Array<ResolvedSession | null>> {
  const before = resolve.mock.calls.length;
  await server.clock.advanceAsync(RECHECK);
  await vi.waitFor(() => {
    expect(resolve.mock.calls.length).toBeGreaterThanOrEqual(upTo);
  });
  return Promise.all(
    resolve.mock.results
      .slice(before, upTo)
      .map((result) => result.value as Promise<ResolvedSession | null>),
  );
}

beforeEach(async () => {
  await resetDatabase(prisma);
  await start();
});

afterEach(async () => {
  vi.restoreAllMocks();
  closeSockets(sockets.splice(0));
  await server.close();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the handshake refuses", () => {
  it("a socket without a cookie: unauthorized", async () => {
    expect(await connectError(server, {})).toBe("unauthorized");
  });

  it("a malformed cookie as unauthorized, without a database query", async () => {
    const resolve = vi.spyOn(server.services.sessions, "resolve");
    expect(await connectError(server, { cookie: `${SESSION_COOKIE_NAME}=garbage` })).toBe(
      "unauthorized",
    );
    expect(await connectError(server, { cookie: "other=1" })).toBe("unauthorized");
    expect(resolve).not.toHaveBeenCalled();
  });

  it("an unknown token: unauthorized", async () => {
    const cookie = `${SESSION_COOKIE_NAME}=${"A".repeat(43)}`;
    expect(await connectError(server, { cookie })).toBe("unauthorized");
  });

  it("an expired session: unauthorized", async () => {
    const { cookie } = await seedUser(server);
    await server.clock.advanceAsync(LIMITS.sessionTtlMs);
    expect(await connectError(server, { cookie })).toBe("unauthorized");
  });

  it("a revoked session: unauthorized", async () => {
    const { cookie, token } = await seedUser(server);
    await server.services.sessions.revoke(token);
    expect(await connectError(server, { cookie })).toBe("unauthorized");
  });

  it("a foreign Origin at the Engine.IO request, before Socket.IO or the database sees it", async () => {
    const { cookie } = await seedUser(server);
    const resolve = vi.spyOn(server.services.sessions, "resolve");
    // `allowRequest` refuses the WebSocket upgrade: the client sees a transport error.
    expect(await connectError(server, { cookie, origin: "https://evil.example" })).toBe(
      "websocket error",
    );
    expect(resolve).not.toHaveBeenCalled();
    // The handshake middleware never ran (it would have logged its own refusal).
    expect(logger.lines.some((line) => line.includes("forbidden_origin"))).toBe(false);
    expectRegistrySizes(0);
  });

  it("a missing Origin at the Engine.IO request", async () => {
    const { cookie } = await seedUser(server);
    const resolve = vi.spyOn(server.services.sessions, "resolve");
    expect(await connectError(server, { cookie, origin: null })).toBe("websocket error");
    expect(resolve).not.toHaveBeenCalled();
  });

  it("more than 60 handshakes a minute from one address: rate_limited, on the injected clock", async () => {
    const resolve = vi.spyOn(server.services.sessions, "resolve");
    const cookie = `${SESSION_COOKIE_NAME}=${"A".repeat(43)}`;
    for (let i = 0; i < LIMITS.socketHandshakesPerAddressPerMinute; i++) {
      expect(await connectError(server, { cookie })).toBe("unauthorized");
    }
    expect(await connectError(server, { cookie })).toBe("rate_limited");
    const { cookie: valid } = await seedUser(server);
    expect(await connectError(server, { cookie: valid })).toBe("rate_limited");
    expect(resolve).toHaveBeenCalledTimes(LIMITS.socketHandshakesPerAddressPerMinute);
    await server.clock.advanceAsync(60_000);
    track(await connectSocket(server, { cookie: valid }));
    expectRegistrySizes(1);
  });

  it("a second CONNECT on a connection whose handshake is pending: rate_limited, one query", async () => {
    const { cookie } = await seedUser(server);
    const sessions = server.services.sessions;
    const realResolve = sessions.resolve.bind(sessions);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((done) => (release = done));
    const resolve = vi.spyOn(sessions, "resolve").mockImplementation(async (token) => {
      await gate;
      return realResolve(token);
    });
    const socket = track(openSocket(server, { cookie }));
    const refused = new Promise<string>((done) => {
      socket.once("connect_error", (error) => done(error.message));
    });
    socket.connect();
    await vi.waitFor(() => {
      expect(resolve).toHaveBeenCalledTimes(1);
    });
    sendRawPacket(socket, { type: PACKET_TYPE.CONNECT, data: {} });
    expect(await refused).toBe("rate_limited");
    expect(resolve).toHaveBeenCalledTimes(1);
    release();
    await settle();
  });

  it("a CONNECT to another namespace", async () => {
    const { cookie } = await seedUser(server);
    expect(await connectError(server, { cookie, namespace: "/admin" })).toBe("Invalid namespace");
    expectRegistrySizes(0);
  });

  it("a handshake that completes after the realtime layer closed", async () => {
    const { cookie } = await seedUser(server);
    const sessions = server.services.sessions;
    const realResolve = sessions.resolve.bind(sessions);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((done) => (release = done));
    vi.spyOn(sessions, "resolve").mockImplementation(async (token) => {
      await gate;
      return realResolve(token);
    });
    const pending = track(openSocket(server, { cookie }));
    pending.connect();
    await vi.waitFor(() => {
      expect(sessions.resolve).toHaveBeenCalledTimes(1);
    });
    server.realtime.close();
    release();
    await settle();
    expect(pending.connected).toBe(false);
    expectRegistrySizes(0);
    expect(await connectError(server, { cookie })).toBe("internal_error");
    expect(server.clock.pendingTimers()).toBe(2); // no re-check started
  });

  it("a database failure as internal_error, not unauthorized, logging only the error code", async () => {
    const { cookie } = await seedUser(server);
    vi.spyOn(server.services.sessions, "resolve").mockRejectedValue(databaseError());
    expect(await connectError(server, { cookie })).toBe("internal_error");
    const failures = logger.lines.filter((line) => line.includes("socket handshake failed"));
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("P1001");
    expect(logger.lines.join("\n")).not.toContain("SECRET-QUERY-ARGS");
  });

  it("the HTTP long-polling transport", async () => {
    const { cookie } = await seedUser(server);
    const socket = track(openSocket(server, { cookie, transports: ["polling"] }));
    const error = await new Promise<Error>((resolve) => {
      socket.once("connect_error", resolve);
      socket.connect();
    });
    expect(socket.connected).toBe(false);
    expect(error).toBeInstanceOf(Error);
    expectRegistrySizes(0);
  });
});

describe("an authenticated socket", () => {
  it("connects with a valid session and the same origin, and receives room:none {}", async () => {
    const { socket, user } = await connectUser();
    expect(socket.connected).toBe(true);
    const payload = await nextEvent<unknown>(socket, "room:none");
    expect(roomServerPayloadSchemas["room:none"].parse(payload)).toEqual({});
    expect(server.realtime.connections.current(user.id)?.id).toBe(socket.id);
    expectRegistrySizes(1);
  });

  it("connects behind a trusted proxy with X-Forwarded-Host", async () => {
    await server.close();
    await start({ trustProxyHops: 1 });
    const { cookie } = await seedUser(server);
    const socket = track(
      await connectSocket(server, {
        cookie,
        origin: "https://game.example",
        headers: { "X-Forwarded-Host": "game.example" },
      }),
    );
    expect(socket.connected).toBe(true);
  });

  it("never logs or sends the token, cookie, username or e-mail address", async () => {
    const { socket, token, user } = await connectUser("secret_chef");
    await nextEvent(socket, "room:none");
    expect(socket.connected).toBe(true);
    await connectError(server, { cookie: `${SESSION_COOKIE_NAME}=${token}`, origin: null });
    const logged = logger.lines.join("\n");
    expect(logged).toContain(user.id);
    for (const secret of [token, "secret_chef", "example.com", SESSION_COOKIE_NAME]) {
      expect(logged).not.toContain(secret);
    }
    expect(JSON.stringify(pendingEvents(socket))).not.toContain(token);
  });
});

describe("one live socket per user", () => {
  it("replaces the first socket: session:replaced, then an io server disconnect", async () => {
    const first = await connectUser();
    const second = track(await connectSocket(server, { cookie: first.cookie }));
    expect(await nextEvent(first.socket, "session:replaced")).toEqual({});
    expect(await waitForDisconnect(first.socket)).toBe("io server disconnect");
    await settle();
    expect(second.connected).toBe(true);
    expect(pendingEvents(second)).not.toContain("session:replaced");
    // The first socket's own disconnect was stale: the second is still registered.
    expect(server.realtime.connections.current(first.user.id)?.id).toBe(second.id);
    expectRegistrySizes(1);
  });

  it("two racing handshakes of one user end with exactly one live socket, the later one", async () => {
    const { cookie, user } = await seedUser(server);
    const sessions = server.services.sessions;
    const realResolve = sessions.resolve.bind(sessions);
    const gates: Array<() => void> = [];
    vi.spyOn(sessions, "resolve").mockImplementation(async (token) => {
      await new Promise<void>((release) => gates.push(release));
      return realResolve(token);
    });
    const pair = [track(openSocket(server, { cookie })), track(openSocket(server, { cookie }))];
    const connected = pair.map(
      (socket) =>
        new Promise<ClientSocket>((resolve) => socket.once("connect", () => resolve(socket))),
    );
    for (const socket of pair) socket.connect();
    await vi.waitFor(() => {
      expect(gates).toHaveLength(2);
    });
    // Both handshakes are waiting for the database; the second to arrive finishes first.
    gates[1]?.();
    const earlier = await Promise.race(connected);
    const later = pair.find((socket) => socket !== earlier) as ClientSocket;
    expect(server.realtime.connections.current(user.id)?.id).toBe(earlier.id);
    gates[0]?.();
    await Promise.all(connected);
    expect(await nextEvent(earlier, "session:replaced")).toEqual({});
    expect(await waitForDisconnect(earlier)).toBe("io server disconnect");
    await settle();
    expect(later.connected).toBe(true);
    expect(pendingEvents(later)).not.toContain("session:replaced");
    expect(server.realtime.connections.current(user.id)?.id).toBe(later.id);
    expectRegistrySizes(1);
  });

  it("returns every index to the number of live sockets after connects, replacements and expiries", async () => {
    const alice = await connectUser();
    const bob = await connectUser();
    const alice2 = track(await connectSocket(server, { cookie: alice.cookie }));
    await waitForDisconnect(alice.socket);
    expectRegistrySizes(2);
    expect(await logout(bob.cookie)).toBe(204);
    await waitForDisconnect(bob.socket);
    expectRegistrySizes(1);
    alice2.close();
    await vi.waitFor(() => {
      expectRegistrySizes(0);
    });
    expect(server.realtime.guard.trackedSockets()).toBe(0);
    expect(server.clock.pendingTimers()).toBe(2); // only the limiter prune and session purge jobs
  });
});

describe("session end", () => {
  it("logout over HTTP expires that session's socket at once", async () => {
    const alice = await connectUser();
    const bob = await connectUser();
    expect(await logout(alice.cookie)).toBe(204);
    expect(await nextEvent(alice.socket, "session:expired")).toEqual({});
    expect(await waitForDisconnect(alice.socket)).toBe("io server disconnect");
    // Another user's socket stays, through a re-check too.
    const resolve = vi.spyOn(server.services.sessions, "resolve");
    expect(await runRecheck(resolve, 1)).toEqual([expect.objectContaining({ refreshed: false })]);
    await settle();
    expect(bob.socket.connected).toBe(true);
    expect(pendingEvents(bob.socket)).not.toContain("session:expired");
  });

  it("logging out one session of a user does not expire the socket of another session", async () => {
    const first = await connectUser();
    const other = await createSession(server.services.sessions, first.user.id);
    const otherCookie = `${SESSION_COOKIE_NAME}=${other.token}`;
    // The second session's socket replaces the first (one socket per user).
    const second = track(await connectSocket(server, { cookie: otherCookie }));
    await nextEvent(first.socket, "session:replaced");
    expect(await logout(first.cookie)).toBe(204);
    const resolve = vi.spyOn(server.services.sessions, "resolve");
    const [checked] = await runRecheck(resolve, 1);
    expect(checked?.user.userId).toBe(first.user.id); // the re-check ran and found session 2 valid
    await settle();
    expect(second.connected).toBe(true);
    expect(pendingEvents(second)).not.toContain("session:expired");
    expect(await logout(otherCookie)).toBe(204);
    expect(await nextEvent(second, "session:expired")).toEqual({});
    await waitForDisconnect(second);
  });

  it("skips a re-check while the previous one is still running", async () => {
    await connectUser();
    const sessions = server.services.sessions;
    const realResolve = sessions.resolve.bind(sessions);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((done) => (release = done));
    const resolve = vi.spyOn(sessions, "resolve").mockImplementationOnce(async (token) => {
      await gate;
      return realResolve(token);
    });
    await server.clock.advanceAsync(RECHECK);
    expect(resolve).toHaveBeenCalledTimes(1);
    await server.clock.advanceAsync(RECHECK);
    expect(resolve).toHaveBeenCalledTimes(1); // the first is still in flight
    release();
    await resolve.mock.results[0]?.value;
    await settle(20);
    // The next interval checks again.
    expect(await runRecheck(resolve, 2)).toHaveLength(1);
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  it("a handshake that resolved just before a logout of its session is ended when it connects", async () => {
    const { cookie } = await seedUser(server);
    const sessions = server.services.sessions;
    const realResolve = sessions.resolve.bind(sessions);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((done) => (release = done));
    let readDone: () => void = () => undefined;
    const read = new Promise<void>((done) => (readDone = done));
    vi.spyOn(sessions, "resolve").mockImplementationOnce(async (token) => {
      const resolved = await realResolve(token);
      readDone();
      await gate;
      return resolved;
    });
    const socket = track(openSocket(server, { cookie }));
    socket.connect();
    await read; // the session was valid when the handshake read it
    expect(await logout(cookie)).toBe(204);
    release();
    expect(await nextEvent(socket, "session:expired")).toEqual({});
    await waitForDisconnect(socket);
    expectRegistrySizes(0);
    expect(server.clock.pendingTimers()).toBe(2); // no re-check was started for it
  });

  it("a session deleted in the database ends the socket at the next re-check", async () => {
    const alice = await connectUser();
    await prisma.session.deleteMany({ where: { userId: alice.user.id } });
    await server.clock.advanceAsync(RECHECK - 1);
    await settle();
    expect(alice.socket.connected).toBe(true);
    await server.clock.advanceAsync(1);
    expect(await nextEvent(alice.socket, "session:expired")).toEqual({});
    expect(await waitForDisconnect(alice.socket)).toBe("io server disconnect");
    expectRegistrySizes(0);
  });

  it("a database failure during a re-check keeps the socket, and the next re-check runs", async () => {
    const alice = await connectUser();
    const resolve = vi
      .spyOn(server.services.sessions, "resolve")
      .mockRejectedValue(databaseError());
    await server.clock.advanceAsync(RECHECK);
    await vi.waitFor(() => {
      expect(logger.lines.some((line) => line.includes("re-check failed"))).toBe(true);
    });
    await settle();
    expect(alice.socket.connected).toBe(true);
    expect(logger.lines.join("\n")).not.toContain("SECRET-QUERY-ARGS");
    resolve.mockRestore();
    await prisma.session.deleteMany({ where: { userId: alice.user.id } });
    await server.clock.advanceAsync(RECHECK);
    expect(await nextEvent(alice.socket, "session:expired")).toEqual({});
  });

  it("a re-check that completes after its socket has gone does nothing", async () => {
    const alice = await connectUser();
    let finish: (value: ResolvedSession | null) => void = () => undefined;
    vi.spyOn(server.services.sessions, "resolve").mockImplementation(
      () => new Promise((resolve) => (finish = resolve)),
    );
    await server.clock.advanceAsync(RECHECK);
    alice.socket.close();
    await vi.waitFor(() => {
      expectRegistrySizes(0);
    });
    finish(null);
    await settle();
    expect(logger.lines.some((line) => line.includes("socket session ended"))).toBe(false);
    expect(server.clock.pendingTimers()).toBe(2);
  });
});

describe("forged lifecycle events", () => {
  /** Sends events the client API refuses to emit, straight through the low-level packet method. */
  async function forgeLifecycleEvents(socket: ClientSocket): Promise<void> {
    for (const name of ["disconnect", "disconnecting", "error", "newListener"]) {
      sendRawPacket(socket, { type: PACKET_TYPE.EVENT, data: [name, "forged"] });
    }
    sendRawPacket(socket, { type: PACKET_TYPE.EVENT, data: [42, {}] });
    await settle();
  }

  it("are dropped before any listener and counted: the socket stays registered and replaceable", async () => {
    const alice = await connectUser();
    await forgeLifecycleEvents(alice.socket);
    expect(alice.socket.connected).toBe(true);
    expect(server.realtime.connections.current(alice.user.id)?.id).toBe(alice.socket.id);
    expectRegistrySizes(1);
    expect(server.realtime.guard.trackedEvents(alice.socket.id ?? "")).toBe(5);
    expect(server.clock.pendingTimers()).toBe(3); // its re-check is still scheduled
    const second = track(await connectSocket(server, { cookie: alice.cookie }));
    expect(await nextEvent(alice.socket, "session:replaced")).toEqual({});
    await waitForDisconnect(alice.socket);
    expect(server.realtime.connections.current(alice.user.id)?.id).toBe(second.id);
  });

  it("do not stop logout from expiring the socket", async () => {
    const alice = await connectUser();
    await forgeLifecycleEvents(alice.socket);
    expect(await logout(alice.cookie)).toBe(204);
    expect(await nextEvent(alice.socket, "session:expired")).toEqual({});
    await waitForDisconnect(alice.socket);
  });

  it("do not stop the re-check from ending the socket when the session is gone", async () => {
    const alice = await connectUser();
    await forgeLifecycleEvents(alice.socket);
    await prisma.session.deleteMany({ where: { userId: alice.user.id } });
    await server.clock.advanceAsync(RECHECK);
    expect(await nextEvent(alice.socket, "session:expired")).toEqual({});
    await waitForDisconnect(alice.socket);
    expectRegistrySizes(0);
  });
});

describe("per-socket limits", () => {
  it("tolerates 20 invalid events in 10 s and disconnects at the 21st", async () => {
    const { socket } = await connectUser();
    for (let i = 0; i < 20; i++) socket.emit("no:such-event", {});
    await settle();
    expect(socket.connected).toBe(true);
    await server.clock.advanceAsync(LIMITS.socketInvalidPayloads.windowMs);
    // The first 20 have left the window: 20 more are tolerated, the 21st is not.
    for (let i = 0; i < 20; i++) socket.emit("no:such-event", {});
    await settle();
    expect(socket.connected).toBe(true);
    socket.emit("no:such-event", {});
    await waitForDisconnect(socket);
    expectRegistrySizes(0);
  });

  it("drops well-formed inputs from a user in no match, over the input rate too", async () => {
    const { socket } = await connectUser();
    for (let i = 0; i < 100; i++) {
      socket.emit("match:input", { seq: i + 1, mx: 0, my: 0, prep: false });
    }
    await settle();
    expect(socket.connected).toBe(true);
  });

  it("closes the socket on a 20 kB message", async () => {
    const { socket } = await connectUser();
    socket.emit("room:join", { code: "x".repeat(20_000) });
    await waitForDisconnect(socket);
    expect(socket.connected).toBe(false);
  });
});

describe("shutdown", () => {
  it("closes every socket and leaves no timer", async () => {
    const alice = await connectUser();
    const bob = await connectUser();
    expect(server.clock.pendingTimers()).toBe(4); // two re-checks, the prune and purge jobs
    await server.close();
    await waitForDisconnect(alice.socket);
    await waitForDisconnect(bob.socket);
    expect(server.clock.pendingTimers()).toBe(0);
    expectRegistrySizes(0);
    // A second close (the afterEach) is harmless.
  });
});
