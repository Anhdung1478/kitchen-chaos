import { listStages } from "@kc/game-content";
import { describe, expect, it, vi } from "vitest";
import {
  MatchResultSchema,
  MatchStartSchema,
  SnapshotSchema,
  type GameEvent,
  type MatchServerEvents,
  type MatchStart,
} from "@kc/shared";
import { LIMITS } from "../config/limits";
import { createStaticCatalog } from "../content/catalog";
import type { Room } from "../rooms/Room";
import { RoomManager } from "../rooms/RoomManager";
import { ManualClock } from "../time/manualClock";
import { silentLogger, type Logger } from "../util/logger";
import { scriptedRandom } from "../util/random";
import type { EngineMatch, MatchEngine, MatchPlayerInit } from "./engine";
import { FakeEngine } from "./fakeEngine";
import { MatchCoordinator, type MatchEndedInfo, type MatchOutbound } from "./MatchCoordinator";

const A = {
  userId: "11111111-1111-4111-8111-111111111111",
  displayName: "Alice",
  chefId: "tomato",
};
const B = { userId: "22222222-2222-4222-8222-222222222222", displayName: "Bob", chefId: "basil" };
const C = { userId: "33333333-3333-4333-8333-333333333333", displayName: "Cara", chefId: "mango" };
const D = { userId: "44444444-4444-4444-8444-444444444444", displayName: "Dan", chefId: "taro" };

/**
 * ms from createMatch until tick n has run: tick n is due at n / 60 s and runs on the next 4 ms
 * loop wake-up, before tick n + 1 is due.
 */
const msToTick = (n: number): number => Math.ceil((n * 1000) / 60) + 4;

type Sent =
  | { to: "user"; userId: string; event: keyof MatchServerEvents | "room:none"; payload: unknown }
  | { to: "room"; code: string; event: keyof MatchServerEvents | "room:none"; payload: unknown };

/** An engine whose `failingMatch`-th created match (0-based) throws from `tick` at `failAtTick`. */
class FlakyEngine implements MatchEngine {
  readonly inner = new FakeEngine({ record: true });
  constructor(
    private readonly failingMatch: number,
    private readonly failAtTick: number,
  ) {}
  createMatch(opts: {
    matchId: string;
    levelId: string;
    players: readonly MatchPlayerInit[];
    seed: number;
  }): EngineMatch {
    const match = this.inner.createMatch(opts);
    if (this.inner.created.length - 1 !== this.failingMatch) return match;
    const tick = match.tick.bind(match);
    match.tick = () => {
      if (match.info().tick + 1 >= this.failAtTick) throw new TypeError("boom");
      return tick();
    };
    return match;
  }
}

/** A FakeEngine whose matches reject an interaction of slot 1 on every tick of play. */
class RejectingEngine implements MatchEngine {
  readonly inner = new FakeEngine({ record: true });
  createMatch(opts: {
    matchId: string;
    levelId: string;
    players: readonly MatchPlayerInit[];
    seed: number;
  }): EngineMatch {
    const match = this.inner.createMatch(opts);
    const tick = match.tick.bind(match);
    match.tick = () => {
      const events = tick();
      if (match.info().phase !== "playing") return events;
      return [...events, { e: "interactRejected", slot: 1, reason: "taken" }];
    };
    return match;
  }
}

function setup(opts: { engine?: MatchEngine; outboundThrows?: boolean } = {}) {
  const clock = new ManualClock();
  const random = scriptedRandom({});
  const engine = opts.engine ?? new FakeEngine({ record: true });
  const rooms = new RoomManager({
    clock,
    random,
    catalog: createStaticCatalog("test"),
    logger: silentLogger,
  });
  const sent: Sent[] = [];
  const out: MatchOutbound = {
    toUser(userId, event, payload) {
      sent.push({ to: "user", userId, event, payload });
      if (opts.outboundThrows) throw new Error("socket gone");
    },
    toRoom(code, event, payload) {
      sent.push({ to: "room", code, event, payload });
      if (opts.outboundThrows) throw new Error("socket gone");
    },
  };
  const logger: Logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const coordinator = new MatchCoordinator({ engine, clock, random, rooms, out, logger });
  rooms.addListener(coordinator);
  const ended: MatchEndedInfo[] = [];
  coordinator.onMatchEnded((info) => ended.push(info));

  /** A started room of one player, who was not ready, launched like `room:start` does. */
  function startSolo(host = A): Room {
    const created = rooms.create(host);
    if (!created.ok) throw new Error(created.code);
    const started = rooms.start(host.userId);
    if (!started.ok) throw new Error(started.code);
    coordinator.launch(started.value.room);
    return started.value.room;
  }

  /** A started two-player room (host first), launched like `room:start` does. */
  function startRoom(host = A, guest = B): Room {
    const created = rooms.create(host);
    if (!created.ok) throw new Error(created.code);
    const { code } = created.value;
    if (!rooms.join(guest, code).ok) throw new Error("join failed");
    rooms.setReady(host.userId, true);
    rooms.setReady(guest.userId, true);
    const started = rooms.start(host.userId);
    if (!started.ok) throw new Error(started.code);
    coordinator.launch(started.value.room);
    return started.value.room;
  }

  const ofEvent = (event: keyof MatchServerEvents): Sent[] => sent.filter((s) => s.event === event);
  return { clock, engine, rooms, sent, ofEvent, coordinator, ended, logger, startRoom, startSolo };
}

