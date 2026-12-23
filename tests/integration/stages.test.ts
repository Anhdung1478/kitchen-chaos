import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listStages } from "../../packages/game-content/src";
import {
  MatchSavedSchema,
  MatchStartSchema,
  OkAckSchema,
  ProfileResponseSchema,
  RoomAckSchema,
  roomServerPayloadSchemas,
  type MatchResult,
  type MatchSaved,
  type RoomState,
} from "../../packages/shared/src";
import { setAllStages } from "../../apps/server/src/cli/allStages";
import { createContentCatalog } from "../../apps/server/src/content/catalog";
import { FakeEngine } from "../../apps/server/src/match/fakeEngine";
import { GameCoreEngine } from "../../apps/server/src/match/gameCoreEngine";
import { MatchResultService } from "../../apps/server/src/persistence/matchResultService";
import { ManualClock } from "../../apps/server/src/time/manualClock";
import { silentLogger } from "../../apps/server/src/util/logger";
import { assertTestDatabaseUrl, getTestPrisma, resetDatabase } from "./helpers/db";
import {
  closeSockets,
  connectSocket,
  emitAck,
  nextEvent,
  settle,
  type ClientSocket,
} from "./helpers/sockets";
import { startTestServer, type TestServer } from "./helpers/testServer";
import { seedUser } from "./helpers/users";

// Unlocking on the server (milestone-11.md), on the default settings: no UNLOCK_ALL_STAGES.

const prisma = getTestPrisma();
const [FIRST = "", SECOND = "", THIRD = ""] = listStages();

let server: TestServer;
const sockets: ClientSocket[] = [];

interface Player {
  socket: ClientSocket;
  userId: string;
  cookie: string;
}

beforeEach(async () => {
  await resetDatabase(prisma);
  server = await startTestServer({ engine: new FakeEngine({ playTicks: 30 }) });
});

afterEach(async () => {
  closeSockets(sockets.splice(0));
  await until(() => server.realtime.saver.pendingCount() === 0);
  await server.close();
});

async function until(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error("condition not met in time");
    await settle(5);
  }
}

async function player(email?: string): Promise<Player> {
  const seeded = await seedUser(server, email === undefined ? {} : { email });
  const socket = await connectSocket(server, { cookie: seeded.cookie });
  sockets.push(socket);
  await nextEvent(socket, "room:none");
  return { socket, userId: seeded.user.id, cookie: seeded.cookie };
}

async function hasWon(p: Player, stars: number, ...stages: string[]): Promise<void> {
  await prisma.levelProgress.createMany({
    data: stages.map((levelId) => ({ userId: p.userId, levelId, bestStars: stars })),
  });
}

const request = async (p: Player, event: string, payload: unknown = {}) =>
  OkAckSchema.parse(await emitAck<unknown>(p.socket, event, payload));

async function enter(p: Player, event: string, payload: unknown = {}): Promise<RoomState> {
  const result = RoomAckSchema.parse(await emitAck<unknown>(p.socket, event, payload));
  if (!result.ok) throw new Error(`${event} refused: ${result.code}`);
  return result.room;
}

/** The next `room:state` that satisfies the condition. */
async function stateWhere(p: Player, wanted: (state: RoomState) => boolean): Promise<RoomState> {
  for (;;) {
    const state = roomServerPayloadSchemas["room:state"].parse(
      await nextEvent(p.socket, "room:state"),
    );
    if (wanted(state)) return state;
  }
}

async function profile(p: Player) {
  const response = await fetch(`${server.url}/api/profile`, {
    headers: { Cookie: p.cookie },
  });
  return ProfileResponseSchema.parse(await response.json());
}

/** A finished, saveable match of these players on the level. */
function result(players: Player[], levelId: string, stars: MatchResult["stars"]): MatchResult {
  const stats = {
    ordersDelivered: 1,
    itemsChopped: 1,
    itemsCooked: 1,
    dishesWashed: 1,
    itemsThrown: 0,
  };
  return {
    matchId: randomUUID(),
    levelId,
    playerCount: players.length,
    score: 100,
    stars,
    starThresholds: [50, 100, 150],
    ordersCompleted: 2,
    ordersFailed: 0,
    tipsTotal: 0,
    bestCombo: 1,
    players: players.map((p, slot) => ({
      userId: p.userId,
      slot,
      chefId: "tomato",
      displayName: "Chef",
      stats,
    })),
  };
}

