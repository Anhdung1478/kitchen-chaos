import { describe, expect, it, vi } from "vitest";
import {
  INPUT_CREDITS_MAX,
  MatchStartSchema,
  type GameEvent,
  type InputMsg,
  type MatchResult,
  type Snapshot,
} from "@kc/shared";
import { ManualClock } from "../time/manualClock";
import type { Logger } from "../util/logger";
import type { MatchPlayerInit } from "./engine";
import { FakeEngine, type FakeMatch } from "./fakeEngine";
import { MatchRunner, type MatchInit, type MatchSink } from "./MatchRunner";

/**
 * A ManualClock whose reading can also step without firing timers: a late wake-up (forward) or a
 * system clock correction (backwards). Timers keep firing on the true time.
 */
class StallableClock extends ManualClock {
  private skew = 0;
  override now(): number {
    return super.now() + this.skew;
  }
  /** The time without any step: what a client's own clock follows. */
  trueNow(): number {
    return super.now();
  }
  /** Steps the reading by `ms` (negative = backwards) without running any timer. */
  stall(ms: number): void {
    this.skew += ms;
  }
}

type SinkCall =
  | { kind: "snapshot"; slot: number; snap: Snapshot }
  | { kind: "events"; events: GameEvent[]; onlySlot: number | null }
  | { kind: "playing"; tick: number }
  | { kind: "ended"; result: MatchResult };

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

const INIT: MatchInit = {
  matchId: "33333333-3333-4333-8333-333333333333",
  levelId: "test-kitchen",
  players: ROSTER,
  seed: 12345,
};

interface Setup {
  clock: StallableClock;
  engine: FakeEngine;
  runner: MatchRunner;
  match: FakeMatch;
  calls: SinkCall[];
  logger: { [K in keyof Logger]: ReturnType<typeof vi.fn> };
  onError: ReturnType<typeof vi.fn>;
}

function setup(
  opts: { playTicks?: number; sink?: Partial<MatchSink>; init?: MatchInit } = {},
): Setup {
  const clock = new StallableClock();
  const engine = new FakeEngine(
    opts.playTicks === undefined ? { record: true } : { playTicks: opts.playTicks, record: true },
  );
  const calls: SinkCall[] = [];
  const sink: MatchSink = {
    snapshot: (slot, snap) => calls.push({ kind: "snapshot", slot, snap }),
    events: (events, onlySlot) => calls.push({ kind: "events", events, onlySlot }),
    playing: () => calls.push({ kind: "playing", tick: engine.created[0]!.info().tick }),
    ended: (result) => calls.push({ kind: "ended", result }),
    ...opts.sink,
  };
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const onError = vi.fn();
  const runner = new MatchRunner({ engine, clock, sink, logger, onError });
  runner.start(opts.init ?? INIT);
  return { clock, engine, runner, match: engine.created[0]!, calls, logger, onError };
}

/** Advances the clock in 4 ms steps, one loop wake-up each. */
function advanceInWakes(clock: ManualClock, ms: number): void {
  for (let left = ms; left > 0; left -= 4) clock.advance(Math.min(4, left));
}

function ticks(s: Setup): number {
  return s.match.info().tick;
}

function snapshots(calls: SinkCall[]): { slot: number; snap: Snapshot }[] {
  return calls.flatMap((c) => (c.kind === "snapshot" ? [{ slot: c.slot, snap: c.snap }] : []));
}

function input(seq: number, fields: Partial<InputMsg> = {}): InputMsg {
  return { seq, mx: 0, my: 0, prep: false, ...fields };
}

describe("MatchRunner start", () => {
  it("creates the match, records the start time and starts one loop timer", () => {
    const s = setup();
    expect(s.engine.created).toHaveLength(1);
    expect(s.runner.running).toBe(true);
    expect(s.runner.matchId).toBe(INIT.matchId);
    expect(s.runner.startedAt).toEqual(new Date(s.clock.now()));
    expect(s.runner.endedAt).toBeNull();
    expect(s.runner.phase()).toBe("countdown");
    expect(s.clock.pendingTimers()).toBe(1);
  });

  it("refuses to start twice", () => {
    const s = setup();
    expect(() => s.runner.start(INIT)).toThrow();
    expect(s.engine.created).toHaveLength(1);
  });
});

