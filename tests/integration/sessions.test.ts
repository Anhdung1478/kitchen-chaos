import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  hashToken,
  SessionService,
  startSessionPurge,
} from "../../apps/server/src/auth/sessionService";
import { LIMITS } from "../../apps/server/src/config/limits";
import type { PrismaClient } from "../../apps/server/src/db/prisma";
import { ManualClock } from "../../apps/server/src/time/manualClock";
import { silentLogger, type Logger } from "../../apps/server/src/util/logger";
import { systemRandom, type RandomSource } from "../../apps/server/src/util/random";
import { getTestPrisma, resetDatabase } from "./helpers/db";
import { startTestServer } from "./helpers/testServer";
import { createSession } from "./helpers/users";

const prisma = getTestPrisma();

const MINUTE = 60_000;
const DAY = 86_400_000;
const TTL = LIMITS.sessionTtlMs;

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function createUser(name = "Alice_01"): Promise<string> {
  const user = await prisma.user.create({
    data: {
      username: name,
      usernameLower: name.toLowerCase(),
      email: `${name.toLowerCase()}@example.com`,
      passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2g",
      profile: { create: { displayName: `${name} the chef`, chefId: "onion" } },
    },
  });
  return user.id;
}

function setup(client: PrismaClient = prisma, random: RandomSource = systemRandom) {
  const clock = new ManualClock();
  const sessions = new SessionService({ prisma: client, clock, random });
  return { clock, sessions, t0: clock.now() };
}

async function rowOf(token: string) {
  return prisma.session.findUnique({ where: { tokenHash: hashToken(token) } });
}

/**
 * A Prisma client that records every argument its `session` delegate and `$executeRaw` (which
 * creates the sessions) receive, and can run a hook after `findUnique` has read its row but before the caller sees it.
 */
function wrapSessionDelegate(
  real: PrismaClient,
  afterFind: () => Promise<void> = () => Promise.resolve(),
): { client: PrismaClient; calls: unknown[] } {
  const calls: unknown[] = [];
  const delegate = new Proxy(real.session, {
    get(target, prop, receiver) {
      const value: unknown = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      return async (...args: unknown[]): Promise<unknown> => {
        calls.push({ method: String(prop), args });
        const result: unknown = await (value as (...a: unknown[]) => Promise<unknown>).apply(
          target,
          args,
        );
        if (prop === "findUnique") await afterFind();
        return result;
      };
    },
  });
  const client = new Proxy(real, {
    get(target, prop, receiver) {
      if (prop === "$executeRaw") {
        return (...args: Parameters<PrismaClient["$executeRaw"]>) => {
          calls.push({ method: prop, args });
          return real.$executeRaw(...args);
        };
      }
      return prop === "session" ? delegate : Reflect.get(target, prop, receiver);
    },
  });
  return { client, calls };
}

/** A client whose `session.<method>` rejects with `failure`; everything else is the real client. */
function failingSessionMethod(real: PrismaClient, method: string, failure: Error): PrismaClient {
  const delegate = new Proxy(real.session, {
    get(target, prop, receiver) {
      if (prop === method) return () => Promise.reject(failure);
      return Reflect.get(target, prop, receiver) as unknown;
    },
  });
  return new Proxy(real, {
    get(target, prop, receiver) {
      return prop === "session" ? delegate : Reflect.get(target, prop, receiver);
    },
  });
}

describe("SessionService.create", () => {
  it("returns a 43-character token and stores only its hash", async () => {
    const userId = await createUser();
    const { sessions, t0 } = setup();
    const { token, expiresAt } = await createSession(sessions, userId);

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(expiresAt.getTime()).toBe(t0 + TTL);
    const row = await rowOf(token);
    expect(row?.tokenHash).toBe(hashToken(token));
    expect(row?.userId).toBe(userId);
    expect(row?.lastUsedAt.getTime()).toBe(t0);
    expect(row?.expiresAt.getTime()).toBe(t0 + TTL);

    const raw = await prisma.$queryRawUnsafe<unknown[]>('SELECT * FROM "Session"');
    expect(raw).toHaveLength(1);
    expect(JSON.stringify(raw)).not.toContain(token);
  });

  it("builds the token from 32 bytes of the injected random source", async () => {
    const userId = await createUser();
    const bytes = vi.fn((n: number) => Buffer.alloc(n, 0xab));
    const random: RandomSource = { ...systemRandom, bytes };
    const { sessions } = setup(prisma, random);
    const { token } = await createSession(sessions, userId);
    expect(bytes).toHaveBeenCalledWith(32);
    expect(token).toBe(Buffer.alloc(32, 0xab).toString("base64url"));
  });

  it("never hands the raw token to the database layer", async () => {
    const userId = await createUser();
    const { client, calls } = wrapSessionDelegate(prisma);
    const { sessions, clock } = setup(client);
    const { token } = await createSession(sessions, userId);
    clock.advance(2 * 60 * MINUTE);
    await sessions.resolve(token); // reads and refreshes
    clock.advance(TTL);
    await sessions.resolve(token); // reads and deletes the expired row
    await sessions.revoke(token);
    expect(calls.length).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(calls)).not.toContain(token);
    expect(JSON.stringify(calls)).toContain(hashToken(token));
  });
});