describe("MatchCoordinator.launch", () => {
  it("sends every player their own match:start", () => {
    const { ofEvent, startRoom } = setup();
    const room = startRoom();
    const starts = ofEvent("match:start");
    expect(starts.map((s) => (s.to === "user" ? s.userId : s.code))).toEqual([A.userId, B.userId]);
    for (const [slot, sentStart] of starts.entries()) {
      const start = MatchStartSchema.parse(sentStart.payload);
      expect(start.matchId).toBe(room.matchId);
      expect(start.levelId).toBe(listStages()[0]);
      expect(start.playerCount).toBe(2);
      expect(start.players.map((p) => [p.slot, p.userId, p.chefId])).toEqual([
        [0, A.userId, "tomato"],
        [1, B.userId, "basil"],
      ]);
      expect(start.keyframe.full).toBe(true);
      // Only the receiver's own entry carries the movement state.
      expect(start.keyframe.players.filter((p) => p.vx !== undefined).map((p) => p.slot)).toEqual([
        slot,
      ]);
    }
  });

  it("draws the seed below 2^31 - 1 and passes it to the engine", () => {
    const clock = new ManualClock();
    const base = scriptedRandom({});
    const random = {
      ...base,
      int: (max: number) => (max === 2 ** 31 - 1 ? 123456 : base.int(max)),
    };
    const engine = new FakeEngine({ record: true });
    const create = vi.spyOn(engine, "createMatch");
    const rooms = new RoomManager({
      clock,
      random,
      catalog: createStaticCatalog("test"),
      logger: silentLogger,
    });
    const intSpy = vi.spyOn(random, "int");
    const coordinator = new MatchCoordinator({
      engine,
      clock,
      random,
      rooms,
      out: { toUser: vi.fn(), toRoom: vi.fn() },
      logger: silentLogger,
    });
    const created = rooms.create(A);
    if (!created.ok) throw new Error("create");
    rooms.join(B, created.value.code);
    rooms.setReady(A.userId, true);
    rooms.setReady(B.userId, true);
    const started = rooms.start(A.userId);
    if (!started.ok) throw new Error("start");
    intSpy.mockClear();
    coordinator.launch(started.value.room);
    expect(intSpy).toHaveBeenCalledWith(2 ** 31 - 1);
    expect(create.mock.calls[0]?.[0].seed).toBe(123456);
    coordinator.stopAll();
  });

  it("moves the room to playing at tick 181 and to results with match:end at tick 781", () => {
    const { clock, rooms, ofEvent, ended, coordinator, startRoom } = setup();
    const room = startRoom();
    const code = room.code;
    clock.advance(msToTick(180));
    expect(rooms.get(code)?.phase).toBe("countdown");
    clock.advance(msToTick(181) - msToTick(180));
    expect(rooms.get(code)?.phase).toBe("playing");

    clock.advance(msToTick(780) - msToTick(181));
    expect(ofEvent("match:end")).toHaveLength(0);
    clock.advance(msToTick(781) - msToTick(780));
    const endings = ofEvent("match:end");
    expect(endings).toHaveLength(1);
    expect(endings[0]).toMatchObject({ to: "room", code });
    const result = MatchResultSchema.parse(endings[0]?.payload);
    expect(rooms.get(code)?.phase).toBe("results");
    expect(coordinator.lastResult(code)).toEqual(result);

    expect(ended).toHaveLength(1);
    const info = ended[0];
    expect(info?.roomCode).toBe(code);
    expect(info?.result).toEqual(result);
    expect(info?.result.players.map((p) => [p.userId, p.chefId])).toEqual([
      [A.userId, "tomato"],
      [B.userId, "basil"],
    ]);
    const startedAt = info?.startedAt.getTime() ?? 0;
    expect(info?.endedAt.getTime()).toBeGreaterThan(startedAt);
    expect((info?.endedAt.getTime() ?? 0) - startedAt).toBeGreaterThanOrEqual(13_000);
    expect(clock.pendingTimers()).toBe(0);
  });

  it("sends one match:snap per player on broadcast ticks and room-wide events to the room", () => {
    const { clock, sent, startRoom } = setup();
    const room = startRoom();
    sent.length = 0;
    clock.advance(msToTick(3));
    const snaps = sent.filter((s) => s.event === "match:snap");
    expect(snaps.map((s) => (s.to === "user" ? s.userId : "room"))).toEqual([A.userId, B.userId]);
    for (const s of snaps) SnapshotSchema.parse(s.payload);
    const events = sent.filter((s) => s.event === "match:events");
    expect(events).toEqual([
      { to: "room", code: room.code, event: "match:events", payload: [{ e: "countdown", n: 3 }] },
    ]);
  });

  it("sends interactRejected only to the player who tried", () => {
    const { clock, sent, coordinator, startRoom } = setup();
    const room = startRoom();
    clock.advance(msToTick(181));
    sent.length = 0;
    expect(
      coordinator.submitInput(A.userId, { seq: 1, mx: 0, my: 0, prep: false, interact: true }),
    ).toBe("accepted");
    expect(
      coordinator.submitInput(B.userId, { seq: 1, mx: 0, my: 0, prep: false, interact: true }),
    ).toBe("accepted");
    clock.advance(17);
    const events = sent.filter((s) => s.event === "match:events");
    expect(events).toEqual([
      {
        to: "room",
        code: room.code,
        event: "match:events",
        payload: [{ e: "pickup", slot: 0, itemId: 1 }],
      },
      {
        to: "user",
        userId: B.userId,
        event: "match:events",
        payload: [{ e: "interactRejected", slot: 1, reason: "taken" }] satisfies GameEvent[],
      },
    ]);
  });

  it("stops the previous runner of the room on restart and sends a new match:start", () => {
    const { clock, rooms, ofEvent, coordinator, startRoom } = setup();
    const room = startRoom();
    clock.advance(msToTick(781));
    const first = coordinator.runnerFor(room.code);
    expect(first?.running).toBe(false);
    const restarted = rooms.restart(A.userId);
    if (!restarted.ok) throw new Error(restarted.code);
    coordinator.launch(restarted.value.room);
    const starts = ofEvent("match:start").map((s) => s.payload as MatchStart);
    expect(starts).toHaveLength(4);
    expect(starts[2]?.matchId).toBe(restarted.value.matchId);
    expect(starts[2]?.matchId).not.toBe(starts[0]?.matchId);
    expect(coordinator.runnerFor(room.code)).not.toBe(first);
    expect(coordinator.lastResult(room.code)).toBeUndefined();
    expect(rooms.get(room.code)?.phase).toBe("countdown");
  });
});