describe("MatchRunner loop timing", () => {
  it("runs exactly 60 ticks for 1000 ms of 4 ms wakes, 600 for 10 000 ms", () => {
    const s = setup();
    advanceInWakes(s.clock, 1000);
    expect(ticks(s)).toBe(60);
    advanceInWakes(s.clock, 9000);
    expect(ticks(s)).toBe(600);
  });

  it("runs ticks for exact elapsed times without drift", () => {
    const s = setup();
    let elapsed = 0;
    for (const [at, total] of [
      [16, 0],
      [20, 1],
      [36, 2],
      [48, 2],
      [52, 3],
      [100, 6],
      [1000, 60],
      [60_000, 781],
    ] as const) {
      s.clock.advance(at - elapsed);
      elapsed = at;
      // floor(elapsed × 60 / 1000); wakes come every 4 ms. The match ends at tick 781.
      expect(ticks(s), `at ${at} ms`).toBe(total);
    }
  });

  it("runs at most 5 ticks on a late wake and catches up on the next ones", () => {
    const s = setup();
    s.clock.stall(96);
    s.clock.advance(4);
    expect(ticks(s)).toBe(5);
    advanceInWakes(s.clock, 20);
    expect(ticks(s)).toBe(Math.floor((120 * 60) / 1000));
  });

  it("drops a backlog beyond 60 ticks instead of replaying it", () => {
    const s = setup();
    advanceInWakes(s.clock, 1000);
    expect(ticks(s)).toBe(60);

    s.clock.stall(10_000);
    s.clock.advance(4);
    expect(ticks(s)).toBe(65);

    // 60 ticks of backlog are kept; catching up at 5 per wake takes 12 wakes (48 ms).
    advanceInWakes(s.clock, 48);
    const elapsed = s.clock.now() - s.runner.startedAt.getTime();
    const droppedTicks = 600 - 60; // the 10 s stall is 600 ticks; 60 of them are run
    expect(ticks(s)).toBe(Math.floor((elapsed * 60) / 1000) - droppedTicks);
    expect(ticks(s)).toBe(60 + 60 + Math.floor(((4 + 48) * 60) / 1000));

    // Afterwards the match follows real time again.
    const before = ticks(s);
    advanceInWakes(s.clock, 1000);
    expect(ticks(s)).toBe(before + 60);
  });
});

describe("MatchRunner snapshots", () => {
  it("sends one snapshot per connected slot on every third tick, full at 300 and 600", () => {
    const s = setup();
    advanceInWakes(s.clock, 10_000);
    const snaps = snapshots(s.calls);
    const byTick = new Map<number, { slot: number; snap: Snapshot }[]>();
    for (const entry of snaps) {
      byTick.set(entry.snap.tick, [...(byTick.get(entry.snap.tick) ?? []), entry]);
    }
    expect([...byTick.keys()]).toEqual(Array.from({ length: 200 }, (_, i) => 3 * (i + 1)));
    for (const [tick, list] of byTick) {
      expect(list.map((e) => e.slot)).toEqual([0, 1]);
      expect(list.every((e) => e.snap.full === (tick === 300 || tick === 600))).toBe(true);
    }
    expect(s.match.calls.commits).toEqual([...byTick.keys()]);
  });

  it("commits once per broadcast tick, after that tick's snapshots", () => {
    const order: string[] = [];
    const s = setup({
      sink: { snapshot: (slot, snap) => order.push(`snap ${snap.tick} ${slot}`) },
    });
    const commit = s.match.commitSnapshot.bind(s.match);
    vi.spyOn(s.match, "commitSnapshot").mockImplementation(() => {
      order.push(`commit ${s.match.info().tick}`);
      commit();
    });
    advanceInWakes(s.clock, 100);
    expect(order).toEqual(["snap 3 0", "snap 3 1", "commit 3", "snap 6 0", "snap 6 1", "commit 6"]);
  });

  it("sends nothing to a disconnected slot until it reconnects, and still commits", () => {
    const s = setup();
    s.runner.setConnected(1, false);
    advanceInWakes(s.clock, 200); // ticks 1–12
    expect(snapshots(s.calls).every((e) => e.slot === 0)).toBe(true);
    s.runner.setConnected(0, false);
    s.calls.length = 0;
    advanceInWakes(s.clock, 100); // ticks 13–18
    expect(snapshots(s.calls)).toEqual([]);
    expect(s.match.calls.commits).toEqual([3, 6, 9, 12, 15, 18]);
    s.runner.setConnected(1, true);
    advanceInWakes(s.clock, 52); // ticks 19–21 (the wake at 352 ms)
    expect(snapshots(s.calls).map((e) => [e.slot, e.snap.tick])).toEqual([[1, 21]]);
    expect(s.match.calls.connected).toEqual([
      [1, false],
      [0, false],
      [1, true],
    ]);
  });
});

