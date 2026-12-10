import type { InputMsg } from "@kc/shared";
import {
  INPUT_CATCHUP_THRESHOLD,
  INPUT_CREDITS_MAX,
  INPUT_MAX_PER_TICK,
  INPUT_QUEUE_MAX,
  INPUT_STALE_TICKS,
} from "@kc/shared";
import { describe, expect, it } from "vitest";
import { resolveChefPushes, stepMovement, TICK_DT, toMoveInput, type ChefBody } from "../physics";
import { createRng } from "../rng";
import { useFixtureContent } from "../testing/content";
import { input, newMatch } from "../testing/match";
import { startPlaying } from "../testing/run";
import { queueInput, takeTickInputs, type TickInput } from "./inputQueue";
import { getPlayer, removePlayer, setPlayerConnected } from "./players";
import { tickMatch } from "./tick";
import type { InputQueueState, MatchState, PlayerState, Slot } from "./types";

useFixtureContent();

/** A deep copy of plain JSON data (the package's lib has no structuredClone). */
function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function player(state: MatchState, slot: Slot): PlayerState {
  const p = getPlayer(state, slot);
  if (p === null) throw new Error(`no player in slot ${slot}`);
  return p;
}

function q(state: MatchState, slot: Slot): InputQueueState {
  return player(state, slot).input;
}

/** A match driven by the real tickMatch to its first playing tick (tick 181). */
function playing(slots: Slot[] = [0, 1]): MatchState {
  const s = newMatch({ slots });
  startPlaying(s);
  return s;
}

/** What the loop hands one player in one tick, with the staleness counter it was taken at. */
interface Fed {
  slot: Slot;
  tick: TickInput;
  connected: boolean;
  ticksSinceReceived: number;
}

/** The input state and body one present player must have after this tick, and what it is fed. */
interface Expected {
  p: PlayerState;
  input: InputQueueState;
  body: ChefBody;
  fed: Fed[];
}

/**
 * Runs one tick of the real tickMatch and checks it against the queue rules (contracts §3.15
 * steps 3, 5 and 6, §5.2): the expected outcome is worked out first on copies, from
 * takeTickInputs, stepMovement and resolveChefPushes. A connected player takes its inputs with
 * takeTickInputs; a disconnected one gets one explicit zero input (real: false). Real inputs set
 * ackSeq and the last* fields. After the tick every player's input state and body must equal the
 * copies; a removed player's must be unchanged. `observe` sees every input the loop handed out
 * (verified through those equalities). Returns the real inputs applied, as [slot, seq].
 */
function tick(state: MatchState, observe?: (fed: Fed) => void): [Slot, number][] {
  const t = state.tick + 1;
  const plays =
    state.phase !== "finished" &&
    t !== state.endsAtTick &&
    (state.phase === "playing" || t === state.startsAtTick);
  const unchanged = state.players.map((p) => ({ p, input: clone(p.input), body: { ...p.body } }));
  if (!plays) {
    tickMatch(state, TICK_DT);
    for (const u of unchanged) {
      expect(u.p.input).toEqual(u.input);
      expect(u.p.body).toEqual(u.body);
    }
    return [];
  }
  const expected: Expected[] = [];
  const applied: [Slot, number][] = [];
  for (const p of state.players) {
    if (!p.present) continue;
    const q = clone(p.input);
    q.credits = Math.min(INPUT_CREDITS_MAX, q.credits + 1);
    q.ticksSinceReceived += 1;
    const zero: TickInput = { input: { seq: q.ackSeq, mx: 0, my: 0, prep: false }, real: false };
    const taken = p.connected ? takeTickInputs(q) : [zero];
    const body = { ...p.body };
    const fed: Fed[] = [];
    for (const tk of taken) {
      fed.push({
        slot: p.slot,
        tick: clone(tk),
        connected: p.connected,
        ticksSinceReceived: q.ticksSinceReceived,
      });
      stepMovement(body, toMoveInput(tk.input), state.level.world, TICK_DT);
      if (!tk.real) continue;
      q.ackSeq = tk.input.seq;
      q.lastMx = tk.input.mx;
      q.lastMy = tk.input.my;
      q.lastPrep = tk.input.prep === true;
      applied.push([p.slot, tk.input.seq]);
    }
    expected.push({ p, input: q, body, fed });
  }
  resolveChefPushes(
    expected.map((e) => e.body),
    state.level.world,
  );
  tickMatch(state, TICK_DT);
  for (const e of expected) {
    expect(e.p.input, `slot ${e.p.slot} input`).toEqual(e.input);
    expect(e.p.body, `slot ${e.p.slot} body`).toEqual(e.body);
    for (const f of e.fed) observe?.(f);
  }
  for (const u of unchanged) {
    if (u.p.present) continue;
    expect(u.p.input).toEqual(u.input);
    expect(u.p.body).toEqual(u.body);
  }
  return applied;
}

