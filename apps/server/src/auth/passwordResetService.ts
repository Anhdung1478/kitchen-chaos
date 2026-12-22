import {
  checkPassword,
  PasswordResetConfirmRequestSchema,
  PasswordResetRequestSchema,
  PasswordResetVerifyRequestSchema,
  RESET_CODE_LENGTH,
  type Language,
  type PasswordResetConfirmRequest,
  type PasswordResetRequest,
  type PasswordResetVerifyRequest,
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
import { createToken, hashToken } from "./sessionService";

export type ResetRequestResult =
  | { ok: true }
  /** `mail_busy`: too much work is waiting, or the server has sent its mails for the day. */
  | { ok: false; code: "mail_unavailable" | "mail_busy" | "email_not_found" }
  | { ok: false; code: "too_many_attempts"; retryAfterMs: number };

export type ResetVerifyResult =
  /** `userId` is for the log only. */
  | { ok: true; userId: string; resetToken: string }
  | { ok: false; code: "invalid_reset_code" }
  | { ok: false; code: "too_many_attempts"; retryAfterMs: number };

export type ResetConfirmResult =
  /** Every session of the user was deleted: the user's sockets must be disconnected now. */
  | { ok: true; userId: string }
  /** `same_as_username` is only ever answered to the holder of a live token. */
  | { ok: false; code: "invalid_reset_code" | "same_as_username" }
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

/** The one key of the server-wide mail limit. */
export const ALL_MAILS = "all";

interface CountedTry {
  userId: string;
  codeHash: string;
}

interface TokenHolder {
  userId: string;
  usernameLower: string;
  email: string;
}

/**
 * Password reset by a mailed six-digit code (network-protocol.md §1, database-schema.md §5).
 *
 * `request` tells whether an address has an account, by the owner's decision. Its limits come
 * first and count unknown addresses too, so that addresses cannot be probed in bulk. `verify`
 * exchanges the right code, once, for a random token, and `confirm` accepts only that token. A user
 * has one row, which holds either a code or a token; a new request replaces it.
 */
export class PasswordResetService {
  readonly limiters: readonly SlidingWindowLimiter[];
  private readonly requestsPerEmail: SlidingWindowLimiter;
  private readonly requestsPerEmailDaily: SlidingWindowLimiter;
  private readonly requestsPerIp: SlidingWindowLimiter;
  private readonly verifiesPerIp: SlidingWindowLimiter;
  private readonly confirmsPerIp: SlidingWindowLimiter;
  /** One key, `ALL_MAILS`: the reset mails of the whole server. */
  private readonly mailsDaily: SlidingWindowLimiter;
  private readonly warnings: SlidingWindowLimiter;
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
    this.verifiesPerIp = limiter(LIMITS.passwordResetVerifiesPerIp);
    this.confirmsPerIp = limiter(LIMITS.passwordResetConfirmsPerIp);
    this.mailsDaily = limiter(LIMITS.passwordResetMailsDaily);
    this.warnings = limiter(LIMITS.passwordResetWarnings);
    this.limiters = [
      this.requestsPerEmail,
      this.requestsPerEmailDaily,
      this.requestsPerIp,
      this.verifiesPerIp,
      this.confirmsPerIp,
      this.mailsDaily,
      this.warnings,
    ];
    this.mails = new BackgroundTasks({
      name: "password reset mail",
      clock: deps.clock,
      logger: deps.logger,
      concurrency: LIMITS.passwordResetConcurrency,
      maxWaiting: LIMITS.passwordResetMaxWaiting,
    });
  }

  /**
   * Checks the limits, looks the account up and queues its mail; the code is made and the mail sent
   * after the answer. `input` must come from `PasswordResetRequestSchema`.
   */
  async request(input: PasswordResetRequest, ip: string): Promise<ResetRequestResult> {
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
    const user = await this.findUser(email);
    if (user === null) return { ok: false, code: "email_not_found" };
    const busy = (): ResetRequestResult => {
      // The player got no mail and may ask again. The client's slot stays used: this answer tells
      // that the account exists, so it must not be free.
      this.requestsPerEmail.release(email);
      this.requestsPerEmailDaily.release(email);
      return { ok: false, code: "mail_busy" };
    };
    if (!this.mailsDaily.tryConsume(ALL_MAILS)) {
      this.warn("daily_limit");
      return busy();
    }
    const queued = this.mails.run(email, (signal) =>
      this.issueCode(mailer, user, language, signal),
    );
    if (queued !== "accepted") {
      this.mailsDaily.release(ALL_MAILS); // no mail will be sent
      if (queued === "full") this.warn("queue_full");
      return busy();
    }
    return { ok: true };
  }

  /**
   * Exchanges the right code for a token. The code is spent at once: of several requests with it
   * one gets a token. `input` must come from `PasswordResetVerifyRequestSchema`.
   */
  async verify(input: PasswordResetVerifyRequest, ip: string): Promise<ResetVerifyResult> {
    const parsed = PasswordResetVerifyRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new TypeError("PasswordResetService.verify: the input was not validated");
    }
    const { email, code } = parsed.data;
    if (!this.verifiesPerIp.tryConsume(ip)) {
      const retryAfterMs = this.verifiesPerIp.retryAfterMs(ip);
      return { ok: false, code: "too_many_attempts", retryAfterMs };
    }
    const counted = await this.countTry(email);
    if (counted === undefined) {
      // The same work as for a wrong code: a fast answer would show that no code is open.
      await this.deps.passwords.dummyVerify(code);
      return { ok: false, code: "invalid_reset_code" };
    }
    if (!(await this.deps.passwords.verify(counted.codeHash, code))) {
      return { ok: false, code: "invalid_reset_code" };
    }
    const resetToken = createToken(this.deps.random);
    if (!(await this.exchange(counted, resetToken))) {
      return { ok: false, code: "invalid_reset_code" };
    }
    return { ok: true, userId: counted.userId, resetToken };
  }

  /**
   * Changes the password if the token is live. On success the caller must disconnect the user's
   * sockets. `input` must come from `PasswordResetConfirmRequestSchema`.
   */
  async confirm(input: PasswordResetConfirmRequest, ip: string): Promise<ResetConfirmResult> {
    const parsed = PasswordResetConfirmRequestSchema.safeParse(input);
    if (!parsed.success) {
      throw new TypeError("PasswordResetService.confirm: the input was not validated");
    }
    const { resetToken, newPassword } = parsed.data;
    if (!this.confirmsPerIp.tryConsume(ip)) {
      const retryAfterMs = this.confirmsPerIp.retryAfterMs(ip);
      return { ok: false, code: "too_many_attempts", retryAfterMs };
    }
    const tokenHash = hashToken(resetToken);
    const holder = await this.findTokenHolder(tokenHash);
    if (holder === null) return { ok: false, code: "invalid_reset_code" };
    const { userId, usernameLower, email } = holder;
    // The token stays usable.
    if (checkPassword(newPassword, usernameLower) !== null) {
      return { ok: false, code: "same_as_username" };
    }
    const passwordHash = await this.deps.passwords.hash(newPassword);
    if (!(await this.changePassword(userId, tokenHash, passwordHash))) {
      return { ok: false, code: "invalid_reset_code" };
    }
    this.deps.auth.clearLoginFailures([usernameLower, email]);
    return { ok: true, userId };
  }

  /** The mails accepted and not finished yet. */
  pendingMails(): number {
    return this.mails.pendingCount();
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

  /** Logs that requests are being refused, at most once a minute per reason. */
  private warn(outcome: "queue_full" | "daily_limit"): void {
    if (this.warnings.tryConsume(outcome)) {
      this.deps.logger.warn("password reset mails are being refused", { outcome });
    }
  }

  private async findUser(email: string): Promise<{ id: string; email: string } | null> {
    try {
      return await this.deps.prisma.user.findUnique({
        where: { email },
        select: { id: true, email: true },
      });
    } catch (error) {
      throw new AuthStoreError("password reset look-up", error);
    }
  }

  /** Stores a new code for the account, in place of its old code or token, and mails it. */
  private async issueCode(
    mailer: Mailer,
    user: { id: string; email: string },
    language: Language,
    signal: AbortSignal,
  ): Promise<void> {
    const { prisma, clock, random, passwords, logger } = this.deps;
    const code = String(random.int(10 ** RESET_CODE_LENGTH)).padStart(RESET_CODE_LENGTH, "0");
    const codeHash = await passwords.hash(code);
    if (signal.aborted) return;
    const now = clock.now();
    const row = {
      codeHash,
      tokenHash: null,
      tries: 0,
      createdAt: new Date(now),
      expiresAt: new Date(now + LIMITS.passwordResetCodeTtlMs),
    };
    try {
      await prisma.passwordReset.upsert({
        where: { userId: user.id },
        create: { userId: user.id, ...row },
        update: row,
      });
    } catch (error) {
      this.mailsDaily.release(ALL_MAILS); // no mail will be sent
      logger.error("password reset mail", {
        outcome: "store_failed",
        error: new AuthStoreError("storing a reset code", error).message,
      });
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
   * Undefined for an unknown address and for a missing, spent, expired or used-up code alike.
   */
  private async countTry(email: string): Promise<CountedTry | undefined> {
    const now = new Date(this.deps.clock.now()).toISOString();
    try {
      const rows = await this.deps.prisma.$queryRaw<CountedTry[]>`
        UPDATE "PasswordReset" AS r
        SET "tries" = r."tries" + 1
        FROM "User" AS u
        WHERE u."email" = ${email}
          AND r."userId" = u."id"
          AND r."codeHash" IS NOT NULL
          AND r."expiresAt" > ${now}::timestamptz
          AND r."tries" < ${LIMITS.passwordResetMaxTries}
        RETURNING r."userId", r."codeHash"`;
      return rows[0];
    } catch (error) {
      throw new AuthStoreError("password reset look-up", error);
    }
  }

  /**
   * Replaces the code by the token, in one statement. False when the code is gone (another request
   * spent it, or a new one replaced it: the hash is salted, so it names exactly one issued code).
   */
  private async exchange({ userId, codeHash }: CountedTry, resetToken: string): Promise<boolean> {
    try {
      const { count } = await this.deps.prisma.passwordReset.updateMany({
        where: { userId, codeHash },
        data: {
          codeHash: null,
          tokenHash: hashToken(resetToken),
          expiresAt: new Date(this.deps.clock.now() + LIMITS.passwordResetTokenTtlMs),
        },
      });
      return count > 0;
    } catch (error) {
      throw new AuthStoreError("storing a reset token", error);
    }
  }

  private async findTokenHolder(tokenHash: string): Promise<TokenHolder | null> {
    try {
      const row = await this.deps.prisma.passwordReset.findUnique({
        where: { tokenHash, expiresAt: { gt: new Date(this.deps.clock.now()) } },
        select: { userId: true, user: { select: { usernameLower: true, email: true } } },
      });
      return row === null ? null : { userId: row.userId, ...row.user };
    } catch (error) {
      throw new AuthStoreError("password reset look-up", error);
    }
  }

  /**
   * One transaction: spends the token, stores the password and deletes every session. False when
   * the token is gone (another confirmation used it, or a new request replaced it).
   *
   * The update locks the `User` row before the sessions are deleted, and a login takes a share lock
   * on that row while it creates its session (`SessionService.create`). So a login with the old
   * password either finished first, and its session is deleted here, or waits and then fails.
   */
  private async changePassword(
    userId: string,
    tokenHash: string,
    passwordHash: string,
  ): Promise<boolean> {
    try {
      return await this.deps.prisma.$transaction(async (tx) => {
        const spent = await tx.passwordReset.deleteMany({ where: { userId, tokenHash } });
        if (spent.count === 0) return false;
        await tx.user.update({
          where: { id: userId },
          data: { passwordHash },
          select: { id: true },
        });
        await tx.session.deleteMany({ where: { userId } });
        return true;
      });
    } catch (error) {
      throw new AuthStoreError("password reset", error);
    }
  }
}