describe("MatchRunner events and phases", () => {
  it("calls playing() exactly once, on tick 181", () => {
    const s = setup();
    advanceInWakes(s.clock, 10_000);
    expect(s.calls.filter((c) => c.kind === "playing")).toEqual([{ kind: "playing", tick: 181 }]);
  });

  it("routes countdown events to everyone", () => {
    const s = setup();
    advanceInWakes(s.clock, 3100);
    const events = s.calls.filter((c) => c.kind === "events");
    expect(events).toEqual([
      { kind: "events", events: [{ e: "countdown", n: 3 }], onlySlot: null },
      { kind: "events", events: [{ e: "countdown", n: 2 }], onlySlot: null },
      { kind: "events", events: [{ e: "countdown", n: 1 }], onlySlot: null },
      { kind: "events", events: [{ e: "countdown", n: 0 }], onlySlot: null },
    ]);
  });

  it("sends interactRejected only to its slot and pickup to everyone", () => {
    const s = setup();
    advanceInWakes(s.clock, 3020); // tick 181 has run
    expect(ticks(s)).toBe(181);
    s.calls.length = 0;
    expect(s.runner.submitInput(1, input(1, { interact: true }))).toBe("accepted");
    expect(s.runner.submitInput(0, input(1, { interact: true }))).toBe("accepted");
    advanceInWakes(s.clock, 16); // tick 182
    expect(s.calls.filter((c) => c.kind === "events")).toEqual([
      { kind: "events", events: [{ e: "pickup", slot: 0, itemId: 1 }], onlySlot: null },
      {
        kind: "events",
        events: [{ e: "interactRejected", slot: 1, reason: "taken" }],
        onlySlot: 1,
      },
    ]);
  });

  it("reports playerLeft in the next tick's events after setConnected(1, false)", () => {
    const s = setup();
    advanceInWakes(s.clock, 20); // tick 1
    s.calls.length = 0;
    s.runner.setConnected(1, false);
    advanceInWakes(s.clock, 16); // tick 2
    expect(s.calls).toEqual([
      { kind: "events", events: [{ e: "playerLeft", slot: 1 }], onlySlot: null },
    ]);
  });
});

