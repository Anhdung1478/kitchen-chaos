import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  MatchResultSchema,
  MatchSavedSchema,
  MatchStartSchema,
  OkAckSchema,
  RoomAckSchema,
  roomServerPayloadSchemas,
  type MatchStart,
  type RoomPhase,
} from "../../packages/shared/src";
import { LIMITS } from "../../apps/server/src/config/limits";
import type { PrismaClient } from "../../apps/server/src/db/prisma";
import { Prisma } from "../../apps/server/src/generated/prisma/client";
import { FakeEngine } from "../../apps/server/src/match/fakeEngine";
import type { Logger } from "../../apps/server/src/util/logger";
import { getTestPrisma, resetDatabase } from "./helpers/db";
import {
  closeSockets,
  connectAsUser,
  connectSocket,
  emitAck,
  nextEvent,
  pendingEvents,
  settle,
  type ClientSocket,
} from "./helpers/sockets";
import { startTestServer, type TestServer } from "./helpers/testServer";

/**
 * Saving a finished match while the database misbehaves, through the real server: the match ends,
 * the saver's first attempt fails, a retry (driven by the test's ManualClock) succeeds or the
 * saver gives up. The failure is injected in the server's Prisma client (`$transaction`, the only
 * call the result service makes to write); the database itself is never touched.
 */

const prisma = getTestPrisma();

interface LogEntry {
  level: "info" | "warn" | "error";
  msg: string;
  fields: Record<string, unknown>;
}

interface FlakyDatabase {
  client: PrismaClient;
  /**
   * The next `count` transactions fail with a connection error; a transaction counts as an attempt.
   * "before": it fails without reaching the database. "afterCommit": the real transaction runs and
   * COMMITS, then the call fails (a lost acknowledgement).
   * Arm LAST: the failure hits EVERY `$transaction` on the server's client (registration and
   * profile updates use it too), so call this only after all players are set up.
   */
  failNext(count: number, mode?: "before" | "afterCommit"): void;
  /** Transactions started since the last `failNext`. */
  attempts(): number;
}

/**
 * The test client, except that `$transaction` throws "can't reach the database" while armed.
 * The error code is incidental: the saver retries every error except `InvalidMatchResultError`.
 * P1001 was chosen because it is NOT a serialization failure, so one `$transaction` call is one
 * saver attempt (a 40001 would be retried by the service's inner loop and multiply the counts).
 */
function flakyDatabase(real: PrismaClient): FlakyDatabase {
  let failures = 0;
  let afterCommit = false;
  let attempts = 0;
  const client = new Proxy(real, {
    get(target, key, receiver): unknown {
      if (key !== "$transaction") return Reflect.get(target, key, receiver) as unknown;
      return (...args: Parameters<PrismaClient["$transaction"]>): unknown => {
        attempts += 1;
        const realTransaction = (real.$transaction as (...a: unknown[]) => Promise<unknown>).bind(
          real,
        );
        const refuse = (): Promise<never> =>
          Promise.reject(
            new Prisma.PrismaClientKnownRequestError("Can't reach database server", {
              code: "P1001",
              clientVersion: "test",
            }),
          );
        if (failures > 0) {
          failures -= 1;
          if (!afterCommit) return refuse();
          return realTransaction(...args).then(refuse);
        }
        return realTransaction(...args);
      };
    },
  });
  return {
    client,
    failNext(count, mode = "before") {
      failures = count;
      afterCommit = mode === "afterCommit";
      attempts = 0;
    },
    attempts: () => attempts,
  };
}

let server: TestServer;
let engine: FakeEngine;
let database: FlakyDatabase;
let entries: LogEntry[];
const sockets: ClientSocket[] = [];

interface Player {
  socket: ClientSocket;
  userId: string;
  cookie: string;
}

