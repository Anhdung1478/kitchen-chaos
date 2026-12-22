import {
  LoginRequestSchema,
  normalizeEmail,
  RegisterRequestSchema,
  type LoginRequest,
  type RegisterRequest,
  type UserDto,
} from "@kc/shared";
import { LIMITS } from "../config/limits";
import type { PrismaClient } from "../db/prisma";
import type { Clock } from "../time/clock";
import type { Logger } from "../util/logger";
import type { PasswordHasher } from "./password";
import { SlidingWindowLimiter } from "./rateLimiter";

export type RegisterResult =
  /** `passwordHash` is for `SessionService.create` only; it never leaves the server. */
  | { ok: true; user: UserDto; passwordHash: string }
  | {
      ok: false;
      code: "username_taken" | "email_taken";
      fields: Partial<Record<"username" | "email", "username_taken" | "email_taken">>;
    }
  | { ok: false; code: "too_many_attempts"; retryAfterMs: number };

export type LoginResult =
  /** `passwordHash` is the hash that was verified, for `SessionService.create` only. */
  | { ok: true; user: UserDto; passwordHash: string }
  | { ok: false; code: "invalid_credentials" }
  | { ok: false; code: "too_many_attempts"; retryAfterMs: number };

/**
 * Keys each auth limiter may hold. When full, expired entries are pruned, then the oldest key that is
 * not limited is evicted; a new key is refused only when every stored key is limited (see the limiter).
 */
export const AUTH_LIMITER_MAX_KEYS = 50_000;

/**
 * A database failure in the auth service. Its message names only the operation and the error's
 * code or class: a Prisma message can print the query's arguments (identifier, email, hash).
 */
export class AuthStoreError extends Error {
  constructor(operation: string, cause: unknown) {
    super(`${operation} failed (${describeError(cause)})`);
    this.name = "AuthStoreError";
  }
}

function describeError(error: unknown): string {
  const code = errorCode(error);
  if (code !== undefined) return code;
  return error instanceof Error ? error.constructor.name : typeof error;
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  return typeof error.code === "string" && /^P\d{4}$/.test(error.code) ? error.code : undefined;
}

function invalidCredentials(): LoginResult {
  return { ok: false, code: "invalid_credentials" };
}

type TakenFields = Extract<RegisterResult, { fields: unknown }>["fields"];

/**
 * Registration and login (architecture.md §4, database-schema.md §5). Failures never say whether an
 * account exists: an unknown identifier runs one dummy Argon2 verify like a wrong password does, and
 * both consume the same limits. Login limits are keyed by the normalised identifier (not the account),
 * so a lock-out reached through one identifier cannot show which other identifier is the same account.
 * The per-IP login limit counts failures only: a success gives its reserved IP slot back. The
 * per-IP registration limit is the reverse: a failure gives the slot back.
 *
 * Accepted limitation: anyone can keep a known identifier locked by spending its attempts. Keys per
 * identifier limit the damage: locking the username leaves the e-mail path open, and the reverse.
 */
export class AuthService {
  readonly limiters: readonly SlidingWindowLimiter[];
  private readonly prisma: PrismaClient;
  private readonly passwords: PasswordHasher;
  private readonly registrationsPerIp: SlidingWindowLimiter;
  private readonly registrationAttemptsPerIp: SlidingWindowLimiter;
  private readonly loginsPerAccount: SlidingWindowLimiter;
  private readonly loginsPerIp: SlidingWindowLimiter;

  constructor(deps: {
    prisma: PrismaClient;
    clock: Clock;
    passwords: PasswordHasher;
    logger: Logger;
  }) {
    this.prisma = deps.prisma;
    this.passwords = deps.passwords;
    const limiter = (rule: { limit: number; windowMs: number }) =>
      new SlidingWindowLimiter({
        ...rule,
        clock: deps.clock,
        maxKeys: AUTH_LIMITER_MAX_KEYS,
        logger: deps.logger,
      });
    this.registrationsPerIp = limiter(LIMITS.registrationsPerIp);
    this.registrationAttemptsPerIp = limiter(LIMITS.registrationAttemptsPerIp);
    this.loginsPerAccount = limiter(LIMITS.loginFailuresPerAccount);
    this.loginsPerIp = limiter(LIMITS.loginFailuresPerIp);
    this.limiters = [
      this.registrationsPerIp,
      this.loginsPerAccount,
      this.loginsPerIp,
      this.registrationAttemptsPerIp,
    ];
    // Compute the dummy hash now, so the first unknown login costs one verify like any other.
    void deps.passwords.dummyVerify("");
  }

