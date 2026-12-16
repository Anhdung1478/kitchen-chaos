import { describe, expect, it, vi } from "vitest";
import {
  MatchResultSchema,
  MatchStartSchema,
  SnapshotSchema,
  type GameEvent,
  type MatchServerEvents,
  type MatchStart,
} from "@kc/shared";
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
  | { to: "user"; userId: string; event: keyof MatchServerEvents; payload: unknown }
  | { to: "room"; code: string; event: keyof MatchServerEvents; payload: unknown };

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
  return { clock, engine, rooms, sent, ofEvent, coordinator, ended, logger, startRoom };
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
      expect(start.levelId).toBe("starter-kitchen");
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

  it("serve the current state during a match only", () => {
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
