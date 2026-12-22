import { openStages } from "@kc/game-content";
import { MatchResultSchema, type MatchResult } from "@kc/shared";
import { LIMITS } from "../config/limits";
import type { PrismaClient } from "../db/prisma";
import { Prisma } from "../generated/prisma/client";
import type { Clock } from "../time/clock";
import type { Logger } from "../util/logger";
import { isSerializationFailure, isUniqueViolation } from "./prismaErrors";

export interface SaveOutcome {
  status: "saved" | "already_saved";
  personalBests: Record<string, boolean>;
  /**
   * The stages this match opened, per player. Empty lists for `already_saved`: what was open before
   * the first save is no longer known.
   */
  openedStages: Record<string, string[]>;
}

/** A result (or its start and end times) that must not be written. Nothing was written. */
export class InvalidMatchResultError extends Error {
  constructor(reason: string) {
    super(`Invalid match result: ${reason}`);
    this.name = "InvalidMatchResultError";
  }
}

/** Thrown inside the transaction when the match id already exists; never leaves this module. */
class MatchAlreadySaved extends Error {
  constructor() {
    super("match already saved");
    this.name = "MatchAlreadySaved";
  }
}

const TRANSACTION_OPTIONS = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  maxWait: LIMITS.saveTransactionMaxWaitMs,
  timeout: LIMITS.saveTransactionTimeoutMs,
};

/** The largest value of a PostgreSQL `integer` column. */
export const INT4_MAX = 2147483647;

/** `current + add`, never above int4: a profile total saturates instead of failing the whole save. */
export function addClamped(current: number, add: number): number {
  return Math.min(INT4_MAX, current + add);
}

/**
 * Saves a finished match (database-schema.md §5): the Match, its participants, each player's
 * LevelProgress and PlayerProfile, in one Serializable transaction. Idempotent: the match id is the
 * primary key, so a second save of the same match fails its insert and reports `already_saved`.
 */
export class MatchResultService {
  private readonly prisma: PrismaClient;
  private readonly logger: Logger;
  private readonly clock: Clock;
  private readonly unlockAll: boolean;

  constructor(deps: { prisma: PrismaClient; logger: Logger; clock: Clock; unlockAll?: boolean }) {
    this.unlockAll = deps.unlockAll ?? false;
    this.prisma = deps.prisma;
    this.logger = deps.logger;
    this.clock = deps.clock;
  }

  async save(result: MatchResult, startedAt: Date, endedAt: Date): Promise<SaveOutcome> {
    const valid = validate(result, startedAt, endedAt);
    const began = this.clock.now();
    const log = (attempts: number, outcome: string): Record<string, unknown> => ({
      matchId: valid.matchId,
      outcome,
      attempts,
      durationMs: this.clock.now() - began,
    });

    for (let attempt = 1; ; attempt++) {
      try {
        const written = await this.prisma.$transaction(
          (tx) => writeResult(tx, valid, startedAt, endedAt, this.unlockAll),
          TRANSACTION_OPTIONS,
        );
        this.logger.info("match result saved", log(attempt, "saved"));
        return { status: "saved", ...written };
      } catch (error) {
        if (error instanceof MatchAlreadySaved) {
          const personalBests = await this.readPersonalBests(valid.matchId);
          this.logger.info("match result already saved", log(attempt, "already_saved"));
          const openedStages = Object.fromEntries(valid.players.map((p) => [p.userId, []]));
          return { status: "already_saved", personalBests, openedStages };
        }
        if (isSerializationFailure(error) && attempt < LIMITS.serializableAttempts) {
          this.logger.warn("match result save conflicted; retrying", {
            ...log(attempt, "retry"),
            error: describeError(error),
          });
          continue;
        }
        this.logger.error("match result save failed", {
          ...log(attempt, "failed"),
          error: describeError(error),
        });
        throw error;
      }
    }
  }

  private async readPersonalBests(matchId: string): Promise<Record<string, boolean>> {
    const rows = await this.prisma.matchParticipant.findMany({
      where: { matchId },
      select: { userId: true, personalBest: true },
    });
    return Object.fromEntries(rows.map((row) => [row.userId, row.personalBest]));
  }
}

/** Parses with the shared schema, then checks what the schema cannot. Throws before any write. */
function validate(result: MatchResult, startedAt: Date, endedAt: Date): MatchResult {
  const parsed = MatchResultSchema.safeParse(result);
  if (!parsed.success) {
    const where = parsed.error.issues.map((issue) => issue.path.join(".") || "(root)");
    throw new InvalidMatchResultError(`schema check failed at ${where.join(", ")}`);
  }
  const valid = parsed.data;
  const players = valid.players;
  if (new Set(players.map((p) => p.userId)).size !== players.length) {
    throw new InvalidMatchResultError("a user appears twice");
  }
  if (new Set(players.map((p) => p.slot)).size !== players.length) {
    throw new InvalidMatchResultError("a slot appears twice");
  }
  if (players.length !== valid.playerCount) {
    throw new InvalidMatchResultError("playerCount differs from the number of players");
  }
  const counters = [
    ["score", valid.score],
    ["ordersCompleted", valid.ordersCompleted],
    ["ordersFailed", valid.ordersFailed],
    ["tipsTotal", valid.tipsTotal],
    ...players.flatMap((p) => Object.entries(p.stats)),
  ] as const;
  for (const [name, value] of counters) {
    const max = name === "score" ? LIMITS.maxMatchScore : LIMITS.maxMatchCounter;
    if (value > max) throw new InvalidMatchResultError(`${name} is above ${max}`);
  }
  if (Number.isNaN(startedAt.getTime()) || Number.isNaN(endedAt.getTime())) {
    throw new InvalidMatchResultError("startedAt or endedAt is not a valid time");
  }
  if (endedAt.getTime() < startedAt.getTime()) {
    throw new InvalidMatchResultError("endedAt is before startedAt");
  }
  return valid;
}

