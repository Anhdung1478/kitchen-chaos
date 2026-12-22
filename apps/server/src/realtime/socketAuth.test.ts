import { describe, expect, it, vi } from "vitest";
import { SlidingWindowLimiter } from "../auth/rateLimiter";
import type { ResolvedSession, SessionService } from "../auth/sessionService";
import type { AppConfig } from "../config/env";
import { LIMITS } from "../config/limits";
import { ManualClock } from "../time/manualClock";
import { silentLogger } from "../util/logger";
import { createHandshakeMiddleware, handshakeAddressKey } from "./socketAuth";
import type { KcSocket } from "./types";

const TOKEN = "a".repeat(43);
const HOST = "game.example";
const ORIGIN = `https://${HOST}`;

const SESSION: ResolvedSession = {
  user: { sessionId: "s1", userId: "u1", username: "alice", displayName: "Alice", chefId: "onion" },
  expiresAt: new Date(0),
  refreshed: false,
};

function config(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    nodeEnv: "test",
    port: 0,
    databaseUrl: "postgresql://unit:unit@127.0.0.1:1/unit_test",
    trustProxyHops: 0,
    extraOrigins: [],
    cookieSecure: false,
    testMatchSeconds: null,
    webDistDir: null,
    unlockAllStages: false,
    mail: null,
    ...overrides,
  };
}

interface FakeHandshake {
  headers?: Record<string, string>;
  address?: string;
  conn?: object;
}

function fakeSocket(opts: FakeHandshake = {}): KcSocket {
  const socket = {
    handshake: {
      headers: { origin: ORIGIN, host: HOST, cookie: `kc_session=${TOKEN}`, ...opts.headers },
      address: opts.address ?? "203.0.113.7",
    },
    conn: opts.conn ?? {},
    data: {},
  };
  return socket as unknown as KcSocket;
}

function setup(
  resolve: (token: unknown) => Promise<ResolvedSession | null> = () => Promise.resolve(SESSION),
  appConfig: AppConfig = config(),
) {
  const clock = new ManualClock();
  const resolveSpy = vi.fn(resolve);
  const sessions = { resolve: resolveSpy } as unknown as SessionService;
  const handshakes = new SlidingWindowLimiter({
    limit: LIMITS.socketHandshakesPerAddressPerMinute,
    windowMs: 60_000,
    clock,
  });
  const middleware = createHandshakeMiddleware({
    config: appConfig,
    sessions,
    logger: silentLogger,
    handshakes,
    resets: { mark: () => 7 },
  });
  /** Runs the middleware; resolves to the refusal message, or "ok". */
  const run = (socket: KcSocket): Promise<string> =>
    new Promise((done) => {
      middleware(socket, (err) => {
        done(err === undefined ? "ok" : err.message);
      });
    });
  return { clock, resolve: resolveSpy, run };
}

