import {
  checkPassword,
  PasswordResetConfirmRequestSchema,
  PasswordResetRequestSchema,
  RESET_CODE_LENGTH,
  type Language,
  type PasswordResetConfirmRequest,
  type PasswordResetRequest,
} from "@kc/shared";
import { LIMITS } from "../config/limits";
import type { PrismaClient } from "../db/prisma";
import { mailErrorCode, type Mailer } from "../mail/mailer";
import type { Clock } from "../time/clock";
import { BackgroundTasks } from "../util/backgroundTasks";
import type { Logger } from "../util/logger";
import type { RandomSource } from "../util/random";
import { AUTH_LIMITER_MAX_KEYS, AuthStoreError, type AuthService } from "./authService";
import type { PasswordHasher } from "./password";
import { SlidingWindowLimiter } from "./rateLimiter";

export type ResetRequestResult =
  | { ok: true }
  | { ok: false; code: "mail_unavailable" }
  | { ok: false; code: "too_many_attempts"; retryAfterMs: number };

export type ResetConfirmResult =
  /** `sessionIds`: the sessions that were deleted; their sockets must be disconnected now. */
  | { ok: true; userId: string; sessionIds: string[] }
  | { ok: false; code: "invalid_reset_code" }
  /** Only ever answered to someone who typed the right code. */
  | { ok: false; code: "same_as_username" }
  | { ok: false; code: "too_many_attempts"; retryAfterMs: number };

export interface PasswordResetDeps {
  prisma: PrismaClient;
  clock: Clock;
  random: RandomSource;
  /** The hasher `AuthService` uses, so its dummy hash is ready before the first request. */
  passwords: PasswordHasher;
  /** Null when no sender is configured: every request is then `mail_unavailable`. */
  mailer: Mailer | null;
  logger: Logger;
  auth: Pick<AuthService, "clearLoginFailures">;
}

interface CountedTry {
  userId: string;
  codeHash: string;
  usernameLower: string;
}

/**
 * Password reset by a mailed six-digit code (network-protocol.md §1, database-schema.md §5).
 *
 * Neither route tells whether an account exists. `request` answers from the limits alone, which are
 * keyed by the typed address; the look-up and the mail come after the answer. `confirm` runs one
 * identical statement and one Argon2 verify for an unknown address, a missing or spent code and a
 * wrong code.
 */
export class PasswordResetService {
  readonly limiters: readonly SlidingWindowLimiter[];
  private readonly requestsPerEmail: SlidingWindowLimiter;
  private readonly requestsPerEmailDaily: SlidingWindowLimiter;
  private readonly requestsPerIp: SlidingWindowLimiter;
  private readonly confirmsPerIp: SlidingWindowLimiter;
  /** Keyed by address: two mails to one player leave in the order their codes were stored. */
  private readonly mails: BackgroundTasks;

  constructor(private readonly deps: PasswordResetDeps) {
    const limiter = (rule: { limit: number; windowMs: number }) =>
      new SlidingWindowLimiter({
        ...rule,
        clock: deps.clock,
        maxKeys: AUTH_LIMITER_MAX_KEYS,
        logger: deps.logger,
      });
    this.requestsPerEmail = limiter(LIMITS.passwordResetRequestsPerEmail);
    this.requestsPerEmailDaily = limiter(LIMITS.passwordResetRequestsPerEmailDaily);
    this.requestsPerIp = limiter(LIMITS.passwordResetRequestsPerIp);
    this.confirmsPerIp = limiter(LIMITS.passwordResetConfirmsPerIp);
    this.limiters = [
      this.requestsPerEmail,
      this.requestsPerEmailDaily,
      this.requestsPerIp,
      this.confirmsPerIp,
    ];
    this.mails = new BackgroundTasks("password reset mail", deps.clock, deps.logger);
  }