describe("MatchRunner inputs", () => {
  it("refuses input during the countdown without queueing it", () => {
    const s = setup();
    advanceInWakes(s.clock, 1000);
    expect(s.runner.submitInput(0, input(1, { mx: 1 }))).toBe("wrong_phase");
    expect(s.match.calls.queued).toEqual([]);
  });

  it("refuses input after tick 180 until tick 181 has run", () => {
    const s = setup();
    advanceInWakes(s.clock, 3004); // floor(3004 × 0.06) = 180
    expect(ticks(s)).toBe(180);
    expect(s.runner.submitInput(0, input(1))).toBe("wrong_phase");
    advanceInWakes(s.clock, 16); // tick 181
    expect(ticks(s)).toBe(181);
    expect(s.runner.phase()).toBe("playing");
    expect(s.runner.submitInput(0, input(1))).toBe("accepted");
    expect(s.match.calls.queued).toEqual([[0, input(1)]]);
  });

  it("moves the chef one tick's worth for one accepted input and acks its seq", () => {
    const s = setup();
    advanceInWakes(s.clock, 3020); // tick 181
    const start = s.match.positionOf(0);
    expect(s.runner.submitInput(0, input(1, { mx: 3, my: 4 }))).toBe("accepted");
    s.calls.length = 0;
    advanceInWakes(s.clock, 50); // ticks 182–184, snapshot at 183
    const own = snapshots(s.calls).find((e) => e.slot === 0)!.snap;
    expect(own.tick).toBe(183);
    expect(own.ack).toBe(1);
    expect(own.players[0]).toMatchObject({ slot: 0, x: start.x + 6, y: start.y + 8 });
  });

  it("refuses input for a removed slot or a slot not in the match", () => {
    const s = setup();
    advanceInWakes(s.clock, 3020);
    s.runner.removePlayer(1);
    expect(s.match.calls.removed).toEqual([1]);
    expect(s.runner.submitInput(1, input(1))).toBe("not_in_match");
    expect(s.runner.submitInput(3, input(1))).toBe("not_in_match");
    expect(s.match.calls.queued).toEqual([]);
    advanceInWakes(s.clock, 100);
    expect(
      snapshots(s.calls)
        .filter((e) => e.snap.tick > 181)
        .every((e) => e.slot === 0),
    ).toBe(true);
  });

  it("refuses a malformed input", () => {
    const s = setup();
    advanceInWakes(s.clock, 3020);
    expect(s.runner.submitInput(0, input(1, { mx: Number.NaN }))).toBe("invalid");
    expect(s.runner.submitInput(0, { seq: 1 } as InputMsg)).toBe("invalid");
    expect(s.match.calls.queued).toEqual([]);
  });

  it("refuses a seq that repeats or goes backwards", () => {
    const s = setup();
    advanceInWakes(s.clock, 3020);
    expect(s.runner.submitInput(0, input(5))).toBe("accepted");
    expect(s.runner.submitInput(0, input(5))).toBe("invalid");
    expect(s.runner.submitInput(0, input(3))).toBe("invalid");
    expect(s.match.calls.queued).toEqual([[0, input(5)]]);
  });

  it("refuses a seq further ahead than wall-clock time allows", () => {
    const s = setup();
    advanceInWakes(s.clock, 3020); // 181 ticks of wall time
    expect(s.runner.submitInput(0, input(181 + 60 + 1))).toBe("invalid");
    expect(s.runner.submitInput(0, input(181 + 60))).toBe("accepted");
  });

  it("refuses more than INPUT_CREDITS_MAX inputs per slot between two ticks", () => {
    const s = setup();
    advanceInWakes(s.clock, 3020);
    for (let seq = 1; seq <= INPUT_CREDITS_MAX; seq += 1) {
      expect(s.runner.submitInput(0, input(seq))).toBe("accepted");
    }
    expect(s.runner.submitInput(0, input(INPUT_CREDITS_MAX + 1))).toBe("too_many");
    expect(s.runner.submitInput(1, input(1))).toBe("accepted");
    advanceInWakes(s.clock, 16);
    expect(s.runner.submitInput(0, input(INPUT_CREDITS_MAX + 1))).toBe("accepted");
  });

  it("lets a reconnecting client resume at ack + 1", () => {
    const s = setup();
    advanceInWakes(s.clock, 3020);
    for (let seq = 1; seq <= 5; seq += 1) s.runner.submitInput(1, input(seq, { mx: 1 }));
    advanceInWakes(s.clock, 16); // tick 182 applies seq 1
    s.runner.setConnected(1, false);
    s.runner.setConnected(1, true);
    expect(s.runner.matchStartFor(1).keyframe.ack).toBe(1);
    expect(s.runner.submitInput(1, input(2, { mx: 1 }))).toBe("accepted");
    advanceInWakes(s.clock, 50);
    expect(s.runner.keyframeFor(1).ack).toBe(2);
  });
});

describe("MatchRunner match start and keyframes", () => {
  it("builds MatchStart with an uncommitted keyframe", () => {
    const s = setup();
    advanceInWakes(s.clock, 500);
    const commits = s.match.calls.commits.length;
    const start = s.runner.matchStartFor(1);
    expect(MatchStartSchema.parse(start)).toEqual(start);
    expect(start).toMatchObject({
      matchId: INIT.matchId,
      levelId: INIT.levelId,
      seed: INIT.seed,
      playerCount: 2,
      startsAtTick: 181,
      serverTime: s.clock.now(),
      players: ROSTER.map(({ userId, slot, chefId, displayName }) => ({
        userId,
        slot,
        chefId,
        displayName,
      })),
    });
    expect(start.profile).toEqual(s.match.info().profile);
    expect(start.keyframe).toEqual(s.match.snapshot(1, true));
    expect(start.keyframe.full).toBe(true);
    expect(s.runner.keyframeFor(0)).toEqual(s.match.snapshot(0, true));
    expect(s.match.calls.commits).toHaveLength(commits);
  });

  it("makes a slot's next broadcast full after a keyframe built between broadcasts", () => {
    const order: string[] = [];
    const s = setup({
      sink: { snapshot: (slot, snap) => order.push(`snap ${snap.tick} ${slot} ${snap.full}`) },
    });
    const commit = s.match.commitSnapshot.bind(s.match);
    vi.spyOn(s.match, "commitSnapshot").mockImplementation(() => {
      order.push(`commit ${s.match.info().tick}`);
      commit();
    });
    advanceInWakes(s.clock, 5_168); // ticks 1–310: the last broadcast was tick 309
    expect(ticks(s)).toBe(310);
    expect(s.runner.keyframeFor(1).full).toBe(true);
    order.length = 0;
    advanceInWakes(s.clock, 100); // ticks 311–316
    expect(order).toEqual([
      "snap 312 0 false",
      "snap 312 1 true",
      "commit 312",
      "snap 315 0 false",
      "snap 315 1 false",
      "commit 315",
    ]);
  });

  it("does the same after a rejoin-style match:start, but not for the first one", () => {
    const s = setup();
    s.runner.matchStartFor(0); // before any commit: the baseline is empty
    advanceInWakes(s.clock, 60); // ticks 1–3
    expect(snapshots(s.calls).map((e) => e.snap.full)).toEqual([false, false]);
    advanceInWakes(s.clock, 20); // tick 4
    expect(ticks(s)).toBe(4);
    s.runner.matchStartFor(0);
    s.calls.length = 0;
    advanceInWakes(s.clock, 32); // ticks 5–6
    expect(snapshots(s.calls).map((e) => [e.slot, e.snap.full])).toEqual([
      [0, true],
      [1, false],
    ]);
  });
});