describe("SessionService.resolve", () => {
  it("returns the user with username, display name and chef", async () => {
    const userId = await createUser();
    const { sessions, t0 } = setup();
    const { token } = await createSession(sessions, userId);
    const row = await rowOf(token);

    expect(await sessions.resolve(token)).toEqual({
      user: {
        sessionId: row?.id,
        userId,
        username: "Alice_01",
        displayName: "Alice_01 the chef",
        chefId: "onion",
      },
      expiresAt: new Date(t0 + TTL),
      refreshed: false,
    });
  });

  it("returns null for undefined and malformed tokens without querying", async () => {
    const { client, calls } = wrapSessionDelegate(prisma);
    const { sessions } = setup(client);
    expect(await sessions.resolve(undefined)).toBeNull();
    expect(await sessions.resolve("x")).toBeNull();
    expect(await sessions.resolve(`${"a".repeat(42)}=`)).toBeNull();
    expect(calls).toEqual([]);
  });

  it("returns null for any non-string token without querying or throwing", async () => {
    const userId = await createUser();
    const { client, calls } = wrapSessionDelegate(prisma);
    const { sessions } = setup(client);
    const { token } = await createSession(sessions, userId);
    calls.length = 0;
    for (const bad of [[token], [token, token], 42, null, { token }, true, Symbol("t")]) {
      expect(await sessions.resolve(bad)).toBeNull();
    }
    expect(calls).toEqual([]);
  });

  it("rejects when the database fails, instead of returning null", async () => {
    const failure = new Error("database is down");
    const { sessions } = setup(failingSessionMethod(prisma, "findUnique", failure));
    await expect(sessions.resolve("a".repeat(43))).rejects.toBe(failure);
  });

  it("returns null for a well-formed token that was never issued", async () => {
    const { sessions } = setup();
    expect(await sessions.resolve("a".repeat(43))).toBeNull();
  });

  it("is valid 1 ms before expiry and null at expiry, deleting the expired row", async () => {
    const userId = await createUser();
    const { sessions, clock, t0 } = setup();
    const first = await createSession(sessions, userId);
    const second = await createSession(sessions, userId);

    clock.advance(TTL - 1);
    const early = await sessions.resolve(first.token);
    expect(early?.user.userId).toBe(userId);
    expect(early?.refreshed).toBe(true);
    expect(early?.expiresAt.getTime()).toBe(t0 + TTL - 1 + TTL);

    clock.advance(1);
    expect(await sessions.resolve(second.token)).toBeNull();
    expect(await rowOf(second.token)).toBeNull();
    expect(await rowOf(first.token)).not.toBeNull();
  });

  it("slides the expiry at most once per hour", async () => {
    const userId = await createUser();
    const { sessions, clock, t0 } = setup();
    const a = await createSession(sessions, userId);
    const b = await createSession(sessions, userId);

    clock.advance(30 * MINUTE);
    for (const { token } of [a, b]) {
      const resolved = await sessions.resolve(token);
      expect(resolved?.refreshed).toBe(false);
      expect(resolved?.expiresAt.getTime()).toBe(t0 + TTL);
      expect((await rowOf(token))?.lastUsedAt.getTime()).toBe(t0);
    }

    clock.advance(31 * MINUTE);
    const used = t0 + 61 * MINUTE;
    for (const { token } of [a, b]) {
      const resolved = await sessions.resolve(token);
      expect(resolved?.refreshed).toBe(true);
      expect(resolved?.expiresAt.getTime()).toBe(used + TTL);
      const row = await rowOf(token);
      expect(row?.lastUsedAt.getTime()).toBe(used);
      expect(row?.expiresAt.getTime()).toBe(used + TTL);
    }

    // Each resolve can refresh, so each boundary is checked on its own session.
    clock.advance(TTL - 1);
    expect(await sessions.resolve(a.token)).not.toBeNull();
    clock.advance(1);
    expect(await sessions.resolve(b.token)).toBeNull();
  });

  it("refreshes exactly at one hour since last use, not before", async () => {
    const userId = await createUser();
    const { sessions, clock } = setup();
    const { token } = await createSession(sessions, userId);
    clock.advance(LIMITS.sessionRefreshAfterMs - 1);
    expect((await sessions.resolve(token))?.refreshed).toBe(false);
    clock.advance(1);
    expect((await sessions.resolve(token))?.refreshed).toBe(true);
  });

  it("returns null once the user is deleted (cascade)", async () => {
    const userId = await createUser();
    const { sessions } = setup();
    const { token } = await createSession(sessions, userId);
    await prisma.user.delete({ where: { id: userId } });
    expect(await sessions.resolve(token)).toBeNull();
  });
});

