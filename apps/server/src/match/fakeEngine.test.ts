import { describe, expect, it } from "vitest";
import { MatchResultSchema, SnapshotSchema, type GameEvent, type InputMsg } from "@kc/shared";
import type { MatchPlayerInit } from "./engine";
import { FAKE_PROFILE, FakeEngine, type FakeMatch } from "./fakeEngine";

const ROSTER: readonly MatchPlayerInit[] = [
  {
    slot: 0,
    userId: "11111111-1111-4111-8111-111111111111",
    chefId: "tomato",
    displayName: "Alice",
  },
  {
    slot: 1,
    userId: "22222222-2222-4222-8222-222222222222",
    chefId: "basil",
    displayName: "Bob",
  },
];

function newMatch(playTicks?: number): FakeMatch {
  const engine = new FakeEngine(
    playTicks === undefined ? { record: true } : { playTicks, record: true },
  );
  return engine.createMatch({
    matchId: "33333333-3333-4333-8333-333333333333",
    levelId: "test-kitchen",
    players: ROSTER,
    seed: 7,
  });
}

/** Runs ticks until `info().tick === tick`, returning every event by tick. */
function runTo(match: FakeMatch, tick: number): Map<number, GameEvent[]> {
  const byTick = new Map<number, GameEvent[]>();
  while (match.info().tick < tick) {
    const events = match.tick();
    byTick.set(match.info().tick, events);
  }
  return byTick;
}

function input(seq: number, mx = 0, my = 0, extra: Partial<InputMsg> = {}): InputMsg {
  return { seq, mx, my, prep: false, ...extra };
}

