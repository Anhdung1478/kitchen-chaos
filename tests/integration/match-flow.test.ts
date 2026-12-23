import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  MatchResultSchema,
  MatchSavedSchema,
  MatchStartSchema,
  OkAckSchema,
  RoomAckSchema,
  RoomResyncAckSchema,
  roomServerPayloadSchemas,
  SnapshotSchema,
  type GameEvent,
  type InputMsg,
  type MatchStart,
  type RoomPhase,
  type RoomState,
  type Snapshot,
} from "../../packages/shared/src";
import { getLevel } from "../../packages/game-content/src";
import { createContentCatalog } from "../../apps/server/src/content/catalog";
import { FakeEngine } from "../../apps/server/src/match/fakeEngine";
import { GameCoreEngine } from "../../apps/server/src/match/gameCoreEngine";
import { getTestPrisma, resetDatabase } from "./helpers/db";
import {
  closeSockets,
  connectAsUser,
  connectSocket,
  emitAck,
  nextEvent,
  pendingEvents,
  settle,
  waitForDisconnect,
  type ClientSocket,
} from "./helpers/sockets";
import { startTestServer, type TestServer } from "./helpers/testServer";

const prisma = getTestPrisma();

let server: TestServer;
let engine: FakeEngine;
const sockets: ClientSocket[] = [];

interface Player {
  socket: ClientSocket;
  userId: string;
  /** The session cookie, for connecting the same account again. */
  cookie: string;
}

beforeEach(async () => {
  await resetDatabase(prisma);
  engine = new FakeEngine({ playTicks: 600, record: true });
  server = await startTestServer({ engine });
});

afterEach(async () => {
  closeSockets(sockets.splice(0));
  // A save in flight would race the next test's database reset.
  await until(() => server.realtime.saver.pendingCount() === 0);
  await server.close();
});

async function player(): Promise<Player> {
  const connected = await connectAsUser(server);
  sockets.push(connected.socket);
  expect(await nextEvent(connected.socket, "room:none")).toEqual({});
  return { socket: connected.socket, userId: connected.user.id, cookie: connected.cookie };
}

type Ack = { ok: boolean; code?: string; room?: RoomState; keyframe?: Snapshot };

const ACK_SCHEMAS = {
  "room:create": RoomAckSchema,
  "room:join": RoomAckSchema,
  "room:resync": RoomResyncAckSchema,
} as const;

async function ack(p: Player, event: string, payload: unknown = {}): Promise<Ack> {
  const raw = await emitAck<unknown>(p.socket, event, payload);
  const schema = ACK_SCHEMAS[event as keyof typeof ACK_SCHEMAS] ?? OkAckSchema;
  return schema.parse(raw) as Ack;
}

/** The next `room:state` with this phase; earlier states are skipped. */
async function statePhase(p: Player, phase: RoomPhase): Promise<RoomState> {
  for (;;) {
    const state = roomServerPayloadSchemas["room:state"].parse(
      await nextEvent(p.socket, "room:state"),
    );
    if (state.phase === phase) return state;
  }
}

/** Every payload of `event` already received and not taken yet, in order. */
async function takeAll<T>(socket: ClientSocket, event: string): Promise<T[]> {
  const taken: T[] = [];
  while (pendingEvents(socket).includes(event)) taken.push(await nextEvent<T>(socket, event));
  return taken;
}

/** The first `match:snap` at or after `tick`; earlier snapshots are skipped. */
async function snapAt(socket: ClientSocket, tick: number): Promise<Snapshot> {
  for (;;) {
    const snap = SnapshotSchema.parse(await nextEvent(socket, "match:snap"));
    if (snap.tick >= tick) return snap;
  }
}

/** Polls (in real time) until the condition holds. */
async function until(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error("condition not met in time");
    await settle(5);
  }
}

function currentMatch() {
  const match = engine.created.at(-1);
  if (match === undefined) throw new Error("no match created");
  return match;
}

/** The last broadcast tick that has run in the current match. */
function lastBroadcastTick(): number {
  return Math.floor(currentMatch().info().tick / 3) * 3;
}

function input(seq: number, fields: Partial<InputMsg> = {}): InputMsg {
  return { seq, mx: 0, my: 0, prep: false, ...fields };
}

/** A lobby with A (host) and B, both ready; every state event so far is drained. */
async function readyLobby(): Promise<{ a: Player; b: Player; code: string }> {
  const a = await player();
  const b = await player();
  const created = await ack(a, "room:create");
  const code = created.room?.code;
  if (code === undefined) throw new Error("room:create failed");
  expect((await ack(b, "room:join", { code })).ok).toBe(true);
  expect(await ack(a, "room:setReady", { ready: true })).toEqual({ ok: true });
  expect(await ack(b, "room:setReady", { ready: true })).toEqual({ ok: true });
  await settle(50);
  for (const p of [a, b]) await takeAll(p.socket, "room:state");
  return { a, b, code };
}

/** A started room: both players have their `match:start`. */
async function startedRoom(): Promise<{
  a: Player;
  b: Player;
  code: string;
  starts: [MatchStart, MatchStart];
}> {
  const { a, b, code } = await readyLobby();
  expect(await ack(a, "room:start")).toEqual({ ok: true });
  const starts: [MatchStart, MatchStart] = [
    MatchStartSchema.parse(await nextEvent(a.socket, "match:start")),
    MatchStartSchema.parse(await nextEvent(b.socket, "match:start")),
  ];
  return { a, b, code, starts };
}