describe("MatchCoordinator with one player", () => {
  it("plays a match of one from start to result, then again", () => {
    const { clock, rooms, coordinator, ended, ofEvent, startSolo } = setup();
    const room = startSolo();
    const start = MatchStartSchema.parse(ofEvent("match:start")[0]?.payload);
    expect(start.playerCount).toBe(1);
    expect(start.players.map((p) => p.userId)).toEqual([A.userId]);
    clock.advance(msToTick(781));
    expect(room.phase).toBe("results");
    const result = MatchResultSchema.parse(ofEvent("match:end")[0]?.payload);
    expect(result.playerCount).toBe(1);
    expect(result.players).toHaveLength(1);
    expect(ended).toHaveLength(1);

    const again = rooms.restart(A.userId);
    if (!again.ok) throw new Error(again.code);
    coordinator.launch(again.value.room);
    const second = MatchStartSchema.parse(ofEvent("match:start").at(-1)?.payload);
    expect(second.matchId).not.toBe(start.matchId);
    expect(second.playerCount).toBe(1);
    coordinator.stopAll();
  });

  it("keeps the match running while its only player is away, and lets them back in", () => {
    const { clock, rooms, coordinator, sent, ofEvent, startSolo } = setup();
    const room = startSolo();
    clock.advance(msToTick(300));
    rooms.disconnect(A.userId);
    coordinator.playerDisconnected(A.userId);
    clock.advance(msToTick(500) - msToTick(300)); // 3.3 s, well inside emptyRoomMs
    expect(room.phase).toBe("playing");
    expect(rooms.findByUser(A.userId)).toBe(room);
    sent.length = 0;
    rooms.connect(A.userId);
    coordinator.playerConnected(A.userId);
    const start = MatchStartSchema.parse(ofEvent("match:start")[0]?.payload);
    expect(start.matchId).toBe(room.matchId);
    expect(start.keyframe.tick).toBe(500);
    clock.advance(msToTick(781) - msToTick(500));
    expect(room.phase).toBe("results");
    expect(MatchResultSchema.parse(ofEvent("match:end")[0]?.payload).playerCount).toBe(1);
  });

  it("closes the room when its only player stays away", () => {
    const { clock, rooms, coordinator, ended, startSolo } = setup();
    startSolo();
    clock.advance(msToTick(200));
    rooms.disconnect(A.userId);
    coordinator.playerDisconnected(A.userId);
    clock.advance(LIMITS.emptyRoomMs);
    expect(rooms.findByUser(A.userId)).toBeUndefined();
    expect(clock.pendingTimers()).toBe(0);
    // The match (13 s) was over before the minute was: its result went out once.
    expect(ended).toHaveLength(1);
  });
});