describe("createHandshakeMiddleware", () => {
  it("accepts a valid session and leaves user, session id, token and reset mark on socket.data", async () => {
    const { run } = setup();
    const socket = fakeSocket();
    expect(await run(socket)).toBe("ok");
    expect(socket.data).toEqual({
      user: SESSION.user,
      sessionId: "s1",
      token: TOKEN,
      resetMark: 7,
    });
  });

  it("refuses a foreign or missing Origin before any database query", async () => {
    const { run, resolve } = setup();
    expect(await run(fakeSocket({ headers: { origin: "https://evil.example" } }))).toBe(
      "forbidden_origin",
    );
    const noOrigin = fakeSocket();
    delete (noOrigin.handshake.headers as Record<string, string>).origin;
    expect(await run(noOrigin)).toBe("forbidden_origin");
    expect(resolve).not.toHaveBeenCalled();
  });

  it("refuses a missing or malformed token as unauthorized without a query or a limiter slot", async () => {
    const { run, resolve } = setup();
    for (let i = 0; i < LIMITS.socketHandshakesPerAddressPerMinute + 5; i++) {
      expect(await run(fakeSocket({ headers: { cookie: "kc_session=garbage" } }))).toBe(
        "unauthorized",
      );
    }
    expect(await run(fakeSocket({ headers: { cookie: "" } }))).toBe("unauthorized");
    expect(resolve).not.toHaveBeenCalled();
    expect(await run(fakeSocket())).toBe("ok");
  });

  it("refuses an unknown session as unauthorized and a database error as internal_error", async () => {
    expect(await setup(() => Promise.resolve(null)).run(fakeSocket())).toBe("unauthorized");
    const failing = setup(() => Promise.reject(Object.assign(new Error("x"), { code: "P1001" })));
    expect(await failing.run(fakeSocket())).toBe("internal_error");
  });

  it("limits handshakes per address to 60 a minute, on the injected clock", async () => {
    const { run, clock, resolve } = setup();
    for (let i = 0; i < LIMITS.socketHandshakesPerAddressPerMinute; i++) {
      expect(await run(fakeSocket())).toBe("ok");
    }
    expect(await run(fakeSocket())).toBe("rate_limited");
    expect(resolve).toHaveBeenCalledTimes(LIMITS.socketHandshakesPerAddressPerMinute);
    expect(await run(fakeSocket({ address: "203.0.113.8" }))).toBe("ok");
    clock.advance(60_000);
    expect(await run(fakeSocket())).toBe("ok");
  });

  it("ignores X-Forwarded-For without a trusted proxy", async () => {
    const { run } = setup();
    for (let i = 0; i < LIMITS.socketHandshakesPerAddressPerMinute; i++) {
      await run(fakeSocket({ headers: { "x-forwarded-for": `198.51.100.${i}` } }));
    }
    expect(await run(fakeSocket({ headers: { "x-forwarded-for": "198.51.100.200" } }))).toBe(
      "rate_limited",
    );
  });

  it("keys by the forwarded client address behind a trusted proxy", async () => {
    const { run } = setup(undefined, config({ trustProxyHops: 1 }));
    const behindProxy = (client: string) =>
      fakeSocket({ headers: { "x-forwarded-for": client }, address: "10.0.0.1" });
    for (let i = 0; i < LIMITS.socketHandshakesPerAddressPerMinute; i++) {
      expect(await run(behindProxy("198.51.100.1"))).toBe("ok");
    }
    expect(await run(behindProxy("198.51.100.1"))).toBe("rate_limited");
    expect(await run(behindProxy("198.51.100.2"))).toBe("ok");
  });

  it("refuses a second CONNECT on a connection whose handshake is still pending", async () => {
    let release: () => void = () => undefined;
    const { run, resolve } = setup(
      () =>
        new Promise((done) => {
          release = () => done(SESSION);
        }),
    );
    const conn = {};
    const first = run(fakeSocket({ conn }));
    expect(await run(fakeSocket({ conn }))).toBe("rate_limited");
    expect(resolve).toHaveBeenCalledTimes(1);
    release();
    expect(await first).toBe("ok");
    // Once settled, the connection may try again.
    resolve.mockResolvedValueOnce(null);
    expect(await run(fakeSocket({ conn }))).toBe("unauthorized");
  });
});

describe("handshakeAddressKey", () => {
  it("uses the peer address unless proxies are trusted", () => {
    expect(handshakeAddressKey("::ffff:203.0.113.7", "198.51.100.1", 0)).toBe("203.0.113.7");
  });

  it("takes the entry trustProxyHops from the right, as Express's req.ip does", () => {
    expect(handshakeAddressKey("10.0.0.1", "198.51.100.1, 192.0.2.9", 1)).toBe("192.0.2.9");
    expect(handshakeAddressKey("10.0.0.1", "198.51.100.1, 192.0.2.9", 2)).toBe("198.51.100.1");
    expect(handshakeAddressKey("10.0.0.1", "198.51.100.1", 5)).toBe("198.51.100.1");
    expect(handshakeAddressKey("10.0.0.1", undefined, 1)).toBe("10.0.0.1");
  });
});