describe("match flow", () => {
  it("plays a match: start, countdown, inputs from the slot owner only, interactions, end", async () => {
    const { a, b, code, starts } = await startedRoom();
    const room = server.services.rooms.get(code);
    for (const [i, start] of starts.entries()) {
      expect(start.matchId).toBe(room?.matchId);
      expect(start.playerCount).toBe(2);
      expect(start.players.map((p) => [p.slot, p.userId])).toEqual([
        [0, a.userId],
        [1, b.userId],
      ]);
      // Both accounts have the default look; the room gave the second player the next free one.
      expect(start.players.map((p) => p.chefId)).toEqual(["tomato", "basil"]);
      expect(start.keyframe.full).toBe(true);
      expect(start.keyframe.players.find((p) => p.vx !== undefined)?.slot).toBe(i);
    }
    const [startA] = starts;

    // An input during the countdown is ignored, and does not use up its seq.
    a.socket.emit("match:input", input(startA.keyframe.ack + 1, { mx: 1 }));
    await settle(100);
    expect(currentMatch().calls.queued).toEqual([]);

    await server.clock.advanceAsync(3100); // past tick 181
    await statePhase(a, "playing");
    await statePhase(b, "playing");
    const before = await snapAt(a.socket, lastBroadcastTick());
    expect(before.ack).toBe(0);
    const startX = before.players.find((p) => p.slot === 0)?.x ?? Number.NaN;

    // A walks right for ten ticks.
    for (let seq = startA.keyframe.ack + 1; seq <= startA.keyframe.ack + 10; seq += 1) {
      a.socket.emit("match:input", input(seq, { mx: 1 }));
    }
    await until(() => currentMatch().calls.queued.length === 10);
    expect(currentMatch().calls.queued.every(([slot]) => slot === 0)).toBe(true);

    // A logged-in user who is not in the room changes nothing.
    const c = await player();
    c.socket.emit("match:input", input(11, { mx: -1 }));
    await settle(100);
    expect(currentMatch().calls.queued).toHaveLength(10);

    await server.clock.advanceAsync(200);
    const tick = lastBroadcastTick();
    const seenByA = await snapAt(a.socket, tick);
    expect(seenByA.ack).toBe(10);
    expect(seenByA.players.find((p) => p.slot === 0)?.x).toBe(startX + 100);
    const seenByB = await snapAt(b.socket, seenByA.tick);
    expect(seenByB.tick).toBe(seenByA.tick);
    const aInB = seenByB.players.find((p) => p.slot === 0);
    expect(aInB?.x).toBe(startX + 100);
    expect(aInB?.vx).toBeUndefined();

    // Simultaneous interactions: slot 0 wins, only B hears the rejection.
    await settle(50);
    for (const p of [a, b]) await takeAll(p.socket, "match:events");
    a.socket.emit("match:input", input(11, { interact: true }));
    b.socket.emit("match:input", input(1, { interact: true }));
    await until(() => currentMatch().calls.queued.length === 12);
    await server.clock.advanceAsync(50); // at least one tick (loop wake-ups come every 4 ms)
    await settle(150);
    const eventsA = (await takeAll<GameEvent[]>(a.socket, "match:events")).flat();
    const eventsB = (await takeAll<GameEvent[]>(b.socket, "match:events")).flat();
    for (const events of [eventsA, eventsB]) {
      expect(events.filter((e) => e.e === "pickup")).toEqual([{ e: "pickup", slot: 0, itemId: 1 }]);
    }
    expect(eventsA.filter((e) => e.e === "interactRejected")).toEqual([]);
    expect(eventsB.filter((e) => e.e === "interactRejected")).toEqual([
      { e: "interactRejected", slot: 1, reason: "taken" },
    ]);

    // After the play time the match ends for both.
    await server.clock.advanceAsync(10_000);
    for (const p of [a, b]) {
      const result = MatchResultSchema.parse(await nextEvent(p.socket, "match:end"));
      expect(result.matchId).toBe(startA.matchId);
      await statePhase(p, "results");
    }
    expect(server.services.rooms.get(code)?.phase).toBe("results");
  });

  it("restarts and goes back to the lobby only for the host", async () => {
    const { a, b, starts } = await startedRoom();
    await server.clock.advanceAsync(13_100);
    for (const p of [a, b]) {
      await nextEvent(p.socket, "match:end");
      await statePhase(p, "results");
    }

    expect(await ack(b, "room:restart")).toEqual({ ok: false, code: "not_host" });
    expect(await ack(a, "room:restart")).toEqual({ ok: true });
    const restarts = [
      MatchStartSchema.parse(await nextEvent(a.socket, "match:start")),
      MatchStartSchema.parse(await nextEvent(b.socket, "match:start")),
    ];
    for (const restart of restarts) {
      expect(restart.matchId).not.toBe(starts[0].matchId);
      expect(restart.matchId).toBe(restarts[0]?.matchId);
    }

    await server.clock.advanceAsync(13_100);
    for (const p of [a, b]) {
      expect(MatchResultSchema.parse(await nextEvent(p.socket, "match:end")).matchId).toBe(
        restarts[0]?.matchId,
      );
      await statePhase(p, "results");
    }
    // Ruling: only the host can go back to the lobby or play again.
    expect(await ack(b, "room:backToLobby")).toEqual({ ok: false, code: "not_host" });
    expect(await ack(a, "room:backToLobby")).toEqual({ ok: true });
    for (const p of [a, b]) {
      const lobby = await statePhase(p, "lobby");
      expect(lobby.players.every((x) => !x.ready)).toBe(true);
      expect(lobby.matchId).toBeNull();
    }
  });

  it("answers room:resync with a keyframe during a match only", async () => {
    const { a, b } = await readyLobby();
    const inLobby = await ack(a, "room:resync");
    expect(inLobby.ok).toBe(true);
    expect(inLobby.room?.phase).toBe("lobby");
    expect(inLobby.keyframe).toBeUndefined();

    expect(await ack(a, "room:start")).toEqual({ ok: true });
    await nextEvent(b.socket, "match:start");
    await server.clock.advanceAsync(3100);
    await statePhase(b, "playing");
    const during = await ack(b, "room:resync");
    expect(during.ok).toBe(true);
    expect(during.room?.phase).toBe("playing");
    expect(during.keyframe?.full).toBe(true);
    expect(during.keyframe?.tick).toBe(currentMatch().info().tick);
  });

  it("leaves no timer behind when the server closes during a match", async () => {
    await startedRoom();
    await server.clock.advanceAsync(3100);
    expect(currentMatch().info().phase).toBe("playing");
    expect(server.clock.pendingTimers()).toBeGreaterThan(0);
    await server.close();
    expect(server.clock.pendingTimers()).toBe(0);
  });
});