describe("MatchCoordinator.roomClosed", () => {
  it("abandons the match: the runner stops, no match:end, no listener call, no timer left", () => {
    const { clock, rooms, ofEvent, ended, coordinator, startRoom } = setup();
    const room = startRoom();
    clock.advance(msToTick(300));
    const runner = coordinator.runnerFor(room.code);
    expect(runner?.running).toBe(true);
    rooms.leave(A.userId);
    rooms.leave(B.userId); // the last player out closes the room
    expect(rooms.get(room.code)).toBeUndefined();
    expect(runner?.running).toBe(false);
    expect(coordinator.runnerFor(room.code)).toBeUndefined();
    clock.advance(msToTick(800));
    expect(ofEvent("match:end")).toHaveLength(0);
    expect(ended).toHaveLength(0);
    expect(coordinator.lastResult(room.code)).toBeUndefined();
    expect(clock.pendingTimers()).toBe(0);
  });

  it("forgets the last result when the room closes after the match", () => {
    const { clock, rooms, coordinator, startRoom } = setup();
    const room = startRoom();
    clock.advance(msToTick(781));
    expect(coordinator.lastResult(room.code)).toBeDefined();
    rooms.leave(A.userId);
    rooms.leave(B.userId);
    expect(coordinator.lastResult(room.code)).toBeUndefined();
  });
});

describe("MatchCoordinator.submitInput", () => {
  it("answers not_in_match for a user in no room or in a room without a match", () => {
    const { rooms, coordinator } = setup();
    expect(coordinator.submitInput(C.userId, { seq: 1, mx: 1, my: 0, prep: false })).toBe(
      "not_in_match",
    );
    rooms.create(C);
    expect(coordinator.submitInput(C.userId, { seq: 1, mx: 1, my: 0, prep: false })).toBe(
      "not_in_match",
    );
  });

  it("applies the input to the sender's own slot only", () => {
    const { clock, engine, coordinator, startRoom } = setup();
    startRoom();
    clock.advance(msToTick(181));
    expect(coordinator.submitInput(B.userId, { seq: 1, mx: 1, my: 0, prep: false })).toBe(
      "accepted",
    );
    clock.advance(17);
    const match = (engine as FakeEngine).created[0];
    expect(match?.positionOf(1)).toEqual({ x: 260, y: 150 });
    expect(match?.positionOf(0)).toEqual({ x: 150, y: 150 });
  });

  it("refuses inputs during the countdown", () => {
    const { coordinator, startRoom } = setup();
    startRoom();
    expect(coordinator.submitInput(A.userId, { seq: 1, mx: 1, my: 0, prep: false })).toBe(
      "wrong_phase",
    );
  });
});