describe("MatchRunner end and stop", () => {
  it("ends at tick 781 with a full snapshot, then ended(result) once", () => {
    const s = setup();
    advanceInWakes(s.clock, 13_020); // floor(13 020 × 0.06) = 781
    expect(ticks(s)).toBe(781);
    const last = s.calls.slice(-3);
    expect(last.map((c) => c.kind)).toEqual(["snapshot", "snapshot", "ended"]);
    expect(snapshots(last).map((e) => [e.slot, e.snap.tick, e.snap.full])).toEqual([
      [0, 781, true],
      [1, 781, true],
    ]);
    expect(s.match.calls.commits.at(-1)).toBe(781);
    expect(s.calls.filter((c) => c.kind === "ended")).toEqual([
      { kind: "ended", result: s.match.result() },
    ]);
    expect(s.runner.running).toBe(false);
    expect(s.runner.endedAt).toEqual(new Date(s.clock.now()));
    expect(s.runner.phase()).toBe("finished");
    expect(s.clock.pendingTimers()).toBe(0);

    const count = s.calls.length;
    advanceInWakes(s.clock, 1000);
    expect(ticks(s)).toBe(781);
    expect(s.calls).toHaveLength(count);
    expect(s.runner.submitInput(0, input(1))).toBe("wrong_phase");
  });

  it("ends early when the engine finishes early", () => {
    const s = setup();
    advanceInWakes(s.clock, 3500);
    s.match.finishNow();
    advanceInWakes(s.clock, 20);
    expect(s.calls.at(-1)?.kind).toBe("ended");
    expect(s.clock.pendingTimers()).toBe(0);
  });

  it("stop() clears the timer, is idempotent and makes no more sink calls", () => {
    const s = setup();
    advanceInWakes(s.clock, 1000);
    const count = s.calls.length;
    s.runner.stop();
    s.runner.stop();
    expect(s.runner.running).toBe(false);
    expect(s.runner.endedAt).toBeNull();
    expect(s.clock.pendingTimers()).toBe(0);
    advanceInWakes(s.clock, 20_000);
    expect(s.calls).toHaveLength(count);
    expect(ticks(s)).toBe(60);
  });

  it("stop() from inside a sink call ends that tick's sink calls too", () => {
    const holder: { runner?: MatchRunner } = {};
    const seen: number[] = [];
    const s = setup({
      sink: {
        snapshot: (slot) => {
          seen.push(slot);
          holder.runner?.stop();
        },
      },
    });
    holder.runner = s.runner;
    advanceInWakes(s.clock, 100);
    expect(seen).toEqual([0]);
    expect(s.match.calls.commits).toEqual([]);
    expect(s.clock.pendingTimers()).toBe(0);
  });
});