describe("a match of one player", () => {
  it("starts from an empty lobby without a ready flag, is saved, and can be played again", async () => {
    const a = await player();
    const code = (await ack(a, "room:create")).room?.code;
    expect(await ack(a, "room:start")).toEqual({ ok: true });
    const start = MatchStartSchema.parse(await nextEvent(a.socket, "match:start"));
    expect(start.playerCount).toBe(1);
    expect(start.players.map((p) => [p.slot, p.userId])).toEqual([[0, a.userId]]);

    await server.clock.advanceAsync(13_100);
    const result = MatchResultSchema.parse(await nextEvent(a.socket, "match:end"));
    expect(result.playerCount).toBe(1);
    expect(result.players.map((p) => p.userId)).toEqual([a.userId]);
    await statePhase(a, "results");
    const saved = MatchSavedSchema.parse(await nextEvent(a.socket, "match:saved"));
    expect(saved.matchId).toBe(start.matchId);
    expect(Object.keys(saved.personalBests)).toEqual([a.userId]);
    expect(await prisma.match.findUnique({ where: { id: start.matchId } })).toMatchObject({
      playerCount: 1,
      finalScore: result.score,
    });

    expect(await ack(a, "room:restart")).toEqual({ ok: true });
    const again = MatchStartSchema.parse(await nextEvent(a.socket, "match:start"));
    expect(again.matchId).not.toBe(start.matchId);
    expect(again.playerCount).toBe(1);
    expect(server.services.rooms.get(code ?? "")?.players()).toHaveLength(1);
  });

  it("asks for ready flags again once a second player has joined", async () => {
    const a = await player();
    const b = await player();
    const code = (await ack(a, "room:create")).room?.code;
    expect((await ack(b, "room:join", { code })).ok).toBe(true);
    expect(await ack(a, "room:start")).toEqual({ ok: false, code: "players_not_ready" });
  });

  it("goes on while its only player is away, and gives them their match back", async () => {
    const a = await player();
    const code = (await ack(a, "room:create")).room?.code ?? "";
    expect(await ack(a, "room:start")).toEqual({ ok: true });
    const start = MatchStartSchema.parse(await nextEvent(a.socket, "match:start"));
    await server.clock.advanceAsync(3100);
    await statePhase(a, "playing");

    a.socket.close();
    await until(() => server.services.rooms.get(code)?.player(a.userId)?.connected === false);
    await server.clock.advanceAsync(3000);
    expect(server.services.rooms.get(code)?.phase).toBe("playing");

    const socket = await connectSocket(server, { cookie: a.cookie });
    sockets.push(socket);
    const back = MatchStartSchema.parse(await nextEvent(socket, "match:start"));
    expect(back.matchId).toBe(start.matchId);
    expect(back.keyframe.full).toBe(true);
    expect(back.keyframe.tick).toBeGreaterThan(start.keyframe.tick);

    await server.clock.advanceAsync(10_000);
    const result = MatchResultSchema.parse(await nextEvent(socket, "match:end"));
    expect(result.players.map((p) => p.userId)).toEqual([a.userId]);
  });

  it("closes the room when its only player stays away for a minute", async () => {
    const a = await player();
    const code = (await ack(a, "room:create")).room?.code ?? "";
    expect(await ack(a, "room:start")).toEqual({ ok: true });
    a.socket.close();
    await until(() => server.services.rooms.get(code)?.player(a.userId)?.connected === false);
    await server.clock.advanceAsync(60_000);
    expect(server.services.rooms.get(code)).toBeUndefined();
  });
});