describe("FakeEngine", () => {
  it("records nothing by default", () => {
    const engine = new FakeEngine();
    const match = engine.createMatch({
      matchId: "33333333-3333-4333-8333-333333333333",
      levelId: "test-kitchen",
      players: ROSTER,
      seed: 1,
    });
    runTo(match, 181);
    match.queueInput(0, input(1, 1));
    match.setPlayerConnected(1, false);
    match.removePlayer(1);
    match.tick();
    match.commitSnapshot();
    expect(engine.created).toEqual([]);
    expect(match.calls).toEqual({ connected: [], removed: [], queued: [], commits: [] });
    expect(match.snapshot(0, false).ack).toBe(1);
  });

  it("records created matches and rejects a bad roster", () => {
    const engine = new FakeEngine({ record: true });
    const match = engine.createMatch({
      matchId: "33333333-3333-4333-8333-333333333333",
      levelId: "test-kitchen",
      players: ROSTER,
      seed: 1,
    });
    expect(engine.created).toEqual([match]);
    expect(() =>
      engine.createMatch({ matchId: "m", levelId: "l", players: [], seed: 1 }),
    ).toThrow();
    expect(() =>
      engine.createMatch({
        matchId: "m",
        levelId: "l",
        players: [ROSTER[0]!, { ...ROSTER[1]!, slot: 0 }],
        seed: 1,
      }),
    ).toThrow();
  });

  it("starts at tick 0 in the countdown with the contract's tick numbers", () => {
    const match = newMatch();
    expect(match.info()).toEqual({
      phase: "countdown",
      tick: 0,
      startsAtTick: 181,
      endsAtTick: 781,
      profile: FAKE_PROFILE,
    });
  });

  it("emits countdown 3, 2, 1 at ticks 1, 61, 121 and countdown 0 with playing at 181", () => {
    const match = newMatch();
    const byTick = runTo(match, 180);
    expect(byTick.get(1)).toEqual([{ e: "countdown", n: 3 }]);
    expect(byTick.get(61)).toEqual([{ e: "countdown", n: 2 }]);
    expect(byTick.get(121)).toEqual([{ e: "countdown", n: 1 }]);
    const others = [...byTick].filter(([t]) => t !== 1 && t !== 61 && t !== 121);
    expect(others.every(([, events]) => events.length === 0)).toBe(true);
    expect(match.info().phase).toBe("countdown");

    expect(match.tick()).toEqual([{ e: "countdown", n: 0 }]);
    expect(match.info()).toMatchObject({ tick: 181, phase: "playing" });
  });

  it("ignores an input queued after tick 180 has run, as core does", () => {
    const match = newMatch();
    runTo(match, 180);
    match.queueInput(0, input(1, 1));
    runTo(match, 183);
    expect(match.positionOf(0)).toEqual(newMatch().positionOf(0));
    expect(match.snapshot(0, false).ack).toBe(0);
    expect(match.calls.queued).toEqual([[0, input(1, 1)]]);
  });

  it("applies an input queued after tick 181 in tick 182", () => {
    const match = newMatch();
    runTo(match, 181);
    const start = match.positionOf(0);
    match.queueInput(0, input(1, 1));
    match.tick();
    expect(match.info().tick).toBe(182);
    expect(match.snapshot(0, false).ack).toBe(1);
    expect(match.positionOf(0)).toEqual({ x: start.x + 10, y: start.y });
  });

  it("moves a chef by round(m × 10) centi-tiles per tick, one input per tick", () => {
    const match = newMatch();
    runTo(match, 181);
    const start = match.positionOf(1);
    match.queueInput(1, input(1, 1));
    match.queueInput(1, input(2, -0.26, 0.55));
    match.tick();
    expect(match.positionOf(1)).toEqual({ x: start.x + 10, y: start.y });
    match.tick();
    expect(match.positionOf(1)).toEqual({ x: start.x + 10 - 3, y: start.y + 6 });
    expect(match.snapshot(1, false).ack).toBe(2);
  });

  it("ignores repeated or older seqs and non-finite numbers", () => {
    const match = newMatch();
    runTo(match, 181);
    const start = match.positionOf(0);
    match.queueInput(0, input(5, 1));
    match.queueInput(0, input(5, 1));
    match.queueInput(0, input(4, 1));
    match.queueInput(0, input(6, Number.NaN));
    match.queueInput(0, input(Number.POSITIVE_INFINITY, 1));
    runTo(match, 190);
    expect(match.positionOf(0)).toEqual({ x: start.x + 10, y: start.y });
    expect(match.snapshot(0, false).ack).toBe(5);
  });

  it("finishes at 781 without movement in that tick and stays there", () => {
    const match = newMatch();
    runTo(match, 780);
    const before = match.positionOf(0);
    match.queueInput(0, input(1, 1));
    expect(match.tick()).toEqual([]);
    expect(match.info()).toMatchObject({ tick: 781, phase: "finished" });
    expect(match.positionOf(0)).toEqual(before);
    expect(match.tick()).toEqual([]);
    expect(match.tick()).toEqual([]);
    expect(match.info().tick).toBe(781);
    expect(match.snapshot(0, true).timeLeft).toBe(0);
  });

  it("ends at 241 with playTicks 60", () => {
    const match = newMatch(60);
    expect(match.info().endsAtTick).toBe(241);
    runTo(match, 240);
    expect(match.info().phase).toBe("playing");
    match.tick();
    expect(match.info()).toMatchObject({ tick: 241, phase: "finished" });
  });

  it("ends on the next tick after finishNow", () => {
    const match = newMatch();
    runTo(match, 200);
    match.finishNow();
    match.tick();
    expect(match.info()).toMatchObject({ tick: 201, phase: "finished" });
  });

  it("gives the pickup to the lowest interacting slot and rejects the others", () => {
    const match = newMatch();
    runTo(match, 181);
    match.queueInput(1, input(1, 0, 0, { interact: true }));
    match.queueInput(0, input(1, 0, 0, { interact: true }));
    expect(match.tick()).toEqual([
      { e: "pickup", slot: 0, itemId: 1 },
      { e: "interactRejected", slot: 1, reason: "taken" },
    ]);
    expect(match.snapshot(0, false).score).toBe(10);
  });

  it("queues playerLeft and playerBack for the next tick and resumes at ack + 1", () => {
    const match = newMatch();
    runTo(match, 181);
    match.queueInput(1, input(1, 1));
    match.queueInput(1, input(2, 1));
    match.queueInput(1, input(3, 1));
    match.tick();
    expect(match.snapshot(1, false).ack).toBe(1);

    match.setPlayerConnected(1, false);
    expect(match.tick()).toEqual([{ e: "playerLeft", slot: 1 }]);
    expect(match.snapshot(0, false).players[1]!.flags).toBe(0);
    const stopped = match.positionOf(1);
    match.queueInput(1, input(2, 1));
    match.tick();
    expect(match.positionOf(1)).toEqual(stopped);

    match.setPlayerConnected(1, true);
    match.setPlayerConnected(1, true);
    match.queueInput(1, input(2, 1));
    expect(match.tick()).toEqual([{ e: "playerBack", slot: 1 }]);
    expect(match.snapshot(1, false).ack).toBe(2);
    expect(match.positionOf(1)).toEqual({ x: stopped.x + 10, y: stopped.y });
    expect(match.tick()).toEqual([]);
    expect(match.calls.connected).toEqual([
      [1, false],
      [1, true],
      [1, true],
    ]);
  });

  it("does nothing when a connection flag does not change", () => {
    const match = newMatch();
    match.setPlayerConnected(0, true);
    match.setPlayerConnected(3, false);
    expect(match.tick()).toEqual([{ e: "countdown", n: 3 }]);
  });

  it("drops a removed player from snapshots but keeps them in the result", () => {
    const match = newMatch(60);
    runTo(match, 181);
    match.queueInput(1, input(1, 0, 0, { interact: true }));
    match.tick();
    match.removePlayer(1);
    expect(match.calls.removed).toEqual([1]);
    expect(match.tick()).toEqual([{ e: "playerLeft", slot: 1 }]);
    expect(match.snapshot(0, true).players.map((p) => p.slot)).toEqual([0]);
    expect(match.snapshot(1, false).players.map((p) => p.slot)).toEqual([0]);
    match.queueInput(1, input(2, 1));
    runTo(match, 241);

    const result = match.result();
    expect(MatchResultSchema.parse(result)).toEqual(result);
    expect(result).toEqual({
      matchId: "33333333-3333-4333-8333-333333333333",
      levelId: "test-kitchen",
      playerCount: 2,
      score: 10,
      stars: 1,
      starThresholds: [10, 20, 30],
      ordersCompleted: 1,
      ordersFailed: 0,
      tipsTotal: 0,
      bestCombo: 1,
      players: [
        {
          userId: ROSTER[0]!.userId,
          slot: 0,
          chefId: "tomato",
          displayName: "Alice",
          stats: zeroStats(0),
        },
        {
          userId: ROSTER[1]!.userId,
          slot: 1,
          chefId: "basil",
          displayName: "Bob",
          stats: zeroStats(1),
        },
      ],
    });
  });

  it("refuses result() before the match has finished", () => {
    expect(() => newMatch().result()).toThrow();
  });

  it("builds a snapshot that parses with the shared schema and is pure", () => {
    const match = newMatch();
    const snap = match.snapshot(0, true);
    expect(SnapshotSchema.parse(snap)).toEqual(snap);
    expect(snap).toEqual({
      tick: 0,
      full: true,
      ack: 0,
      timeLeft: 10,
      score: 0,
      combo: 1,
      players: [
        { slot: 0, x: 150, y: 150, facing: 64, flags: 32, vx: 0, vy: 0, dashT: 0, dashCd: 0 },
        { slot: 1, x: 250, y: 150, facing: 64, flags: 32 },
      ],
    });
    expect(match.snapshot(0, true)).toEqual(snap);
    expect(match.snapshot(3, false).ack).toBe(0);
    expect(match.calls.commits).toEqual([]);
  });

  it("reports the time left while playing, rounded to 0.1 s", () => {
    const match = newMatch();
    runTo(match, 187);
    expect(match.snapshot(0, false).timeLeft).toBe(9.9);
  });

  it("records each commit with its tick", () => {
    const match = newMatch();
    runTo(match, 3);
    match.commitSnapshot();
    runTo(match, 6);
    match.commitSnapshot();
    expect(match.calls.commits).toEqual([3, 6]);
  });
});

function zeroStats(ordersDelivered: number) {
  return { ordersDelivered, itemsChopped: 0, itemsCooked: 0, dishesWashed: 0, itemsThrown: 0 };
}