describe("MatchRunner engine failure", () => {
  it("stops the match, logs once and reports the error when a tick throws", () => {
    const s = setup();
    advanceInWakes(s.clock, 1000);
    const boom = new Error("engine exploded");
    vi.spyOn(s.match, "tick").mockImplementation(() => {
      throw boom;
    });
    const count = s.calls.length;
    expect(() => advanceInWakes(s.clock, 1000)).not.toThrow();
    expect(s.runner.running).toBe(false);
    expect(s.clock.pendingTimers()).toBe(0);
    expect(s.onError).toHaveBeenCalledExactlyOnceWith(boom);
    expect(s.logger.error).toHaveBeenCalledTimes(1);
    expect(s.logger.error.mock.calls[0]![1]).toMatchObject({
      matchId: INIT.matchId,
      errorClass: "Error",
    });
    expect(s.calls).toHaveLength(count);
    expect(s.runner.submitInput(0, input(1))).toBe("wrong_phase");
    s.runner.setConnected(0, false);
    expect(s.match.calls.connected).toEqual([]);
    s.runner.stop();
    expect(s.onError).toHaveBeenCalledTimes(1);
  });

  it("survives a snapshot or result that throws", () => {
    const s = setup({ playTicks: 60 });
    vi.spyOn(s.match, "result").mockImplementation(() => {
      throw new Error("no result");
    });
    expect(() => advanceInWakes(s.clock, 5000)).not.toThrow();
    expect(s.calls.some((c) => c.kind === "ended")).toBe(false);
    expect(s.onError).toHaveBeenCalledTimes(1);
    expect(s.logger.error).toHaveBeenCalledTimes(1);
    expect(s.clock.pendingTimers()).toBe(0);
  });

  it("does not let a throwing onError escape the loop", () => {
    const s = setup();
    s.onError.mockImplementation(() => {
      throw new Error("owner failed too");
    });
    vi.spyOn(s.match, "tick").mockImplementation(() => {
      throw new Error("engine exploded");
    });
    expect(() => advanceInWakes(s.clock, 100)).not.toThrow();
    expect(s.onError).toHaveBeenCalledTimes(1);
    expect(s.clock.pendingTimers()).toBe(0);
  });
});

/** An honest client for slot 0: one input per 1/60 s of true time from `playStart` on. */
function honestClient(s: Setup, playStart: number): () => string[] {
  let seq = 0;
  return () => {
    const verdicts: string[] = [];
    const target = Math.floor(((s.clock.trueNow() - playStart) * 60) / 1000);
    while (seq < target) {
      seq += 1;
      verdicts.push(s.runner.submitInput(0, input(seq)));
    }
    return verdicts;
  };
}

/** Advances in 4 ms wakes; records the ticks run by each wake and the client's verdicts. */
function playFor(
  s: Setup,
  ms: number,
  send: () => string[],
  perWake: number[],
  verdicts: string[],
) {
  for (let left = ms; left > 0; left -= 4) {
    const before = ticks(s);
    s.clock.advance(4);
    perWake.push(ticks(s) - before);
    verdicts.push(...send());
  }
}

describe("MatchRunner with a system clock that steps", () => {
  it("keeps ticking at the normal rate after a 10 s backwards step in play", () => {
    const s = setup();
    advanceInWakes(s.clock, 3020); // tick 181
    const send = honestClient(s, s.clock.trueNow());
    const perWake: number[] = [];
    const verdicts: string[] = [];
    playFor(s, 2000, send, perWake, verdicts);
    expect(ticks(s)).toBe(301);

    s.clock.stall(-10_000);
    s.calls.length = 0;
    perWake.length = 0;
    playFor(s, 1000, send, perWake, verdicts);
    // No freeze: 60 ticks per second as before. The 4 ms between the last reading before the step
    // and the first one after it cannot be measured, so 6016 ms have elapsed, not 6020.
    expect(ticks(s)).toBe(Math.floor((6016 * 60) / 1000));
    expect(Math.max(...perWake)).toBe(1); // no burst
    expect(
      snapshots(s.calls)
        .filter((e) => e.slot === 0)
        .map((e) => e.snap.tick),
    ).toEqual(Array.from({ length: 20 }, (_, i) => 303 + 3 * i));
    expect(verdicts).toHaveLength(180);
    expect(verdicts.every((v) => v === "accepted")).toBe(true);
    expect(s.runner.keyframeFor(0).ack).toBeGreaterThan(170);
  });

  it("starts play on time after a backwards step during the countdown", () => {
    const s = setup();
    advanceInWakes(s.clock, 1000);
    expect(ticks(s)).toBe(60);
    s.clock.stall(-10_000);
    advanceInWakes(s.clock, 1000);
    expect(ticks(s)).toBe(119); // the 4 ms across the step are not counted
    advanceInWakes(s.clock, 1024);
    expect(ticks(s)).toBe(181);
    expect(s.calls.filter((c) => c.kind === "playing")).toEqual([{ kind: "playing", tick: 181 }]);
  });

  it("treats a forward step after a backwards one as a backlog to drop", () => {
    const s = setup();
    advanceInWakes(s.clock, 3020);
    const send = honestClient(s, s.clock.trueNow());
    const perWake: number[] = [];
    const verdicts: string[] = [];
    s.clock.stall(-10_000);
    playFor(s, 1000, send, perWake, verdicts);
    expect(ticks(s)).toBe(240); // the 4 ms across the step are not counted

    s.clock.stall(10_000);
    perWake.length = 0;
    playFor(s, 52, send, perWake, verdicts);
    expect(Math.max(...perWake)).toBe(5);
    expect(ticks(s)).toBe(240 + 60 + Math.floor((52 * 60) / 1000));
    const before = ticks(s);
    playFor(s, 1000, send, perWake, verdicts);
    expect(ticks(s)).toBe(before + 60);
    expect(verdicts.every((v) => v === "accepted")).toBe(true);
  });
});

