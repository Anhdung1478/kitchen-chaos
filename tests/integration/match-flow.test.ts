import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  MatchResultSchema,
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
import { FakeEngine } from "../../apps/server/src/match/fakeEngine";
import { getTestPrisma, resetDatabase } from "./helpers/db";
import {
  closeSockets,
  connectAsUser,
  emitAck,
  nextEvent,
  pendingEvents,
  settle,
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
}

beforeEach(async () => {
  await resetDatabase(prisma);
  engine = new FakeEngine({ playTicks: 600, record: true });
  server = await startTestServer({ engine });
});

afterEach(async () => {
  closeSockets(sockets.splice(0));
  await server.close();
});

async function player(): Promise<Player> {
  const connected = await connectAsUser(server);
  sockets.push(connected.socket);
  expect(await nextEvent(connected.socket, "room:none")).toEqual({});
  return { socket: connected.socket, userId: connected.user.id };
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