function save(match: MatchResult, unlockAll = false) {
  const service = new MatchResultService({
    prisma,
    logger: silentLogger,
    clock: new ManualClock(0),
    unlockAll,
  });
  return service.save(match, new Date(0), new Date(1000));
}

describe("a new account", () => {
  it("has only the first stage open, and a raw message for another is refused", async () => {
    const a = await player();
    expect((await profile(a)).openStages).toEqual([FIRST]);
    const room = await enter(a, "room:create");
    expect(room).toMatchObject({ levelId: FIRST, openStages: [FIRST] });
    expect(await request(a, "room:setLevel", { levelId: SECOND })).toEqual({
      ok: false,
      code: "level_locked",
    });
    expect(await request(a, "room:setLevel", { levelId: "moon-base" })).toEqual({
      ok: false,
      code: "invalid_level",
    });
  });

  it("cannot get a locked stage into a match by choosing and starting at once", async () => {
    const a = await player();
    await enter(a, "room:create");
    const [chosen, started] = await Promise.all([
      request(a, "room:setLevel", { levelId: THIRD }),
      request(a, "room:start"),
    ]);
    expect(chosen).toEqual({ ok: false, code: "level_locked" });
    expect(started).toEqual({ ok: true });
    const state = await stateWhere(a, (s) => s.phase === "countdown");
    expect(state.levelId).toBe(FIRST);
  });
});

describe("the first stage of chapter 4", () => {
  const BEFORE = listStages().slice(0, listStages().indexOf("street-corner"));

  beforeEach(async () => {
    await server.close();
    server = await startTestServer({
      engine: new GameCoreEngine(),
      catalog: createContentCatalog("test"),
    });
  });

  it("can be chosen and started by an account that has won 3-7", async () => {
    expect(BEFORE).toHaveLength(15);
    expect(BEFORE.at(-1)).toBe("floating-restaurant");
    const a = await player();
    await hasWon(a, 1, ...BEFORE);
    expect((await profile(a)).openStages).toEqual([...BEFORE, "street-corner"]);
    await enter(a, "room:create");
    expect(await request(a, "room:setLevel", { levelId: "street-corner" })).toEqual({ ok: true });
    expect(await request(a, "room:start")).toEqual({ ok: true });
    const start = MatchStartSchema.parse(await nextEvent(a.socket, "match:start"));
    expect(start.levelId).toBe("street-corner");
    expect(start.keyframe.env?.map((env) => env.id)).toContain("walkers");
  });

  it("is refused as any locked stage to an account that has not won 3-7", async () => {
    const a = await player();
    await hasWon(a, 1, ...BEFORE.slice(0, -1));
    expect((await profile(a)).openStages).toEqual(BEFORE);
    const room = await enter(a, "room:create");
    expect(room.levelId).toBe("floating-restaurant");
    expect(await request(a, "room:setLevel", { levelId: "street-corner" })).toEqual({
      ok: false,
      code: "level_locked",
    });
    expect(await request(a, "room:start")).toEqual({ ok: true });
    const start = MatchStartSchema.parse(await nextEvent(a.socket, "match:start"));
    expect(start.levelId).toBe("floating-restaurant");
  });
});

describe("the host's progress", () => {
  it("decides, and follows the host to the next one", async () => {
    const [a, b] = [await player(), await player()];
    await hasWon(a, 1, FIRST);
    await hasWon(b, 0, FIRST);
    const room = await enter(a, "room:create");
    expect(room).toMatchObject({ levelId: SECOND, openStages: [FIRST, SECOND] });
    await enter(b, "room:join", { code: room.code });

    await request(a, "room:leave");
    const after = await stateWhere(b, (s) => s.hostUserId === b.userId);
    // A match without a star opens nothing.
    expect(after).toMatchObject({ levelId: FIRST, openStages: [FIRST] });
    const message = roomServerPayloadSchemas["room:levelChanged"].parse(
      await nextEvent(b.socket, "room:levelChanged"),
    );
    expect(message).toEqual({ levelId: FIRST });
  });

  it("opens the next stage after a saved win, for Play again, the lobby and the profile", async () => {
    closeSockets(sockets.splice(0));
    await server.close();
    const engine = new FakeEngine({ playTicks: 600, record: true });
    server = await startTestServer({ engine });
    const a = await player();
    await enter(a, "room:create");
    expect(await request(a, "room:start")).toEqual({ ok: true });
    await server.clock.advanceAsync(3_500);
    // One pickup scores the fake engine's first star.
    a.socket.emit("match:input", { seq: 1, mx: 0, my: 0, prep: false, interact: true });
    await until(() => engine.created[0]?.calls.queued.length === 1);
    await server.clock.advanceAsync(10_000);

    const saved: MatchSaved = MatchSavedSchema.parse(await nextEvent(a.socket, "match:saved"));
    expect(saved.openedStages).toEqual([SECOND]);
    const state = await stateWhere(a, (s) => s.openStages.length === 2);
    expect(state).toMatchObject({ phase: "results", levelId: FIRST });
    expect((await profile(a)).openStages).toEqual([FIRST, SECOND]);
    expect(await request(a, "room:backToLobby")).toEqual({ ok: true });
    expect(await request(a, "room:setLevel", { levelId: SECOND })).toEqual({ ok: true });
  });
});

