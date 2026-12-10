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

const SERIALIZABLE = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };

/**
 * Saves a finished match (database-schema.md §5): the Match, its participants, each player's
 * LevelProgress and PlayerProfile, in one Serializable transaction. Idempotent: the match id is the
 * primary key, so a second save of the same match fails its insert and reports `already_saved`.
 */
export class MatchResultService {
  private readonly prisma: PrismaClient;
  private readonly logger: Logger;
  private readonly clock: Clock;

  constructor(deps: { prisma: PrismaClient; logger: Logger; clock: Clock }) {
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
        const personalBests = await this.prisma.$transaction(
          (tx) => writeResult(tx, valid, startedAt, endedAt),
          SERIALIZABLE,
        );
        this.logger.info("match result saved", log(attempt, "saved"));
        return { status: "saved", personalBests };
      } catch (error) {
        if (error instanceof MatchAlreadySaved) {
          const personalBests = await this.readPersonalBests(valid.matchId);
          this.logger.info("match result already saved", log(attempt, "already_saved"));
          return { status: "already_saved", personalBests };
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
  if (Number.isNaN(startedAt.getTime()) || Number.isNaN(endedAt.getTime())) {
    throw new InvalidMatchResultError("startedAt or endedAt is not a valid time");
  }
  if (endedAt.getTime() < startedAt.getTime()) {
    throw new InvalidMatchResultError("endedAt is before startedAt");
  }
  return valid;
}

/** The transaction body. Returns each player's personal-best flag, keyed by user id. */
async function writeResult(
  tx: Prisma.TransactionClient,
  result: MatchResult,
  startedAt: Date,
  endedAt: Date,
): Promise<Record<string, boolean>> {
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
      select: { bestScore: true },
    });
    await tx.playerProfile.update({
      where: { userId },
      data: {
        matchesPlayed: { increment: 1 },
        ordersCompleted: { increment: result.ordersCompleted },
        ordersFailed: { increment: result.ordersFailed },
        totalScore: { increment: score },
        bestScore: Math.max(profile?.bestScore ?? 0, score),
        totalStars: { increment: starDiff },
      },
    });
  }
  return personalBests;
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
