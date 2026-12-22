import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { LIMITS } from "../../apps/server/src/config/limits";
import { createPrismaClient, type PrismaClient } from "../../apps/server/src/db/prisma";
import { Prisma } from "../../apps/server/src/generated/prisma/client";
import {
  InvalidMatchResultError,
  MatchResultService,
  type SaveOutcome,
} from "../../apps/server/src/persistence/matchResultService";
import {
  isSerializationFailure,
  isUniqueViolation,
} from "../../apps/server/src/persistence/prismaErrors";
import { ManualClock } from "../../apps/server/src/time/manualClock";
import type { Logger } from "../../apps/server/src/util/logger";
import type { MatchResult, PlayerMatchStats } from "../../packages/shared/src";
import { assertTestDatabaseUrl, getTestPrisma, resetDatabase } from "./helpers/db";

const prisma = getTestPrisma();
const otherDatabaseUrl = process.env.DATABASE_URL ?? "";
assertTestDatabaseUrl(otherDatabaseUrl);
/** A second client with its own connection pool, for transactions that must run side by side. */
const otherPrisma = createPrismaClient(otherDatabaseUrl);

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterAll(async () => {
  await resetDatabase(prisma);
  await otherPrisma.$disconnect();
  await prisma.$disconnect();
});

// ------------------------------------------------------------------------------------ helpers

const LEVEL = "starter-kitchen";
const OTHER_LEVEL = "double-trouble";
const STARTED = new Date("2026-03-01T10:00:00.000Z");
const ENDED = new Date("2026-03-01T10:04:00.250Z");

interface LogEntry {
  level: "info" | "warn" | "error";
  msg: string;
  fields: Record<string, unknown>;
}

function recordingLogger(): { logger: Logger; entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  const at =
    (level: LogEntry["level"]) =>
    (msg: string, fields?: Record<string, unknown>): void => {
      entries.push({ level, msg, fields: fields ?? {} });
    };
  return { logger: { info: at("info"), warn: at("warn"), error: at("error") }, entries };
}

function makeService(client: PrismaClient = prisma): {
  service: MatchResultService;
  entries: LogEntry[];
} {
  const { logger, entries } = recordingLogger();
  // The clock is far behind the match times: a runner's endedAt may be ahead of "now".
  const service = new MatchResultService({ prisma: client, logger, clock: new ManualClock(0) });
  return { service, entries };
}

async function createUser(name: string): Promise<string> {
  const user = await prisma.user.create({
    data: {
      username: name,
      usernameLower: name.toLowerCase(),
      email: `${name.toLowerCase()}@example.com`,
      passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2g",
      profile: { create: { displayName: name } },
    },
  });
  return user.id;
}

function stats(n: number): PlayerMatchStats {
  return {
    ordersDelivered: n,
    itemsChopped: n + 1,
    itemsCooked: n + 2,
    dishesWashed: n + 3,
    itemsThrown: n + 4,
  };
}

const CHEFS = ["tomato", "onion", "mushroom", "lettuce"];

function makeResult(
  userIds: string[],
  overrides: Partial<Omit<MatchResult, "players">> = {},
): MatchResult {
  return {
    matchId: randomUUID(),
    levelId: LEVEL,
    playerCount: userIds.length,
    score: 120,
    stars: 2,
    starThresholds: [60, 100, 160],
    ordersCompleted: 6,
    ordersFailed: 1,
    tipsTotal: 14,
    bestCombo: 3,
    players: userIds.map((userId, slot) => ({
      userId,
      slot,
      chefId: CHEFS[slot] ?? "tomato",
      displayName: `Chef ${slot}`,
      stats: stats(slot * 10),
    })),
    ...overrides,
  };
}

/** Every row of the four tables the service writes, in a stable order, with every column. */
async function snapshot(client: PrismaClient = prisma): Promise<unknown> {
  return {
    matches: await client.match.findMany({ orderBy: { id: "asc" } }),
    participants: await client.matchParticipant.findMany({
      orderBy: [{ matchId: "asc" }, { slot: "asc" }],
    }),
    progress: await client.levelProgress.findMany({
      orderBy: [{ userId: "asc" }, { levelId: "asc" }],
    }),
    profiles: await client.playerProfile.findMany({ orderBy: { userId: "asc" } }),
  };
}