describe("MatchCoordinator.keyframeFor and matchStartFor", () => {
  it("makes a resync keyframe's slot get a full snapshot on the next broadcast", () => {
    const { clock, engine, sent, coordinator, startRoom } = setup();
    startRoom();
    clock.advance(msToTick(310)); // the last broadcast was tick 309
    const match = (engine as FakeEngine).created[0];
    const commits = match?.calls.commits.length ?? 0;
    expect(coordinator.keyframeFor(B.userId)?.full).toBe(true);
    expect(match?.calls.commits).toHaveLength(commits);
    sent.length = 0;
    clock.advance(msToTick(315) - msToTick(310));
    const snaps = sent.flatMap((s) =>
      s.event === "match:snap" && s.to === "user"
        ? [
            [
              s.userId,
              (s.payload as { tick: number; full: boolean }).tick,
              (s.payload as { full: boolean }).full,
            ],
          ]
        : [],
    );
    expect(snaps).toEqual([
      [A.userId, 312, false],
      [B.userId, 312, true],
      [A.userId, 315, false],
      [B.userId, 315, false],
    ]);
    expect(match?.calls.commits.slice(commits)).toEqual([312, 315]);
  });

  it("serves the current state during a match only", () => {
    const { clock, rooms, coordinator, startRoom } = setup();
    expect(coordinator.keyframeFor(A.userId)).toBeUndefined();
    const room = startRoom();
    expect(coordinator.keyframeFor(A.userId)?.full).toBe(true);
    expect(coordinator.matchStartFor(B.userId)?.matchId).toBe(room.matchId);
    clock.advance(msToTick(400));
    expect(coordinator.keyframeFor(B.userId)?.tick).toBe(400);
    expect(coordinator.keyframeFor(C.userId)).toBeUndefined();
    clock.advance(msToTick(781) - msToTick(400));
    expect(rooms.get(room.code)?.phase).toBe("results");
    expect(coordinator.keyframeFor(A.userId)).toBeUndefined();
    expect(coordinator.matchStartFor(A.userId)).toBeUndefined();
    const back = rooms.backToLobby(A.userId);
    expect(back.ok).toBe(true);
    expect(coordinator.keyframeFor(A.userId)).toBeUndefined();
    // Back in the lobby the finished match is forgotten.
    expect(coordinator.runnerFor(room.code)).toBeUndefined();
    expect(coordinator.lastResult(room.code)).toBeUndefined();
  });
});

describe("MatchCoordinator failures and shutdown", () => {
  it("contains a crash in one match: that room returns to the lobby, the other match ends", () => {
    const engine = new FlakyEngine(1, 200);
    const { clock, rooms, ofEvent, ended, logger, coordinator, startRoom } = setup({ engine });
    const first = startRoom(A, B);
    const second = startRoom(C, D);
    clock.advance(msToTick(781));
    expect(rooms.get(second.code)?.phase).toBe("lobby");
    expect(
      rooms
        .get(second.code)
        ?.players()
        .every((p) => !p.ready),
    ).toBe(true);
    expect(coordinator.runnerFor(second.code)).toBeUndefined();
    expect(rooms.get(first.code)?.phase).toBe("results");
    expect(ofEvent("match:end").map((s) => (s.to === "room" ? s.code : ""))).toEqual([first.code]);
    expect(ended.map((e) => e.roomCode)).toEqual([first.code]);
    expect(logger.error).toHaveBeenCalledWith(
      "match failed; the room returns to the lobby",
      expect.objectContaining({ room: second.code, errorClass: "TypeError" }),
    );
    expect(coordinator.runnerFor(first.code)?.running).toBe(false);
  });

  it("keeps the match running when sending to a player throws", () => {
    const { clock, rooms, ended, startRoom } = setup({ outboundThrows: true });
    const room = startRoom();
    clock.advance(msToTick(781));
    expect(rooms.get(room.code)?.phase).toBe("results");
    expect(ended).toHaveLength(1);
  });

  it("keeps the result when an onMatchEnded listener throws", () => {
    const { clock, rooms, ended, coordinator, logger, startRoom } = setup();
    coordinator.onMatchEnded(() => {
      throw new RangeError("db down");
    });
    const late: MatchEndedInfo[] = [];
    coordinator.onMatchEnded((info) => late.push(info));
    const room = startRoom();
    clock.advance(msToTick(781));
    expect(rooms.get(room.code)?.phase).toBe("results");
    expect(ended).toHaveLength(1);
    expect(late).toHaveLength(1);
    expect(logger.error).toHaveBeenCalledWith(
      "a match-ended listener failed",
      expect.objectContaining({ errorClass: "RangeError" }),
    );
  });

  it("stopAll stops every runner, leaves no timer and refuses later launches", () => {
    const { clock, rooms, ofEvent, coordinator, startRoom } = setup();
    const first = startRoom(A, B);
    startRoom(C, D);
    clock.advance(msToTick(10));
    rooms.closeAll();
    coordinator.stopAll();
    expect(clock.pendingTimers()).toBe(0);
    expect(coordinator.runnerFor(first.code)).toBeUndefined();
    const before = ofEvent("match:start").length;
    coordinator.launch(first);
    expect(ofEvent("match:start")).toHaveLength(before);
    expect(clock.pendingTimers()).toBe(0);
  });
});

