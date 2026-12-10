import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTH_LIMITER_MAX_KEYS,
  AuthService,
  AuthStoreError,
  type LoginResult,
  type RegisterResult,
} from "../../apps/server/src/auth/authService";
import {
  ARGON2_OPTIONS,
  createPasswordHasher,
  hashPassword,
  verifyPassword,
  type Argon2Functions,
} from "../../apps/server/src/auth/password";
import { LIMITS } from "../../apps/server/src/config/limits";
import type { PrismaClient } from "../../apps/server/src/db/prisma";
import { ManualClock } from "../../apps/server/src/time/manualClock";
import type { Logger } from "../../apps/server/src/util/logger";
import {
  DEFAULT_SETTINGS,
  LOGIN_FIELD_MAX,
  LoginRequestSchema,
  PASSWORD_MAX_LENGTH,
  RegisterRequestSchema,
} from "../../packages/shared/src";
import { getTestPrisma, resetDatabase } from "./helpers/db";

const prisma = getTestPrisma();

const PASSWORD = "correct horse battery";
const WRONG = "wrong horse battery";
const IP = "203.0.113.7";
const OTHER_IP = "198.51.100.9";
const HOUR = LIMITS.registrationsPerIp.windowMs;
const QUARTER = LIMITS.loginFailuresPerAccount.windowMs;
const INVALID: LoginResult = { ok: false, code: "invalid_credentials" };

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

interface Counts {
  hash: number;
  verify: number;
}

/** The real Argon2 behind a counter; `verifyFailure`, when set, makes verify reject with it. */
function spyArgon2(counts: Counts, control: { verifyFailure?: Error } = {}): Argon2Functions {
  return {
    hash: (plain, options) => {
      counts.hash += 1;
      expect(options).toEqual(ARGON2_OPTIONS);
      return hashPassword(plain);
    },
    verify: (storedHash, plain) => {
      counts.verify += 1;
      if (control.verifyFailure !== undefined) return Promise.reject(control.verifyFailure);
      return verifyPassword(storedHash, plain);
    },
  };
}

function codeOf(result: LoginResult): string {
  return result.ok ? "ok" : result.code;
}

/** A logger that keeps every line it is given, as JSON. */
function recordingLogger(lines: string[]): Logger {
  const keep = (msg: string, fields?: Record<string, unknown>) => {
    lines.push(JSON.stringify({ msg, fields }));
  };
  return { info: keep, warn: keep, error: keep };
}

async function setup(opts: { client?: PrismaClient; verifyFailure?: Error } = {}) {
  const clock = new ManualClock();
  const counts: Counts = { hash: 0, verify: 0 };
  const control: { verifyFailure?: Error } = {};
  const passwords = createPasswordHasher(spyArgon2(counts, control));
  const logs: string[] = [];
  const auth = new AuthService({
    prisma: opts.client ?? prisma,
    clock,
    passwords,
    logger: recordingLogger(logs),
  });
  // The dummy hash is computed (and verified once) at start-up, not on the first unknown login.
  await vi.waitFor(
    () => {
      expect(counts).toEqual({ hash: 1, verify: 1 });
    },
    { timeout: 10_000 },
  );
  counts.hash = 0;
  counts.verify = 0;
  if (opts.verifyFailure !== undefined) control.verifyFailure = opts.verifyFailure;
  return { auth, clock, counts, control, logs };
}

function register(
  auth: AuthService,
  username: string,
  email: string,
  ip = IP,
): Promise<RegisterResult> {
  return auth.register(RegisterRequestSchema.parse({ username, email, password: PASSWORD }), ip);
}

function login(
  auth: AuthService,
  identifier: string,
  password: string,
  ip = IP,
): Promise<LoginResult> {
  return auth.login(LoginRequestSchema.parse({ identifier, password }), ip);
}

/** A client whose `user` delegate runs `override` instead of the real method when it returns one. */
function overrideUserDelegate(
  real: PrismaClient,
  override: (method: string, args: unknown[]) => Promise<unknown> | undefined,
): PrismaClient {
  const delegate = new Proxy(real.user, {
    get(target, prop, receiver) {
      const value: unknown = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      return (...args: unknown[]): Promise<unknown> =>
        override(String(prop), args) ??
        (value as (...a: unknown[]) => Promise<unknown>).apply(target, args);
    },
  });
  return overrideClient(real, { user: delegate });
}