async function profileOf(userId: string) {
  return prisma.playerProfile.findUniqueOrThrow({ where: { userId } });
}

async function progressOf(userId: string, levelId = LEVEL) {
  return prisma.levelProgress.findUnique({ where: { userId_levelId: { userId, levelId } } });
}

/** A player's counters without ids or timestamps, to compare runs on different users. */
async function countersOf(userId: string) {
  const profile = await profileOf(userId);
  const progress = await prisma.levelProgress.findMany({
    where: { userId },
    orderBy: { levelId: "asc" },
    select: { levelId: true, bestScore: true, bestStars: true, matchesCompleted: true },
  });
  return {
    matchesPlayed: profile.matchesPlayed,
    ordersCompleted: profile.ordersCompleted,
    ordersFailed: profile.ordersFailed,
    totalScore: profile.totalScore,
    bestScore: profile.bestScore,
    totalStars: profile.totalStars,
    progress,
  };
}

type TransactionFn = (tx: Prisma.TransactionClient) => Promise<unknown>;
type TransactionOptions = { isolationLevel?: Prisma.TransactionIsolationLevel };
type TransactionReplacement = (fn: TransactionFn, options?: TransactionOptions) => Promise<unknown>;

/** A client that behaves like `real` except that `$transaction` is replaced. */
function withTransaction(
  real: PrismaClient,
  replacement: (realTransaction: TransactionReplacement) => TransactionReplacement,
): PrismaClient {
  const realTransaction: TransactionReplacement = (fn, options) => real.$transaction(fn, options);
  const replaced = replacement(realTransaction);
  return new Proxy(real, {
    get(target, key, receiver): unknown {
      if (key === "$transaction") return replaced;
      return Reflect.get(target, key, receiver) as unknown;
    },
  });
}

/** Resolves for everyone once `parties` callers have arrived. */
function barrier(parties: number): () => Promise<void> {
  let arrived = 0;
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return () => {
    arrived += 1;
    if (arrived === parties) open();
    return opened;
  };
}

/**
 * A client whose FIRST transaction takes its snapshot (one statement) and then waits at `arrive`
 * before running the service's work. Two such clients sharing one barrier are guaranteed to run
 * concurrent transactions whose snapshots both predate either commit. Later attempts run plainly.
 */
function overlapping(real: PrismaClient, arrive: () => Promise<void>): PrismaClient {
  let first = true;
  return withTransaction(real, (realTransaction) => (fn, options) => {
    if (!first) return realTransaction(fn, options);
    first = false;
    return realTransaction(async (tx) => {
      await tx.$queryRaw`SELECT 1`;
      await arrive();
      return fn(tx);
    }, options);
  });
}

function knownError(code: string): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError("injected", { code, clientVersion: "test" });
}

function attemptsLogged(entries: LogEntry[]): unknown[] {
  return entries
    .filter((e) => e.fields.outcome !== undefined && e.fields.outcome !== "retry")
    .map((e) => e.fields.attempts);
}

// ------------------------------------------------------------------------------------ tests