/** The transaction body. Returns each player's personal-best flag and newly opened stages. */
async function writeResult(
  tx: Prisma.TransactionClient,
  result: MatchResult,
  startedAt: Date,
  endedAt: Date,
  unlockAll: boolean,
): Promise<Pick<SaveOutcome, "personalBests" | "openedStages">> {
  try {
    await tx.match.create({
      data: {
        id: result.matchId,
        levelId: result.levelId,
        playerCount: result.playerCount,
        startedAt,
        endedAt,
        finalScore: result.score,
        stars: result.stars,
        ordersCompleted: result.ordersCompleted,
        ordersFailed: result.ordersFailed,
        tipsTotal: result.tipsTotal,
        bestCombo: result.bestCombo,
      },
    });
  } catch (error) {
    // Only the Match insert's unique violation means "already saved"; any later one is a real error.
    if (isUniqueViolation(error)) throw new MatchAlreadySaved();
    throw error;
  }

  const { score, stars, levelId } = result;
  const personalBests: Record<string, boolean> = {};
  const openedStages: Record<string, string[]> = {};
  // Rows are locked in user-id order, so two saves sharing players queue behind each other instead
  // of deadlocking; the loser then fails once, after the winner has committed, and its retry succeeds.
  const players = [...result.players].sort((p, q) => (p.userId < q.userId ? -1 : 1));
  for (const player of players) {
    const { userId } = player;
    const old = await tx.levelProgress.findUnique({
      where: { userId_levelId: { userId, levelId } },
      select: { bestScore: true, bestStars: true },
    });
    const oldBestScore = old?.bestScore ?? 0;
    const oldBestStars = old?.bestStars ?? 0;
    const personalBest = score > 0 && score > oldBestScore;
    const starDiff = Math.max(0, stars - oldBestStars);
    personalBests[userId] = personalBest;
    // Read before this match's progress row is written.
    const account = await tx.user.findUnique({
      where: { id: userId },
      select: {
        allStagesOpen: true,
        levelProgress: { select: { levelId: true, bestStars: true } },
      },
    });
    openedStages[userId] = newlyOpened(
      Object.fromEntries((account?.levelProgress ?? []).map((p) => [p.levelId, p.bestStars])),
      levelId,
      stars,
      unlockAll || account?.allStagesOpen === true,
    );

    await tx.matchParticipant.create({
      data: {
        matchId: result.matchId,
        userId,
        slot: player.slot,
        chefId: player.chefId,
        ...player.stats,
        personalBest,
      },
    });
    await tx.levelProgress.upsert({
      where: { userId_levelId: { userId, levelId } },
      create: { userId, levelId, bestScore: score, bestStars: stars, matchesCompleted: 1 },
      update: {
        matchesCompleted: { increment: 1 },
        bestScore: Math.max(oldBestScore, score),
        bestStars: Math.max(oldBestStars, stars),
      },
    });
    const profile = await tx.playerProfile.findUnique({
      where: { userId },
      select: {
        bestScore: true,
        matchesPlayed: true,
        ordersCompleted: true,
        ordersFailed: true,
        totalScore: true,
        totalStars: true,
      },
    });
    // Read and written inside this Serializable transaction, so the sums cannot race; they saturate
    // at int4 (see addClamped) rather than make the save fail for ever.
    await tx.playerProfile.update({
      where: { userId },
      data: {
        matchesPlayed: addClamped(profile?.matchesPlayed ?? 0, 1),
        ordersCompleted: addClamped(profile?.ordersCompleted ?? 0, result.ordersCompleted),
        ordersFailed: addClamped(profile?.ordersFailed ?? 0, result.ordersFailed),
        totalScore: addClamped(profile?.totalScore ?? 0, score),
        bestScore: Math.max(profile?.bestScore ?? 0, score),
        totalStars: addClamped(profile?.totalStars ?? 0, starDiff),
      },
    });
  }
  return { personalBests, openedStages };
}

/** The stages open after `stars` on the level that were not open before. */
function newlyOpened(
  before: Record<string, number>,
  levelId: string,
  stars: number,
  allOpen: boolean,
): string[] {
  const after = { ...before, [levelId]: Math.max(before[levelId] ?? 0, stars) };
  const open = new Set(openStages(before, allOpen));
  return openStages(after, allOpen).filter((id) => !open.has(id));
}

/** A Prisma code or SQLSTATE, else the error's class: never the message, which can hold arguments. */
function describeError(error: unknown): string {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return error.code;
  if (error instanceof Error) {
    const cause: unknown = error.cause;
    if (typeof cause === "object" && cause !== null && "originalCode" in cause) {
      const code = (cause as { originalCode: unknown }).originalCode;
      if (typeof code === "string") return `${error.name}:${code}`;
    }
    return error.name;
  }
  return typeof error;
}