/** A client with some top-level properties replaced; every other method runs on the real client. */
function overrideClient(real: PrismaClient, replaced: Record<string, unknown>): PrismaClient {
  return new Proxy(real, {
    get(target, prop) {
      if (typeof prop === "string" && Object.hasOwn(replaced, prop)) return replaced[prop];
      const value: unknown = Reflect.get(target, prop, target);
      return typeof value === "function" ? (value as () => unknown).bind(target) : value;
    },
  });
}

async function rowCounts() {
  return {
    users: await prisma.user.count(),
    profiles: await prisma.playerProfile.count(),
    settings: await prisma.playerSettings.count(),
  };
}

describe("AuthService", () => {
  describe("register", () => {
    it("creates the user, profile and settings, storing only an Argon2id hash", async () => {
      const { auth, counts } = await setup();
      const result = await register(auth, "ChefBob", "  Bob@Example.COM ");

      expect(result).toEqual({
        ok: true,
        user: {
          id: expect.any(String),
          username: "ChefBob",
          displayName: "ChefBob",
          chefId: "tomato",
        },
      });
      expect(counts.hash).toBe(1);
      const user = await prisma.user.findUniqueOrThrow({
        where: { usernameLower: "chefbob" },
        include: { profile: true, settings: true },
      });
      expect(result.ok && result.user.id).toBe(user.id);
      expect(user.username).toBe("ChefBob");
      expect(user.email).toBe("bob@example.com");
      expect(user.passwordHash.startsWith("$argon2id$")).toBe(true);
      expect(await verifyPassword(user.passwordHash, PASSWORD)).toBe(true);
      expect(user.profile?.displayName).toBe("ChefBob");
      expect(user.profile?.chefId).toBe("tomato");
      expect(user.settings?.audio).toEqual(DEFAULT_SETTINGS.audio);
      expect(user.settings?.graphics).toEqual(DEFAULT_SETTINGS.graphics);
      expect(user.settings?.keyBindings).toEqual(DEFAULT_SETTINGS.keyBindings);
      expect(user.settings?.language).toBe(DEFAULT_SETTINGS.language);

      const raw = await prisma.$queryRawUnsafe<unknown[]>('SELECT * FROM "User"');
      expect(JSON.stringify(raw)).not.toContain(PASSWORD);
      expect(JSON.stringify(result)).not.toContain(PASSWORD);
    });

    it("refuses a username taken in another case and an email taken in another case", async () => {
      const { auth, counts } = await setup();
      expect((await register(auth, "ChefBob", "bob@example.com")).ok).toBe(true);
      expect((await register(auth, "Foo", "Foo@x.com")).ok).toBe(true);
      counts.hash = 0;

      expect(await register(auth, "chefbob", "other@example.com")).toEqual({
        ok: false,
        code: "username_taken",
        fields: { username: "username_taken" },
      });
      expect(await register(auth, "NewFoo", "foo@X.COM")).toEqual({
        ok: false,
        code: "email_taken",
        fields: { email: "email_taken" },
      });
      expect(await register(auth, "CHEFBOB", "FOO@x.com")).toEqual({
        ok: false,
        code: "username_taken",
        fields: { username: "username_taken", email: "email_taken" },
      });
      expect(counts.hash).toBe(0); // a refused registration hashes nothing
      expect(await rowCounts()).toEqual({ users: 2, profiles: 2, settings: 2 });
    });

    it("lets exactly one of two concurrent registrations of a username succeed", async () => {
      const { auth } = await setup();
      for (let round = 0; round < 2; round++) {
        await resetDatabase(prisma);
        const results = await Promise.all([
          auth.register(
            RegisterRequestSchema.parse({
              username: "Racer",
              email: "a@example.com",
              password: PASSWORD,
            }),
            `10.0.0.${round * 2}`,
          ),
          auth.register(
            RegisterRequestSchema.parse({
              username: "rAcEr",
              email: "b@example.com",
              password: PASSWORD,
            }),
            `10.0.0.${round * 2 + 1}`,
          ),
        ]);
        expect(results.filter((r) => r.ok)).toHaveLength(1);
        expect(results.filter((r) => !r.ok)).toEqual([
          { ok: false, code: "username_taken", fields: { username: "username_taken" } },
        ]);
        expect(await rowCounts()).toEqual({ users: 1, profiles: 1, settings: 1 });
      }
    });

    it("lets exactly one of two concurrent registrations of an email succeed", async () => {
      const { auth } = await setup();
      const results = await Promise.all([
        register(auth, "First", "same@example.com"),
        register(auth, "Second", "SAME@example.com", OTHER_IP),
      ]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(results.filter((r) => !r.ok)).toEqual([
        { ok: false, code: "email_taken", fields: { email: "email_taken" } },
      ]);
      expect(await rowCounts()).toEqual({ users: 1, profiles: 1, settings: 1 });
    });

    it("maps the unique-constraint error to the taken fields when the pre-check misses", async () => {
      const { auth: first } = await setup();
      expect((await register(first, "Alice", "alice@example.com")).ok).toBe(true);
      let preChecks = 0;
      const client = overrideUserDelegate(prisma, (method) => {
        // The first findMany is the pre-check: make it miss so the insert hits the constraint.
        if (method === "findMany" && preChecks++ === 0) return Promise.resolve([]);
        return undefined;
      });
      const { auth, counts } = await setup({ client });

      expect(await register(auth, "ALICE", "Alice@Example.com")).toEqual({
        ok: false,
        code: "username_taken",
        fields: { username: "username_taken", email: "email_taken" },
      });
      expect(counts.hash).toBe(1); // it got as far as the insert
      expect(preChecks).toBe(2); // the pre-check and the re-query after the constraint error
      expect(await rowCounts()).toEqual({ users: 1, profiles: 1, settings: 1 });
    });

    it("allows 5 registrations per IP per hour", async () => {
      const { auth, clock } = await setup();
      for (let i = 0; i < 5; i++) {
        expect((await register(auth, `Chef${i}`, `chef${i}@example.com`)).ok).toBe(true);
      }
      expect(await register(auth, "Chef5", "chef5@example.com")).toEqual({
        ok: false,
        code: "too_many_attempts",
        retryAfterMs: HOUR,
      });
      expect((await register(auth, "Chef6", "chef6@example.com", OTHER_IP)).ok).toBe(true);
      clock.advance(HOUR);
      expect((await register(auth, "Chef5", "chef5@example.com")).ok).toBe(true);
    });

    it("counts a refused (taken) registration against the IP", async () => {
      const { auth } = await setup();
      expect((await register(auth, "Chef0", "chef0@example.com")).ok).toBe(true);
      for (let i = 0; i < 4; i++) {
        expect((await register(auth, "Chef0", `x${i}@example.com`)).ok).toBe(false);
      }
      const refused = await register(auth, "Chef9", "chef9@example.com");
      expect(refused.ok === false && refused.code).toBe("too_many_attempts");
    });

    it("rejects a database failure without the query's arguments or the password", async () => {
      const failure = new Error(`insert failed: hash $argon2id$secret for bob@example.com`);
      const client = overrideClient(prisma, { $transaction: () => Promise.reject(failure) });
      const { auth } = await setup({ client });
      const error: unknown = await register(auth, "ChefBob", "bob@example.com").catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(AuthStoreError);
      const message = (error as Error).message;
      expect(message).not.toContain("argon2id");
      expect(message).not.toContain("bob@example.com");
      expect(message).not.toContain(PASSWORD);
      expect(await rowCounts()).toEqual({ users: 0, profiles: 0, settings: 0 });
    });
  });

  describe("login", () => {
    async function withAlice() {
      const env = await setup();
      const registered = await register(env.auth, "Alice_01", "alice@example.com");
      if (!registered.ok) throw new Error("setup: registration failed");
      env.counts.hash = 0;
      return { ...env, user: registered.user };
    }

    it("accepts the username in another case and the email in another case", async () => {
      const { auth, user } = await withAlice();
      expect(await login(auth, "ALICE_01", PASSWORD)).toEqual({ ok: true, user });
      expect(await login(auth, "  Alice@EXAMPLE.com ", PASSWORD)).toEqual({ ok: true, user });
    });

    it("answers an unknown name and a wrong password the same, with one Argon2 verify each", async () => {
      const { auth, counts } = await withAlice();
      const unknown = await login(auth, "nobody", WRONG);
      expect(counts).toEqual({ hash: 0, verify: 1 });
      const wrong = await login(auth, "Alice_01", WRONG);
      expect(counts).toEqual({ hash: 0, verify: 2 });
      const unknownEmail = await login(auth, "nobody@example.com", WRONG);
      expect(counts).toEqual({ hash: 0, verify: 3 });
      expect(unknown).toEqual(INVALID);
      expect(wrong).toEqual(INVALID);
      expect(unknownEmail).toEqual(INVALID);
    });

    it("locks an account after 5 failures, even for the right password, until 15 minutes pass", async () => {
      const { auth, clock, counts, user } = await withAlice();
      for (let i = 0; i < 5; i++) expect(await login(auth, "Alice_01", WRONG)).toEqual(INVALID);
      counts.verify = 0;
      expect(await login(auth, "alice_01", PASSWORD)).toEqual({
        ok: false,
        code: "too_many_attempts",
        retryAfterMs: QUARTER,
      });
      expect(counts.verify).toBe(0); // refused without hashing
      clock.advance(QUARTER - 1);
      expect(await login(auth, "Alice_01", PASSWORD)).toEqual({
        ok: false,
        code: "too_many_attempts",
        retryAfterMs: 1,
      });
      clock.advance(1);
      expect(await login(auth, "Alice_01", PASSWORD)).toEqual({ ok: true, user });
    });

    it("resets the account count on a success", async () => {
      const { auth, user } = await withAlice();
      for (let i = 0; i < 4; i++) expect(await login(auth, "Alice_01", WRONG)).toEqual(INVALID);
      expect(await login(auth, "Alice_01", PASSWORD)).toEqual({ ok: true, user });
      for (let i = 0; i < 5; i++) expect(await login(auth, "Alice_01", WRONG)).toEqual(INVALID);
      expect(codeOf(await login(auth, "Alice_01", WRONG))).toBe("too_many_attempts");
    });

    it("limits an IP to 20 failures over any accounts", async () => {
      const { auth, counts } = await setup();
      for (let account = 1; account <= 5; account++) {
        for (let i = 0; i < 4; i++) {
          expect(await login(auth, `ghost${account}`, WRONG)).toEqual(INVALID);
        }
      }
      counts.verify = 0;
      expect(await login(auth, "ghost6", WRONG)).toEqual({
        ok: false,
        code: "too_many_attempts",
        retryAfterMs: QUARTER,
      });
      expect(counts.verify).toBe(0);
      expect(await login(auth, "ghost6", WRONG, OTHER_IP)).toEqual(INVALID);
    });

    it("never verifies more passwords for one account than the limit, however many run at once", async () => {
      const { auth, counts } = await withAlice();
      const results = await Promise.all(
        Array.from({ length: 12 }, (_, i) => login(auth, "Alice_01", WRONG, `10.1.0.${i}`)),
      );
      expect(counts.verify).toBe(5);
      expect(results.filter((r) => codeOf(r) === "invalid_credentials")).toHaveLength(5);
      expect(results.filter((r) => codeOf(r) === "too_many_attempts")).toHaveLength(7);
    });

    it("never verifies more passwords from one IP than the limit, however many run at once", async () => {
      const { auth, counts } = await setup();
      const results = await Promise.all(
        Array.from({ length: 30 }, (_, i) => login(auth, `ghost${i}`, WRONG)),
      );
      expect(counts.verify).toBe(20);
      expect(results.filter((r) => codeOf(r) === "too_many_attempts")).toHaveLength(10);
    });

    it("shares one account counter across case and whitespace variants", async () => {
      const { auth } = await setup();
      for (const name of ["Ghost", "GHOST", "  ghost  ", "gHoSt", "ghost"]) {
        expect(await login(auth, name, WRONG)).toEqual(INVALID);
      }
      expect(codeOf(await login(auth, "GhOsT", WRONG))).toBe("too_many_attempts");
      for (const email of ["A@B.com", " a@b.COM", "a@b.com ", "A@b.Com", "a@B.com"]) {
        expect(await login(auth, email, WRONG, OTHER_IP)).toEqual(INVALID);
      }
      expect(codeOf(await login(auth, "A@B.COM", WRONG, OTHER_IP))).toBe("too_many_attempts");
    });

    it("answers a locked-out account exactly like a locked-out unknown name, without hashing", async () => {
      const { auth, counts } = await withAlice();
      for (let i = 0; i < 5; i++) {
        await login(auth, "Alice_01", WRONG, "10.2.0.1");
        await login(auth, "nobody", WRONG, "10.2.0.2");
      }
      counts.verify = 0;
      const known = await login(auth, "alice_01", PASSWORD, "10.2.0.3");
      const unknown = await login(auth, "NOBODY", PASSWORD, "10.2.0.4");
      expect(known).toEqual({ ok: false, code: "too_many_attempts", retryAfterMs: QUARTER });
      expect(unknown).toEqual(known);
      expect(counts).toEqual({ hash: 0, verify: 0 });
    });

    it("does not reveal which email belongs to a locked-out username", async () => {
      const { auth, counts } = await withAlice();
      for (let i = 0; i < 5; i++) await login(auth, "Alice_01", WRONG);
      counts.verify = 0;
      const byEmail = await login(auth, "alice@example.com", WRONG, OTHER_IP);
      const unknownEmail = await login(auth, "someone@example.com", WRONG, OTHER_IP);
      expect(byEmail).toEqual(INVALID);
      expect(unknownEmail).toEqual(INVALID);
      expect(counts.verify).toBe(2);
    });

    it("rejects with a hasher failure, which uses only the attempt it reserved", async () => {
      const failure = Object.assign(new Error("argon2 thread pool failed"), {
        code: "GenericFailure",
      });
      const env = await setup();
      const registered = await register(env.auth, "Alice_01", "alice@example.com");
      expect(registered.ok).toBe(true);
      env.control.verifyFailure = failure;

      await expect(login(env.auth, "Alice_01", PASSWORD)).rejects.toBe(failure);
      // The reservation stays spent on both keys (fail closed); nothing else is recorded.
      const [, perAccount, perIp] = env.auth.limiters;
      expect(perAccount?.count("alice_01")).toBe(1);
      expect(perIp?.count(IP)).toBe(1);
      env.control.verifyFailure = undefined;
      // No failure is recorded on top of the reservation: 4 more attempts are still checked.
      for (let i = 0; i < 4; i++) expect(await login(env.auth, "Alice_01", WRONG)).toEqual(INVALID);
      expect(codeOf(await login(env.auth, "Alice_01", WRONG))).toBe("too_many_attempts");
    });

    it("lets 25 successful logins in a row from one IP through", async () => {
      const { auth, user } = await withAlice();
      for (let i = 0; i < 25; i++) {
        expect(await login(auth, i % 2 === 0 ? "Alice_01" : "alice@example.com", PASSWORD)).toEqual(
          {
            ok: true,
            user,
          },
        );
      }
      expect(auth.limiters[2]?.count(IP)).toBe(0);
    });

    it("does not refund failures for a success between them", async () => {
      const { auth, user } = await withAlice();
      for (let i = 0; i < 10; i++)
        expect(await login(auth, `ghost${i % 3}`, WRONG)).toEqual(INVALID);
      expect(await login(auth, "Alice_01", PASSWORD)).toEqual({ ok: true, user });
      for (let i = 0; i < 10; i++)
        expect(await login(auth, `spook${i % 3}`, WRONG)).toEqual(INVALID);
      expect(await login(auth, "Alice_01", PASSWORD)).toEqual({
        ok: false,
        code: "too_many_attempts",
        retryAfterMs: QUARTER,
      });
    });

    it("leaves exactly the failures counted after parallel successes and failures from one IP", async () => {
      const { auth } = await setup();
      for (let i = 0; i < 5; i++) {
        expect((await register(auth, `Chef_${i}`, `chef${i}@example.com`, `10.3.0.${i}`)).ok).toBe(
          true,
        );
      }
      const attempts = [
        ...Array.from({ length: 10 }, (_, i) => login(auth, `Chef_${i % 5}`, PASSWORD)),
        ...Array.from({ length: 8 }, (_, i) => login(auth, `ghost${i}`, WRONG)),
      ];
      const results = await Promise.all(attempts);
      expect(results.filter((r) => r.ok)).toHaveLength(10);
      expect(results.filter((r) => codeOf(r) === "invalid_credentials")).toHaveLength(8);
      expect(auth.limiters[2]?.count(IP)).toBe(8);
    });

    it("refuses a user without a profile after one ordinary verify", async () => {
      const { auth, counts } = await setup();
      await prisma.user.create({
        data: {
          username: "NoProfile",
          usernameLower: "noprofile",
          email: "noprofile@example.com",
          passwordHash: await hashPassword(PASSWORD),
        },
      });
      expect(await login(auth, "NoProfile", PASSWORD)).toEqual(INVALID);
      expect(counts).toEqual({ hash: 0, verify: 1 });
    });

    it("answers too_many_attempts with a retry time when its limiters are full", async () => {
      const { auth, counts } = await setup();
      const [perRegistrationIp, perAccount] = auth.limiters;
      if (perRegistrationIp === undefined || perAccount === undefined) throw new Error("limiters");
      for (let i = 0; i < AUTH_LIMITER_MAX_KEYS; i++) {
        for (let n = 0; n < LIMITS.loginFailuresPerAccount.limit; n++)
          perAccount.record(`name${i}`);
        for (let n = 0; n < LIMITS.registrationsPerIp.limit; n++) {
          perRegistrationIp.record(`10.9.${i}`);
        }
      }
      expect(await login(auth, "newcomer", PASSWORD)).toEqual({
        ok: false,
        code: "too_many_attempts",
        retryAfterMs: QUARTER,
      });
      expect(await register(auth, "Newcomer", "newcomer@example.com")).toEqual({
        ok: false,
        code: "too_many_attempts",
        retryAfterMs: HOUR,
      });
      expect(counts).toEqual({ hash: 0, verify: 0 });
      expect(await prisma.user.count()).toBe(0);
    });

    it("rejects a database failure without the identifier or the password", async () => {
      const failure = new Error("query failed for alice@example.com / correct horse battery");
      const client = overrideUserDelegate(prisma, (method) =>
        method === "findUnique" ? Promise.reject(failure) : undefined,
      );
      const { auth, counts } = await setup({ client });
      const error: unknown = await login(auth, "alice@example.com", PASSWORD).catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(AuthStoreError);
      expect((error as Error).message).not.toContain("alice");
      expect((error as Error).message).not.toContain(PASSWORD);
      expect(counts.verify).toBe(0);
    });

    it("never logs, returns or stores the password", async () => {
      const { auth, logs, user } = await withAlice();
      const results: unknown[] = [];
      for (let i = 0; i < 6; i++) results.push(await login(auth, "Alice_01", WRONG));
      results.push(await login(auth, "ghost", PASSWORD));
      // The username is locked; the email is its own identifier with its own counter.
      results.push(await login(auth, "alice@example.com", PASSWORD, OTHER_IP));
      expect(results.at(-1)).toEqual({ ok: true, user });
      expect(JSON.stringify(results)).not.toContain(PASSWORD);
      expect(JSON.stringify(results)).not.toContain(WRONG);
      expect(logs.join("\n")).not.toContain(PASSWORD);
      expect(logs.join("\n")).not.toContain(WRONG);
      expect(JSON.stringify(user)).not.toContain("argon2");
    });
  });

  it("rejects unvalidated input before any limit, hash or query", async () => {
    const calls: string[] = [];
    const client = overrideClient(
      overrideUserDelegate(prisma, (method) => {
        calls.push(method);
        return undefined;
      }),
      {
        $transaction: () => {
          calls.push("$transaction");
          return Promise.reject(new Error("unexpected"));
        },
      },
    );
    const { auth, counts } = await setup({ client });
    const longPassword = "p".repeat(PASSWORD_MAX_LENGTH + 1);
    await expect(
      auth.register(
        { username: "Oversized", email: "big@example.com", password: longPassword },
        IP,
      ),
    ).rejects.toThrow(TypeError);
    await expect(
      auth.login({ identifier: "a".repeat(LOGIN_FIELD_MAX + 1), password: PASSWORD }, IP),
    ).rejects.toThrow(TypeError);
    await expect(
      auth.login({ identifier: "Alice_01", password: "p".repeat(LOGIN_FIELD_MAX + 1) }, IP),
    ).rejects.toThrow(TypeError);
    expect(counts).toEqual({ hash: 0, verify: 0 });
    expect(calls).toEqual([]);
    for (const limiter of auth.limiters) expect(limiter.size()).toBe(0);
  });

  it("exposes its three limiters", async () => {
    const { auth } = await setup();
    expect(auth.limiters).toHaveLength(3);
  });
});