describe("disconnect and rejoin", () => {
  /** Ticks in ten minutes of play. */
  const TEN_MINUTES_TICKS = 10 * 60 * 60;

  /** Replaces this test's server with one whose matches last `playTicks`. */
  async function useEngine(playTicks: number): Promise<void> {
    closeSockets(sockets.splice(0));
    await server.close();
    engine = new FakeEngine({ playTicks, record: true });
    server = await startTestServer({ engine });
  }

  /** The same account on a new socket (an old socket still open is replaced). */
  async function reconnect(p: Player): Promise<Player> {
    const socket = await connectSocket(server, { cookie: p.cookie });
    sockets.push(socket);
    return { ...p, socket };
  }

  /** Closes the client's transport underneath Socket.IO, as a network drop does. */
  function dropTransport(p: Player): void {
    (p.socket.io.engine as unknown as { close(): void }).close();
  }

  /** The next `room:state` for which `test` holds; earlier states are skipped. */
  async function stateWhere(p: Player, test: (state: RoomState) => boolean): Promise<RoomState> {
    for (;;) {
      const state = roomServerPayloadSchemas["room:state"].parse(
        await nextEvent(p.socket, "room:state"),
      );
      if (test(state)) return state;
    }
  }

  function connectedIn(state: RoomState, userId: string): boolean | undefined {
    return state.players.find((p) => p.userId === userId)?.connected;
  }

  /** The first game event for which `test` holds, from the next `match:events` on. */
  async function eventWhere(p: Player, test: (event: GameEvent) => boolean): Promise<GameEvent> {
    for (;;) {
      const found = (await nextEvent<GameEvent[]>(p.socket, "match:events")).find(test);
      if (found !== undefined) return found;
    }
  }

  function xOf(snap: Snapshot, slot: number): number {
    return snap.players.find((p) => p.slot === slot)?.x ?? Number.NaN;
  }

  /** Sends seq `from`..`to` walking right and waits until the engine has them all. */
  async function walk(p: Player, slot: number, from: number, to: number): Promise<void> {
    const queuedFor = (): number =>
      currentMatch().calls.queued.filter(([queuedSlot]) => queuedSlot === slot).length;
    const before = queuedFor();
    for (let seq = from; seq <= to; seq += 1) p.socket.emit("match:input", input(seq, { mx: 1 }));
    await until(() => queuedFor() === before + to - from + 1);
  }

  /** A started room in play (past tick 181). */
  async function playingRoom(): Promise<{ a: Player; b: Player; code: string }> {
    const { a, b, code } = await startedRoom();
    await server.clock.advanceAsync(3100);
    await statePhase(a, "playing");
    await statePhase(b, "playing");
    return { a, b, code };
  }

  it("brings a player back after a transport drop: playerLeft, then match:start with their keyframe, playerBack once, and inputs move the chef again", async () => {
    const { a, b } = await playingRoom();
    const startX = xOf(await snapAt(a.socket, lastBroadcastTick()), 1);
    await walk(b, 1, 1, 5);
    await server.clock.advanceAsync(200);
    expect(xOf(await snapAt(a.socket, lastBroadcastTick()), 1)).toBe(startX + 50);

    dropTransport(b);
    const away = await stateWhere(a, (s) => connectedIn(s, b.userId) === false);
    expect(away.phase).toBe("playing");
    expect(currentMatch().calls.connected).toEqual([[1, false]]);
    await server.clock.advanceAsync(50);
    expect(await eventWhere(a, (e) => e.e === "playerLeft")).toEqual({ e: "playerLeft", slot: 1 });
    // A keeps receiving snapshots.
    await server.clock.advanceAsync(100);
    const during = await snapAt(a.socket, lastBroadcastTick());
    expect(during.tick).toBe(lastBroadcastTick());
    await settle(50);
    await takeAll(a.socket, "match:events");

    const back = await reconnect(b);
    const state = await stateWhere(back, (s) => connectedIn(s, b.userId) === true);
    expect(state.phase).toBe("playing");
    const start = MatchStartSchema.parse(await nextEvent(back.socket, "match:start"));
    expect(start.players.find((p) => p.userId === b.userId)?.slot).toBe(1);
    expect(start.keyframe.full).toBe(true);
    expect(start.keyframe.tick).toBe(currentMatch().info().tick);
    expect(start.keyframe.ack).toBe(5);
    const own = start.keyframe.players.filter((p) => p.vx !== undefined);
    expect(own.map((p) => p.slot)).toEqual([1]);
    expect(own[0]?.x).toBe(startX + 50);
    expect(currentMatch().calls.connected).toEqual([
      [1, false],
      [1, true],
    ]);

    await walk(back, 1, start.keyframe.ack + 1, start.keyframe.ack + 10);
    await server.clock.advanceAsync(300);
    const moved = await snapAt(back.socket, lastBroadcastTick());
    expect(moved.ack).toBe(15);
    expect(xOf(moved, 1)).toBe(startX + 150);
    expect(xOf(await snapAt(a.socket, moved.tick), 1)).toBe(startX + 150);
    await settle(50);
    const seenByA = (await takeAll<GameEvent[]>(a.socket, "match:events")).flat();
    expect(seenByA.filter((e) => e.e === "playerBack")).toEqual([{ e: "playerBack", slot: 1 }]);
  });

  it("takes over the slot on a page reload: session:replaced, match:start, no playerLeft or playerBack", async () => {
    const { a, b } = await playingRoom();
    const startX = xOf(await snapAt(a.socket, lastBroadcastTick()), 1);
    await walk(b, 1, 1, 5);
    await server.clock.advanceAsync(200);
    await settle(50);
    await takeAll(a.socket, "match:events");

    const reloaded = await reconnect(b);
    expect(await nextEvent(b.socket, "session:replaced")).toEqual({});
    await waitForDisconnect(b.socket);
    const state = await stateWhere(reloaded, (s) => connectedIn(s, b.userId) === true);
    expect(state.phase).toBe("playing");
    const start = MatchStartSchema.parse(await nextEvent(reloaded.socket, "match:start"));
    expect(start.keyframe.full).toBe(true);
    expect(start.keyframe.ack).toBe(5);
    expect(start.keyframe.players.filter((p) => p.vx !== undefined).map((p) => p.slot)).toEqual([
      1,
    ]);
    // The new page starts its input numbers again; the others see no leave and no return.
    expect(currentMatch().calls.connected).toEqual([[1, true]]);

    await walk(reloaded, 1, start.keyframe.ack + 1, start.keyframe.ack + 10);
    await server.clock.advanceAsync(300);
    const moved = await snapAt(reloaded.socket, lastBroadcastTick());
    expect(moved.ack).toBe(15);
    expect(xOf(moved, 1)).toBe(startX + 150);
    await settle(50);
    const seenByA = (await takeAll<GameEvent[]>(a.socket, "match:events")).flat();
    expect(seenByA.filter((e) => e.e === "playerLeft" || e.e === "playerBack")).toEqual([]);
  });

  it("tells a user with no slot room:none {} and nothing else", async () => {
    const connected = await connectAsUser(server);
    sockets.push(connected.socket);
    const none = await nextEvent(connected.socket, "room:none");
    expect(roomServerPayloadSchemas["room:none"].parse(none)).toEqual({});
    await settle(100);
    expect(pendingEvents(connected.socket)).toEqual([]);
    const c: Player = { socket: connected.socket, userId: connected.user.id, cookie: "" };
    expect(await ack(c, "room:resync")).toEqual({ ok: false, code: "not_in_room" });
  });

  it("removes a player who is disconnected at the start; they come back to room:none", async () => {
    const a = await player();
    const b = await player();
    const c = await player();
    const code = (await ack(a, "room:create")).room?.code;
    expect((await ack(b, "room:join", { code })).ok).toBe(true);
    expect((await ack(c, "room:join", { code })).ok).toBe(true);
    expect(await ack(a, "room:setReady", { ready: true })).toEqual({ ok: true });
    expect(await ack(b, "room:setReady", { ready: true })).toEqual({ ok: true });
    c.socket.close();
    await stateWhere(a, (s) => connectedIn(s, c.userId) === false);
    expect(await ack(a, "room:start")).toEqual({ ok: true });
    const countdown = await statePhase(a, "countdown");
    expect(countdown.players.map((p) => p.userId)).toEqual([a.userId, b.userId]);
    expect(MatchStartSchema.parse(await nextEvent(a.socket, "match:start")).playerCount).toBe(2);

    const back = await reconnect(c);
    expect(await nextEvent(back.socket, "room:none")).toEqual({});
    await settle(100);
    expect(pendingEvents(back.socket)).toEqual([]);
  });

  it("refuses a third account joining the running match", async () => {
    const { code } = await startedRoom();
    const c = await player();
    expect(await ack(c, "room:join", { code })).toEqual({ ok: false, code: "match_in_progress" });
  });

  it("holds a disconnected player's slot through a long match; back to the lobby removes them", async () => {
    await useEngine(TEN_MINUTES_TICKS + 3600);
    const { a, b, code } = await startedRoom();
    b.socket.close();
    await stateWhere(a, (s) => connectedIn(s, b.userId) === false);
    await server.clock.advanceAsync(10 * 60_000);
    expect(server.services.rooms.get(code)?.player(b.userId)?.connected).toBe(false);

    currentMatch().finishNow();
    await server.clock.advanceAsync(50);
    const result = MatchResultSchema.parse(await nextEvent(a.socket, "match:end"));
    expect(result.players.map((p) => p.userId)).toEqual([a.userId, b.userId]);
    const results = await statePhase(a, "results");
    expect(results.players.map((p) => p.userId)).toEqual([a.userId, b.userId]);
    expect(await ack(a, "room:restart")).toEqual({ ok: false, code: "not_enough_players" });
    expect(await ack(a, "room:backToLobby")).toEqual({ ok: true });
    const lobby = await statePhase(a, "lobby");
    expect(lobby.players.map((p) => p.userId)).toEqual([a.userId]);
  }, 60_000);

  it("does not start without a guest who is reloading; once their slot is free the host starts alone", async () => {
    const { a, b } = await readyLobby();
    b.socket.close();
    await stateWhere(a, (s) => connectedIn(s, b.userId) === false);
    expect(await ack(a, "room:start")).toEqual({ ok: false, code: "not_enough_players" });

    // Back in time: the guest is still in the room and plays the match.
    const back = await reconnect(b);
    await stateWhere(a, (s) => connectedIn(s, b.userId) === true);
    expect(await ack(back, "room:setReady", { ready: true })).toEqual({ ok: true });
    expect(await ack(a, "room:start")).toEqual({ ok: true });
    for (const p of [a, back]) {
      expect(MatchStartSchema.parse(await nextEvent(p.socket, "match:start")).playerCount).toBe(2);
    }
    await server.clock.advanceAsync(13_100);
    await statePhase(a, "results");

    // The same reload on the results screen: Play again waits for the guest too.
    back.socket.close();
    await stateWhere(a, (s) => connectedIn(s, b.userId) === false);
    expect(await ack(a, "room:restart")).toEqual({ ok: false, code: "not_enough_players" });
    const again = await reconnect(b);
    await stateWhere(a, (s) => connectedIn(s, b.userId) === true);
    expect(await ack(a, "room:backToLobby")).toEqual({ ok: true });
    await statePhase(a, "lobby");

    // Away for longer than the hold: the slot is free, and the host starts at once, not ready.
    again.socket.close();
    await stateWhere(a, (s) => connectedIn(s, b.userId) === false);
    await server.clock.advanceAsync(20_000);
    await stateWhere(a, (s) => !s.players.some((p) => p.userId === b.userId));
    expect(await ack(a, "room:start")).toEqual({ ok: true });
    const solo = MatchStartSchema.parse(await nextEvent(a.socket, "match:start"));
    expect(solo.players.map((p) => p.userId)).toEqual([a.userId]);
  });

  it("drops a player still disconnected when the host plays again", async () => {
    const a = await player();
    const b = await player();
    const c = await player();
    const code = (await ack(a, "room:create")).room?.code;
    for (const p of [b, c]) expect((await ack(p, "room:join", { code })).ok).toBe(true);
    for (const p of [a, b, c]) {
      expect(await ack(p, "room:setReady", { ready: true })).toEqual({ ok: true });
    }
    expect(await ack(a, "room:start")).toEqual({ ok: true });
    for (const p of [a, b]) await nextEvent(p.socket, "match:start");
    c.socket.close();
    await stateWhere(a, (s) => connectedIn(s, c.userId) === false);
    await server.clock.advanceAsync(13_100);
    const result = MatchResultSchema.parse(await nextEvent(a.socket, "match:end"));
    expect(result.players.map((p) => p.userId)).toEqual([a.userId, b.userId, c.userId]);
    await statePhase(a, "results");

    expect(await ack(a, "room:restart")).toEqual({ ok: true });
    const countdown = await statePhase(a, "countdown");
    expect(countdown.players.map((p) => p.userId)).toEqual([a.userId, b.userId]);
    const restart = MatchStartSchema.parse(await nextEvent(a.socket, "match:start"));
    expect(restart.playerCount).toBe(2);
  });

  it("holds a lobby slot for 20 s: back in time keeps it, later frees it, and the host role moves on", async () => {
    const { a, b, code } = await readyLobby();
    b.socket.close();
    await stateWhere(a, (s) => connectedIn(s, b.userId) === false);
    await server.clock.advanceAsync(10_000);
    const back = await reconnect(b);
    const kept = await stateWhere(back, (s) => connectedIn(s, b.userId) === true);
    expect(kept.phase).toBe("lobby");
    expect(kept.players.find((p) => p.userId === b.userId)?.slot).toBe(1);
    await settle(100);
    expect(pendingEvents(back.socket).filter((e) => e.startsWith("match:"))).toEqual([]);

    back.socket.close();
    await stateWhere(a, (s) => connectedIn(s, b.userId) === false);
    await server.clock.advanceAsync(20_000);
    const freed = await stateWhere(a, (s) => !s.players.some((p) => p.userId === b.userId));
    expect(freed.players.map((p) => p.userId)).toEqual([a.userId]);

    const again = await reconnect(b);
    expect(await nextEvent(again.socket, "room:none")).toEqual({});
    expect((await ack(again, "room:join", { code })).ok).toBe(true);
    a.socket.close();
    await stateWhere(again, (s) => connectedIn(s, a.userId) === false);
    await server.clock.advanceAsync(20_000);
    const migrated = await stateWhere(again, (s) => s.hostUserId === b.userId);
    expect(migrated.players.map((p) => p.userId)).toEqual([b.userId]);
  });

  it("abandons a match nobody is connected to after 60 s: no match:end, and only room:none afterwards", async () => {
    await useEngine(TEN_MINUTES_TICKS);
    const { a, b, code } = await startedRoom();
    const endedSpy: unknown[] = [];
    server.realtime.matches.onMatchEnded((info) => endedSpy.push(info));
    await server.clock.advanceAsync(3100);
    const runner = server.realtime.matches.runnerFor(code);
    expect(runner?.running).toBe(true);
    a.socket.close();
    b.socket.close();
    await until(() => server.services.rooms.get(code)?.connectedPlayers().length === 0);
    await server.clock.advanceAsync(60_000);
    expect(server.services.rooms.get(code)).toBeUndefined();
    expect(runner?.running).toBe(false);
    for (const p of [a, b]) expect(pendingEvents(p.socket)).not.toContain("match:end");
    // The checks above run on closed sockets; these can fail: no result was ever produced.
    expect(server.realtime.matches.lastResult(code)).toBeUndefined();
    expect(endedSpy).toEqual([]);

    const back = await reconnect(a);
    expect(await nextEvent(back.socket, "room:none")).toEqual({});
    await settle(100);
    expect(pendingEvents(back.socket)).toEqual([]);
  }, 30_000);

  it("removes a leaver's chef: playerLeft, no slot 1 in later snapshots, room:none on return, still in the result", async () => {
    const { a, b } = await playingRoom();
    await settle(50);
    await takeAll(a.socket, "match:events");
    expect(await ack(b, "room:leave")).toEqual({ ok: true });
    expect(currentMatch().calls.removed).toEqual([1]);
    await server.clock.advanceAsync(100);
    expect(await eventWhere(a, (e) => e.e === "playerLeft")).toEqual({ e: "playerLeft", slot: 1 });
    const later = await snapAt(a.socket, lastBroadcastTick());
    expect(later.players.map((p) => p.slot)).toEqual([0]);
    await settle(50);
    await takeAll(b.socket, "match:snap");
    await server.clock.advanceAsync(200);
    await settle(100);
    expect(pendingEvents(b.socket)).not.toContain("match:snap");

    const back = await reconnect(b);
    expect(await nextEvent(back.socket, "room:none")).toEqual({});
    await settle(100);
    expect(pendingEvents(back.socket)).toEqual([]);

    currentMatch().finishNow();
    await server.clock.advanceAsync(50);
    const result = MatchResultSchema.parse(await nextEvent(a.socket, "match:end"));
    expect(result.players.map((p) => p.userId)).toEqual([a.userId, b.userId]);
  });

  it("sends a leaver nothing more from the match after they create another room", async () => {
    const { b } = await playingRoom();
    expect(await ack(b, "room:leave")).toEqual({ ok: true });
    expect((await ack(b, "room:create")).ok).toBe(true);
    await settle(50);
    await takeAll(b.socket, "match:snap");
    await takeAll(b.socket, "match:events");
    await server.clock.advanceAsync(500);
    await settle(150);
    expect(pendingEvents(b.socket).filter((e) => e.startsWith("match:"))).toEqual([]);
  });

  it("resends the result, then match:saved, to a player who reloads in the results phase", async () => {
    const { b, starts } = await startedRoom();
    await server.clock.advanceAsync(13_100);
    const ended = MatchResultSchema.parse(await nextEvent(b.socket, "match:end"));
    await statePhase(b, "results");
    await until(() => server.realtime.saver.outcomeFor(starts[1].matchId) !== undefined);

    const reloaded = await reconnect(b);
    await until(() => pendingEvents(reloaded.socket).includes("match:saved"));
    expect(pendingEvents(reloaded.socket)).toEqual(["room:state", "match:end", "match:saved"]);
    expect((await stateWhere(reloaded, () => true)).phase).toBe("results");
    expect(MatchResultSchema.parse(await nextEvent(reloaded.socket, "match:end"))).toEqual(ended);
    const saved = MatchSavedSchema.parse(await nextEvent(reloaded.socket, "match:saved"));
    expect(saved.matchId).toBe(ended.matchId);
  });
});