  /**
   * `input` must come from `RegisterRequestSchema`; it is checked again before anything else. Every
   * call counts as an attempt of the address; only an account made counts as a registration.
   */
  async register(input: RegisterRequest, ip: string): Promise<RegisterResult> {
    const parsed = RegisterRequestSchema.safeParse(input);
    if (!parsed.success) throw new TypeError("AuthService.register: the input was not validated");
    const tooMany = (): RegisterResult => ({
      ok: false,
      code: "too_many_attempts",
      retryAfterMs: Math.max(
        this.registrationsPerIp.retryAfterMs(ip),
        this.registrationAttemptsPerIp.retryAfterMs(ip),
      ),
    });
    if (this.registrationsPerIp.isLimited(ip) || !this.registrationAttemptsPerIp.tryConsume(ip)) {
      return tooMany();
    }
    const username = parsed.data.username;
    const usernameLower = username.toLowerCase();
    const email = normalizeEmail(parsed.data.email);

    const taken = await this.findTaken(usernameLower, email);
    if (taken !== null) return taken;

    // Taken before the account is made, so that parallel requests cannot pass the limit together,
    // and given back below when none was made.
    if (!this.registrationsPerIp.tryConsume(ip)) return tooMany();
    let made = false;
    try {
      const passwordHash = await this.passwords.hash(parsed.data.password);
      const user = await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: { username, usernameLower, email, passwordHash },
          select: { id: true, username: true },
        });
        const profile = await tx.playerProfile.create({
          data: { userId: created.id, displayName: username },
          select: { displayName: true, chefId: true },
        });
        await tx.playerSettings.create({ data: { userId: created.id }, select: { userId: true } });
        return { id: created.id, username: created.username, ...profile };
      });
      made = true;
      return { ok: true, user, passwordHash };
    } catch (error) {
      if (errorCode(error) !== "P2002") throw new AuthStoreError("registration", error);
      // A concurrent registration won the race: the unique constraint is the real guard.
      const raced = await this.findTaken(usernameLower, email);
      if (raced === null) throw new AuthStoreError("registration", error);
      return raced;
    } finally {
      if (!made) this.registrationsPerIp.release(ip);
    }
  }

  /** `input` must come from `LoginRequestSchema`; it is checked again before anything else. */
  async login(input: LoginRequest, ip: string): Promise<LoginResult> {
    const parsed = LoginRequestSchema.safeParse(input);
    if (!parsed.success) throw new TypeError("AuthService.login: the input was not validated");
    const identifier = normalizeIdentifier(parsed.data.identifier);
    const password = parsed.data.password;

    // Check and reserve in one synchronous step. Nothing may `await` between the limit check and
    // the consume, or concurrent attempts could all pass the check before any of them is counted.
    if (this.loginsPerAccount.isLimited(identifier) || this.loginsPerIp.isLimited(ip)) {
      return {
        ok: false,
        code: "too_many_attempts",
        retryAfterMs: Math.max(
          this.loginsPerAccount.retryAfterMs(identifier),
          this.loginsPerIp.retryAfterMs(ip),
        ),
      };
    }
    this.loginsPerAccount.tryConsume(identifier);
    this.loginsPerIp.tryConsume(ip);

    const user = await this.findForLogin(identifier);
    if (user === null) {
      await this.passwords.dummyVerify(password);
      return invalidCredentials();
    }
    const verified = await this.passwords.verify(user.passwordHash, password);
    // Every account has a profile; one without cannot log in (as in SessionService.resolve).
    if (!verified || user.profile === null) return invalidCredentials();

    // The account key is cleared; the IP gets back the slot this attempt reserved, so the IP limit
    // counts failures only. A thrown hasher or database error above keeps both slots (fail closed).
    this.loginsPerAccount.reset(identifier);
    this.loginsPerIp.release(ip);
    return {
      ok: true,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.profile.displayName,
        chefId: user.profile.chefId,
      },
      passwordHash: user.passwordHash,
    };
  }

  /** After a password reset: unlocks the account's login identifiers (username and address). */
  clearLoginFailures(identifiers: readonly string[]): void {
    for (const identifier of identifiers) {
      this.loginsPerAccount.reset(normalizeIdentifier(identifier));
    }
  }

  private async findForLogin(identifier: string) {
    const where = identifier.includes("@") ? { email: identifier } : { usernameLower: identifier };
    try {
      return await this.prisma.user.findUnique({
        where,
        select: {
          id: true,
          username: true,
          passwordHash: true,
          profile: { select: { displayName: true, chefId: true } },
        },
      });
    } catch (error) {
      throw new AuthStoreError("login look-up", error);
    }
  }

  /** The taken result for whichever of the username and email already exist, or null. */
  private async findTaken(usernameLower: string, email: string): Promise<RegisterResult | null> {
    let rows: { usernameLower: string; email: string }[];
    try {
      rows = await this.prisma.user.findMany({
        where: { OR: [{ usernameLower }, { email }] },
        select: { usernameLower: true, email: true },
      });
    } catch (error) {
      throw new AuthStoreError("registration look-up", error);
    }
    const fields: TakenFields = {};
    if (rows.some((row) => row.usernameLower === usernameLower)) fields.username = "username_taken";
    if (rows.some((row) => row.email === email)) fields.email = "email_taken";
    if (fields.username === undefined && fields.email === undefined) return null;
    return {
      ok: false,
      code: fields.username === undefined ? "email_taken" : "username_taken",
      fields,
    };
  }
}

/** The look-up form of a login identifier: an email when it contains `@`, else a username. */
function normalizeIdentifier(identifier: string): string {
  return identifier.includes("@") ? normalizeEmail(identifier) : identifier.trim().toLowerCase();
}
