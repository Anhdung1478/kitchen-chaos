import { createHash } from "node:crypto";
import { LIMITS } from "../config/limits";
import type { PrismaClient } from "../db/prisma";
import type { Clock } from "../time/clock";
import type { Logger } from "../util/logger";
import type { RandomSource } from "../util/random";

export interface SessionUser {
  sessionId: string;
  userId: string;
  username: string;
  displayName: string;
  chefId: string;
}

export interface ResolvedSession {
  user: SessionUser;
  expiresAt: Date;
  refreshed: boolean;
}

/** The password changed between its check and the creation of the session: nobody is logged in. */
export class PasswordChangedError extends Error {
  constructor() {
    super("The password changed during the login");
    this.name = "PasswordChangedError";
  }
}

/** 32 random bytes as base64url without padding. */
const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** SHA-256 of the token as 64 lowercase hex characters: the only form that is stored or compared. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** True only for a string shaped like a token this service issues. */
export function isWellFormedToken(token: string): boolean {
  return TOKEN_PATTERN.test(token);
}

/**
 * Login sessions in the `Session` table. The raw token goes to the client only; the database holds
 * `hashToken(token)` and every look-up is an equality match on that unique column. All expiry
 * decisions use the injected clock, never the database's `now()`.
 */
export class SessionService {
  private readonly prisma: PrismaClient;
  private readonly clock: Clock;
  private readonly random: RandomSource;

  constructor(deps: { prisma: PrismaClient; clock: Clock; random: RandomSource }) {
    this.prisma = deps.prisma;
    this.clock = deps.clock;
    this.random = deps.random;
  }

  /**
   * With `passwordHash` (every login passes the hash it verified) the session is created only while
   * that is still the account's password, else `PasswordChangedError`. The share lock makes a
   * password reset that runs at the same time wait for this statement, so it finds the new session
   * and deletes it; or this statement waits for the reset and then finds the changed password.
   */
  async create(userId: string, passwordHash?: string): Promise<{ token: string; expiresAt: Date }> {
    const token = this.random.bytes(TOKEN_BYTES).toString("base64url");
    const now = this.clock.now();
    const expiresAt = new Date(now + LIMITS.sessionTtlMs);
    const tokenHash = hashToken(token);
    if (passwordHash === undefined) {
      const usedAt = new Date(now);
      await this.prisma.session.create({
        data: { tokenHash, userId, createdAt: usedAt, lastUsedAt: usedAt, expiresAt },
      });
      return { token, expiresAt };
    }
    const at = new Date(now).toISOString();
    const created = await this.prisma.$executeRaw`
      INSERT INTO "Session" ("id", "tokenHash", "userId", "createdAt", "lastUsedAt", "expiresAt")
      SELECT ${this.random.uuid()}::uuid, ${tokenHash}, u."id", ${at}::timestamptz,
             ${at}::timestamptz, ${expiresAt.toISOString()}::timestamptz
      FROM "User" AS u
      WHERE u."id" = ${userId}::uuid AND u."passwordHash" = ${passwordHash}
      FOR SHARE`;
    if (created === 0) throw new PasswordChangedError();
    return { token, expiresAt };
  }

  /** Any non-string (an array from a parsed cookie or handshake, say) is `null`, never a throw. */
  async resolve(token: unknown): Promise<ResolvedSession | null> {
    if (typeof token !== "string" || !isWellFormedToken(token)) return null;
    const row = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      select: {
        id: true,
        lastUsedAt: true,
        expiresAt: true,
        user: {
          select: {
            id: true,
            username: true,
            profile: { select: { displayName: true, chefId: true } },
          },
        },
      },
    });
    if (row === null) return null;

    const now = this.clock.now();
    if (row.expiresAt.getTime() <= now) {
      // deleteMany: a logout that already removed the row is not an error.
      await this.prisma.session.deleteMany({
        where: { id: row.id, expiresAt: { lte: new Date(now) } },
      });
      return null;
    }
    const profile = row.user.profile;
    if (profile === null) return null; // every account has a profile; fail closed if not

    const user: SessionUser = {
      sessionId: row.id,
      userId: row.user.id,
      username: row.user.username,
      displayName: profile.displayName,
      chefId: profile.chefId,
    };
    if (now - row.lastUsedAt.getTime() < LIMITS.sessionRefreshAfterMs) {
      return { user, expiresAt: row.expiresAt, refreshed: false };
    }

    // updateMany never inserts and does not throw on a missing row, so a logout that lands
    // between the read and this write wins: nothing is resurrected and the request gets null.
    const expiresAt = new Date(now + LIMITS.sessionTtlMs);
    const { count } = await this.prisma.session.updateMany({
      where: { id: row.id, expiresAt: { gt: new Date(now) } },
      data: { lastUsedAt: new Date(now), expiresAt },
    });
    if (count === 0) return null;
    return { user, expiresAt, refreshed: true };
  }

  async revoke(token: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  }

  async purgeExpired(): Promise<number> {
    const { count } = await this.prisma.session.deleteMany({
      where: { expiresAt: { lte: new Date(this.clock.now()) } },
    });
    return count;
  }
}

/**
 * Runs `expired.purgeExpired()` every `intervalMs` on the injected clock, skipping a run while the
 * previous one is still in flight. A failed purge is logged, never thrown, and later runs go on.
 * Returns the stop function (safe to call twice).
 */
export function startSessionPurge(
  clock: Clock,
  expired: { purgeExpired(): Promise<unknown> },
  logger: Logger,
  intervalMs: number,
): () => void {
  let running = false;
  const handle = clock.setInterval(() => {
    if (running) return;
    running = true;
    void Promise.resolve()
      .then(() => expired.purgeExpired())
      .catch((error: unknown) => {
        logger.error("session purge failed", { err: error });
      })
      .finally(() => {
        running = false;
      });
  }, intervalMs);
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    clock.clearInterval(handle);
  };
}