describe("saving", () => {
  it("saves the result when the match ends and sends match:saved to both players", async () => {
    const { a, b, code } = await readyLobby();
    const launchedAt = server.clock.now();
    expect(await ack(a, "room:start")).toEqual({ ok: true });
    for (const p of [a, b]) await nextEvent(p.socket, "match:start");
    const matchId = server.services.rooms.get(code)?.matchId ?? "";
    await server.clock.advanceAsync(13_100);

    for (const p of [a, b]) {
      const saved = MatchSavedSchema.parse(await nextEvent(p.socket, "match:saved"));
      expect(saved.matchId).toBe(matchId);
      expect(Object.keys(saved.personalBests).sort()).toEqual([a.userId, b.userId].sort());
      expect(pendingEvents(p.socket)).not.toContain("match:saved");
    }

    const row = await prisma.match.findUnique({
      where: { id: matchId },
      include: { participants: true },
    });
    expect(row?.startedAt.getTime()).toBe(launchedAt);
    const ended = server.realtime.matches.runnerFor(code)?.endedAt;
    expect(row?.endedAt.getTime()).toBe(ended?.getTime());
    expect(row?.endedAt.getTime()).toBeGreaterThan(launchedAt);
    expect(row?.endedAt.getTime()).toBeLessThanOrEqual(server.clock.now());
    expect(row?.participants.map((x) => x.userId).sort()).toEqual([a.userId, b.userId].sort());
    expect(await prisma.match.count()).toBe(1);
  });

  it("writes no Match row for a match that was abandoned", async () => {
    closeSockets(sockets.splice(0));
    await server.close();
    engine = new FakeEngine({ playTicks: 10 * 60 * 60, record: true });
    server = await startTestServer({ engine });
    const { a, b, code } = await startedRoom();
    await server.clock.advanceAsync(3100);
    a.socket.close();
    b.socket.close();
    await until(() => server.services.rooms.get(code)?.connectedPlayers().length === 0);
    await server.clock.advanceAsync(60_000);
    expect(server.services.rooms.get(code)).toBeUndefined();
    await settle(100);
    expect(await prisma.match.count()).toBe(0);
    expect(server.realtime.saver.pendingCount()).toBe(0);
  }, 30_000);

  it("leaves no timer behind after a normal match and a close", async () => {
    const { a, b } = await startedRoom();
    await server.clock.advanceAsync(13_100);
    for (const p of [a, b]) await nextEvent(p.socket, "match:saved");
    await server.close();
    expect(server.clock.pendingTimers()).toBe(0);
    expect(server.realtime.saver.pendingCount()).toBe(0);
  });
});