describe("MatchResultService", () => {
  it("writes one Match, one participant and one progress row per player, and updates each profile", async () => {
    const [a, b, c] = [await createUser("Alice"), await createUser("Bob"), await createUser("Cid")];
    const { service } = makeService();
    const result = makeResult([a, b, c]);

    const outcome = await service.save(result, STARTED, ENDED);

    expect(outcome).toEqual({
      status: "saved",
      personalBests: { [a]: true, [b]: true, [c]: true },
      openedStages: expect.any(Object),
    });
    const match = await prisma.match.findUniqueOrThrow({ where: { id: result.matchId } });
    expect(match).toEqual({
      id: result.matchId,
      levelId: LEVEL,
      playerCount: 3,
      startedAt: STARTED,
      endedAt: ENDED,
      finalScore: 120,
      stars: 2,
      ordersCompleted: 6,
      ordersFailed: 1,
      tipsTotal: 14,
      bestCombo: 3,
    });
    const participants = await prisma.matchParticipant.findMany({ orderBy: { slot: "asc" } });
    expect(participants).toEqual(
      [a, b, c].map((userId, slot) => ({
        matchId: result.matchId,
        userId,
        slot,
        chefId: CHEFS[slot],
        ...stats(slot * 10),
        personalBest: true,
      })),
    );
    for (const userId of [a, b, c]) {
      expect(await progressOf(userId)).toMatchObject({
        bestScore: 120,
        bestStars: 2,
        matchesCompleted: 1,
      });
      expect(await profileOf(userId)).toMatchObject({
        matchesPlayed: 1,
        ordersCompleted: 6,
        ordersFailed: 1,
        totalScore: 120,
        bestScore: 120,
        totalStars: 2,
      });
    }
    expect(await prisma.levelProgress.count()).toBe(3);
  });

  it("logs the match id, outcome, attempts and duration, never the result or an e-mail", async () => {
    const [a, b] = [await createUser("Alice"), await createUser("Bob")];
    const { service, entries } = makeService();
    const result = makeResult([a, b]);

    await service.save(result, STARTED, ENDED);
    await service.save(result, STARTED, ENDED);

    expect(entries.map((e) => [e.level, e.fields])).toEqual([
      ["info", { matchId: result.matchId, outcome: "saved", attempts: 1, durationMs: 0 }],
      ["info", { matchId: result.matchId, outcome: "already_saved", attempts: 1, durationMs: 0 }],
    ]);
    const text = JSON.stringify(entries);
    expect(text).not.toContain("@");
    expect(text).not.toContain(a);
    expect(text).not.toContain("players");
  });

  it("saving the same match again reports already_saved with the same personal bests and changes nothing", async () => {
    const [a, b] = [await createUser("Alice"), await createUser("Bob")];
    await makeService().service.save(makeResult([a, b], { score: 200 }), STARTED, ENDED);
    const { service } = makeService();
    const result = makeResult([a, b], { score: 150 });

    const first = await service.save(result, STARTED, ENDED);
    const before = await snapshot();
    const second = await service.save(result, STARTED, ENDED);

    const personalBests = { [a]: false, [b]: false };
    const openedStages = { [a]: [], [b]: [] };
    expect(first).toEqual({ status: "saved", personalBests, openedStages: expect.any(Object) });
    expect(second).toEqual({ status: "already_saved", personalBests, openedStages });
    expect(await snapshot()).toEqual(before);
  });

  it("two saves of one result started together: one saved, one already_saved, counted once", async () => {
    const [a, b] = [await createUser("Alice"), await createUser("Bob")];
    const result = makeResult([a, b]);
    const arrive = barrier(2);
    const one = makeService(overlapping(prisma, arrive));
    const two = makeService(overlapping(otherPrisma, arrive));

    const outcomes = await Promise.all([
      one.service.save(result, STARTED, ENDED),
      two.service.save(result, STARTED, ENDED),
    ]);

    expect(outcomes.map((o) => o.status).sort()).toEqual(["already_saved", "saved"]);
    // The primary key decided it: the loser's insert waited for the winner's commit, then hit P2002.
    expect([...attemptsLogged(one.entries), ...attemptsLogged(two.entries)]).toEqual([1, 1]);
    const personalBests = { [a]: true, [b]: true };
    expect(outcomes.map((o) => o.personalBests)).toEqual([personalBests, personalBests]);
    expect(await prisma.match.count()).toBe(1);
    expect(await prisma.matchParticipant.count()).toBe(2);
    for (const userId of [a, b]) {
      expect(await countersOf(userId)).toEqual({
        matchesPlayed: 1,
        ordersCompleted: 6,
        ordersFailed: 1,
        totalScore: 120,
        bestScore: 120,
        totalStars: 2,
        progress: [{ levelId: LEVEL, bestScore: 120, bestStars: 2, matchesCompleted: 1 }],
      });
    }
  });

  it("two saves of one result without any forced overlap also count once", async () => {
    const [a, b] = [await createUser("Alice"), await createUser("Bob")];
    const result = makeResult([a, b]);

    const outcomes = await Promise.all([
      makeService(prisma).service.save(result, STARTED, ENDED),
      makeService(otherPrisma).service.save(result, STARTED, ENDED),
    ]);

    expect(outcomes.map((o) => o.status).sort()).toEqual(["already_saved", "saved"]);
    expect(await prisma.match.count()).toBe(1);
    expect((await profileOf(a)).matchesPlayed).toBe(1);
    expect((await progressOf(b))?.matchesCompleted).toBe(1);
  });

  it("a save retried after its commit's acknowledgement was lost reports already_saved and changes nothing", async () => {
    const [a, b] = [await createUser("Alice"), await createUser("Bob")];
    const result = makeResult([a, b]);
    const lostAck = withTransaction(prisma, (realTransaction) => async (fn, options) => {
      await realTransaction(fn, options);
      throw new Error("connection reset after COMMIT");
    });

    await expect(makeService(lostAck).service.save(result, STARTED, ENDED)).rejects.toThrow(
      "connection reset after COMMIT",
    );
    const committed = await snapshot();
    const retried = await makeService().service.save(result, STARTED, ENDED);

    expect(retried).toEqual({
      status: "already_saved",
      personalBests: { [a]: true, [b]: true },
      openedStages: { [a]: [], [b]: [] },
    });
    expect(await snapshot()).toEqual(committed);
    expect(await prisma.match.count()).toBe(1);
    expect((await profileOf(a)).matchesPlayed).toBe(1);
  });

  it("a failure in the middle (the last player does not exist) rolls back what was already written", async () => {
    const a = await createUser("Alice");
    const b = await createUser("Bob");
    await makeService().service.save(makeResult([a, b], { score: 90 }), STARTED, ENDED);
    const before = await snapshot();
    // Rows are written in user-id order, so a user id that sorts after every real one is written
    // last: the Match row and both real players' rows exist inside the transaction when it fails.
    const ghost = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    expect([a, b].every((id) => id < ghost)).toBe(true);
    const failing = makeResult([a, b, ghost], { score: 500, stars: 3, levelId: OTHER_LEVEL });

    const seenInside: unknown[] = [];
    const spying = withTransaction(
      prisma,
      (realTransaction) => (fn, options) =>
        realTransaction(async (tx) => {
          const participants = tx.matchParticipant;
          const spyParticipants = new Proxy(participants, {
            get(target, key): unknown {
              if (key !== "create") return Reflect.get(target, key) as unknown;
              return async (args: Prisma.MatchParticipantCreateArgs) => {
                if (args.data.userId === ghost) {
                  // Still inside the transaction, just before the failing insert.
                  seenInside.push({
                    match: await tx.match.count({ where: { id: failing.matchId } }),
                    participants: await tx.matchParticipant.count({
                      where: { matchId: failing.matchId },
                    }),
                    progress: await tx.levelProgress.count({ where: { levelId: OTHER_LEVEL } }),
                    aliceMatchesPlayed: (
                      await tx.playerProfile.findUniqueOrThrow({ where: { userId: a } })
                    ).matchesPlayed,
                  });
                }
                return target.create(args);
              };
            },
          });
          const spyTx = new Proxy(tx, {
            get(target, key): unknown {
              if (key === "matchParticipant") return spyParticipants;
              return Reflect.get(target, key) as unknown;
            },
          });
          return fn(spyTx);
        }, options),
    );
    const { service } = makeService(spying);

    const error: unknown = await service.save(failing, STARTED, ENDED).catch((e: unknown) => e);

    expect(error).toMatchObject({ code: "P2003" });
    // Before the failure the transaction had written the Match, both real players' participant and
    // progress rows (OTHER_LEVEL is new for them) and had raised Alice's counter to 2.
    expect(seenInside).toEqual([{ match: 1, participants: 2, progress: 2, aliceMatchesPlayed: 2 }]);
    // After the rollback nothing of the failed match remains.
    expect(await prisma.match.findUnique({ where: { id: failing.matchId } })).toBeNull();
    expect(await prisma.matchParticipant.count({ where: { matchId: failing.matchId } })).toBe(0);
    expect(await progressOf(a, OTHER_LEVEL)).toBeNull();
    expect((await profileOf(a)).matchesPlayed).toBe(1);
    expect(await snapshot()).toEqual(before);
  });

  describe("refuses a result that fails validation before any write", () => {
    const cases: [string, (ids: string[]) => unknown][] = [
      [
        "a player entry without chefId",
        (ids) => {
          const r = makeResult(ids);
          const withoutChef: Partial<MatchResult["players"][number]> = { ...r.players[0]! };
          delete withoutChef.chefId;
          return { ...r, players: [withoutChef, ...r.players.slice(1)] };
        },
      ],
      ["a negative score", (ids) => makeResult(ids, { score: -1 })],
      ["four stars", (ids) => makeResult(ids, { stars: 4 as MatchResult["stars"] })],
      ["a match id that is not a UUID", (ids) => makeResult(ids, { matchId: "not-a-uuid" })],
      [
        "more than four players",
        (ids) => {
          const r = makeResult(ids);
          const extra = [0, 1, 2].map((slot) => ({ ...r.players[0]!, slot, userId: randomUUID() }));
          return { ...r, players: [...r.players, ...extra] };
        },
      ],
      [
        "the same user twice",
        (ids) => {
          const r = makeResult(ids);
          return { ...r, players: r.players.map((p) => ({ ...p, userId: ids[0]! })) };
        },
      ],
      [
        "the same slot twice",
        (ids) => {
          const r = makeResult(ids);
          return { ...r, players: r.players.map((p) => ({ ...p, slot: 1 })) };
        },
      ],
      [
        "a player count that differs from the players",
        (ids) => makeResult(ids, { playerCount: 3 }),
      ],
    ];

    it.each(cases)("%s", async (_name, build) => {
      const ids = [await createUser("Alice"), await createUser("Bob")];
      let transactions = 0;
      const counting = withTransaction(prisma, (realTransaction) => (fn, options) => {
        transactions += 1;
        return realTransaction(fn, options);
      });
      const before = await snapshot();

      await expect(
        makeService(counting).service.save(build(ids) as MatchResult, STARTED, ENDED),
      ).rejects.toBeInstanceOf(InvalidMatchResultError);
      expect(transactions).toBe(0);
      expect(await snapshot()).toEqual(before);
    });

    it.each([
      ["ends before it starts", ENDED, STARTED],
      ["an invalid start time", new Date(Number.NaN), ENDED],
      ["an invalid end time", STARTED, new Date(Number.NaN)],
    ])("a match that %s", async (_name, startedAt, endedAt) => {
      const ids = [await createUser("Alice"), await createUser("Bob")];
      await expect(
        makeService().service.save(makeResult(ids), startedAt, endedAt),
      ).rejects.toBeInstanceOf(InvalidMatchResultError);
      expect(await prisma.match.count()).toBe(0);
    });
  });

  it("accepts a match that ends exactly when it starts", async () => {
    const ids = [await createUser("Alice"), await createUser("Bob")];
    const outcome = await makeService().service.save(makeResult(ids), STARTED, STARTED);
    expect(outcome.status).toBe("saved");
  });

  describe("personal bests and stars", () => {
    async function play(
      userIds: string[],
      score: number,
      stars: MatchResult["stars"],
      levelId = LEVEL,
    ): Promise<SaveOutcome> {
      return makeService().service.save(
        makeResult(userIds, { score, stars, levelId }),
        STARTED,
        ENDED,
      );
    }

    it("scores 100, 80, 150 on one level: personal best true, false, true; bestScore 150", async () => {
      const [a, b] = [await createUser("Alice"), await createUser("Bob")];
      const flags: boolean[] = [];
      for (const score of [100, 80, 150]) {
        flags.push((await play([a, b], score, 1)).personalBests[a] ?? false);
      }
      expect(flags).toEqual([true, false, true]);
      expect(await progressOf(a)).toMatchObject({ bestScore: 150, matchesCompleted: 3 });
      expect(await profileOf(a)).toMatchObject({ bestScore: 150, totalScore: 330 });
    });

    it("a score equal to the best is not a personal best and leaves the best unchanged", async () => {
      const [a, b] = [await createUser("Alice"), await createUser("Bob")];
      await play([a, b], 150, 2);
      const tie = await play([a, b], 150, 2);
      expect(tie.personalBests).toEqual({ [a]: false, [b]: false });
      expect(await progressOf(a)).toMatchObject({ bestScore: 150, matchesCompleted: 2 });
    });

    it("a score of 0 on a first match is not a personal best", async () => {
      const [a, b] = [await createUser("Alice"), await createUser("Bob")];
      const outcome = await play([a, b], 0, 0);
      expect(outcome.personalBests).toEqual({ [a]: false, [b]: false });
      expect(await progressOf(a)).toMatchObject({
        bestScore: 0,
        bestStars: 0,
        matchesCompleted: 1,
      });
      expect(await profileOf(a)).toMatchObject({ matchesPlayed: 1, bestScore: 0, totalStars: 0 });
    });

    it("stars 1, 3, 2 on one level give totalStars 1, 3, 3; a second level's first 2 stars give 5", async () => {
      const [a, b] = [await createUser("Alice"), await createUser("Bob")];
      const totals: number[] = [];
      for (const stars of [1, 3, 2] as const) {
        await play([a, b], 100, stars);
        totals.push((await profileOf(a)).totalStars);
      }
      expect(totals).toEqual([1, 3, 3]);
      expect(await progressOf(a)).toMatchObject({ bestStars: 3, matchesCompleted: 3 });

      const second = await play([a, b], 40, 2, OTHER_LEVEL);
      expect(second.personalBests).toEqual({ [a]: true, [b]: true });
      expect(await profileOf(a)).toMatchObject({ totalStars: 5, matchesPlayed: 4, bestScore: 100 });
      expect(await progressOf(a, OTHER_LEVEL)).toMatchObject({
        bestScore: 40,
        bestStars: 2,
        matchesCompleted: 1,
      });
    });

    it("each player is judged against their own progress", async () => {
      const [a, b, c] = [
        await createUser("Alice"),
        await createUser("Bob"),
        await createUser("Cid"),
      ];
      await play([a, b], 200, 3);
      const outcome = await play([a, b, c], 150, 2);
      expect(outcome.personalBests).toEqual({ [a]: false, [b]: false, [c]: true });
      expect(await profileOf(a)).toMatchObject({ totalStars: 3, bestScore: 200 });
      expect(await profileOf(c)).toMatchObject({ totalStars: 2, bestScore: 150 });
    });
  });

  it("a player who left mid-match gets a participant row and progress like everyone else", async () => {
    const [a, b, left] = [
      await createUser("Alice"),
      await createUser("Bob"),
      await createUser("Leaver"),
    ];
    const result = makeResult([a, b, left]);
    result.players[2] = {
      userId: left,
      slot: 2,
      chefId: "mushroom",
      displayName: "Chef 2",
      stats: stats(0),
    };

    await makeService().service.save(result, STARTED, ENDED);

    expect(
      await prisma.matchParticipant.findUnique({
        where: { matchId_userId: { matchId: result.matchId, userId: left } },
      }),
    ).toMatchObject({ slot: 2, chefId: "mushroom", personalBest: true, ...stats(0) });
    expect(await progressOf(left)).toMatchObject({ bestScore: 120, matchesCompleted: 1 });
    expect(await profileOf(left)).toMatchObject({ matchesPlayed: 1, totalScore: 120 });
  });

  it.each([
    ["a first play of the level (progress rows inserted)", false],
    ["a replay of the level (progress rows updated)", true],
  ])(
    "two different matches of the same players saved at once end as if saved in sequence: %s",
    async (_name, replay) => {
      const [a, b, c, d] = [
        await createUser("Alice"),
        await createUser("Bob"),
        await createUser("Cid"),
        await createUser("Dee"),
      ];
      // The second match lists the players the other way round, as a restarted room might.
      const plan = (x: string, y: string): MatchResult[] => [
        makeResult([x, y], { score: 140, stars: 2, ordersCompleted: 7 }),
        makeResult([y, x], { score: 90, stars: 3, ordersFailed: 4 }),
      ];
      if (replay) {
        for (const pair of [
          [a, b],
          [c, d],
        ]) {
          await makeService().service.save(
            makeResult(pair, { score: 100, stars: 1 }),
            STARTED,
            ENDED,
          );
        }
      }
      // Sequential reference on Cid and Dee.
      for (const r of plan(c, d)) await makeService().service.save(r, STARTED, ENDED);

      // The same two matches for Alice and Bob, forced to overlap.
      const arrive = barrier(2);
      const [first, second] = plan(a, b);
      const one = makeService(overlapping(prisma, arrive));
      const two = makeService(overlapping(otherPrisma, arrive));
      const outcomes = await Promise.all([
        one.service.save(first!, STARTED, ENDED),
        two.service.save(second!, STARTED, ENDED),
      ]);

      expect(outcomes.map((o) => o.status)).toEqual(["saved", "saved"]);
      expect(await countersOf(a)).toEqual(await countersOf(c));
      expect(await countersOf(b)).toEqual(await countersOf(d));
      expect(await countersOf(a)).toMatchObject({
        matchesPlayed: replay ? 3 : 2,
        totalStars: 3,
        bestScore: 140,
      });
      // A real serialization failure happened; the loser's single retry succeeded.
      expect([...attemptsLogged(one.entries), ...attemptsLogged(two.entries)].sort()).toEqual([
        1, 2,
      ]);
    },
  );

  describe("retry policy", () => {
    it("retries the transaction after serialization failures and then saves", async () => {
      const [a, b] = [await createUser("Alice"), await createUser("Bob")];
      let calls = 0;
      const flaky = withTransaction(prisma, (realTransaction) => (fn, options) => {
        calls += 1;
        if (calls < LIMITS.serializableAttempts) return Promise.reject(knownError("P2034"));
        return realTransaction(fn, options);
      });
      const { service, entries } = makeService(flaky);

      const outcome = await service.save(makeResult([a, b]), STARTED, ENDED);

      expect(outcome.status).toBe("saved");
      expect(calls).toBe(LIMITS.serializableAttempts);
      expect(attemptsLogged(entries)).toEqual([LIMITS.serializableAttempts]);
      expect((await profileOf(a)).matchesPlayed).toBe(1);
    });

    it(`gives up after ${LIMITS.serializableAttempts} attempts and rethrows the last failure`, async () => {
      const [a, b] = [await createUser("Alice"), await createUser("Bob")];
      const failures: Error[] = [];
      const alwaysConflicting = withTransaction(prisma, () => () => {
        const failure = new Error("commit failed", { cause: { originalCode: "40001" } });
        failures.push(failure);
        return Promise.reject(failure);
      });
      const { service, entries } = makeService(alwaysConflicting);

      const error: unknown = await service
        .save(makeResult([a, b]), STARTED, ENDED)
        .catch((e: unknown) => e);

      expect(failures).toHaveLength(LIMITS.serializableAttempts);
      expect(error).toBe(failures.at(-1));
      expect(entries.at(-1)).toMatchObject({
        level: "error",
        fields: { outcome: "failed", attempts: LIMITS.serializableAttempts },
      });
      expect(await prisma.match.count()).toBe(0);
    });

    it("does not retry any other error", async () => {
      const [a, b] = [await createUser("Alice"), await createUser("Bob")];
      let calls = 0;
      const broken = withTransaction(prisma, () => () => {
        calls += 1;
        return Promise.reject(knownError("P1001"));
      });

      await expect(
        makeService(broken).service.save(makeResult([a, b]), STARTED, ENDED),
      ).rejects.toMatchObject({ code: "P1001" });
      expect(calls).toBe(1);
    });

    it("a unique violation other than the match id is not taken for already_saved", async () => {
      const [a, b] = [await createUser("Alice"), await createUser("Bob")];
      const conflicting = withTransaction(prisma, () => () => Promise.reject(knownError("P2002")));
      await expect(
        makeService(conflicting).service.save(makeResult([a, b]), STARTED, ENDED),
      ).rejects.toMatchObject({ code: "P2002" });
    });
  });
});

