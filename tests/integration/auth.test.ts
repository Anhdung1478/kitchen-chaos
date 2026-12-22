import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, type AppOptions } from "../../apps/server/src/app";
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
import { createRequireAuth } from "../../apps/server/src/auth/middleware";
import { hashToken } from "../../apps/server/src/auth/sessionService";
import { LIMITS } from "../../apps/server/src/config/limits";
import { createErrorHandler } from "../../apps/server/src/http/errors";
import type { PrismaClient } from "../../apps/server/src/db/prisma";
import { ManualClock } from "../../apps/server/src/time/manualClock";
import { createConsoleLogger, type Logger } from "../../apps/server/src/util/logger";
import {
  ApiErrorSchema,
  DEFAULT_SETTINGS,
  LOGIN_FIELD_MAX,
  LoginRequestSchema,
  PASSWORD_MAX_LENGTH,
  RegisterRequestSchema,
  SESSION_COOKIE_NAME,
  UserResponseSchema,
  type UserDto,
} from "../../packages/shared/src";
import { getTestPrisma, resetDatabase } from "./helpers/db";
import { startTestServer, type TestServer } from "./helpers/testServer";
import { seedUser } from "./helpers/users";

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

/** What a successful login returns: the user, and the hash it verified for the session service. */
function loggedIn(user: UserDto) {
  return { ok: true, user, passwordHash: expect.stringMatching(/^\$argon2id\$/) as string };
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
        passwordHash: expect.stringMatching(/^\$argon2id\$/) as string,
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

    it("does not count a refused (taken) registration as one of the 5", async () => {
      const { auth } = await setup();
      expect((await register(auth, "Chef0", "chef0@example.com")).ok).toBe(true);
      for (let i = 0; i < 10; i++) {
        const taken = await register(auth, "Chef0", `x${i}@example.com`);
        expect(taken.ok === false && taken.code).toBe("username_taken");
      }
      for (let i = 1; i < 5; i++) {
        expect((await register(auth, `Chef${i}`, `chef${i}@example.com`)).ok).toBe(true);
      }
      const sixth = await register(auth, "Chef5", "chef5@example.com");
      expect(sixth.ok === false && sixth.code).toBe("too_many_attempts");
    });

    it("allows 30 attempts per IP per hour, a refused one included", async () => {
      expect(LIMITS.registrationAttemptsPerIp).toEqual({ limit: 30, windowMs: HOUR });
      const { auth, clock, counts } = await setup();
      expect((await register(auth, "Chef0", "chef0@example.com", OTHER_IP)).ok).toBe(true);
      for (let i = 0; i < 30; i++) {
        const taken = await register(auth, "Chef0", `x${i}@example.com`);
        expect(taken.ok === false && taken.code).toBe("username_taken");
      }
      counts.hash = 0;
      expect(await register(auth, "Chef1", "chef1@example.com")).toEqual({
        ok: false,
        code: "too_many_attempts",
        retryAfterMs: HOUR,
      });
      expect(counts.hash).toBe(0);
      clock.advance(HOUR);
      expect((await register(auth, "Chef1", "chef1@example.com")).ok).toBe(true);
    });

    it("keeps both limits for registrations sent at the same moment", async () => {
      const { auth, counts } = await setup();
      const results = await Promise.all(
        Array.from({ length: 40 }, (_, i) => register(auth, `Chef${i}`, `chef${i}@example.com`)),
      );
      expect(results.filter((r) => r.ok)).toHaveLength(5);
      expect(results.filter((r) => !r.ok && r.code === "too_many_attempts")).toHaveLength(35);
      expect(counts.hash).toBe(5);
      expect(await rowCounts()).toEqual({ users: 5, profiles: 5, settings: 5 });
      expect(auth.limiters[3]?.count(IP)).toBe(30);
    });

    it("gives the place back when a registration loses the race for a name or the database fails", async () => {
      const { auth } = await setup();
      const raced = await Promise.all([
        register(auth, "Racer", "a@example.com"),
        register(auth, "RACER", "b@example.com"),
        register(auth, "racer", "c@example.com"),
      ]);
      expect(raced.filter((r) => r.ok)).toHaveLength(1);
      expect(auth.limiters[0]?.count(IP)).toBe(1);

      const client = overrideClient(prisma, {
        $transaction: () => Promise.reject(new Error("down")),
      });
      const { auth: failing } = await setup({ client });
      await expect(register(failing, "Chef1", "chef1@example.com")).rejects.toThrow(AuthStoreError);
      expect(failing.limiters[0]?.count(IP)).toBe(0);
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
      expect(await login(auth, "ALICE_01", PASSWORD)).toEqual(loggedIn(user));
      expect(await login(auth, "  Alice@EXAMPLE.com ", PASSWORD)).toEqual(loggedIn(user));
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
      expect(await login(auth, "Alice_01", PASSWORD)).toEqual(loggedIn(user));
    });

    it("resets the account count on a success", async () => {
      const { auth, user } = await withAlice();
      for (let i = 0; i < 4; i++) expect(await login(auth, "Alice_01", WRONG)).toEqual(INVALID);
      expect(await login(auth, "Alice_01", PASSWORD)).toEqual(loggedIn(user));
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
        const identifier = i % 2 === 0 ? "Alice_01" : "alice@example.com";
        expect(await login(auth, identifier, PASSWORD)).toEqual(loggedIn(user));
      }
      expect(auth.limiters[2]?.count(IP)).toBe(0);
    });

    it("does not refund failures for a success between them", async () => {
      const { auth, user } = await withAlice();
      for (let i = 0; i < 10; i++)
        expect(await login(auth, `ghost${i % 3}`, WRONG)).toEqual(INVALID);
      expect(await login(auth, "Alice_01", PASSWORD)).toEqual(loggedIn(user));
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
      expect(results.at(-1)).toEqual(loggedIn(user));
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

  it("exposes its four limiters", async () => {
    const { auth } = await setup();
    expect(auth.limiters).toHaveLength(4);
  });
});