/** `[userId, tick, full]` of every match:snap sent so far. */
function snapsOf(sent: readonly Sent[]): [string, number, boolean][] {
  return sent.flatMap((s): [string, number, boolean][] => {
    if (s.event !== "match:snap" || s.to !== "user") return [];
    const snap = SnapshotSchema.parse(s.payload);
    return [[s.userId, snap.tick, snap.full]];
  });
}

/** Every event sent to the room's channel so far, flattened. */
function roomEventsOf(sent: readonly Sent[]): GameEvent[] {
  return sent.flatMap((s) =>
    s.event === "match:events" && s.to === "room" ? (s.payload as GameEvent[]) : [],
  );
}

describe("MatchCoordinator disconnect and rejoin", () => {
  it("marks a disconnected player's slot: playerLeft with the next tick, no snapshots for it", () => {
    const { clock, engine, sent, rooms, coordinator, startRoom } = setup();
    startRoom();
    clock.advance(msToTick(300));
    rooms.disconnect(B.userId);
    coordinator.playerDisconnected(B.userId);
    const match = (engine as FakeEngine).created[0];
    expect(match?.calls.connected).toEqual([[1, false]]);
    sent.length = 0;
    clock.advance(msToTick(309) - msToTick(300));
    expect(roomEventsOf(sent).filter((e) => e.e === "playerLeft")).toEqual([
      { e: "playerLeft", slot: 1 },
    ]);
    const snaps = snapsOf(sent);
    expect(snaps.length).toBeGreaterThan(0);
    expect(snaps.every(([userId]) => userId === A.userId)).toBe(true);
  });

  it("brings a returning player back: setPlayerConnected, match:start, playerBack once, then a full snapshot", () => {
    const { clock, engine, sent, rooms, coordinator, ofEvent, startRoom } = setup();
    const room = startRoom();
    clock.advance(msToTick(300));
    rooms.disconnect(B.userId);
    coordinator.playerDisconnected(B.userId);
    clock.advance(msToTick(310) - msToTick(300)); // the last broadcast was tick 309
    rooms.connect(B.userId);
    sent.length = 0;
    coordinator.playerConnected(B.userId);
    const match = (engine as FakeEngine).created[0];
    expect(match?.calls.connected).toEqual([
      [1, false],
      [1, true],
    ]);
    const starts = ofEvent("match:start");
    expect(starts).toHaveLength(1);
    expect(starts[0]).toMatchObject({ to: "user", userId: B.userId });
    const start = MatchStartSchema.parse(starts[0]?.payload);
    expect(start.matchId).toBe(room.matchId);
    expect(start.keyframe.full).toBe(true);
    expect(start.keyframe.tick).toBe(310);
    expect(start.keyframe.players.filter((p) => p.vx !== undefined).map((p) => p.slot)).toEqual([
      1,
    ]);
    clock.advance(msToTick(315) - msToTick(310));
    expect(snapsOf(sent)).toEqual([
      [A.userId, 312, false],
      [B.userId, 312, true],
      [A.userId, 315, false],
      [B.userId, 315, false],
    ]);
    expect(roomEventsOf(sent).filter((e) => e.e === "playerBack")).toEqual([
      { e: "playerBack", slot: 1 },
    ]);
  });

  it("sends match:start after a socket takeover, with no playerLeft or playerBack", () => {
    const { clock, sent, coordinator, ofEvent, startRoom } = setup();
    startRoom();
    clock.advance(msToTick(250));
    sent.length = 0;
    coordinator.playerConnected(B.userId);
    expect(ofEvent("match:start")).toHaveLength(1);
    expect(ofEvent("match:start")[0]).toMatchObject({ to: "user", userId: B.userId });
    clock.advance(msToTick(400) - msToTick(250));
    expect(roomEventsOf(sent).filter((e) => e.e === "playerBack" || e.e === "playerLeft")).toEqual(
      [],
    );
  });

  it("numbers the inputs from the new match:start again after a takeover", () => {
    const { clock, engine, coordinator, ofEvent, startRoom } = setup();
    startRoom();
    clock.advance(msToTick(250));
    const move = (seq: number, mx: number) =>
      coordinator.submitInput(B.userId, { seq, mx, my: 0, prep: false });
    // The old page's last inputs still wait when the new page's socket takes over.
    for (let seq = 1; seq <= 8; seq += 1) expect(move(seq, 1)).toBe("accepted");
    coordinator.playerConnected(B.userId);
    const start = MatchStartSchema.parse(ofEvent("match:start").at(-1)?.payload);
    expect(start.keyframe.ack).toBe(0);
    const match = (engine as FakeEngine).created[0]!;
    const { x } = match.positionOf(1);
    expect(move(1, -1)).toBe("accepted");
    clock.advance(msToTick(260) - msToTick(250));
    expect(match.positionOf(1).x).toBe(x - 10); // only the new page's input was applied
  });

  it("refuses a number left over from the old connection, so it cannot block the new ones", () => {
    const { clock, coordinator, ofEvent, startRoom } = setup();
    startRoom();
    clock.advance(msToTick(185));
    const move = (seq: number) =>
      coordinator.submitInput(B.userId, { seq, mx: 1, my: 0, prep: false });
    expect(move(1)).toBe("accepted");
    clock.advance(msToTick(400) - msToTick(185));
    coordinator.playerDisconnected(B.userId);
    clock.advance(msToTick(500) - msToTick(400));
    coordinator.playerConnected(B.userId);
    const { ack } = MatchStartSchema.parse(ofEvent("match:start").at(-1)?.payload).keyframe;
    expect(ack).toBe(1);
    expect(move(ack + 150)).toBe("invalid"); // possible by the match's age, not by the session's
    expect(move(ack + 1)).toBe("accepted");
    expect(move(ack + 2)).toBe("accepted");
  });

  it("sends match:start during the countdown too", () => {
    const { clock, coordinator, ofEvent, startRoom } = setup();
    startRoom();
    clock.advance(msToTick(60));
    const before = ofEvent("match:start").length;
    coordinator.playerConnected(A.userId);
    const starts = ofEvent("match:start");
    expect(starts).toHaveLength(before + 1);
    expect(MatchStartSchema.parse(starts.at(-1)?.payload).keyframe.tick).toBe(60);
  });

  it("does nothing outside the countdown and play", () => {
    const { clock, engine, rooms, sent, coordinator, startRoom } = setup();
    rooms.create(C);
    coordinator.playerConnected(C.userId);
    coordinator.playerDisconnected(C.userId);
    coordinator.playerConnected(D.userId);
    expect(sent).toEqual([]);
    startRoom();
    clock.advance(msToTick(781));
    sent.length = 0;
    coordinator.playerDisconnected(B.userId);
    coordinator.playerConnected(B.userId);
    expect(sent).toEqual([]);
    expect((engine as FakeEngine).created[0]?.calls.connected).toEqual([]);
  });
});