describe("a match won by two players", () => {
  /** Plays the running match: the player picks up once, which wins the fake engine's one star. */
  async function win(engine: FakeEngine, p: Player, beforeEnd?: () => Promise<void>) {
    await server.clock.advanceAsync(3_500);
    p.socket.emit("match:input", { seq: 1, mx: 0, my: 0, prep: false, interact: true });
    await until(() => engine.created[0]?.calls.queued.length === 1);
    await server.clock.advanceAsync(50);
    await beforeEnd?.();
    await server.clock.advanceAsync(10_000);
  }

  async function startTwo() {
    closeSockets(sockets.splice(0));
    await server.close();
    const engine = new FakeEngine({ playTicks: 600, record: true });
    server = await startTestServer({ engine });
    const [a, b] = [await player(), await player()];
    const room = await enter(a, "room:create");
    await enter(b, "room:join", { code: room.code });
    await request(a, "room:setReady", { ready: true });
    await request(b, "room:setReady", { ready: true });
    expect(await request(a, "room:start")).toEqual({ ok: true });
    return { engine, a, b };
  }

  const savedFor = async (p: Player) =>
    MatchSavedSchema.parse(await nextEvent(p.socket, "match:saved"));

  it("tells each only their own, and the guest who then hosts has the next stage", async () => {
    const { engine, a, b } = await startTwo();
    await hasWon(a, 1, FIRST);
    await win(engine, a);
    // `a` had already won this stage, so nothing is new for them.
    expect((await savedFor(b)).openedStages).toEqual([SECOND]);
    expect((await savedFor(a)).openedStages).toEqual([]);

    expect(await request(a, "room:leave")).toEqual({ ok: true });
    const state = await stateWhere(b, (s) => s.hostUserId === b.userId);
    expect(state.openStages).toEqual([FIRST, SECOND]);
    expect(await request(b, "room:backToLobby")).toEqual({ ok: true });
    expect(await request(b, "room:setLevel", { levelId: SECOND })).toEqual({ ok: true });
  });

  it("gives a player who left early the win in the room they opened meanwhile", async () => {
    const { engine, a, b } = await startTwo();
    let code = "";
    await win(engine, a, async () => {
      expect(await request(b, "room:leave")).toEqual({ ok: true });
      const own = await enter(b, "room:create");
      expect(own.openStages).toEqual([FIRST]);
      code = own.code;
    });
    expect((await savedFor(b)).openedStages).toEqual([SECOND]);
    const state = await stateWhere(b, (s) => s.code === code && s.openStages.length === 2);
    expect(state.openStages).toEqual([FIRST, SECOND]);
    expect(await request(b, "room:setLevel", { levelId: SECOND })).toEqual({ ok: true });
  });

  it("gives a player the win that is saved while they are entering a new room", async () => {
    const { engine, a, b } = await startTwo();
    const { progress } = server.services;
    const load = progress.load.bind(progress);
    let answer = (): void => undefined;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    let hasRead = false;
    await win(engine, a, async () => {
      await server.clock.advanceAsync(9_000);
      expect(await request(b, "room:leave")).toEqual({ ok: true });
      // The progress is read before the match is saved, and the answer arrives after it.
      vi.spyOn(progress, "load").mockImplementationOnce(async (userId) => {
        const before = await load(userId);
        hasRead = true;
        await answered;
        return before;
      });
      const entering = enter(b, "room:create");
      await until(() => hasRead);
      await server.clock.advanceAsync(1_000);
      expect((await savedFor(b)).openedStages).toEqual([SECOND]);
      answer();
      // The new room starts on the stage the win opened.
      expect(await entering).toMatchObject({ levelId: SECOND, openStages: [FIRST, SECOND] });
    });
  });
});