describe("real engine", () => {
  beforeEach(async () => {
    closeSockets(sockets.splice(0));
    await server.close();
    server = await startTestServer({
      engine: new GameCoreEngine({ matchSecondsOverride: 5 }),
      catalog: createContentCatalog("test"),
    });
  });

  /** The next snapshot for which the condition holds; earlier ones are skipped. */
  async function snapWhere(p: Player, ok: (snap: Snapshot) => boolean): Promise<Snapshot> {
    for (;;) {
      const snap = SnapshotSchema.parse(await nextEvent(p.socket, "match:snap"));
      if (ok(snap)) return snap;
    }
  }

  it("runs a match on test-kitchen: inputs are acknowledged, then match:end and match:saved", async () => {
    const a = await player();
    const b = await player();
    const created = await ack(a, "room:create");
    const code = created.room?.code ?? "";
    expect((await ack(b, "room:join", { code })).ok).toBe(true);
    expect(await ack(a, "room:setLevel", { levelId: "test-kitchen" })).toEqual({ ok: true });
    expect(await ack(a, "room:setReady", { ready: true })).toEqual({ ok: true });
    expect(await ack(b, "room:setReady", { ready: true })).toEqual({ ok: true });
    expect(await ack(a, "room:start")).toEqual({ ok: true });
    const starts = [
      MatchStartSchema.parse(await nextEvent(a.socket, "match:start")),
      MatchStartSchema.parse(await nextEvent(b.socket, "match:start")),
    ];
    for (const start of starts) {
      expect(start.levelId).toBe("test-kitchen");
      expect(start.keyframe.full).toBe(true);
      expect(start.keyframe.players).toHaveLength(2);
    }
    const [startA] = starts;
    if (startA === undefined) throw new Error("no match:start");
    const startX = startA.keyframe.players.find((p) => p.slot === 0)?.x ?? Number.NaN;

    await server.clock.advanceAsync(3100); // past tick 181
    await statePhase(a, "playing");
    const base = startA.keyframe.ack;
    for (let seq = base + 1; seq <= base + 30; seq += 1) {
      a.socket.emit("match:input", input(seq, { mx: 1 }));
      await server.clock.advanceAsync(17);
    }
    await server.clock.advanceAsync(100);
    const moved = await snapWhere(a, (snap) => snap.ack === base + 30);
    const own = moved.players.find((p) => p.slot === 0);
    expect(own?.x).not.toBe(startX);

    const runner = server.realtime.matches.runnerFor(code);
    if (runner === undefined) throw new Error("no runner");
    // The match ends 5 s (the override) of play after startsAtTick; add a second.
    const endsAtTick = runner.matchStartFor(0).startsAtTick + 5 * 60;
    const ticksLeft =
      endsAtTick - Math.floor(((server.clock.now() - runner.startedAt.getTime()) * 60) / 1000);
    await server.clock.advanceAsync((Math.max(ticksLeft, 0) / 60) * 1000 + 1000);
    for (const p of [a, b]) {
      const result = MatchResultSchema.parse(await nextEvent(p.socket, "match:end"));
      expect(result.players.map((x) => x.userId)).toEqual([a.userId, b.userId]);
    }
    for (const p of [a, b]) {
      const saved = MatchSavedSchema.parse(await nextEvent(p.socket, "match:saved"));
      expect(saved.matchId).toBe(starts[0]?.matchId);
    }
    const row = await prisma.match.findUnique({
      where: { id: startA.matchId },
      include: { participants: true },
    });
    expect(row?.levelId).toBe("test-kitchen");
    expect(row?.participants.map((x) => x.userId).sort()).toEqual([a.userId, b.userId].sort());
  }, 30_000);

  it("two chefs pressing E at the same pot in one tick: the lower slot gets it, the other is refused, and both clients agree", async () => {
    const a = await player();
    const b = await player();
    const code = (await ack(a, "room:create")).room?.code ?? "";
    expect((await ack(b, "room:join", { code })).ok).toBe(true);
    expect(await ack(a, "room:setLevel", { levelId: "test-kitchen" })).toEqual({ ok: true });
    expect(await ack(a, "room:setReady", { ready: true })).toEqual({ ok: true });
    expect(await ack(b, "room:setReady", { ready: true })).toEqual({ ok: true });
    expect(await ack(a, "room:start")).toEqual({ ok: true });
    const startA = MatchStartSchema.parse(await nextEvent(a.socket, "match:start"));
    const startB = MatchStartSchema.parse(await nextEvent(b.socket, "match:start"));
    // test-kitchen has one pot, on the stove at tile (3, 1): the only item that can be contested.
    expect(startA.keyframe.items?.map((item) => item.def)).toEqual(["pot"]);
    await server.clock.advanceAsync(3100);
    await statePhase(a, "playing");

    // One input per client per tick, each followed by 17 ms, so the input budget drops none.
    // Slot 0 (starts at tile (2, 2)) walks east, then north; slot 1 (starts at (4, 3)) walks north
    // along column 4, then west. Both end up next to the stove, facing it: slot 0 below it, slot 1
    // to its right.
    let seq = startA.keyframe.ack;
    const step = async (
      mine: Partial<InputMsg>,
      theirs: Partial<InputMsg>,
      extra?: { settle: boolean },
    ): Promise<void> => {
      seq += 1;
      a.socket.emit("match:input", input(seq, mine));
      b.socket.emit("match:input", input(seq, theirs));
      if (extra?.settle === true) await settle(50);
      await server.clock.advanceAsync(17);
    };
    for (let tick = 0; tick < 36; tick += 1) {
      await step(tick < 10 ? { mx: 1 } : { my: -1 }, tick < 30 ? { my: -1 } : { mx: -1 });
    }
    for (let tick = 0; tick < 20; tick += 1) await step({ my: -1 }, { mx: -1 });
    await server.clock.advanceAsync(200);
    const placed = await snapWhere(a, (snap) => snap.ack >= seq);
    const where = (slot: number) => placed.players.find((p) => p.slot === slot);
    // Slot 0 stands in tile (3, 2) looking north; slot 1 in tile (4, 1) looking west.
    expect([Math.floor((where(0)?.x ?? 0) / 100), Math.floor((where(0)?.y ?? 0) / 100)]).toEqual([
      3, 2,
    ]);
    expect(where(0)?.facing).toBe(192);
    expect([Math.floor((where(1)?.x ?? 0) / 100), Math.floor((where(1)?.y ?? 0) / 100)]).toEqual([
      4, 1,
    ]);
    expect(where(1)?.facing).toBe(128);
    for (const p of [a, b]) await takeAll(p.socket, "match:events");

    // Both press E in the same tick. The clock is manual, so no tick runs between the two emits:
    // the server's tick counter is the same before the first emit and after both inputs have
    // arrived, and the next tick that runs finds both in its queue.
    const runner = server.realtime.matches.runnerFor(code);
    if (runner === undefined) throw new Error("no runner");
    const tickNow = (): number => runner.matchStartFor(0).keyframe.tick;
    const tickBefore = tickNow();
    seq += 1;
    a.socket.emit("match:input", input(seq, { interact: true }));
    // (A clock advance here would put the two presses in different ticks.)
    b.socket.emit("match:input", input(seq, { interact: true }));
    await settle(50);
    expect(tickNow()).toBe(tickBefore);
    await server.clock.advanceAsync(17);
    expect(tickNow()).toBeGreaterThan(tickBefore);
    await server.clock.advanceAsync(300);
    await settle(100);

    const eventsOf = async (p: Player): Promise<GameEvent[]> =>
      (await takeAll<GameEvent[]>(p.socket, "match:events")).flat();
    const eventsA = await eventsOf(a);
    const eventsB = await eventsOf(b);
    // Everyone sees the pickup; only the player who was refused hears the refusal.
    for (const events of [eventsA, eventsB]) {
      expect(events.filter((e) => e.e === "pickup")).toEqual([{ e: "pickup", slot: 0, itemId: 1 }]);
    }
    expect(eventsA.filter((e) => e.e === "interactRejected")).toEqual([]);
    expect(eventsB.filter((e) => e.e === "interactRejected")).toEqual([
      { e: "interactRejected", slot: 1, reason: "nothing_to_take" },
    ]);
    // Replay every snapshot each client got: where is each item now?
    const finalItems = async (p: Player, start: MatchStart) => {
      const known = new Map(start.keyframe.items?.map((item) => [item.id, item.loc]));
      for (const snap of await takeAll<unknown>(p.socket, "match:snap")) {
        const parsed = SnapshotSchema.parse(snap);
        for (const item of parsed.items ?? []) known.set(item.id, item.loc);
        for (const id of parsed.removedItems ?? []) known.delete(id);
      }
      return [...known.entries()];
    };
    const seenByA = await finalItems(a, startA);
    const seenByB = await finalItems(b, startB);
    // One pot, held by slot 0: nothing duplicated, nothing lost, and slot 1 holds nothing.
    expect(seenByA).toEqual([[1, { t: "held", slot: 0 }]]);
    expect(seenByB).toEqual(seenByA);
  }, 30_000);
});