describe("SessionService.revoke", () => {
  it("makes a later resolve return null", async () => {
    const userId = await createUser();
    const { sessions } = setup();
    const { token } = await createSession(sessions, userId);
    await sessions.revoke(token);
    expect(await sessions.resolve(token)).toBeNull();
    expect(await rowOf(token)).toBeNull();
  });

  it("does not fail for an unknown or malformed token", async () => {
    const { sessions } = setup();
    await expect(sessions.revoke("a".repeat(43))).resolves.toBeUndefined();
    await expect(sessions.revoke("x")).resolves.toBeUndefined();
  });

  it("rejects when the database fails", async () => {
    const failure = new Error("database is down");
    const { sessions } = setup(failingSessionMethod(prisma, "deleteMany", failure));
    await expect(sessions.revoke("a".repeat(43))).rejects.toBe(failure);
  });

  it("leaves the user's other sessions valid", async () => {
    const userId = await createUser();
    const { sessions } = setup();
    const one = await createSession(sessions, userId);
    const two = await createSession(sessions, userId);
    await sessions.revoke(one.token);
    expect(await sessions.resolve(one.token)).toBeNull();
    expect((await sessions.resolve(two.token))?.user.userId).toBe(userId);
  });
});

describe("SessionService.purgeExpired", () => {
  it("deletes only expired rows (expiresAt <= now) and returns their count", async () => {
    const userId = await createUser();
    const { sessions, clock } = setup();
    const s1 = await createSession(sessions, userId);
    clock.advance(DAY);
    const s2 = await createSession(sessions, userId);
    clock.advance(DAY);
    const s3 = await createSession(sessions, userId);

    clock.advance(TTL - DAY); // s1 expired 1 day ago, s2 expires exactly now, s3 in 1 day
    expect(await sessions.purgeExpired()).toBe(2);
    expect(await rowOf(s1.token)).toBeNull();
    expect(await rowOf(s2.token)).toBeNull();
    expect(await rowOf(s3.token)).not.toBeNull();
    expect(await sessions.purgeExpired()).toBe(0);
  });
});

describe("concurrency", () => {
  it("two simultaneous refreshes of one session both succeed and leave one row", async () => {
    const userId = await createUser();
    const { sessions, clock } = setup();
    const { token } = await createSession(sessions, userId);
    clock.advance(2 * 60 * MINUTE);
    const now = clock.now();

    const results = await Promise.all([sessions.resolve(token), sessions.resolve(token)]);
    for (const resolved of results) {
      expect(resolved?.user.userId).toBe(userId);
      expect(resolved?.refreshed).toBe(true);
      expect(resolved?.expiresAt.getTime()).toBe(now + TTL);
    }
    expect(await prisma.session.count()).toBe(1);
    expect((await rowOf(token))?.expiresAt.getTime()).toBe(now + TTL);
  });

  it("a refresh racing a logout never throws and never brings the session back", async () => {
    const userId = await createUser();
    const { sessions, clock } = setup();
    for (let round = 0; round < 20; round++) {
      const { token } = await createSession(sessions, userId);
      clock.advance(2 * 60 * MINUTE);
      const [resolved, revoked] = await Promise.allSettled([
        sessions.resolve(token),
        sessions.revoke(token),
      ]);
      expect(resolved.status).toBe("fulfilled");
      expect(revoked.status).toBe("fulfilled");
      expect(await rowOf(token)).toBeNull();
      expect(await sessions.resolve(token)).toBeNull();
    }
  });

  it("a logout landing between the read and the refresh makes resolve return null", async () => {
    const userId = await createUser();
    let revoke: () => Promise<void> = () => Promise.resolve();
    const { client } = wrapSessionDelegate(prisma, () => revoke());
    const { sessions, clock } = setup(client);
    const { token } = await createSession(sessions, userId);
    const other = new SessionService({ prisma, clock, random: systemRandom });
    revoke = () => other.revoke(token);
    clock.advance(2 * 60 * MINUTE);

    expect(await sessions.resolve(token)).toBeNull();
    expect(await prisma.session.count()).toBe(0);
  });

  it("a logout landing between the read and the expiry delete does not throw", async () => {
    const userId = await createUser();
    let revoke: () => Promise<void> = () => Promise.resolve();
    const { client } = wrapSessionDelegate(prisma, () => revoke());
    const { sessions, clock } = setup(client);
    const { token } = await createSession(sessions, userId);
    const other = new SessionService({ prisma, clock, random: systemRandom });
    revoke = () => other.revoke(token);
    clock.advance(TTL);

    expect(await sessions.resolve(token)).toBeNull();
    expect(await prisma.session.count()).toBe(0);
  });
});