/** Every player's input state, deep-copied. */
function inputs(state: MatchState): InputQueueState[] {
  return clone(state.players.map((p) => p.input));
}

describe("queueInput: the phase (O-18, contracts §5.10)", () => {
  it("an input during the countdown is ignored", () => {
    const s = newMatch();
    const before = inputs(s);
    queueInput(s, 0, input(1, { mx: 1 }));
    expect(inputs(s)).toEqual(before);
    expect(q(s, 0).lastQueuedSeq).toBe(0);
  });

  it("countdown is ticks 1–180; play starts at 181 with empty queues; the first input is applied at 182", () => {
    const s = newMatch();
    expect(s.tick).toBe(0);
    for (let t = 1; t <= 180; t++) {
      expect(tick(s)).toEqual([]);
      expect(s.phase).toBe("countdown");
    }
    queueInput(s, 0, input(1, { mx: 1 }));
    expect(q(s, 0).queue).toEqual([]);
    expect(q(s, 0).lastQueuedSeq).toBe(0);

    expect(tick(s)).toEqual([]); // tick 181: phase becomes playing, nothing to apply
    expect(s.tick).toBe(181);
    expect(s.phase).toBe("playing");

    queueInput(s, 0, input(1, { mx: 1 }));
    expect(q(s, 0).queue).toHaveLength(1);
    expect(tick(s)).toEqual([[0, 1]]); // tick 182
    expect(s.tick).toBe(182);
    expect(q(s, 0).ackSeq).toBe(1);
  });

  it("an input after the match finished is ignored", () => {
    const s = playing();
    s.phase = "finished";
    const before = inputs(s);
    queueInput(s, 0, input(1));
    expect(inputs(s)).toEqual(before);
  });
});

