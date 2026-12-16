import { describe, expect, it, vi } from "vitest";
import {
  MatchResultSchema,
  SnapshotSchema,
  type GameEvent,
  type InputMsg,
  type Snapshot,
} from "@kc/shared";
import { ManualClock } from "../time/manualClock";
import type { EngineMatch, MatchEngine, MatchPlayerInit } from "./engine";
import { FakeEngine } from "./fakeEngine";
import { GameCoreEngine } from "./gameCoreEngine";
import { MatchRunner } from "./MatchRunner";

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
const MATCH_ID = "33333333-3333-4333-8333-333333333333";

function newMatch(engine = new GameCoreEngine(), levelId = "test-kitchen"): EngineMatch {
  return engine.createMatch({ matchId: MATCH_ID, levelId, players: ROSTER, seed: 7 });
}

/** Runs ticks until `info().tick === tick`, returning every event by tick. */
function runTo(match: EngineMatch, tick: number): Map<number, GameEvent[]> {
  const byTick = new Map<number, GameEvent[]>();
  while (match.info().tick < tick) {
    const events = match.tick();
    byTick.set(match.info().tick, events);
  }
  return byTick;
}

const input = (seq: number, mx = 0, my = 0): InputMsg => ({ seq, mx, my, prep: false });

function hasUndefined(value: unknown): boolean {
  if (value === undefined) return true;
  if (Array.isArray(value)) return value.some(hasUndefined);
  if (typeof value === "object" && value !== null) {
    return Object.values(value).some(hasUndefined);
  }
  return false;
}

describe("GameCoreEngine", () => {
  it("starts in the countdown with the contract's tick numbers", () => {
    const info = newMatch().info();
    expect(info).toMatchObject({
      phase: "countdown",
      tick: 0,
      startsAtTick: 181,
      endsAtTick: 181 + 3600,
    });
  });

  it("counts down at ticks 1, 61, 121 and 181 and then plays", () => {
    const match = newMatch();
    const byTick = runTo(match, 181);
    for (const [tick, n] of [
      [1, 3],
      [61, 2],
      [121, 1],
      [181, 0],
    ] as const) {
      expect(byTick.get(tick)).toContainEqual({ e: "countdown", n });
    }
    expect(match.info().phase).toBe("playing");
  });

  it("builds a full keyframe that passes the wire schema, with no velocity for others", () => {
    const match = newMatch();
    runTo(match, 181);
    const snap = SnapshotSchema.parse(match.snapshot(0, true));
    expect(snap.full).toBe(true);
    expect(snap.players).toHaveLength(2);
    expect(snap.players.find((p) => p.slot === 1)?.vx).toBeUndefined();
  });

  it("acknowledges a queued input and moves the chef", () => {
    const match = newMatch();
    runTo(match, 181);
    const before = match.snapshot(0, true).players.find((p) => p.slot === 0);
    match.queueInput(0, input(1, 1, 0));
    runTo(match, 190);
    const snap = match.snapshot(0, false);
    expect(snap.ack).toBe(1);
    const after = snap.players.find((p) => p.slot === 0);
    expect(after?.x !== before?.x || after?.facing !== before?.facing).toBe(true);
  });

  it("reports a disconnect and removes a leaver from later snapshots, but not from the result", () => {
    const match = newMatch(new GameCoreEngine({ matchSecondsOverride: 5 }));
    runTo(match, 181);
    match.setPlayerConnected(1, false);
    expect(match.tick()).toContainEqual({ e: "playerLeft", slot: 1 });
    match.removePlayer(1);
    expect(match.snapshot(0, true).players.map((p) => p.slot)).toEqual([0]);
    match.setPlayerConnected(9, true);
    match.removePlayer(9);
    runTo(match, match.info().endsAtTick);
    expect(match.info().phase).toBe("finished");
    const result = MatchResultSchema.parse(match.result());
    expect(result.players.map((p) => p.userId)).toContain(ROSTER[1]?.userId);
  });

  it("ends at 181 + 300 ticks with a 5 second override", () => {
    const match = newMatch(new GameCoreEngine({ matchSecondsOverride: 5 }));
    expect(match.info().endsAtTick).toBe(481);
    runTo(match, 481);
    expect(match.info().phase).toBe("finished");
  });

  it("does not change the level's own length for the next engine", () => {
    newMatch(new GameCoreEngine({ matchSecondsOverride: 5 }));
    expect(newMatch().info().endsAtTick).toBe(181 + 3600);
  });

  it("emits fresh, schema-valid snapshots with no undefined over a scripted match", () => {
    const match = newMatch(new GameCoreEngine({ matchSecondsOverride: 5 }));
    const kept: Snapshot[] = [];
    let seq = 0;
    while (match.info().phase !== "finished") {
      const tick = match.info().tick;
      if (tick >= 181 && tick % 2 === 0 && seq < 60) match.queueInput(0, input(++seq, 1, 0.5));
      match.tick();
      if (match.info().tick % 3 === 0 || match.info().phase === "finished") {
        for (const slot of [0, 1]) {
          const snap = match.snapshot(slot, match.info().tick % 300 === 0);
          expect(hasUndefined(snap)).toBe(false);
          // Strict: parsing neither drops nor adds a key.
          expect(SnapshotSchema.parse(snap)).toEqual(snap);
          expect(JSON.stringify(SnapshotSchema.parse(snap))).toBe(JSON.stringify(snap));
          kept.push(snap);
        }
        match.commitSnapshot();
      }
    }
    expect(kept.length).toBeGreaterThan(100);
    // Fresh objects: the same call twice gives distinct objects.
    const a = match.snapshot(0, true);
    const b = match.snapshot(0, true);
    expect(a).not.toBe(b);
    expect(a.players[0]).not.toBe(b.players[0]);
  });
});

describe("MatchRunner over the fake and the real engine (G13)", () => {
  function scripted(engine: MatchEngine): { playingAt: number; firstFullAt: number } {
    const clock = new ManualClock();
    let playingAt = -1;
    let firstFullAt = -1;
    let current = 0;
    const wrapped: MatchEngine = {
      createMatch(opts) {
        const match = engine.createMatch(opts);
        const tick = match.tick.bind(match);
        match.tick = () => {
          const events = tick();
          current = match.info().tick;
          return events;
        };
        return match;
      },
    };
    const runner = new MatchRunner({
      engine: wrapped,
      clock,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      onError: vi.fn(),
      sink: {
        snapshot: (_slot, snap) => {
          if (snap.full && firstFullAt < 0) firstFullAt = current;
        },
        events: () => undefined,
        playing: () => {
          playingAt = current;
        },
        ended: () => undefined,
      },
    });
    runner.start({ matchId: MATCH_ID, levelId: "test-kitchen", players: ROSTER, seed: 1 });
    clock.advance(Math.ceil((300 * 1000) / 60) + 20);
    runner.stop();
    return { playingAt, firstFullAt };
  }

  it("plays on tick 181 and sends its first full snapshot on tick 300 in both", () => {
    const fake = scripted(new FakeEngine());
    const real = scripted(new GameCoreEngine());
    expect(fake).toEqual({ playingAt: 181, firstFullAt: 300 });
    expect(real).toEqual(fake);
  });
});