describe("auth routes", () => {
  type Overrides = Parameters<typeof startTestServer>[0];
  type Res = request.Response;

  const started: TestServer[] = [];
  const listening: Server[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const s of started.splice(0)) await s.close();
    for (const s of listening.splice(0)) {
      s.closeAllConnections();
      await new Promise<void>((resolve) => s.close(() => resolve()));
    }
  });

  async function start(overrides: Overrides = {}): Promise<TestServer> {
    const server = await startTestServer(overrides);
    started.push(server);
    return server;
  }

  /** Serves `app` on a free port; the URL is also the origin a same-page browser sends. */
  async function serve(app: ReturnType<typeof createApp>): Promise<string> {
    const http = createServer(app);
    listening.push(http);
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  }

  /** A logger that keeps every finished line, as the real console logger writes it (with stacks). */
  function capturingLogger(lines: string[]): Logger {
    return createConsoleLogger({ includeStack: true, sink: (_level, line) => lines.push(line) });
  }

  interface PostOptions {
    cookie?: string;
    origin?: string | null;
    headers?: Record<string, string>;
  }

  function post(server: TestServer, path: string, body?: unknown, opts: PostOptions = {}) {
    let req = request(server.url).post(path);
    const origin = opts.origin === undefined ? server.origin : opts.origin;
    if (origin !== null) req = req.set("Origin", origin);
    if (opts.cookie !== undefined) req = req.set("Cookie", opts.cookie);
    for (const [name, value] of Object.entries(opts.headers ?? {})) req = req.set(name, value);
    return body === undefined ? req : req.send(body as object);
  }

  function me(server: TestServer, cookie?: string) {
    const req = request(server.url).get("/api/auth/me");
    return cookie === undefined ? req : req.set("Cookie", cookie);
  }

  function register(server: TestServer, username: string, email: string, opts: PostOptions = {}) {
    return post(server, "/api/auth/register", { username, email, password: PASSWORD }, opts);
  }

  function login(server: TestServer, identifier: string, password: string, opts: PostOptions = {}) {
    return post(server, "/api/auth/login", { identifier, password }, opts);
  }

  function setCookies(res: Res): string[] {
    const header: unknown = res.headers["set-cookie"];
    return Array.isArray(header) ? header.map(String) : [];
  }

  /** The response headers, names and values, without the ones that vary by time or connection. */
  function headerSet(res: Res): Record<string, unknown> {
    const headers = { ...(res.headers as Record<string, unknown>) };
    delete headers.date;
    return headers;
  }

  /** The one `Set-Cookie` header of the response, split into its parts. */
  function onlyCookie(res: Res): string[] {
    const cookies = setCookies(res);
    expect(cookies).toHaveLength(1);
    return (cookies[0] ?? "").split(";").map((part) => part.trim());
  }

  /** `kc_session=<token>` from the response, ready for a `Cookie` header. */
  function sessionCookie(res: Res): string {
    const [pair] = onlyCookie(res);
    expect(pair).toMatch(new RegExp(`^${SESSION_COOKIE_NAME}=[A-Za-z0-9_-]{43}$`));
    return pair ?? "";
  }

  function expectUser(res: Res, status: number): UserDto {
    expect(res.status).toBe(status);
    const body: unknown = res.body;
    expect(Object.keys((body as { user: object }).user).sort()).toEqual([
      "chefId",
      "displayName",
      "id",
      "username",
    ]);
    expect(Object.keys(body as object)).toEqual(["user"]);
    return UserResponseSchema.parse(body).user;
  }

  function expectError(res: Res, status: number, code: string) {
    expect(res.status).toBe(status);
    const body = ApiErrorSchema.parse(res.body);
    expect(body.error.code).toBe(code);
    return body.error;
  }

  async function sessionIdOf(token: string): Promise<string> {
    const row = await prisma.session.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } });
    return row.id;
  }

  const MINUTE = 60_000;

  describe("register and me", () => {
    it("registers with 201 and a session cookie that /me accepts", async () => {
      const server = await start();
      const res = await register(server, "ChefAnna", "anna@example.com");
      const user = expectUser(res, 201);
      expect(user).toEqual({
        id: expect.any(String),
        username: "ChefAnna",
        displayName: "ChefAnna",
        chefId: "tomato",
      });
      const parts = onlyCookie(res);
      expect(parts).toContain("HttpOnly");
      expect(parts).toContain("SameSite=Lax");
      expect(parts).toContain("Path=/");
      expect(parts).toContain("Max-Age=1209600");
      expect(parts).not.toContain("Secure");

      const again = await me(server, sessionCookie(res));
      expect(expectUser(again, 200)).toEqual(user);
      expect(setCookies(again)).toEqual([]);
    });

    it("marks the cookie Secure when cookieSecure is on", async () => {
      const server = await start({ config: { cookieSecure: true } });
      const res = await register(server, "ChefAnna", "anna@example.com");
      expectUser(res, 201);
      expect(onlyCookie(res)).toContain("Secure");
    });

    it("stores only the hash of the cookie value", async () => {
      const server = await start();
      const res = await register(server, "ChefAnna", "anna@example.com");
      const token = sessionCookie(res).slice(SESSION_COOKIE_NAME.length + 1);
      const rows = await prisma.session.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0]?.tokenHash).not.toBe(token);
      expect(rows[0]?.tokenHash).toBe(hashToken(token));
      const dump = JSON.stringify(
        await prisma.$queryRawUnsafe<unknown[]>('SELECT * FROM "Session"'),
      );
      expect(dump).not.toContain(token);
    });

    it("refuses a taken username or email in any letter case with 409 and the field", async () => {
      const server = await start();
      await seedUser(server, { username: "ChefAnna", email: "anna@example.com" });

      const name = expectError(
        await register(server, "chefANNA", "other@example.com"),
        409,
        "username_taken",
      );
      expect(name.fields).toEqual({ username: "username_taken" });
      const email = expectError(
        await register(server, "Someone", "ANNA@Example.com"),
        409,
        "email_taken",
      );
      expect(email.fields).toEqual({ email: "email_taken" });
      expect(await prisma.user.count()).toBe(1);
    });

    it("answers an invalid body or an unknown key with 400 validation and fields", async () => {
      const server = await start();
      const short = expectError(await register(server, "ab", "ab@example.com"), 400, "validation");
      expect(short.fields).toEqual({ username: "too_short" });
      const extra = expectError(
        await post(server, "/api/auth/register", {
          username: "ChefAnna",
          email: "anna@example.com",
          password: PASSWORD,
          admin: true,
        }),
        400,
        "validation",
      );
      expect(extra.fields).toBeDefined();
      expectError(await post(server, "/api/auth/login", { identifier: "x" }), 400, "validation");
      expectError(await post(server, "/api/auth/login"), 400, "validation");
      expect(await prisma.user.count()).toBe(0);
    });

    it("answers /me with 401 without a cookie and with a garbage cookie, clearing the latter", async () => {
      const server = await start();
      const none = await me(server);
      expectError(none, 401, "unauthorized");
      expect(setCookies(none)).toEqual([]);
      const garbage = await me(server, `${SESSION_COOKIE_NAME}=garbage`);
      expectError(garbage, 401, "unauthorized");
      expect(onlyCookie(garbage)).toContain("Max-Age=0");
    });
  });

  describe("login", () => {
    it("logs in by username or email with 200 and a new session cookie", async () => {
      const server = await start();
      const { user } = await seedUser(server, { username: "ChefAnna", email: "anna@example.com" });
      const byName = await login(server, "chefanna", PASSWORD);
      expect(expectUser(byName, 200)).toEqual(user);
      const byEmail = await login(server, " ANNA@example.com ", PASSWORD);
      expect(expectUser(byEmail, 200)).toEqual(user);
      expect(sessionCookie(byName)).not.toBe(sessionCookie(byEmail));
      expect(expectUser(await me(server, sessionCookie(byEmail)), 200)).toEqual(user);
    });

    it("answers an unknown user, a wrong password and a user without a profile identically", async () => {
      const server = await start();
      await seedUser(server, { username: "ChefAnna" });
      await prisma.user.create({
        data: {
          username: "NoProfile",
          usernameLower: "noprofile",
          email: "noprofile@example.com",
          passwordHash: await server.services.passwords.hash(PASSWORD),
        },
      });
      const unknown = await login(server, "nobody", PASSWORD);
      const wrong = await login(server, "ChefAnna", WRONG);
      const noProfile = await login(server, "NoProfile", PASSWORD);
      const error = expectError(unknown, 401, "invalid_credentials");
      expect(error.message).toBe("Wrong username, email or password.");
      expectError(wrong, 401, "invalid_credentials");
      expectError(noProfile, 401, "invalid_credentials");
      expect(wrong.text).toBe(unknown.text);
      expect(noProfile.text).toBe(unknown.text);
      expect(headerSet(wrong)).toEqual(headerSet(unknown));
      expect(headerSet(noProfile)).toEqual(headerSet(unknown));
      expect(setCookies(unknown)).toEqual([]);
    });

    it("answers the 6th failed login for one account with 429 and Retry-After", async () => {
      const server = await start();
      await seedUser(server, { username: "ChefAnna" });
      for (let i = 0; i < 5; i++) {
        expectError(await login(server, "ChefAnna", WRONG), 401, "invalid_credentials");
      }
      const limited = await login(server, "ChefAnna", PASSWORD);
      expectError(limited, 429, "too_many_attempts");
      expect(limited.headers["retry-after"]).toBe(String(QUARTER / 1000));
      expect(setCookies(limited)).toEqual([]);

      server.clock.advance(QUARTER - 1500);
      const later = await login(server, "ChefAnna", PASSWORD);
      expectError(later, 429, "too_many_attempts");
      expect(later.headers["retry-after"]).toBe("2"); // 1.5 s rounds up
      server.clock.advance(1500);
      expectUser(await login(server, "ChefAnna", PASSWORD), 200);
    });

    it("spends no rate-limit slot and runs no hash on a 400: a correct login still succeeds at both boundaries", async () => {
      const server = await start();
      await seedUser(server, { username: "ChefAnna" });
      const [, perAccount, perIp] = server.services.auth.limiters;
      const accountLimit = LIMITS.loginFailuresPerAccount.limit;
      const ipLimit = LIMITS.loginFailuresPerIp.limit;
      // 4 of the 5 failures the account may take, and 19 of the 20 the address may make.
      for (let i = 0; i < accountLimit - 1; i++) {
        expectError(await login(server, "ChefAnna", WRONG), 401, "invalid_credentials");
      }
      for (let i = 0; i < ipLimit - accountLimit; i++) {
        expectError(await login(server, `ghost${i}`, WRONG), 401, "invalid_credentials");
      }
      expect(perAccount?.count("chefanna")).toBe(accountLimit - 1);
      expect(perIp?.count("127.0.0.1")).toBe(ipLimit - 1);

      const hasher = server.services.passwords;
      const spies = [
        vi.spyOn(hasher, "hash"),
        vi.spyOn(hasher, "verify"),
        vi.spyOn(hasher, "dummyVerify"),
      ];
      const longIdentifier = "a".repeat(LOGIN_FIELD_MAX + 1);
      expect(longIdentifier).toHaveLength(255);
      expectError(await login(server, longIdentifier, PASSWORD), 400, "validation");
      expectError(await login(server, "ChefAnna", "p".repeat(255)), 400, "validation");
      expectError(
        await post(server, "/api/auth/login", { identifier: "ChefAnna", password: WRONG, x: 1 }),
        400,
        "validation",
      );
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
      expect(perAccount?.count("chefanna")).toBe(accountLimit - 1);
      expect(perIp?.count("127.0.0.1")).toBe(ipLimit - 1);
      vi.restoreAllMocks();

      // The 5th attempt on the account and the 20th from the address.
      expectUser(await login(server, "ChefAnna", PASSWORD), 200);
      // The success gave its address slot back: one more failure is the 20th; then refused.
      expectError(await login(server, "ghost-last", WRONG), 401, "invalid_credentials");
      expectError(await login(server, "ChefAnna", PASSWORD), 429, "too_many_attempts");
    });

    it("answers a same-origin form-encoded login with 400 and calls no service", async () => {
      const server = await start();
      await seedUser(server, { username: "ChefAnna" });
      const loginSpy = vi.spyOn(server.services.auth, "login");
      const createSpy = vi.spyOn(server.services.sessions, "create");
      const res = await request(server.url)
        .post("/api/auth/login")
        .set("Origin", server.origin)
        .type("form")
        .send(`identifier=ChefAnna&password=${encodeURIComponent(PASSWORD)}`);
      expectError(res, 400, "validation");
      expect(res.headers["cache-control"]).toBe("no-store");
      expect(setCookies(res)).toEqual([]);
      expect(loginSpy).not.toHaveBeenCalled();
      expect(createSpy).not.toHaveBeenCalled();
    });

    it("shares the login limit between IPv6 addresses of one /64", async () => {
      const server = await start({ config: { trustProxyHops: 1 } });
      const from = (ip: string) => ({ headers: { "X-Forwarded-For": ip } });
      const pair = ["2001:db8:5:6::1", "2001:db8:5:6:aaaa::2"];
      for (let i = 0; i < LIMITS.loginFailuresPerIp.limit; i++) {
        const ip = pair[i % 2] ?? "";
        expectError(await login(server, `ghost${i}`, WRONG, from(ip)), 401, "invalid_credentials");
      }
      expectError(
        await login(server, "ghost-x", WRONG, from("2001:db8:5:6::ffff")),
        429,
        "too_many_attempts",
      );
      expectError(
        await login(server, "ghost-y", WRONG, from("2001:db8:5:7::1")),
        401,
        "invalid_credentials",
      );
    });

    it("revokes the session of the cookie presented at login", async () => {
      const server = await start();
      const { user, cookie } = await seedUser(server, { username: "ChefAnna" });
      const res = await login(server, "ChefAnna", PASSWORD, { cookie });
      expectUser(res, 200);
      const fresh = sessionCookie(res);
      expect(fresh).not.toBe(cookie);
      expectError(await me(server, cookie), 401, "unauthorized");
      expect(expectUser(await me(server, fresh), 200)).toEqual(user);
      expect(await prisma.session.count()).toBe(1);
    });

    it("keeps the presented session when the login fails", async () => {
      const server = await start();
      const { cookie } = await seedUser(server, { username: "ChefAnna" });
      expectError(await login(server, "ChefAnna", WRONG, { cookie }), 401, "invalid_credentials");
      expectUser(await me(server, cookie), 200);
    });
  });

  describe("control characters in a request", () => {
    const EMAIL = "new@example.com";
    const KEY = "a".repeat(43);

    it.each(["\u0000", "\u0007", "\u007f", "\u0085"])(
      "answers %j in any text field with 400",
      async (c) => {
        const lines: string[] = [];
        const server = await start({ logger: capturingLogger(lines) });
        const { cookie } = await seedUser(server, { username: "ChefAnna" });
        const auth = "/api/auth";
        const requests: [string, object][] = [
          [`${auth}/register`, { username: `New${c}Chef`, email: EMAIL, password: PASSWORD }],
          [
            `${auth}/register`,
            { username: "NewChef", email: `new${c}@example.com`, password: PASSWORD },
          ],
          [`${auth}/register`, { username: "NewChef", email: EMAIL, password: `${PASSWORD}${c}` }],
          [`${auth}/login`, { identifier: `Chef${c}Anna`, password: PASSWORD }],
          [`${auth}/login`, { identifier: `${c}@example.com`, password: PASSWORD }],
          [`${auth}/password-reset/request`, { email: `new${c}@example.com`, language: "en" }],
          [`${auth}/password-reset/request`, { email: EMAIL, language: `en${c}` }],
          [`${auth}/password-reset/verify`, { email: `new${c}@example.com`, code: "123456" }],
          [`${auth}/password-reset/verify`, { email: EMAIL, code: `12345${c}` }],
          [`${auth}/password-reset/confirm`, { resetToken: `${KEY}${c}`, newPassword: PASSWORD }],
          [`${auth}/password-reset/confirm`, { resetToken: KEY, newPassword: `${PASSWORD}${c}` }],
        ];
        for (const [path, body] of requests) {
          expectError(await post(server, path, body), 400, "validation");
        }
        const signedIn = (req: request.Test) =>
          req.set("Origin", server.origin).set("Cookie", cookie);
        const patches = [{ displayName: `An${c}na` }, { chefId: `basil${c}` }];
        for (const body of patches) {
          const res = await signedIn(request(server.url).patch("/api/profile")).send(body);
          expectError(res, 400, "validation");
        }
        for (const change of [
          { keyBindings: { moveUp: [`KeyW${c}`] } },
          { language: `en${c}` },
          { graphics: { quality: `low${c}` } },
        ]) {
          const body = { ...DEFAULT_SETTINGS, ...change };
          const res = await signedIn(request(server.url).put("/api/settings")).send(body);
          expectError(res, 400, "validation");
        }
        const history = `/api/matches?cursor=abc${encodeURIComponent(c)}`;
        expectError(await signedIn(request(server.url).get(history)), 400, "validation");
        expect(await prisma.user.count()).toBe(1);
        expect(lines.filter((line) => line.includes("unhandled"))).toEqual([]);
      },
    );

    it("lets an account in whose password holds one, and answers 401 for a wrong one", async () => {
      const server = await start();
      const password = "correct\thorse\u0000battery";
      await seedUser(server, { username: "ChefAnna", password });
      expectUser(await login(server, " ChefAnna\n", password), 200);
      expectError(await login(server, "ChefAnna", `${password}\u0000`), 401, "invalid_credentials");
    });
  });

  describe("registration limit and client addresses", () => {
    it("answers the 6th registration from one address within an hour with 429", async () => {
      const server = await start();
      for (let i = 0; i < 5; i++) {
        expectUser(await register(server, `Chef_${i}`, `chef${i}@example.com`), 201);
      }
      const limited = await register(server, "Chef_5", "chef5@example.com");
      expectError(limited, 429, "too_many_attempts");
      expect(limited.headers["retry-after"]).toBe(String(HOUR / 1000));
      expect(setCookies(limited)).toEqual([]);
      server.clock.advance(HOUR);
      expectUser(await register(server, "Chef_5", "chef5@example.com"), 201);
    });

    it("shares the limit between IPv6 addresses of one /64 and keeps other networks apart", async () => {
      const server = await start({ config: { trustProxyHops: 1 } });
      const from = (ip: string) => ({ headers: { "X-Forwarded-For": ip } });
      const sameNetwork = ["2001:db8:1:2::1", "2001:db8:1:2:ffff::9", "2001:DB8:1:2:0:0:0:3"];
      for (let i = 0; i < 5; i++) {
        const ip = sameNetwork[i % sameNetwork.length] ?? "";
        expectUser(await register(server, `Chef_${i}`, `chef${i}@example.com`, from(ip)), 201);
      }
      expectError(
        await register(server, "Chef_5", "chef5@example.com", from("2001:db8:1:2::abcd")),
        429,
        "too_many_attempts",
      );
      expectUser(
        await register(server, "Chef_6", "chef6@example.com", from("2001:db8:1:3::1")),
        201,
      );
    });

    it("keys an IPv4-mapped IPv6 address as its IPv4 address", async () => {
      const server = await start({ config: { trustProxyHops: 1 } });
      for (let i = 0; i < 5; i++) {
        const opts = { headers: { "X-Forwarded-For": "203.0.113.9" } };
        expectUser(await register(server, `Chef_${i}`, `chef${i}@example.com`, opts), 201);
      }
      const mapped = { headers: { "X-Forwarded-For": "::ffff:203.0.113.9" } };
      expectError(
        await register(server, "Chef_5", "chef5@example.com", mapped),
        429,
        "too_many_attempts",
      );
    });

    it("answers 500 without calling the service when the request has no client address", async () => {
      const server = await start();
      // `app.request` is this app's own prototype of every request, so only this server sees it.
      Object.defineProperty(server.app.request, "ip", { configurable: true, get: () => undefined });
      const loginSpy = vi.spyOn(server.services.auth, "login");
      const registerSpy = vi.spyOn(server.services.auth, "register");
      expectError(await login(server, "ChefAnna", PASSWORD), 500, "internal_error");
      expectError(await register(server, "ChefAnna", "anna@example.com"), 500, "internal_error");
      expect(loginSpy).not.toHaveBeenCalled();
      expect(registerSpy).not.toHaveBeenCalled();
    });
  });

  describe("logout and session lifetime", () => {
    it("logs out with 204 and a cleared cookie; the old cookie then gets 401", async () => {
      const server = await start();
      const { cookie } = await seedUser(server);
      const res = await post(server, "/api/auth/logout", undefined, { cookie });
      expect(res.status).toBe(204);
      expect(res.text).toBe("");
      const parts = onlyCookie(res);
      expect(parts[0]).toBe(`${SESSION_COOKIE_NAME}=`);
      expect(parts).toContain("Max-Age=0");
      expect(parts).toContain("HttpOnly");
      expect(parts).toContain("Path=/");
      expectError(await me(server, cookie), 401, "unauthorized");
      expect(await prisma.session.count()).toBe(0);
    });

    it("logs out with 204 and a cleared cookie without a cookie or with an unknown one", async () => {
      const server = await start();
      const none = await post(server, "/api/auth/logout");
      expect(none.status).toBe(204);
      expect(onlyCookie(none)).toContain("Max-Age=0");
      const unknown = await post(server, "/api/auth/logout", undefined, {
        cookie: `${SESSION_COOKIE_NAME}=${"x".repeat(43)}`,
      });
      expect(unknown.status).toBe(204);
      expect(onlyCookie(unknown)).toContain("Max-Age=0");
    });

    it("disconnects the logged-out session's sockets by session id", async () => {
      const server = await start();
      const disconnectSession = vi.fn<NonNullable<AppOptions["disconnectSession"]>>();
      const url = await serve(createApp(server.deps, server.services, { disconnectSession }));
      const { token, cookie } = await seedUser(server);
      const other = await seedUser(server);
      const sessionId = await sessionIdOf(token);

      const res = await request(url)
        .post("/api/auth/logout")
        .set("Origin", url)
        .set("Cookie", cookie);
      expect(res.status).toBe(204);
      expect(disconnectSession).toHaveBeenCalledTimes(1);
      expect(disconnectSession).toHaveBeenCalledWith(sessionId);
      expect(await sessionIdOf(other.token)).not.toBe(sessionId);

      disconnectSession.mockClear();
      const again = await request(url)
        .post("/api/auth/logout")
        .set("Origin", url)
        .set("Cookie", cookie);
      expect(again.status).toBe(204);
      await request(url).post("/api/auth/logout").set("Origin", url);
      expect(disconnectSession).not.toHaveBeenCalled();
    });

    it("refuses an expired session with 401 after 14 days", async () => {
      const server = await start();
      const { cookie } = await seedUser(server);
      server.clock.advance(LIMITS.sessionTtlMs);
      const res = await me(server, cookie);
      expectError(res, 401, "unauthorized");
      expect(onlyCookie(res)).toContain("Max-Age=0");
    });

    it("re-sends the cookie when the session slides, and only then", async () => {
      const server = await start();
      const { cookie, user } = await seedUser(server);
      server.clock.advance(30 * MINUTE);
      const early = await me(server, cookie);
      expect(expectUser(early, 200)).toEqual(user);
      expect(setCookies(early)).toEqual([]);

      server.clock.advance(90 * MINUTE); // 2 h after the session was created
      const late = await me(server, cookie);
      expect(expectUser(late, 200)).toEqual(user);
      const parts = onlyCookie(late);
      expect(parts[0]).toBe(cookie);
      expect(parts).toContain("Max-Age=1209600");
      expect(parts).toContain("HttpOnly");
      expect(parts).toContain("SameSite=Lax");
    });
  });

  describe("same-origin check", () => {
    it("refuses a foreign or missing Origin with 403 and creates no user", async () => {
      const server = await start();
      const evil = await register(server, "ChefAnna", "anna@example.com", {
        origin: "https://evil.example",
      });
      expectError(evil, 403, "forbidden_origin");
      const missing = await register(server, "ChefAnna", "anna@example.com", { origin: null });
      expectError(missing, 403, "forbidden_origin");
      expect(await prisma.user.count()).toBe(0);
    });

    it("refuses a cross-origin POST before the body is parsed or the service is called", async () => {
      const server = await start();
      const { cookie } = await seedUser(server, { username: "ChefAnna" });
      const loginSpy = vi.spyOn(server.services.auth, "login");
      const registerSpy = vi.spyOn(server.services.auth, "register");
      const revokeSpy = vi.spyOn(server.services.sessions, "revoke");
      const malformed = await request(server.url)
        .post("/api/auth/login")
        .set("Origin", "https://evil.example")
        .set("Content-Type", "application/json")
        .send("{not json");
      expectError(malformed, 403, "forbidden_origin");
      expectError(
        await login(server, "ChefAnna", PASSWORD, { origin: "https://evil.example" }),
        403,
        "forbidden_origin",
      );
      expectError(
        await register(server, "Other", "other@example.com", { origin: "https://evil.example" }),
        403,
        "forbidden_origin",
      );
      expectError(
        await post(server, "/api/auth/logout", undefined, {
          cookie,
          origin: "https://evil.example",
        }),
        403,
        "forbidden_origin",
      );
      expect(loginSpy).not.toHaveBeenCalled();
      expect(registerSpy).not.toHaveBeenCalled();
      expect(revokeSpy).not.toHaveBeenCalled();
      expectUser(await me(server, cookie), 200);
    });

    it("accepts the forwarded host only when proxies are trusted", async () => {
      const headers = { "X-Forwarded-Host": "game.example" };
      const trusted = await start({ config: { trustProxyHops: 1 } });
      expectUser(
        await register(trusted, "ChefAnna", "anna@example.com", {
          origin: "https://game.example",
          headers,
        }),
        201,
      );
      const untrusted = await start({ config: { trustProxyHops: 0 } });
      expectError(
        await register(untrusted, "ChefBen", "ben@example.com", {
          origin: "https://game.example",
          headers,
        }),
        403,
        "forbidden_origin",
      );
    });

    it("accepts an extra origin from the configuration", async () => {
      const server = await start({ config: { extraOrigins: ["http://localhost:5173"] } });
      expectUser(
        await register(server, "ChefAnna", "anna@example.com", {
          origin: "http://localhost:5173",
        }),
        201,
      );
    });

    it("answers a 17 kB login body with 413 payload_too_large", async () => {
      const server = await start();
      const res = await login(server, "ChefAnna", "a".repeat(17 * 1024));
      expectError(res, 413, "payload_too_large");
    });
  });

  describe("server failures", () => {
    const GENERIC_500 = { error: { code: "internal_error", message: "Internal error" } };

    it("answers a database failure at login and registration with a generic 500, never 401", async () => {
      const lines: string[] = [];
      const failure = new Error("query failed for anna@example.com with correct horse battery");
      const client = overrideUserDelegate(prisma, (method) =>
        method === "findUnique" || method === "findMany" ? Promise.reject(failure) : undefined,
      );
      const server = await start({ prisma: client, logger: capturingLogger(lines) });
      const res = await login(server, "anna@example.com", PASSWORD);
      expect(res.status).toBe(500);
      expect(res.body).toEqual(GENERIC_500);
      expect(setCookies(res)).toEqual([]);
      const reg = await register(server, "ChefAnna", "anna@example.com");
      expect(reg.status).toBe(500);
      expect(reg.body).toEqual(GENERIC_500);
      expect(lines.length).toBeGreaterThan(0);
      const log = lines.join("\n");
      expect(log).not.toContain("anna");
      expect(log).not.toContain(PASSWORD);
    });

    it("answers a failed session look-up on /me and logout with 500, never 401", async () => {
      const server = await start();
      const { cookie } = await seedUser(server);
      vi.spyOn(server.services.sessions, "resolve").mockRejectedValue(new Error("db down"));
      const res = await me(server, cookie);
      expect(res.status).toBe(500);
      expect(res.body).toEqual(GENERIC_500);
      expect(setCookies(res)).toEqual([]);
      const out = await post(server, "/api/auth/logout", undefined, { cookie });
      expect(out.status).toBe(500);
      expect(setCookies(out)).toEqual([]);
    });

    it("answers 500 and sets no cookie when the session cannot be created or revoked", async () => {
      const server = await start();
      const { cookie } = await seedUser(server, { username: "ChefAnna" });
      const create = vi
        .spyOn(server.services.sessions, "create")
        .mockRejectedValueOnce(new Error("db down"));
      const failedCreate = await login(server, "ChefAnna", PASSWORD);
      expect(failedCreate.status).toBe(500);
      expect(failedCreate.body).toEqual(GENERIC_500);
      expect(setCookies(failedCreate)).toEqual([]);
      const failedRegister = await (async () => {
        create.mockRejectedValueOnce(new Error("db down"));
        return register(server, "ChefBen", "ben@example.com");
      })();
      expect(failedRegister.status).toBe(500);
      expect(setCookies(failedRegister)).toEqual([]);

      vi.spyOn(server.services.sessions, "revoke").mockRejectedValueOnce(new Error("db down"));
      const failedRevoke = await login(server, "ChefAnna", PASSWORD, { cookie });
      expect(failedRevoke.status).toBe(500);
      expect(setCookies(failedRevoke)).toEqual([]);
    });

    it("answers a TypeError or hasher error from the auth service with 500, never 401", async () => {
      const server = await start();
      vi.spyOn(server.services.auth, "login").mockRejectedValueOnce(new TypeError("bad input"));
      const res = await login(server, "ChefAnna", PASSWORD);
      expect(res.status).toBe(500);
      expect(res.body).toEqual(GENERIC_500);
      vi.spyOn(server.services.passwords, "dummyVerify").mockRejectedValueOnce(
        new Error("argon2 failed"),
      );
      const hasher = await login(server, "nobody", PASSWORD);
      expect(hasher.status).toBe(500);
      expect(hasher.body).toEqual(GENERIC_500);
    });
  });

  describe("logout hardening", () => {
    async function logoutThrough(disconnectSession: (sessionId: string) => void) {
      const lines: string[] = [];
      const server = await start({ logger: capturingLogger(lines) });
      const url = await serve(createApp(server.deps, server.services, { disconnectSession }));
      const { cookie } = await seedUser(server);
      const res = await request(url)
        .post("/api/auth/logout")
        .set("Origin", url)
        .set("Cookie", cookie);
      return { server, res, lines, cookie };
    }

    it("still answers 204 when disconnectSession throws, logging the error class only", async () => {
      const { server, res, lines, cookie } = await logoutThrough(() => {
        throw new TypeError("secret detail");
      });
      expect(res.status).toBe(204);
      expect(onlyCookie(res)).toContain("Max-Age=0");
      expectError(await me(server, cookie), 401, "unauthorized");
      const failures = lines.filter((line) => line.includes("disconnecting"));
      expect(failures).toHaveLength(1);
      expect(failures[0]).toContain("TypeError");
      expect(lines.join("\n")).not.toContain("secret detail");
    });

    it("still answers 204 when disconnectSession returns a rejected promise, and logs it", async () => {
      const { server, res, lines, cookie } = await logoutThrough(() =>
        Promise.reject(new RangeError("secret detail")),
      );
      expect(res.status).toBe(204);
      expect(onlyCookie(res)).toContain("Max-Age=0");
      expectError(await me(server, cookie), 401, "unauthorized");
      await vi.waitFor(() => {
        expect(lines.filter((line) => line.includes("disconnecting"))).toHaveLength(1);
      });
      const log = lines.join("\n");
      expect(log).toContain("RangeError");
      expect(log).not.toContain("secret detail");
    });

    it("touches no session row for a malformed cookie, yet answers 204 and clears it", async () => {
      const calls: string[] = [];
      const session = new Proxy(prisma.session, {
        get(target, prop, receiver) {
          const value: unknown = Reflect.get(target, prop, receiver);
          if (typeof value !== "function") return value;
          return (...args: unknown[]): unknown => {
            calls.push(String(prop));
            return (value as (...a: unknown[]) => unknown).apply(target, args);
          };
        },
      });
      const server = await start({ prisma: overrideClient(prisma, { session }) });
      const { cookie } = await seedUser(server);
      const resolveSpy = vi.spyOn(server.services.sessions, "resolve");
      const revokeSpy = vi.spyOn(server.services.sessions, "revoke");
      calls.length = 0;

      for (const value of ["garbage", "x".repeat(44), "a b", ""]) {
        const res = await post(server, "/api/auth/logout", undefined, {
          cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}`,
        });
        expect(res.status).toBe(204);
        expect(onlyCookie(res)).toContain("Max-Age=0");
      }
      expect(calls).toEqual([]);
      expect(resolveSpy).not.toHaveBeenCalled();
      expect(revokeSpy).not.toHaveBeenCalled();

      // A well-formed token whose session does not exist is still revoked.
      const unknown = "y".repeat(43);
      const res = await post(server, "/api/auth/logout", undefined, {
        cookie: `${SESSION_COOKIE_NAME}=${unknown}`,
      });
      expect(res.status).toBe(204);
      expect(revokeSpy).toHaveBeenCalledWith(unknown);
      expect(calls).toContain("deleteMany");
      expectUser(await me(server, cookie), 200);
    });
  });

  describe("Cache-Control", () => {
    function expectNoStore(res: Res): void {
      expect(res.headers["cache-control"]).toBe("no-store");
    }

    it("marks every auth response no-store, success and error alike", async () => {
      const server = await start();
      const { cookie } = await seedUser(server, { username: "ChefAnna" });
      const responses: Res[] = [];
      const keep = (res: Res, status: number) => {
        expect(res.status).toBe(status);
        responses.push(res);
      };
      keep(await me(server, cookie), 200);
      keep(await me(server), 401);
      keep(await login(server, "ChefAnna", PASSWORD), 200);
      keep(await login(server, "ChefAnna", WRONG), 401);
      keep(await register(server, "ChefBen", "ben@example.com"), 201);
      keep(await register(server, "chefben", "other@example.com"), 409);
      keep(await register(server, "ab", "ab@example.com"), 400);
      keep(
        await request(server.url)
          .post("/api/auth/login")
          .set("Origin", server.origin)
          .set("Content-Type", "application/json")
          .send("{not json"),
        400,
      );
      keep(await login(server, "ChefAnna", PASSWORD, { origin: "https://evil.example" }), 403);
      keep(await login(server, "ChefAnna", "a".repeat(17 * 1024)), 413);
      keep(await post(server, "/api/auth/logout", undefined, { cookie }), 204);
      for (let i = 0; i < 4; i++) await login(server, "ChefAnna", WRONG);
      keep(await login(server, "ChefAnna", WRONG), 429);
      vi.spyOn(server.services.auth, "login").mockRejectedValueOnce(new Error("db down"));
      keep(await login(server, "ChefAnna", PASSWORD), 500);
      for (const res of responses) expectNoStore(res);
    });

    it("marks a refreshed cookie on another authenticated route no-store", async () => {
      const server = await start();
      const requireAuth = createRequireAuth({
        sessions: server.services.sessions,
        config: server.deps.config,
      });
      server.app.get("/probe", requireAuth, (_req, res) => {
        res.json({ ok: true });
      });
      // The app's own error handler sits before this route, so it gets one of its own.
      server.app.use(createErrorHandler(server.deps.logger));
      const { cookie } = await seedUser(server);

      const fresh = await request(server.url).get("/probe").set("Cookie", cookie);
      expect(fresh.status).toBe(200);
      expect(setCookies(fresh)).toEqual([]);

      server.clock.advance(2 * 60 * MINUTE);
      const refreshed = await request(server.url).get("/probe").set("Cookie", cookie);
      expect(refreshed.status).toBe(200);
      expect(onlyCookie(refreshed)[0]).toBe(cookie);
      expectNoStore(refreshed);

      const cleared = await request(server.url)
        .get("/probe")
        .set("Cookie", `${SESSION_COOKIE_NAME}=garbage`);
      expect(cleared.status).toBe(401);
      expect(onlyCookie(cleared)).toContain("Max-Age=0");
      expectNoStore(cleared);
    });
  });

  describe("logging", () => {
    it("logs a failed and a successful login with the user id and outcome only", async () => {
      const lines: string[] = [];
      const server = await start({ logger: capturingLogger(lines) });
      const { user, cookie, token } = await seedUser(server, {
        username: "ChefAnna",
        email: "anna@example.com",
      });
      const failedBody = { identifier: "anna@example.com", password: WRONG };
      const goodBody = { identifier: "ChefAnna", password: PASSWORD };
      expectError(
        await post(server, "/api/auth/login", failedBody, { cookie }),
        401,
        "invalid_credentials",
      );
      const ok = await post(server, "/api/auth/login", goodBody, { cookie });
      expectUser(ok, 200);
      const fresh = sessionCookie(ok);
      const sessionId = await sessionIdOf(fresh.slice(SESSION_COOKIE_NAME.length + 1));

      expect(lines.length).toBeGreaterThanOrEqual(2);
      const log = lines.join("\n");
      expect(log).toContain(user.id);
      const secrets = [
        "anna@example.com",
        "ChefAnna",
        "chefanna",
        PASSWORD,
        WRONG,
        token,
        cookie,
        fresh,
        fresh.slice(SESSION_COOKIE_NAME.length + 1),
        hashToken(token),
        sessionId,
        JSON.stringify(failedBody),
        JSON.stringify(goodBody),
        "$argon2id$",
      ];
      for (const secret of secrets) expect(log).not.toContain(secret);
    });

    it("never puts the password or a hash in a response body or a log line", async () => {
      const lines: string[] = [];
      const server = await start({ logger: capturingLogger(lines) });
      const bodies: string[] = [];
      const keep = (res: Res) => {
        bodies.push(res.text);
        return res;
      };
      const registered = keep(await register(server, "ChefAnna", "anna@example.com"));
      const cookie = sessionCookie(registered);
      keep(await login(server, "ChefAnna", WRONG));
      keep(await login(server, "nobody", PASSWORD));
      keep(await login(server, "ChefAnna", PASSWORD));
      keep(await register(server, "ChefAnna", "anna@example.com"));
      keep(await me(server, cookie));
      keep(await post(server, "/api/auth/logout", undefined, { cookie }));
      const all = [...bodies, ...lines].join("\n");
      expect(all).not.toContain(PASSWORD);
      expect(all).not.toContain(WRONG);
      expect(all).not.toContain("$argon2id$");
    });
  });
});