describe("MatchCoordinator leaving a match", () => {
  it("removes the leaver's chef: no snapshot or per-slot event for them, others no longer see the slot", () => {
    const engine = new RejectingEngine();
    const { clock, rooms, sent, coordinator, startRoom } = setup({ engine });
    startRoom();
    clock.advance(msToTick(300));
    const toB = (): Sent[] => sent.filter((s) => s.to === "user" && s.userId === B.userId);
    expect(toB().some((s) => s.event === "match:events")).toBe(true);
    coordinator.playerLeft(B.userId, 0); // not B's slot: ignored
    expect(engine.inner.created[0]?.calls.removed).toEqual([]);
    coordinator.playerLeft(B.userId, 1);
    expect(rooms.leave(B.userId).ok).toBe(true);
    expect(engine.inner.created[0]?.calls.removed).toEqual([1]);
    sent.length = 0;
    clock.advance(msToTick(400) - msToTick(300));
    expect(toB()).toEqual([]);
    expect(roomEventsOf(sent).filter((e) => e.e === "playerLeft")).toEqual([
      { e: "playerLeft", slot: 1 },
    ]);
    const lastToA = sent.filter((s) => s.event === "match:snap").at(-1);
    expect(SnapshotSchema.parse(lastToA?.payload).players.map((p) => p.slot)).toEqual([0]);
  });

  it("sends nothing to a user once they are no longer in the match's room", () => {
    const engine = new RejectingEngine();
    const { clock, rooms, sent, startRoom } = setup({ engine });
    startRoom();
    clock.advance(msToTick(300));
    // Left without the chef being removed (the guard alone), then in a room of their own.
    expect(rooms.leave(B.userId).ok).toBe(true);
    expect(rooms.create(B).ok).toBe(true);
    sent.length = 0;
    clock.advance(msToTick(400) - msToTick(300));
    expect(sent.filter((s) => s.to === "user" && s.userId === B.userId)).toEqual([]);
    expect(snapsOf(sent).length).toBeGreaterThan(0);
  });

  it("does not resend match:start to a leaver", () => {
    const { clock, rooms, coordinator, ofEvent, startRoom } = setup();
    startRoom();
    clock.advance(msToTick(250));
    coordinator.playerLeft(B.userId, 1);
    rooms.leave(B.userId);
    const before = ofEvent("match:start").length;
    coordinator.playerConnected(B.userId);
    expect(ofEvent("match:start")).toHaveLength(before);
  });
});