beforeEach(async () => {
  await resetDatabase(prisma);
  engine = new FakeEngine({ playTicks: 600, record: true });
  database = flakyDatabase(prisma);
  entries = [];
  const at =
    (level: LogEntry["level"]) =>
    (msg: string, fields?: Record<string, unknown>): void => {
      entries.push({ level, msg, fields: fields ?? {} });
    };
  const logger: Logger = { info: at("info"), warn: at("warn"), error: at("error") };
  server = await startTestServer({ engine, prisma: database.client, logger });
});

afterEach(async () => {
  closeSockets(sockets.splice(0));
  try {
    // A save in flight would race the next test's database reset.
    await until(() => server.realtime.saver.pendingCount() === 0);
  } finally {
    await server.close();
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

/** Polls (in real time) until the condition holds. */
async function until(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error("condition not met in time");
    await settle(5);
  }
}

async function player(): Promise<Player> {
  const connected = await connectAsUser(server);
  sockets.push(connected.socket);
  expect(await nextEvent(connected.socket, "room:none")).toEqual({});
  return { socket: connected.socket, userId: connected.user.id, cookie: connected.cookie };
}

async function ackOk(p: Player, event: string, payload: unknown = {}): Promise<void> {
  expect(OkAckSchema.parse(await emitAck<unknown>(p.socket, event, payload))).toEqual({ ok: true });
}

async function statePhase(p: Player, phase: RoomPhase): Promise<void> {
  for (;;) {
    const state = roomServerPayloadSchemas["room:state"].parse(
      await nextEvent(p.socket, "room:state"),
    );
    if (state.phase === phase) return;
  }
}

/** The same account on a new socket (the old one is replaced). */
async function reconnect(p: Player): Promise<Player> {
  const socket = await connectSocket(server, { cookie: p.cookie });
  sockets.push(socket);
  return { ...p, socket };
}

/** A room with A (host) and B, a match launched, both `match:start` received. */
async function startedRoom(): Promise<{ a: Player; b: Player; start: MatchStart }> {
  const a = await player();
  const b = await player();
  const created = RoomAckSchema.parse(await emitAck<unknown>(a.socket, "room:create", {}));
  const code = created.ok ? created.room.code : undefined;
  if (code === undefined) throw new Error("room:create failed");
  expect(RoomAckSchema.parse(await emitAck<unknown>(b.socket, "room:join", { code })).ok).toBe(
    true,
  );
  await ackOk(a, "room:setReady", { ready: true });
  await ackOk(b, "room:setReady", { ready: true });
  await ackOk(a, "room:start");
  const start = MatchStartSchema.parse(await nextEvent(a.socket, "match:start"));
  await nextEvent(b.socket, "match:start");
  return { a, b, start };
}

/** Plays through the countdown; the match then lasts 600 more ticks (10 s). */
async function playingRoom(): Promise<{ a: Player; b: Player; start: MatchStart }> {
  const room = await startedRoom();
  await server.clock.advanceAsync(3100);
  await statePhase(room.a, "playing");
  await statePhase(room.b, "playing");
  return room;
}

function currentMatch() {
  const match = engine.created.at(-1);
  if (match === undefined) throw new Error("no match created");
  return match;
}

async function matchSaved(p: Player, matchId: string): Promise<Record<string, boolean>> {
  const saved = MatchSavedSchema.parse(await nextEvent(p.socket, "match:saved"));
  expect(saved.matchId).toBe(matchId);
  return saved.personalBests;
}

/** Everything one match leaves in the database, for "exactly once" checks. */
async function rowsOf(matchId: string, userIds: string[]) {
  const participants = await prisma.matchParticipant.findMany({
    where: { matchId },
    orderBy: { slot: "asc" },
  });
  return {
    matches: await prisma.match.count(),
    matchRows: await prisma.match.count({ where: { id: matchId } }),
    participants,
    progress: await prisma.levelProgress.findMany({
      where: { userId: { in: userIds } },
      select: { matchesCompleted: true },
    }),
    played: (
      await prisma.playerProfile.findMany({
        where: { userId: { in: userIds } },
        select: { matchesPlayed: true },
      })
    ).map((p) => p.matchesPlayed),
  };
}

describe("saving a match while the database fails", () => {
  // Proves: the saver retries on its backoff after attempts that never reached the database, and
  // both clients are told once, with the flags of the rows. It does NOT prove idempotency after a
  // partial write: a refused attempt writes nothing (see the lost-acknowledgement case below).
  it("a save that fails twice is retried on the backoff and then both players get match:saved, with the rows written once", async () => {
    const { a, b, start } = await startedRoom();
    const { matchId } = start;
    database.failNext(2);

    await server.clock.advanceAsync(13_100); // the match ends; the first attempt fails
    for (const p of [a, b]) {
      expect(MatchResultSchema.parse(await nextEvent(p.socket, "match:end")).matchId).toBe(matchId);
    }
    await until(() => database.attempts() === 1);
    expect(server.realtime.saver.pendingCount()).toBe(1);
    expect(server.realtime.saver.outcomeFor(matchId)).toBeUndefined();
    expect(await prisma.match.count()).toBe(0);
    await settle(100);
    for (const p of [a, b]) expect(pendingEvents(p.socket)).not.toContain("match:saved");

    await server.clock.advanceAsync(1500); // the first retry (after 1 s) fails too
    await until(() => database.attempts() === 2);
    expect(await prisma.match.count()).toBe(0);
    await settle(100);
    for (const p of [a, b]) expect(pendingEvents(p.socket)).not.toContain("match:saved");

    await server.clock.advanceAsync(2500); // the second retry (after 2 more s) succeeds
    const bests = [await matchSaved(a, matchId), await matchSaved(b, matchId)];

    expect(database.attempts()).toBe(3);
    const rows = await rowsOf(matchId, [a.userId, b.userId]);
    expect(rows.matches).toBe(1);
    expect(rows.matchRows).toBe(1);
    expect(rows.participants.map((r) => r.userId).sort()).toEqual([a.userId, b.userId].sort());
    expect(rows.progress).toEqual([{ matchesCompleted: 1 }, { matchesCompleted: 1 }]);
    expect(rows.played).toEqual([1, 1]);
    // The event carries what the rows say, for both players, and both clients got the same.
    const flags = Object.fromEntries(rows.participants.map((r) => [r.userId, r.personalBest]));
    expect(bests[0]).toEqual(flags);
    expect(bests[1]).toEqual(flags);
    expect(Object.keys(flags).sort()).toEqual([a.userId, b.userId].sort());
    expect(server.realtime.saver.outcomeFor(matchId)?.personalBests).toEqual(flags);
    expect(server.realtime.saver.pendingCount()).toBe(0);
    await settle(100);
    for (const p of [a, b]) expect(pendingEvents(p.socket)).not.toContain("match:saved");
    const retries = entries.filter((e) => e.msg === "saving a match result failed; will retry");
    expect(retries.map((e) => [e.fields.matchId, e.fields.retry])).toEqual([
      [matchId, 1],
      [matchId, 2],
    ]);
    expect(entries.some((e) => e.msg === "saving a match result failed; giving up")).toBe(false);
  });

  it("a player who left the room during the match still gets match:saved when the retried save succeeds", async () => {
    const { a, b, start } = await playingRoom();
    await ackOk(b, "room:leave");
    database.failNext(1);

    currentMatch().finishNow();
    await server.clock.advanceAsync(50);
    expect(MatchResultSchema.parse(await nextEvent(a.socket, "match:end")).matchId).toBe(
      start.matchId,
    );
    await until(() => database.attempts() === 1);
    // B is in no room any more, and the result is not saved yet.
    expect(server.services.rooms.findByUser(b.userId)).toBeUndefined();
    expect(pendingEvents(b.socket)).not.toContain("match:saved");
    expect(await prisma.match.count()).toBe(0);

    await server.clock.advanceAsync(1500);
    const bests = await matchSaved(b, start.matchId);
    await matchSaved(a, start.matchId);

    expect(Object.keys(bests).sort()).toEqual([a.userId, b.userId].sort());
    const rows = await rowsOf(start.matchId, [a.userId, b.userId]);
    expect(rows.matches).toBe(1);
    expect(rows.participants.map((r) => r.userId).sort()).toEqual([a.userId, b.userId].sort());
    expect(server.services.rooms.findByUser(b.userId)).toBeUndefined();
  });

  it("a save whose commit was acknowledged badly is retried and found already saved: both players told once, nothing counted twice", async () => {
    const { a, b, start } = await startedRoom();
    const { matchId } = start;
    database.failNext(1, "afterCommit");

    await server.clock.advanceAsync(13_100);
    await until(() => database.attempts() === 1);
    // The rows are committed although the saver saw a failure: it has no outcome yet.
    // (`attempts()` counts the call, so the commit may still be in progress: wait for the row.)
    for (let i = 0; i < 400 && (await prisma.match.count({ where: { id: matchId } })) === 0; i++) {
      await settle(5);
    }
    expect(await prisma.match.count({ where: { id: matchId } })).toBe(1);
    expect(server.realtime.saver.outcomeFor(matchId)).toBeUndefined();
    await settle(100);
    for (const p of [a, b]) expect(pendingEvents(p.socket)).not.toContain("match:saved");

    await server.clock.advanceAsync(1500);
    const bests = [await matchSaved(a, matchId), await matchSaved(b, matchId)];

    expect(database.attempts()).toBe(2);
    const rows = await rowsOf(matchId, [a.userId, b.userId]);
    expect(rows.matches).toBe(1);
    expect(rows.participants).toHaveLength(2);
    const flags = Object.fromEntries(rows.participants.map((r) => [r.userId, r.personalBest]));
    expect(bests[0]).toEqual(flags);
    expect(bests[1]).toEqual(flags);
    expect(rows.progress).toEqual([{ matchesCompleted: 1 }, { matchesCompleted: 1 }]);
    expect(rows.played).toEqual([1, 1]);
    await settle(100);
    for (const p of [a, b]) expect(pendingEvents(p.socket)).not.toContain("match:saved");
    expect(server.realtime.saver.pendingCount()).toBe(0);
  });

  // Pins today's behaviour: the protocol document does not promise delivery to an offline leaver.
  it("a leaver who is offline when the result is saved gets nothing and nothing breaks: the row is written, the others are told", async () => {
    const { a, b, start } = await playingRoom();
    await ackOk(b, "room:leave");
    b.socket.close();
    await settle(100);
    database.failNext(1);

    currentMatch().finishNow();
    await server.clock.advanceAsync(50);
    await until(() => database.attempts() === 1);
    await server.clock.advanceAsync(1500);
    const bests = await matchSaved(a, start.matchId);

    // The design sends `match:saved` to each player's current socket; B has none. The result is
    // still saved with B's participant row and B's own flag.
    expect(Object.keys(bests).sort()).toEqual([a.userId, b.userId].sort());
    const rows = await rowsOf(start.matchId, [a.userId, b.userId]);
    expect(rows.matches).toBe(1);
    expect(rows.participants.find((r) => r.userId === b.userId)?.personalBest).toBe(
      bests[b.userId],
    );
    expect(entries.some((e) => e.msg === "saving a match result failed; giving up")).toBe(false);

    // B is in no room, so coming back brings room:none and no result.
    const back = await reconnect(b);
    expect(await nextEvent(back.socket, "room:none")).toEqual({});
    await settle(100);
    expect(pendingEvents(back.socket)).toEqual([]);
  });

  it("a player who reloads while the save is pending gets match:end at once and match:saved when it succeeds; the other player too", async () => {
    const { a, b, start } = await startedRoom();
    database.failNext(1);

    await server.clock.advanceAsync(13_100);
    for (const p of [a, b]) {
      await nextEvent(p.socket, "match:end");
      await statePhase(p, "results");
    }
    await until(() => database.attempts() === 1);
    expect(server.realtime.saver.pendingCount()).toBe(1);

    const reloaded = await reconnect(b);
    expect(await nextEvent(b.socket, "session:replaced")).toEqual({});
    await until(() => pendingEvents(reloaded.socket).includes("match:end"));
    expect(MatchResultSchema.parse(await nextEvent(reloaded.socket, "match:end")).matchId).toBe(
      start.matchId,
    );
    await settle(100);
    // Still pending: nothing to resend yet.
    expect(pendingEvents(reloaded.socket)).not.toContain("match:saved");

    await server.clock.advanceAsync(1500);
    await matchSaved(reloaded, start.matchId);
    await matchSaved(a, start.matchId);

    await settle(100);
    expect(pendingEvents(reloaded.socket)).not.toContain("match:saved");
    expect(pendingEvents(a.socket)).not.toContain("match:saved");
    const rows = await rowsOf(start.matchId, [a.userId, b.userId]);
    expect(rows.matches).toBe(1);
    expect(rows.played).toEqual([1, 1]);
    expect(server.realtime.saver.pendingCount()).toBe(0);
  });

  it("a save that fails for good is given up and logged by match id: no match:saved, no rows, and the room plays the next match", async () => {
    const { a, b, start } = await startedRoom();
    const attemptsInAll = LIMITS.saveRetryDelaysMs.length + 1;
    database.failNext(1000);

    await server.clock.advanceAsync(13_100);
    for (const p of [a, b]) {
      await nextEvent(p.socket, "match:end");
      await statePhase(p, "results");
    }
    await until(() => database.attempts() === 1);
    for (const [index, delay] of LIMITS.saveRetryDelaysMs.entries()) {
      await server.clock.advanceAsync(delay + 100);
      await until(() => database.attempts() === index + 2);
    }
    await until(() => server.realtime.saver.pendingCount() === 0);

    expect(database.attempts()).toBe(attemptsInAll);
    const gaveUp = entries.filter((e) => e.msg === "saving a match result failed; giving up");
    expect(gaveUp).toHaveLength(1);
    expect(gaveUp[0]?.level).toBe("error");
    expect(gaveUp[0]?.fields).toMatchObject({ matchId: start.matchId, attempts: attemptsInAll });
    const saveEntries = entries.filter(
      (e) => e.fields.matchId !== undefined || /match result/.test(e.msg),
    );
    expect(saveEntries.length).toBeGreaterThan(0);
    for (const p of [a, b]) expect(JSON.stringify(saveEntries)).not.toContain(p.userId);
    expect(server.realtime.saver.outcomeFor(start.matchId)).toBeUndefined();
    expect(await prisma.match.count()).toBe(0);
    expect(await prisma.matchParticipant.count()).toBe(0);
    expect((await prisma.playerProfile.findMany()).map((p) => p.matchesPlayed)).toEqual([0, 0]);
    await settle(100);
    for (const p of [a, b]) expect(pendingEvents(p.socket)).not.toContain("match:saved");
    // Nothing is left to retry.
    await settle(100);
    expect(database.attempts()).toBe(attemptsInAll);

    // The room is still usable: the host plays again and the database is back.
    database.failNext(0);
    await ackOk(a, "room:restart");
    const next = MatchStartSchema.parse(await nextEvent(a.socket, "match:start"));
    expect(next.matchId).not.toBe(start.matchId);
    await nextEvent(b.socket, "match:start");
    await server.clock.advanceAsync(13_100);
    await matchSaved(a, next.matchId);
    await matchSaved(b, next.matchId);
    const rows = await rowsOf(next.matchId, [a.userId, b.userId]);
    expect(rows.matches).toBe(1);
    expect(rows.matchRows).toBe(1);
    expect(rows.played).toEqual([1, 1]);
    // The lost match never comes back.
    expect(await prisma.match.count({ where: { id: start.matchId } })).toBe(0);
  });
});
