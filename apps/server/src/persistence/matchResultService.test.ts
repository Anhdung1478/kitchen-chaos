import type { MatchResult } from "@kc/shared";
import { describe, expect, it, vi } from "vitest";
import { LIMITS } from "../config/limits";
import type { PrismaClient } from "../db/prisma";
import { Prisma } from "../generated/prisma/client";
import { ManualClock } from "../time/manualClock";
import { silentLogger } from "../util/logger";
import {
  addClamped,
  INT4_MAX,
  InvalidMatchResultError,
  MatchResultService,
} from "./matchResultService";

const USER = "11111111-1111-4111-8111-111111111111";
const MATCH = "22222222-2222-4222-8222-222222222222";

function result(over: Partial<MatchResult> = {}, stat = 5): MatchResult {
  return {
    matchId: MATCH,
    levelId: "starter-kitchen",
    playerCount: 2,
    score: 400,
    stars: 2,
    starThresholds: [100, 200, 300],
    ordersCompleted: 4,
    ordersFailed: 1,
    tipsTotal: 12,
    bestCombo: 2,
    players: [
      {
        userId: USER,
        slot: 0,
        chefId: "tomato",
        displayName: "Alice",
        stats: {
          ordersDelivered: stat,
          itemsChopped: stat,
          itemsCooked: stat,
          dishesWashed: stat,
          itemsThrown: stat,
        },
      },
      {
        userId: "33333333-3333-4333-8333-333333333333",
        slot: 1,
        chefId: "mango",
        displayName: "Bình",
        stats: {
          ordersDelivered: 1,
          itemsChopped: 1,
          itemsCooked: 1,
          dishesWashed: 1,
          itemsThrown: 1,
        },
      },
    ],
    ...over,
  };
}

/** A prisma whose transaction runs its callback against a recording fake client. */
function fakePrisma(profile: Record<string, number>) {
  const profileUpdates: Array<Record<string, number>> = [];
  const tx = {
    match: { create: vi.fn().mockResolvedValue({}) },
    matchParticipant: { create: vi.fn().mockResolvedValue({}) },
    user: { findUnique: vi.fn().mockResolvedValue(null) },
    levelProgress: {
      findUnique: vi.fn().mockResolvedValue(null),
      upsert: vi.fn().mockResolvedValue({}),
    },
    playerProfile: {
      findUnique: vi.fn().mockResolvedValue(profile),
      update: vi.fn((args: { data: Record<string, number> }) => {
        profileUpdates.push(args.data);
        return Promise.resolve({});
      }),
    },
  };
  const transaction = vi.fn<
    (run: (client: typeof tx) => Promise<unknown>, options?: unknown) => Promise<unknown>
  >((run) => run(tx));
  return {
    prisma: { $transaction: transaction } as unknown as PrismaClient,
    transaction,
    profileUpdates,
  };
}

function service(prisma: PrismaClient): MatchResultService {
  return new MatchResultService({ prisma, logger: silentLogger, clock: new ManualClock() });
}

const START = new Date(0);
const END = new Date(1000);

describe("MatchResultService.save", () => {
  it("passes the isolation level, maxWait and timeout to the transaction", async () => {
    const { prisma, transaction } = fakePrisma({});
    await service(prisma).save(result(), START, END);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction.mock.calls[0]?.[1]).toEqual({
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: LIMITS.saveTransactionMaxWaitMs,
      timeout: LIMITS.saveTransactionTimeoutMs,
    });
    expect(LIMITS.saveTransactionMaxWaitMs).toBe(10000);
    expect(LIMITS.saveTransactionTimeoutMs).toBe(15000);
  });

  it("accepts a result exactly at the caps", async () => {
    const { prisma } = fakePrisma({});
    const atCaps = result(
      {
        score: LIMITS.maxMatchScore,
        ordersCompleted: LIMITS.maxMatchCounter,
        ordersFailed: LIMITS.maxMatchCounter,
        tipsTotal: LIMITS.maxMatchCounter,
      },
      LIMITS.maxMatchCounter,
    );
    await expect(service(prisma).save(atCaps, START, END)).resolves.toMatchObject({
      status: "saved",
    });
  });

  it.each([
    ["score", { score: LIMITS.maxMatchScore + 1 }, 5],
    ["ordersCompleted", { ordersCompleted: LIMITS.maxMatchCounter + 1 }, 5],
    ["ordersFailed", { ordersFailed: LIMITS.maxMatchCounter + 1 }, 5],
    ["tipsTotal", { tipsTotal: LIMITS.maxMatchCounter + 1 }, 5],
    ["a player stat", {}, LIMITS.maxMatchCounter + 1],
    ["a score above int4", { score: INT4_MAX + 1 }, 5],
  ])("refuses %s above its cap before any write", async (_name, over, stat) => {
    const { prisma, transaction } = fakePrisma({});
    await expect(service(prisma).save(result(over, stat), START, END)).rejects.toBeInstanceOf(
      InvalidMatchResultError,
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  it("saturates the profile totals at int4 instead of exceeding it", async () => {
    const { prisma, profileUpdates } = fakePrisma({
      bestScore: 10,
      matchesPlayed: INT4_MAX,
      ordersCompleted: INT4_MAX - 2,
      ordersFailed: 0,
      totalScore: INT4_MAX - 100,
      totalStars: INT4_MAX,
    });
    await service(prisma).save(result(), START, END);
    expect(profileUpdates[0]).toEqual({
      matchesPlayed: INT4_MAX,
      ordersCompleted: INT4_MAX,
      ordersFailed: 1,
      totalScore: INT4_MAX,
      bestScore: 400,
      totalStars: INT4_MAX,
    });
  });
});

describe("addClamped", () => {
  it("adds below the limit and stops at it", () => {
    expect(addClamped(5, 7)).toBe(12);
    expect(addClamped(INT4_MAX - 1, 1)).toBe(INT4_MAX);
    expect(addClamped(INT4_MAX, 1_000_000)).toBe(INT4_MAX);
  });
});