describe("a rejoin during an eruption", () => {
  beforeEach(async () => {
    closeSockets(sockets.splice(0));
    await server.close();
    // The level's own length: warm-ground's first eruption begins 30 s into play.
    server = await startTestServer({
      engine: new GameCoreEngine(),
      catalog: createContentCatalog("test"),
      config: { unlockAllStages: true },
    });
  });

  const eruptionIn = (snap: Snapshot) => snap.env?.find((env) => env.id === "eruption");

  it("gets the embers in the air and the burning tiles in its first snapshot", async () => {
    const a = await player();
    const b = await player();
    const code = (await ack(a, "room:create")).room?.code ?? "";
    expect((await ack(b, "room:join", { code })).ok).toBe(true);
    expect(await ack(a, "room:setLevel", { levelId: "warm-ground" })).toEqual({ ok: true });
    expect(await ack(a, "room:setReady", { ready: true })).toEqual({ ok: true });
    expect(await ack(b, "room:setReady", { ready: true })).toEqual({ ok: true });
    expect(await ack(a, "room:start")).toEqual({ ok: true });
    const start = MatchStartSchema.parse(await nextEvent(a.socket, "match:start"));

    // To shortly before the eruption (3 s of countdown, then 30 s of play), and then in steps until
    // one ember has landed while another is still in the air (0.4 s apart for two players).
    await server.clock.advanceAsync(3_000 + 29_000);
    let seen: ReturnType<typeof eruptionIn>;
    let rumbled = false;
    for (let step = 0; step < 100 && seen === undefined; step += 1) {
      await server.clock.advanceAsync(50);
      await settle(5);
      for (const raw of await takeAll<unknown>(a.socket, "match:snap")) {
        const env = eruptionIn(SnapshotSchema.parse(raw));
        if (env?.phase === 1) rumbled = true;
        if ((env?.embers?.length ?? 0) > 0 && (env?.fires?.length ?? 0) > 0) seen = env;
      }
    }
    // The rumble began 3 s before the eruption, so its snapshot is among the first ones taken.
    expect(rumbled).toBe(true);
    expect(seen).toBeDefined();

    b.socket.close();
    await until(() => server.services.rooms.get(code)?.connectedPlayers().length === 1);
    const back = await connectSocket(server, { cookie: b.cookie });
    sockets.push(back);
    const { keyframe } = MatchStartSchema.parse(await nextEvent(back, "match:start"));

    expect(keyframe.full).toBe(true);
    const env = eruptionIn(keyframe);
    expect(env?.phase).toBe(2);
    expect(env?.fires?.length).toBeGreaterThanOrEqual(1);
    expect(env?.embers?.length).toBeGreaterThanOrEqual(1);
    // The same eruption as the player who never left was told about, and the ember is still to land.
    expect(env).toEqual(seen);
    const { grid } = getLevel("warm-ground");
    const inGrid = ([x, y]: readonly number[]) =>
      x !== undefined && y !== undefined && grid[y]?.[x] !== undefined;
    for (const tile of [...(env?.fires ?? []), ...(env?.embers ?? [])])
      expect(inGrid(tile), `tile ${tile[0]},${tile[1]} is on the grid`).toBe(true);
    const burning = (env?.fires ?? []).map(([x, y]) => `${x},${y}`);
    expect(new Set(burning).size).toBe(burning.length);
    expect(env?.since).toBe(start.startsAtTick + 30 * 60);
    for (const [, , landTick] of env?.embers ?? []) expect(landTick).toBeGreaterThan(keyframe.tick);
  }, 30_000);
});