describe("MatchRunner bursts and routing", () => {
  it("sends every snapshot tick inside a multi-tick wake, in order, with the keyframe full", () => {
    const order: string[] = [];
    const s = setup({
      sink: { snapshot: (slot, snap) => order.push(`snap ${snap.tick} ${slot} ${snap.full}`) },
    });
    const commit = s.match.commitSnapshot.bind(s.match);
    vi.spyOn(s.match, "commitSnapshot").mockImplementation(() => {
      order.push(`commit ${s.match.info().tick}`);
      commit();
    });
    advanceInWakes(s.clock, 4920);
    expect(ticks(s)).toBe(295);
    order.length = 0;
    s.clock.stall(96);
    s.clock.advance(4); // 301 ticks due: this wake runs 296–300
    expect(ticks(s)).toBe(300);
    expect(order).toEqual([
      "snap 297 0 false",
      "snap 297 1 false",
      "commit 297",
      "snap 300 0 true",
      "snap 300 1 true",
      "commit 300",
    ]);
  });

  it("routes all-player events together and each rejection to its own slot", () => {
    const roster: MatchPlayerInit[] = [
      ...ROSTER,
      {
        slot: 2,
        userId: "44444444-4444-4444-8444-444444444444",
        chefId: "mango",
        displayName: "Cy",
      },
      {
        slot: 3,
        userId: "55555555-5555-4555-8555-555555555555",
        chefId: "taro",
        displayName: "Di",
      },
    ];
    const s = setup({ init: { ...INIT, players: roster } });
    advanceInWakes(s.clock, 3020);
    s.calls.length = 0;
    s.runner.setConnected(3, false);
    for (const slot of [2, 1, 0]) {
      expect(s.runner.submitInput(slot, input(1, { interact: true }))).toBe("accepted");
    }
    advanceInWakes(s.clock, 16); // tick 182
    expect(s.calls.filter((c) => c.kind === "events")).toEqual([
      {
        kind: "events",
        events: [
          { e: "playerLeft", slot: 3 },
          { e: "pickup", slot: 0, itemId: 1 },
        ],
        onlySlot: null,
      },
      {
        kind: "events",
        events: [{ e: "interactRejected", slot: 1, reason: "taken" }],
        onlySlot: 1,
      },
      {
        kind: "events",
        events: [{ e: "interactRejected", slot: 2, reason: "taken" }],
        onlySlot: 2,
      },
    ]);
  });

  it("does not reset the input guard on a setConnected that changes nothing", () => {
    const s = setup();
    advanceInWakes(s.clock, 3020);
    expect(s.runner.submitInput(0, input(5))).toBe("accepted");
    s.runner.setConnected(0, true);
    expect(s.runner.submitInput(0, input(5))).toBe("invalid");
    expect(s.runner.submitInput(0, input(6))).toBe("accepted");
  });

  it("keeps its own copy of the roster and the init", () => {
    const players = ROSTER.map((p) => ({ ...p }));
    const init = { ...INIT, players };
    const s = setup({ init });
    players[0]!.chefId = "mango";
    players.reverse();
    players.push({ ...ROSTER[0]!, slot: 2 });
    init.seed = 1;
    init.matchId = "44444444-4444-4444-8444-444444444444";
    const start = s.runner.matchStartFor(0);
    expect(start.matchId).toBe(INIT.matchId);
    expect(start.seed).toBe(INIT.seed);
    expect(start.playerCount).toBe(2);
    expect(start.players).toEqual(ROSTER.map((p) => ({ ...p })));
    expect(s.runner.matchId).toBe(INIT.matchId);
  });
});