describe("queueInput: acceptance", () => {
  it("an accepted input: queue length 1, credits 11, lastQueuedSeq 1, ticksSinceReceived 0", () => {
    const s = playing();
    q(s, 0).ticksSinceReceived = 9;
    queueInput(s, 0, input(1, { mx: 0.5 }));
    expect(q(s, 0)).toMatchObject({
      lastQueuedSeq: 1,
      credits: 11,
      ticksSinceReceived: 0,
      ackSeq: 0,
    });
    expect(q(s, 0).queue).toEqual([input(1, { mx: 0.5 })]);
    expect(q(s, 1).queue).toEqual([]);
  });

  it("seq gaps are accepted: only seq > lastQueuedSeq is required", () => {
    const s = playing();
    queueInput(s, 0, input(3));
    queueInput(s, 0, input(10));
    expect(q(s, 0).queue.map((m) => m.seq)).toEqual([3, 10]);
    expect(q(s, 0).lastQueuedSeq).toBe(10);
  });

  // Each case runs after slot 0 has accepted seq 5. Nothing may change, and nothing may throw.
  const hostile = (v: unknown): InputMsg => v as InputMsg;
  const ignored: [string, (s: MatchState) => void, number, InputMsg][] = [
    ["the same seq again", () => undefined, 0, input(5)],
    ["a lower seq", () => undefined, 0, input(3)],
    ["seq 0", () => undefined, 0, input(0)],
    ["a negative seq", () => undefined, 0, input(-1)],
    ["mx NaN", () => undefined, 0, input(6, { mx: Number.NaN })],
    ["my Infinity", () => undefined, 0, input(6, { my: Number.POSITIVE_INFINITY })],
    ["mx -Infinity", () => undefined, 0, input(6, { mx: Number.NEGATIVE_INFINITY })],
    ["seq Infinity", () => undefined, 0, input(Number.POSITIVE_INFINITY)],
    ["seq NaN", () => undefined, 0, input(Number.NaN)],
    ["seq as a string", () => undefined, 0, hostile({ seq: "6", mx: 0, my: 0, prep: false })],
    ["mx as a string", () => undefined, 0, hostile({ seq: 6, mx: "1", my: 0, prep: false })],
    ["missing my", () => undefined, 0, hostile({ seq: 6, mx: 0, prep: false })],
    ["a null input", () => undefined, 0, hostile(null)],
    ["a number as input", () => undefined, 0, hostile(7)],
    ["slot 3 (not in the match)", () => undefined, 3, input(1)],
    ["slot 1.5", () => undefined, 1.5, input(1)],
    ["slot -1", () => undefined, -1, input(1)],
    ["slot NaN", () => undefined, Number.NaN, input(1)],
    ["slot 4", () => undefined, 4, input(1)],
    ["slot as a string", () => undefined, "1" as unknown as number, input(1)],
    ["a disconnected slot", (s) => setPlayerConnected(s, 1, false), 1, input(1)],
    ["a removed slot", (s) => removePlayer(s, 1), 1, input(1)],
  ];
  it.each(ignored)("ignores %s", (_name, setup, slot, msg) => {
    const s = playing();
    queueInput(s, 0, input(5));
    setup(s);
    const before = inputs(s);
    expect(() => queueInput(s, slot, msg)).not.toThrow();
    expect(inputs(s)).toEqual(before);
  });

  // Ruling: seq must be Number.isSafeInteger(seq) && seq >= 0, as the wire schema. Checked on a
  // fresh queue (lastQueuedSeq 0), where every one of these would otherwise pass seq > lastQueuedSeq
  // (except -1).
  it.each([
    ["0.5", 0.5],
    ["1.5", 1.5],
    ["-1", -1],
    ["2^53", 2 ** 53],
    ["2^53 + 2", 2 ** 53 + 2],
    ["1e300", 1e300],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["the numeric string '1'", "1"],
  ])("ignores seq %s with no state change", (_name, seq) => {
    const s = playing();
    const before = inputs(s);
    expect(() => queueInput(s, 0, { ...input(1), seq: seq as number })).not.toThrow();
    expect(inputs(s)).toEqual(before);
  });

  it("the largest safe integer is accepted and locks only the sender's slot", () => {
    const s = playing();
    queueInput(s, 0, input(Number.MAX_SAFE_INTEGER));
    expect(q(s, 0).lastQueuedSeq).toBe(Number.MAX_SAFE_INTEGER);
    const before = inputs(s)[0];
    queueInput(s, 0, input(2 ** 53));
    queueInput(s, 0, input(1));
    expect(inputs(s)[0]).toEqual(before);
    queueInput(s, 1, input(1));
    expect(q(s, 1).queue).toEqual([input(1)]);
  });

  it("with credits 0 the input is dropped and its seq stays available", () => {
    const s = playing();
    q(s, 0).credits = 0;
    q(s, 0).ticksSinceReceived = 4;
    queueInput(s, 0, input(1));
    expect(q(s, 0)).toMatchObject({
      queue: [],
      credits: 0,
      lastQueuedSeq: 0,
      ticksSinceReceived: 4,
    });
    q(s, 0).credits = 1;
    queueInput(s, 0, input(1));
    expect(q(s, 0)).toMatchObject({ credits: 0, lastQueuedSeq: 1 });
    expect(q(s, 0).queue).toHaveLength(1);
  });

  it("with credits 0.5 (below 1) the input is dropped", () => {
    const s = playing();
    q(s, 0).credits = 0.5;
    queueInput(s, 0, input(1));
    expect(q(s, 0).queue).toEqual([]);
  });

  it("with credits 100 and 13 inputs, the queue holds the newest 12 (first seq 2)", () => {
    const s = playing();
    q(s, 0).credits = 100;
    for (let seq = 1; seq <= 13; seq++) queueInput(s, 0, input(seq));
    expect(q(s, 0).queue).toHaveLength(INPUT_QUEUE_MAX);
    expect(q(s, 0).queue.map((m) => m.seq)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(q(s, 0)).toMatchObject({ credits: 87, lastQueuedSeq: 13, ackSeq: 0 });
  });

  it("a flood at full budget: only INPUT_CREDITS_MAX (12) inputs get in", () => {
    const s = playing();
    for (let seq = 1; seq <= 100; seq++) queueInput(s, 0, input(seq));
    expect(q(s, 0).queue.map((m) => m.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(q(s, 0)).toMatchObject({ credits: 0, lastQueuedSeq: 12 });
  });

  it("one slot's flood never affects another slot", () => {
    const s = playing();
    const other = clone(q(s, 1));
    q(s, 0).credits = 1e9;
    for (let seq = 1; seq <= 5000; seq++) queueInput(s, 0, input(seq, { mx: 1 }));
    expect(q(s, 0).queue).toHaveLength(INPUT_QUEUE_MAX);
    expect(q(s, 1)).toEqual(other);
    queueInput(s, 1, input(1, { my: 1 }));
    expect(q(s, 1).queue).toEqual([input(1, { my: 1 })]);
    expect(q(s, 1).credits).toBe(INPUT_CREDITS_MAX - 1);
  });

  it("stores its own copy of the known fields only", () => {
    const s = playing();
    const msg = {
      seq: 1,
      mx: 0.25,
      my: -1,
      prep: "yes",
      dash: true,
      interact: 1,
      throw: true,
      evil: { deep: true },
    } as unknown as InputMsg;
    queueInput(s, 0, msg);
    const stored = q(s, 0).queue[0];
    expect(stored).toStrictEqual({
      seq: 1,
      mx: 0.25,
      my: -1,
      prep: false,
      dash: true,
      throw: true,
    });
    msg.mx = 99;
    msg.seq = 50;
    expect(q(s, 0).queue[0]).toStrictEqual(stored);
  });
});

describe("takeTickInputs", () => {
  it("an empty fresh queue gives one zero input, real: false, with no presses", () => {
    const s = playing();
    expect(takeTickInputs(q(s, 0))).toStrictEqual([
      { input: { seq: 0, mx: 0, my: 0, prep: false }, real: false },
    ]);
  });

  it("an empty queue repeats the last applied move and prep, with seq = ackSeq", () => {
    const s = playing();
    Object.assign(q(s, 0), { ackSeq: 7, lastMx: 1, lastMy: -0.5, lastPrep: true });
    q(s, 0).ticksSinceReceived = INPUT_STALE_TICKS - 1; // 14
    expect(takeTickInputs(q(s, 0))).toStrictEqual([
      { input: { seq: 7, mx: 1, my: -0.5, prep: true }, real: false },
    ]);
  });

  it.each([15, 16, 1000])("once ticksSinceReceived is %i, the synthesized input is zero", (t) => {
    const s = playing();
    Object.assign(q(s, 0), { ackSeq: 7, lastMx: 1, lastMy: -0.5, lastPrep: true });
    q(s, 0).ticksSinceReceived = t;
    expect(takeTickInputs(q(s, 0))).toStrictEqual([
      { input: { seq: 7, mx: 0, my: 0, prep: false }, real: false },
    ]);
  });

  it.each([
    [1, 1],
    [2, 1],
    [3, 2],
    [6, 2],
    [12, 2],
  ])("with %i waiting it takes %i, the oldest first", (waiting, taken) => {
    expect(INPUT_CATCHUP_THRESHOLD).toBe(3);
    const s = playing();
    q(s, 0).credits = 100;
    for (let seq = 1; seq <= waiting; seq++) queueInput(s, 0, input(seq, { mx: seq / 100 }));
    const out = takeTickInputs(q(s, 0));
    expect(out).toEqual(
      Array.from({ length: taken }, (_, i) => ({
        input: input(i + 1, { mx: (i + 1) / 100 }),
        real: true,
      })),
    );
    expect(q(s, 0).queue.map((m) => m.seq)).toEqual(
      Array.from({ length: waiting - taken }, (_, i) => taken + i + 1),
    );
  });

  it("catch-up count for every queue length from 0 to the capacity", () => {
    // The rule in words: an empty queue gives one synthesized input and takes nothing; one or two
    // waiting (fewer than the threshold of 3): take the oldest one; three or more: take the oldest
    // two (up to INPUT_MAX_PER_TICK = 2). If either constant changes, this table must be re-read.
    expect(INPUT_CATCHUP_THRESHOLD).toBe(3);
    expect(INPUT_MAX_PER_TICK).toBe(2);
    expect(INPUT_QUEUE_MAX).toBe(12);
    const takenAt = [0, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2];
    for (let waiting = 0; waiting <= INPUT_QUEUE_MAX; waiting++) {
      const s = playing();
      q(s, 0).credits = 100;
      for (let seq = 1; seq <= waiting; seq++) queueInput(s, 0, input(seq));
      const out = takeTickInputs(q(s, 0));
      const real = out.filter((t) => t.real).map((t) => t.input.seq);
      expect(real, `waiting ${waiting}`).toEqual(
        Array.from({ length: takenAt[waiting] ?? -1 }, (_, i) => i + 1),
      );
      expect(out.length, `waiting ${waiting}`).toBe(waiting === 0 ? 1 : real.length);
      expect(q(s, 0).queue.length, `waiting ${waiting}`).toBe(waiting - real.length);
    }
  });

  it("touches nothing but the queue (tickMatch owns ackSeq and the last* fields)", () => {
    const s = playing();
    for (let seq = 1; seq <= 4; seq++) queueInput(s, 0, input(seq, { mx: 1, prep: true }));
    const allButQueue = (st: InputQueueState): Omit<InputQueueState, "queue"> => {
      const copy: Partial<InputQueueState> = clone(st);
      delete copy.queue;
      return copy as Omit<InputQueueState, "queue">;
    };
    const before = allButQueue(q(s, 0));
    takeTickInputs(q(s, 0));
    expect(allButQueue(q(s, 0))).toEqual(before);
    takeTickInputs(q(s, 0));
    takeTickInputs(q(s, 0)); // empty now: synthesized
    expect(allButQueue(q(s, 0))).toEqual(before);
    expect(q(s, 0).queue).toEqual([]);
  });

  it("the synthesized input is a fresh object", () => {
    const s = playing();
    const [first] = takeTickInputs(q(s, 0));
    if (first === undefined) throw new Error("expected one input");
    first.input.mx = 5;
    expect(takeTickInputs(q(s, 0))[0]?.input.mx).toBe(0);
  });
});

describe("the acknowledged seq over time (through the real tickMatch)", () => {
  it("burst: 6 inputs at once → ack 2, 4, 5, 6, then 6 while the queue is dry", () => {
    const s = playing();
    for (let seq = 1; seq <= 6; seq++) queueInput(s, 0, input(seq, { mx: 1 }));
    const acks: number[] = [];
    for (let i = 0; i < 6; i++) {
      tick(s);
      acks.push(q(s, 0).ackSeq);
    }
    expect(acks).toEqual([2, 4, 5, 6, 6, 6]);
    expect(takeTickInputs(q(s, 0))[0]?.input).toEqual({ seq: 6, mx: 1, my: 0, prep: false });
  });

  it("overflow: dropped inputs are never acknowledged; ack is always the last one applied", () => {
    const s = playing();
    q(s, 0).credits = 100;
    for (let seq = 1; seq <= 20; seq++) queueInput(s, 0, input(seq));
    const applied: number[] = [];
    const acks: number[] = [];
    for (let i = 0; i < 12; i++) {
      for (const [, seq] of tick(s)) applied.push(seq);
      acks.push(q(s, 0).ackSeq);
    }
    expect(applied).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    expect(acks).toEqual([10, 12, 14, 16, 18, 19, 20, 20, 20, 20, 20, 20]);
  });

  it("rejoin: 5 queued, 2 applied, disconnect, reconnect, resend from ack + 1 → each applied once, in order", () => {
    const s = playing();
    for (let seq = 1; seq <= 5; seq++) queueInput(s, 0, input(seq, { mx: 1 }));
    expect(tick(s)).toEqual([
      [0, 1],
      [0, 2],
    ]);
    expect(q(s, 0).ackSeq).toBe(2);

    setPlayerConnected(s, 0, false);
    expect(q(s, 0)).toMatchObject({ queue: [], lastQueuedSeq: 2, ackSeq: 2 });
    queueInput(s, 0, input(6)); // the old socket's late input: ignored while disconnected
    for (let i = 0; i < 30; i++) expect(tick(s)).toEqual([]);
    expect(q(s, 0).ackSeq).toBe(2);

    setPlayerConnected(s, 0, true);
    const resume = q(s, 0).ackSeq + 1;
    expect(resume).toBe(3);
    for (let seq = resume; seq <= 6; seq++) queueInput(s, 0, input(seq, { mx: -1 }));
    queueInput(s, 0, input(2)); // a stale resend: ignored
    expect(q(s, 0).queue.map((m) => m.seq)).toEqual([3, 4, 5, 6]);

    const applied: number[] = [];
    for (let i = 0; i < 6; i++) for (const [, seq] of tick(s)) applied.push(seq);
    expect(applied).toEqual([3, 4, 5, 6]);
    expect(q(s, 0).ackSeq).toBe(6);
  });

  it("disconnect while moving: zero inputs while away; back after 5 ticks, the synthesized input is neutral", () => {
    const s = playing();
    queueInput(s, 0, input(1, { mx: 1, my: -1, prep: true }));
    expect(tick(s)).toEqual([[0, 1]]);
    setPlayerConnected(s, 0, false);
    const fed: Fed[] = [];
    for (let i = 0; i < 5; i++) tick(s, (f) => (f.slot === 0 ? fed.push(f) : undefined));
    expect(fed.map((f) => [f.connected, f.tick])).toEqual(
      Array.from({ length: 5 }, () => [
        false,
        { input: { seq: 1, mx: 0, my: 0, prep: false }, real: false },
      ]),
    );
    setPlayerConnected(s, 0, true);
    fed.length = 0;
    tick(s, (f) => (f.slot === 0 ? fed.push(f) : undefined));
    // Not stale yet (6 ticks since the last input), yet neutral: the disconnect cleared the move.
    expect(fed[0]?.ticksSinceReceived).toBeLessThan(INPUT_STALE_TICKS);
    expect(fed.map((f) => f.tick)).toEqual([
      { input: { seq: 1, mx: 0, my: 0, prep: false }, real: false },
    ]);
    queueInput(s, 0, input(q(s, 0).ackSeq + 1, { my: 1 }));
    expect(tick(s)).toEqual([[0, 2]]);
  });

  it("seeded property: hostile clients never break the queue invariants or the ack", () => {
    const a = runScript(42, 4000);
    const b = runScript(42, 4000);
    expect(a.players).toEqual(b.players); // determinism: same script, same state
    expect(a.applied).toEqual(b.applied);
    // The script really exercised every path: inputs applied on every slot, slot 3 removed.
    for (const list of a.applied) expect(list.length).toBeGreaterThan(100);
    expect(a.players.map((p) => p.present)).toEqual([true, true, false]);
  });
});

/**
 * Three clients (slots 0, 2, 3) that send in order, skip seqs, repeat, go backwards, send garbage,
 * flood, and disconnect and rejoin from ack + 1; slot 3 may leave in the last quarter. Checks the
 * invariants after every step and the acknowledged seq after every tick.
 */
function runScript(seed: number, steps: number): { players: PlayerState[]; applied: number[][] } {
  const rng = createRng(seed);
  const s = playing([0, 2, 3]);
  const slots: Slot[] = [0, 2, 3];
  const nextSeq = new Map<Slot, number>(slots.map((slot) => [slot, 1]));
  const lastAck = new Map<Slot, number>(slots.map((slot) => [slot, 0]));
  const accepted = new Map<Slot, Set<number>>(slots.map((slot) => [slot, new Set<number>()]));
  const applied = new Map<Slot, number[]>(slots.map((slot) => [slot, []]));
  const garbage = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  // The move and prep of the last real input applied per slot; neutral again after a disconnect.
  const neutral = { mx: 0, my: 0, prep: false };
  const lastReal = new Map<Slot, { mx: number; my: number; prep: boolean }>(
    slots.map((slot) => [slot, neutral]),
  );
  const seen = { repeat: 0, stale: 0, away: 0 };
  const checkFed = (f: Fed): void => {
    const st = player(s, f.slot).input;
    if (f.tick.real) {
      lastReal.set(f.slot, { mx: f.tick.input.mx, my: f.tick.input.my, prep: f.tick.input.prep });
      return;
    }
    const expected =
      f.connected && f.ticksSinceReceived < INPUT_STALE_TICKS
        ? (lastReal.get(f.slot) ?? neutral)
        : neutral;
    if (!f.connected) seen.away += 1;
    else if (f.ticksSinceReceived >= INPUT_STALE_TICKS) seen.stale += 1;
    else if (expected !== neutral) seen.repeat += 1;
    // Exactly { seq, mx, my, prep }: no presses. seq is the ack (nothing new was applied).
    expect(f.tick.input).toStrictEqual({ seq: st.ackSeq, ...expected });
  };

  const check = (): void => {
    for (const p of s.players) {
      const st = p.input;
      expect(st.queue.length).toBeLessThanOrEqual(INPUT_QUEUE_MAX);
      expect(st.credits).toBeGreaterThanOrEqual(0);
      expect(st.credits).toBeLessThanOrEqual(INPUT_CREDITS_MAX);
      expect(st.ackSeq).toBeLessThanOrEqual(st.lastQueuedSeq);
      expect(st.ackSeq).toBeGreaterThanOrEqual(lastAck.get(p.slot) ?? 0);
      lastAck.set(p.slot, st.ackSeq);
      let prev = st.ackSeq;
      for (const m of st.queue) {
        expect(m.seq).toBeGreaterThan(prev);
        prev = m.seq;
      }
      expect(prev).toBeLessThanOrEqual(st.lastQueuedSeq);
      if (!p.connected || !p.present) expect(st.queue).toEqual([]);
    }
  };

  for (let i = 0; i < steps; i++) {
    const slot = slots[rng.int(slots.length)] ?? 0;
    const p = player(s, slot);
    const op = rng.int(100);
    const send = (msg: InputMsg): void => {
      const before = p.input.lastQueuedSeq;
      queueInput(s, slot, msg);
      if (p.input.lastQueuedSeq !== before) accepted.get(slot)?.add(p.input.lastQueuedSeq);
    };
    const seq = nextSeq.get(slot) ?? 1;
    if (op < 45) {
      send(input(seq, { mx: rng.int(3) - 1, my: rng.int(3) - 1, prep: rng.int(2) === 0 }));
      nextSeq.set(slot, seq + 1);
    } else if (op < 50) {
      nextSeq.set(slot, seq + 1 + rng.int(5)); // a lost packet
    } else if (op < 55) {
      send(input(seq - 1 - rng.int(4))); // repeated or backwards
    } else if (op < 60) {
      const bad = garbage[rng.int(garbage.length)] ?? Number.NaN;
      send(input(rng.int(2) === 0 ? bad : seq, { mx: bad }));
    } else if (op < 63) {
      for (let k = 0; k < 40; k++) send(input(seq + k)); // flood
      nextSeq.set(slot, seq + 40);
    } else if (op < 65) {
      if (p.connected) {
        setPlayerConnected(s, slot, false);
        lastReal.set(slot, neutral);
      } else {
        setPlayerConnected(s, slot, true);
        nextSeq.set(slot, p.input.ackSeq + 1); // the rejoin rule (§5.10)
      }
    } else if (op < 66 && slot === 3 && p.present && i > (steps * 3) / 4) {
      removePlayer(s, slot);
    } else {
      const ackBefore = new Map(s.players.map((pl) => [pl.slot, pl.input.ackSeq]));
      const lastThisTick = new Map<Slot, number>();
      for (const [sl, sq] of tick(s, checkFed)) {
        expect(accepted.get(sl)?.has(sq)).toBe(true);
        const list = applied.get(sl) ?? [];
        expect(sq).toBeGreaterThan(list[list.length - 1] ?? 0);
        list.push(sq);
        applied.set(sl, list);
        lastThisTick.set(sl, sq);
      }
      // ack is exactly the last input applied: unchanged when none was (repeat or zero input).
      for (const pl of s.players) {
        expect(pl.input.ackSeq).toBe(lastThisTick.get(pl.slot) ?? ackBefore.get(pl.slot));
      }
    }
    check();
  }
  // Every kind of non-real input was exercised: repeats, stale zeros, and zeros while away.
  expect(seen.repeat).toBeGreaterThan(50);
  expect(seen.stale).toBeGreaterThan(50);
  expect(seen.away).toBeGreaterThan(50);
  return { players: s.players, applied: slots.map((slot) => applied.get(slot) ?? []) };
}