describe("MatchCoordinator keyframes between broadcasts", () => {
  it("makes the next broadcast full exactly once after two off-rhythm keyframes", () => {
    const { clock, sent, coordinator, startRoom } = setup();
    startRoom();
    clock.advance(msToTick(310)); // the last broadcast was tick 309
    expect(coordinator.keyframeFor(B.userId)?.full).toBe(true);
    expect(coordinator.matchStartFor(B.userId)?.keyframe.full).toBe(true);
    sent.length = 0;
    clock.advance(msToTick(318) - msToTick(310));
    expect(snapsOf(sent)).toEqual([
      [A.userId, 312, false],
      [B.userId, 312, true],
      [A.userId, 315, false],
      [B.userId, 315, false],
      [A.userId, 318, false],
      [B.userId, 318, false],
    ]);
  });
});

describe("MatchCoordinator a rejoin when the engine fails", () => {
  it("still sends match:start when setPlayerConnected throws", () => {
    const { clock, engine, rooms, ofEvent, logger, coordinator, startRoom } = setup();
    startRoom();
    clock.advance(msToTick(300));
    rooms.disconnect(B.userId);
    coordinator.playerDisconnected(B.userId);
    rooms.connect(B.userId);
    const match = (engine as FakeEngine).created[0];
    if (!match) throw new Error("no match");
    match.setPlayerConnected = () => {
      throw new RangeError("engine down");
    };
    const before = ofEvent("match:start").length;
    coordinator.playerConnected(B.userId);
    const starts = ofEvent("match:start");
    expect(starts).toHaveLength(before + 1);
    expect(starts.at(-1)).toMatchObject({ to: "user", userId: B.userId });
    expect(logger.error).toHaveBeenCalledWith(
      "bringing a player back failed",
      expect.objectContaining({ errorClass: "RangeError" }),
    );
  });
});

describe("MatchCoordinator a failure at the match's end", () => {
  it("walks the room back to the lobby when moving it to results throws", () => {
    const { clock, rooms, logger, coordinator, startRoom } = setup();
    const room = startRoom();
    vi.spyOn(rooms, "markResults").mockImplementationOnce(() => {
      throw new RangeError("results failed");
    });
    clock.advance(msToTick(781));
    expect(rooms.get(room.code)?.phase).toBe("lobby");
    expect(coordinator.runnerFor(room.code)).toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith(
      "match failed after its end; the room returns to the lobby",
      expect.objectContaining({ room: room.code, errorClass: "RangeError" }),
    );
  });

  it("closes the room when walking it back to the lobby fails as well", () => {
    const { clock, rooms, sent, ofEvent, logger, coordinator, startRoom } = setup();
    const room = startRoom();
    rooms.disconnect(B.userId); // B is away: only A is told
    vi.spyOn(rooms, "markResults").mockImplementation(() => {
      throw new RangeError("results failed");
    });
    sent.length = 0;
    clock.advance(msToTick(781));
    expect(ofEvent("room:none" as never)).toEqual([
      { to: "user", userId: A.userId, event: "room:none", payload: {} },
    ]);
    expect(sent.filter((x) => x.event === ("room:none" as never))).toHaveLength(1);
    expect(rooms.get(room.code)).toBeUndefined();
    expect(rooms.findByUser(A.userId)).toBeUndefined();
    expect(coordinator.runnerFor(room.code)).toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith(
      "returning a failed match's room to the lobby failed",
      expect.objectContaining({ room: room.code, errorClass: "RangeError" }),
    );
  });
});