describe("MatchRunner stop from inside the sink", () => {
  it("stops inside events: no more ticks in that wake or later", () => {
    const holder: { runner?: MatchRunner } = {};
    let calls = 0;
    const s = setup({
      sink: {
        events: () => {
          calls += 1;
          holder.runner?.stop();
        },
      },
    });
    holder.runner = s.runner;
    s.clock.stall(96);
    s.clock.advance(4); // 6 ticks due; tick 1 emits countdown 3
    expect(ticks(s)).toBe(1);
    advanceInWakes(s.clock, 1000);
    expect(ticks(s)).toBe(1);
    expect(calls).toBe(1);
    expect(s.clock.pendingTimers()).toBe(0);
  });

  it("stops inside playing: tick 182 never runs", () => {
    const holder: { runner?: MatchRunner } = {};
    const s = setup({ sink: { playing: () => holder.runner?.stop() } });
    holder.runner = s.runner;
    advanceInWakes(s.clock, 3004);
    expect(ticks(s)).toBe(180);
    s.clock.stall(96);
    s.clock.advance(4);
    advanceInWakes(s.clock, 1000);
    expect(ticks(s)).toBe(181);
    expect(s.runner.running).toBe(false);
  });

  it("stops inside ended without an error", () => {
    const holder: { runner?: MatchRunner } = {};
    let ended = 0;
    const s = setup({
      playTicks: 60,
      sink: {
        ended: () => {
          ended += 1;
          holder.runner?.stop();
        },
      },
    });
    holder.runner = s.runner;
    advanceInWakes(s.clock, 5000);
    expect(ended).toBe(1);
    expect(s.runner.failed).toBe(false);
    expect(s.onError).not.toHaveBeenCalled();
    expect(s.runner.endedAt).not.toBeNull();
    expect(s.clock.pendingTimers()).toBe(0);
  });
});

describe("MatchRunner failure paths", () => {
  it("a throwing sink.ended: ended was called, then onError once", () => {
    const order: string[] = [];
    const boom = new Error("ended failed");
    const s = setup({
      playTicks: 60,
      sink: {
        ended: () => {
          order.push("ended");
          throw boom;
        },
      },
    });
    s.onError.mockImplementation(() => order.push("onError"));
    advanceInWakes(s.clock, 5000);
    expect(order).toEqual(["ended", "onError"]);
    expect(s.onError).toHaveBeenCalledExactlyOnceWith(boom);
    expect(s.logger.error).toHaveBeenCalledTimes(1);
    expect(s.runner.failed).toBe(true);
    expect(s.runner.endedAt).not.toBeNull();
    expect(s.clock.pendingTimers()).toBe(0);
  });

  const throwers: [string, (s: Setup) => void, Partial<MatchSink>][] = [
    [
      "sink.snapshot",
      () => undefined,
      {
        snapshot: () => {
          throw new Error("snap");
        },
      },
    ],
    [
      "sink.events",
      () => undefined,
      {
        events: () => {
          throw new Error("events");
        },
      },
    ],
    [
      "match.snapshot",
      (s) => {
        vi.spyOn(s.match, "snapshot").mockImplementation(() => {
          throw new Error("build");
        });
      },
      {},
    ],
  ];
  for (const [name, arrange, sink] of throwers) {
    it(`a throwing ${name} ends the match through the error path once`, () => {
      const s = setup({ sink });
      arrange(s);
      expect(() => advanceInWakes(s.clock, 1000)).not.toThrow();
      expect(s.onError).toHaveBeenCalledTimes(1);
      expect(s.logger.error).toHaveBeenCalledTimes(1);
      expect(s.runner.failed).toBe(true);
      expect(s.runner.running).toBe(false);
      expect(s.runner.phase()).toBe("countdown"); // the last known phase
      expect(s.match.calls.commits).toEqual([]);
      expect(s.clock.pendingTimers()).toBe(0);
    });
  }

  it("matchStartFor and keyframeFor throw after stop() or a failure, and work after the end", () => {
    const stopped = setup();
    advanceInWakes(stopped.clock, 100);
    stopped.runner.stop();
    expect(stopped.runner.failed).toBe(false);
    expect(() => stopped.runner.matchStartFor(0)).toThrow(/stopped/);
    expect(() => stopped.runner.keyframeFor(0)).toThrow(/stopped/);

    const broken = setup();
    vi.spyOn(broken.match, "tick").mockImplementation(() => {
      throw new Error("engine exploded");
    });
    advanceInWakes(broken.clock, 100);
    expect(() => broken.runner.matchStartFor(0)).toThrow(/failed/);
    expect(() => broken.runner.keyframeFor(0)).toThrow(/failed/);
    broken.runner.stop();
    expect(broken.runner.failed).toBe(true);
    expect(() => broken.runner.keyframeFor(0)).toThrow(/failed/);

    const finished = setup({ playTicks: 60 });
    advanceInWakes(finished.clock, 5000);
    expect(finished.runner.keyframeFor(0)).toMatchObject({ tick: 241, full: true });
    expect(finished.runner.matchStartFor(1).keyframe.tick).toBe(241);
  });
});