describe("Prisma error codes against the real database", () => {
  const MATCH = {
    levelId: LEVEL,
    playerCount: 2,
    startedAt: STARTED,
    endedAt: ENDED,
    finalScore: 10,
    stars: 1,
    ordersCompleted: 1,
    ordersFailed: 0,
  };
  const serializable = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };

  async function failureOf(work: Promise<unknown>): Promise<unknown> {
    return work.then(
      () => undefined,
      (e: unknown) => e,
    );
  }

  it("a duplicate primary key is P2002: a unique violation, not a serialization failure", async () => {
    const id = randomUUID();
    await prisma.match.create({ data: { id, ...MATCH } });
    const error = await failureOf(
      prisma.$transaction((tx) => tx.match.create({ data: { id, ...MATCH } }), serializable),
    );
    expect(error).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
    expect(error).toMatchObject({ code: "P2002" });
    expect(isUniqueViolation(error)).toBe(true);
    expect(isSerializationFailure(error)).toBe(false);
  });

  it("a missing foreign key is P2003: neither", async () => {
    const id = randomUUID();
    await prisma.match.create({ data: { id, ...MATCH } });
    const error = await failureOf(
      prisma.matchParticipant.create({
        data: { matchId: id, userId: randomUUID(), slot: 0, chefId: "tomato" },
      }),
    );
    expect(error).toMatchObject({ code: "P2003" });
    expect(isUniqueViolation(error)).toBe(false);
    expect(isSerializationFailure(error)).toBe(false);
  });

  it("a concurrent update in a serializable statement is P2034 with SQLSTATE 40001", async () => {
    const id = randomUUID();
    await prisma.match.create({ data: { id, ...MATCH } });
    const bothRead = barrier(2);
    const bump = { where: { id }, data: { finalScore: { increment: 1 } } };

    const first = prisma.$transaction(async (tx) => {
      await tx.match.findMany();
      await bothRead();
      await tx.match.update(bump);
    }, serializable);
    const second = failureOf(
      otherPrisma.$transaction(async (tx) => {
        await tx.match.findMany();
        await bothRead();
        await first;
        await tx.match.update(bump);
      }, serializable),
    );
    await first;
    const error = await second;

    expect(error).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
    expect(error).toMatchObject({
      code: "P2034",
      meta: { driverAdapterError: { cause: { originalCode: "40001" } } },
    });
    expect(isSerializationFailure(error)).toBe(true);
    expect(isUniqueViolation(error)).toBe(false);
  });

  it("a write skew caught at COMMIT is a DriverAdapterError with SQLSTATE 40001 and no Prisma code", async () => {
    const bothRead = barrier(2);
    const writeSkew = (client: PrismaClient, reads: string, writes: string) =>
      failureOf(
        client.$transaction(async (tx) => {
          await tx.match.count({ where: { levelId: reads } });
          await bothRead();
          await tx.match.create({ data: { id: randomUUID(), ...MATCH, levelId: writes } });
        }, serializable),
      );

    const errors = await Promise.all([
      writeSkew(prisma, "level-x", "level-y"),
      writeSkew(otherPrisma, "level-y", "level-x"),
    ]);
    const failures = errors.filter((e) => e !== undefined);

    expect(failures).toHaveLength(1);
    const error = failures[0];
    expect(error).not.toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
    expect(error).toMatchObject({
      name: "DriverAdapterError",
      cause: { kind: "TransactionWriteConflict", originalCode: "40001" },
    });
    expect(isSerializationFailure(error)).toBe(true);
  });

  it("a deadlock is P2034 with SQLSTATE 40P01", async () => {
    const [x, y] = [randomUUID(), randomUUID()];
    await prisma.match.createMany({
      data: [
        { id: x, ...MATCH },
        { id: y, ...MATCH },
      ],
    });
    const bothLocked = barrier(2);
    const crossLock = (client: PrismaClient, mine: string, theirs: string) =>
      failureOf(
        client.$transaction(
          async (tx) => {
            await tx.match.update({ where: { id: mine }, data: { finalScore: 1 } });
            await bothLocked();
            await tx.match.update({ where: { id: theirs }, data: { finalScore: 2 } });
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
        ),
      );

    const errors = await Promise.all([crossLock(prisma, x, y), crossLock(otherPrisma, y, x)]);
    const failures = errors.filter((e) => e !== undefined);

    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({
      code: "P2034",
      meta: { driverAdapterError: { cause: { originalCode: "40P01" } } },
    });
    expect(isSerializationFailure(failures[0])).toBe(true);
  });
});