describe("a saved result", () => {
  it("gives everybody the stars and says which stages opened for each", async () => {
    const [ahead, fresh, behind] = [await player(), await player(), await player()];
    await hasWon(ahead, 2, FIRST, SECOND);
    // Stars on a later stage, kept from a match they joined: they count once the gap closes.
    await hasWon(behind, 1, SECOND);

    const outcome = await save(result([ahead, fresh, behind], FIRST, 1));
    expect(outcome.openedStages).toEqual({
      [ahead.userId]: [],
      [fresh.userId]: [SECOND],
      [behind.userId]: [SECOND, THIRD],
    });

    const locked = await save(result([fresh], THIRD, 3));
    expect(locked.openedStages).toEqual({ [fresh.userId]: [] });
    expect((await profile(fresh)).openStages).toEqual([FIRST, SECOND]);
    expect((await profile(fresh)).levelProgress).toHaveLength(2);
  });

  it("opens nothing without a star, and nothing for an account with all stages open", async () => {
    const a = await player();
    expect((await save(result([a], FIRST, 0))).openedStages).toEqual({ [a.userId]: [] });
    expect((await profile(a)).openStages).toEqual([FIRST]);
    expect((await save(result([a], FIRST, 1), true)).openedStages).toEqual({ [a.userId]: [] });
  });

  it("opens nothing when it cannot be saved", async () => {
    const a = await player();
    const ghost: Player = { ...a, userId: randomUUID() };
    await expect(save(result([a, ghost], FIRST, 3))).rejects.toThrow();
    expect((await profile(a)).openStages).toEqual([FIRST]);
  });
});

describe("all stages open for one account", () => {
  it("is set and cleared for exactly that account and keeps the progress true", async () => {
    const a = await player("chosen@example.com");
    const b = await player("other@example.com");
    expect(await setAllStages(prisma, [" Chosen@Example.com ", "on"])).toEqual({
      exitCode: 0,
      message: "success: all stages on",
    });
    expect((await profile(a)).openStages).toEqual(listStages());
    expect((await profile(a)).levelProgress).toEqual([]);
    expect((await profile(b)).openStages).toEqual([FIRST]);

    const room = await enter(a, "room:create");
    // Still the first stage not won.
    expect(room).toMatchObject({ levelId: FIRST, openStages: listStages() });
    expect(await request(a, "room:setLevel", { levelId: THIRD })).toEqual({ ok: true });

    expect((await setAllStages(prisma, ["chosen@example.com", "off"])).exitCode).toBe(0);
    expect((await profile(a)).openStages).toEqual([FIRST]);
  });

  it("reports an unknown account and wrong arguments without repeating them", async () => {
    expect(await setAllStages(prisma, ["nobody@example.com", "on"])).toEqual({
      exitCode: 1,
      message: "no such account",
    });
    for (const args of [[], ["a@example.com"], ["a@example.com", "yes"], ["a", "on", "b"]]) {
      const { exitCode, message } = await setAllStages(prisma, args);
      expect(exitCode).toBe(2);
      expect(message).toContain("Usage");
      expect(message).not.toContain("example.com");
    }
  });

  it("runs as a command that never prints the address", () => {
    const databaseUrl = process.env.DATABASE_URL ?? "";
    assertTestDatabaseUrl(databaseUrl);
    const run = spawnSync(
      process.execPath,
      ["--import", "tsx", "src/cli/accountAllStages.ts", "nobody@example.com", "on"],
      {
        cwd: fileURLToPath(new URL("../../apps/server", import.meta.url)),
        env: { ...process.env, DATABASE_URL: databaseUrl },
        encoding: "utf8",
        timeout: 30_000,
      },
    );
    expect(run.status).toBe(1);
    expect(run.stdout.trim().split(/\r?\n/)).toEqual(["database: local", "no such account"]);
    expect(run.stderr).toBe("");
    // Starting a process takes far longer than a query, more on a busy machine.
  }, 40_000);
});

describe("with UNLOCK_ALL_STAGES", () => {
  it("opens everything for everybody", async () => {
    closeSockets(sockets.splice(0));
    await server.close();
    server = await startTestServer({ config: { unlockAllStages: true } });
    const a = await player();
    expect((await profile(a)).openStages).toEqual(listStages());
    const room = await enter(a, "room:create");
    expect(room.levelId).toBe(FIRST);
    expect(await request(a, "room:setLevel", { levelId: THIRD })).toEqual({ ok: true });
  });
});