describe("the session purge job", () => {
  it("is registered on a started server, purges on its interval and stops at close()", async () => {
    const server = await startTestServer();
    try {
      const userId = await createUser();
      const now = server.clock.now();
      const dueAt = (ms: number) => ({
        tokenHash: hashToken(`token-${ms}`),
        userId,
        lastUsedAt: new Date(now),
        expiresAt: new Date(now + ms),
      });
      await prisma.session.createMany({
        data: [dueAt(LIMITS.sessionPurgeIntervalMs), dueAt(LIMITS.sessionPurgeIntervalMs + 1)],
      });

      await server.clock.advanceAsync(LIMITS.sessionPurgeIntervalMs - 1);
      expect(await prisma.session.count()).toBe(2);

      await server.clock.advanceAsync(1);
      await vi.waitFor(async () => {
        expect(await prisma.session.count()).toBe(1);
      });
      const left = await prisma.session.findMany();
      expect(left[0]?.tokenHash).toBe(hashToken(`token-${LIMITS.sessionPurgeIntervalMs + 1}`));
    } finally {
      await server.close();
    }
    expect(server.clock.pendingTimers()).toBe(0);
  });

  it("logs a failed purge instead of throwing", async () => {
    const errors: { msg: string; fields: Record<string, unknown> | undefined }[] = [];
    const logger: Logger = {
      info: () => undefined,
      warn: () => undefined,
      error: (msg, fields) => errors.push({ msg, fields }),
    };
    const server = await startTestServer({ logger });
    try {
      const purge = vi
        .spyOn(server.services.sessions, "purgeExpired")
        .mockRejectedValue(new Error("database is down"));
      await server.clock.advanceAsync(LIMITS.sessionPurgeIntervalMs);
      expect(purge).toHaveBeenCalledTimes(1);
      await vi.waitFor(() => {
        expect(errors).toHaveLength(1);
      });
      expect(errors[0]?.msg).toBe("session purge failed");
      expect(errors[0]?.fields?.err).toBeInstanceOf(Error);
    } finally {
      await server.close();
    }
  });

  it("keeps purging on later intervals after a run failed", async () => {
    const clock = new ManualClock();
    const sessions = new SessionService({ prisma, clock, random: systemRandom });
    const purge = vi
      .spyOn(sessions, "purgeExpired")
      .mockRejectedValueOnce(new Error("database is down"))
      .mockResolvedValue(0);
    const errors: string[] = [];
    const logger: Logger = {
      info: () => undefined,
      warn: () => undefined,
      error: (msg) => errors.push(msg),
    };
    const stop = startSessionPurge(clock, sessions, logger, 1000);
    try {
      await clock.advanceAsync(1000);
      await vi.waitFor(() => {
        expect(errors).toEqual(["session purge failed"]);
      });
      await clock.advanceAsync(1000);
      await clock.advanceAsync(1000);
      expect(purge).toHaveBeenCalledTimes(3);
      expect(errors).toHaveLength(1);
    } finally {
      stop();
    }
  });

  it("skips a run while the previous purge is still in flight", async () => {
    const clock = new ManualClock();
    const sessions = new SessionService({ prisma, clock, random: systemRandom });
    let finish: (count: number) => void = () => undefined;
    const purge = vi.spyOn(sessions, "purgeExpired").mockImplementation(
      () =>
        new Promise<number>((resolve) => {
          finish = resolve;
        }),
    );
    const stop = startSessionPurge(clock, sessions, silentLogger, 1000);
    try {
      await clock.advanceAsync(1000);
      expect(purge).toHaveBeenCalledTimes(1);
      await clock.advanceAsync(1000);
      await clock.advanceAsync(1000);
      expect(purge).toHaveBeenCalledTimes(1); // still running: these two runs are skipped

      finish(0);
      await vi.waitFor(async () => {
        await clock.advanceAsync(1000);
        expect(purge).toHaveBeenCalledTimes(2);
      });
    } finally {
      stop();
    }
  });
});