  /**
   * Checks the limits and starts the rest in the background. Synchronous on purpose: the answer
   * cannot depend on the look-up. `input` must come from `PasswordResetRequestSchema`.
   */
  request(input: PasswordResetRequest, ip: string): ResetRequestResult {
    const parsed = PasswordResetRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new TypeError("PasswordResetService.request: the input was not validated");
    }
    const { mailer } = this.deps;
    if (mailer === null) return { ok: false, code: "mail_unavailable" };
    const { email, language } = parsed.data;
    const limits: [SlidingWindowLimiter, string][] = [
      [this.requestsPerEmail, email],
      [this.requestsPerEmailDaily, email],
      [this.requestsPerIp, ip],
    ];
    // All are checked before any is consumed: a refused request spends nothing.
    if (limits.some(([limiter, key]) => limiter.isLimited(key))) {
      const retryAfterMs = Math.max(...limits.map(([limiter, key]) => limiter.retryAfterMs(key)));
      return { ok: false, code: "too_many_attempts", retryAfterMs };
    }
    for (const [limiter, key] of limits) limiter.tryConsume(key);
    this.mails.run(email, (signal) => this.issueCode(mailer, email, language, signal));
    return { ok: true };
  }

  /**
   * Changes the password if the code is right. On success the caller must disconnect the sockets of
   * the deleted sessions. `input` must come from `PasswordResetConfirmRequestSchema`.
   */
  async confirm(input: PasswordResetConfirmRequest, ip: string): Promise<ResetConfirmResult> {
    const parsed = PasswordResetConfirmRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new TypeError("PasswordResetService.confirm: the input was not validated");
    }
    const { email, code, newPassword } = parsed.data;
    const { passwords } = this.deps;
    if (!this.confirmsPerIp.tryConsume(ip)) {
      const retryAfterMs = this.confirmsPerIp.retryAfterMs(ip);
      return { ok: false, code: "too_many_attempts", retryAfterMs };
    }
    const counted = await this.countTry(email);
    if (counted === undefined) {
      await passwords.dummyVerify(code);
      return { ok: false, code: "invalid_reset_code" };
    }
    if (!(await passwords.verify(counted.codeHash, code))) {
      return { ok: false, code: "invalid_reset_code" };
    }
    // The code was right, so this answer tells its holder nothing new. The code stays usable.
    if (checkPassword(newPassword, counted.usernameLower) !== null) {
      return { ok: false, code: "same_as_username" };
    }
    const passwordHash = await passwords.hash(newPassword);
    const sessionIds = await this.changePassword(counted, passwordHash);
    if (sessionIds === null) return { ok: false, code: "invalid_reset_code" };
    this.deps.auth.clearLoginFailures([counted.usernameLower, email]);
    return { ok: true, userId: counted.userId, sessionIds };
  }

  async purgeExpired(): Promise<number> {
    const { count } = await this.deps.prisma.passwordReset.deleteMany({
      where: { expiresAt: { lte: new Date(this.deps.clock.now()) } },
    });
    return count;
  }

  /** Waits for the mails on their way, at most `timeoutMs`. Call before `stop()` at shutdown. */
  drain(timeoutMs: number): Promise<void> {
    return this.mails.drain(timeoutMs);
  }

  /** Aborts the mails still on their way; requests made afterwards send nothing. */
  stop(): void {
    this.mails.stop();
  }

  /**
   * Stores a new code for the account and mails it. The code is made and hashed before the look-up,
   * so an unknown address costs the server the same processor time.
   */
  private async issueCode(
    mailer: Mailer,
    email: string,
    language: Language,
    signal: AbortSignal,
  ): Promise<void> {
    const { prisma, clock, random, passwords, logger } = this.deps;
    const code = String(random.int(10 ** RESET_CODE_LENGTH)).padStart(RESET_CODE_LENGTH, "0");
    const codeHash = await passwords.hash(code);
    if (signal.aborted) return;
    let user: { id: string; email: string } | null;
    try {
      user = await prisma.user.findUnique({ where: { email }, select: { id: true, email: true } });
      if (signal.aborted) return;
      if (user !== null) {
        const now = clock.now();
        const row = {
          codeHash,
          tries: 0,
          createdAt: new Date(now),
          expiresAt: new Date(now + LIMITS.passwordResetCodeTtlMs),
        };
        await prisma.passwordReset.upsert({
          where: { userId: user.id },
          create: { userId: user.id, ...row },
          update: row,
        });
      }
    } catch (error) {
      logger.error("password reset mail", {
        outcome: "store_failed",
        error: new AuthStoreError("storing a reset code", error).message,
      });
      return;
    }
    if (user === null) {
      logger.info("password reset mail", { outcome: "no_account" });
      return;
    }
    const timeout = new AbortController();
    const timer = clock.setTimeout(() => timeout.abort(), LIMITS.mailSendTimeoutMs);
    try {
      const mail = { to: user.email, code, language };
      await mailer.sendResetCode(mail, AbortSignal.any([signal, timeout.signal]));
      logger.info("password reset mail", { outcome: "sent", userId: user.id });
    } catch (error) {
      logger.error("password reset mail", {
        outcome: "send_failed",
        userId: user.id,
        error: mailErrorCode(error),
      });
    } finally {
      clock.clearTimeout(timer);
    }
  }

  /**
   * Counts one try against the account's live code and returns that code's hash, in one statement:
   * PostgreSQL re-checks `tries` on the locked row, so parallel guesses never pass the limit.
   * Undefined for an unknown address and for a missing, expired or used-up code alike.
   *
   * `synchronous_commit` is off for this transaction only. Otherwise a counted try would wait for
   * the disk and an unknown address would not, and the difference would show whether an account has
   * a code. A crash of the database can at worst forget the tries of the last moment.
   */
  private async countTry(email: string): Promise<CountedTry | undefined> {
    const now = new Date(this.deps.clock.now()).toISOString();
    try {
      const [, rows] = await this.deps.prisma.$transaction([
        this.deps.prisma.$executeRaw`SET LOCAL synchronous_commit TO OFF`,
        this.deps.prisma.$queryRaw<CountedTry[]>`
          UPDATE "PasswordReset" AS r
          SET "tries" = r."tries" + 1
          FROM "User" AS u
          WHERE u."email" = ${email}
            AND r."userId" = u."id"
            AND r."expiresAt" > ${now}::timestamptz
            AND r."tries" < ${LIMITS.passwordResetMaxTries}
          RETURNING r."userId", r."codeHash", u."usernameLower"`,
      ]);
      return rows[0];
    } catch (error) {
      throw new AuthStoreError("password reset look-up", error);
    }
  }

  /**
   * One transaction: spends the code, stores the password and deletes every session. Returns the
   * deleted session ids, or null when the code is gone (another confirmation used it, or a new
   * request replaced it: the hash is salted, so it names exactly one issued code).
   *
   * The update locks the `User` row before the sessions are read, and a login takes a share lock on
   * that row while it creates its session (`SessionService.create`). So a login with the old
   * password either finished first, and its session is deleted here, or waits and then fails.
   */
  private async changePassword(
    { userId, codeHash }: CountedTry,
    passwordHash: string,
  ): Promise<string[] | null> {
    try {
      return await this.deps.prisma.$transaction(async (tx) => {
        const spent = await tx.passwordReset.deleteMany({ where: { userId, codeHash } });
        if (spent.count === 0) return null;
        await tx.user.update({
          where: { id: userId },
          data: { passwordHash },
          select: { id: true },
        });
        const sessions = await tx.session.findMany({ where: { userId }, select: { id: true } });
        await tx.session.deleteMany({ where: { userId } });
        return sessions.map((session) => session.id);
      });
    } catch (error) {
      throw new AuthStoreError("password reset", error);
    }
  }
}
