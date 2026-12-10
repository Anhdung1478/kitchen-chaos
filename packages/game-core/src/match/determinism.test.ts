// The standing determinism guard: the same seed and the same inputs give the same state after
// every tick. Later tasks add features to tickMatch but never change this file; it must keep passing.
import type { LevelDef } from "@kc/game-content";
import type { GameEvent, InputMsg } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { TICK_DT } from "../physics";
import { createRng } from "../rng";
import { useFixtureContent } from "../testing/content";
import { stateDigest, stateHash } from "../testing/digest";
import { LEVEL_KITCHEN, LEVEL_OPEN, LEVEL_WATER } from "../testing/fixtures";
import { newMatch } from "../testing/match";
import { feed, startPlaying } from "../testing/run";
import { getPlayer, setPlayerConnected } from "./players";
import { tickMatch } from "./tick";
import { checkInvariants, type Item } from "../items";
import type { MatchState, Slot } from "./types";

useFixtureContent();

type Fields = Partial<Omit<InputMsg, "seq">>;
/** One tick of the script: per slot, an input to feed, or a connection toggle (feed nothing). */
type ScriptTick = Map<Slot, Fields | "toggle">;

/**
 * The script from createRng(scriptSeed): for each tick and slot, mx, my ∈ {−1, 0, 1}, dash 5%,
 * interact 10%, throw 2%, prep 30%. With toggleChance > 0, one more draw per tick and slot: below
 * it, that slot's connection flips instead of an input being fed.
 */
function makeScript(scriptSeed: number, ticks: number, slots: Slot[], toggleChance = 0) {
  const rng = createRng(scriptSeed);
  const script: ScriptTick[] = [];
  for (let t = 0; t < ticks; t++) {
    const tick: ScriptTick = new Map();
    for (const slot of slots) {
      const fields: Fields = { mx: rng.int(3) - 1, my: rng.int(3) - 1 };
      if (rng.next() < 0.05) fields.dash = true;
      if (rng.next() < 0.1) fields.interact = true;
      if (rng.next() < 0.02) fields.throw = true;
      fields.prep = rng.next() < 0.3;
      tick.set(slot, toggleChance > 0 && rng.next() < toggleChance ? "toggle" : fields);
    }
    script.push(tick);
  }
  return script;
}

interface Opts {
  level: LevelDef;
  slots: Slot[];
  seed: number;
}

/** One match being driven through a script, one scripted tick per step(). */
interface Driver {
  state: MatchState;
  hashes: number[]; // hashes[0] at startsAtTick, then one after every scripted tick
  events: GameEvent[][];
  /** Runs the next scripted tick; false once the script is used up. */
  step(): boolean;
}

/**
 * The item invariants hold after every tick. LEVEL_OPEN is the one fixture with a known violation:
 * fried-rice is served on a plate but plateCount is 0 (deliberate, contracts §2.6); it must stay
 * exactly that one.
 */
function invariantGuard(state: MatchState, level: LevelDef): () => void {
  const baseline = checkInvariants(state);
  expect(baseline).toEqual(level === LEVEL_OPEN ? [expect.stringMatching(/^plate supply: /)] : []);
  return () => {
    const now = checkInvariants(state);
    if (now.length !== baseline.length || now.some((v, i) => v !== baseline[i])) {
      expect(now, `item invariants after tick ${state.tick}`).toEqual(baseline);
    }
  };
}

function drive(opts: Opts, script: ScriptTick[]): Driver {
  const state = newMatch(opts);
  const checkItems = invariantGuard(state, opts.level);
  const d: Driver = {
    state,
    hashes: [],
    events: [startPlaying(state)],
    step() {
      const tick = script[d.hashes.length - 1];
      if (tick === undefined) return false;
      for (const [slot, action] of tick) {
        if (action === "toggle") {
          setPlayerConnected(state, slot, !(getPlayer(state, slot)?.connected ?? false));
        } else {
          feed(state, slot, action);
        }
      }
      d.events.push(tickMatch(state, TICK_DT));
      checkItems();
      d.hashes.push(stateHash(state));
      return true;
    },
  };
  d.hashes.push(stateHash(state));
  return d;
}

interface Run {
  opts: Opts;
  script: ScriptTick[];
  hashes: number[];
  events: GameEvent[][];
  state: MatchState;
}

function play(opts: Opts, script: ScriptTick[]): Run {
  const d = drive(opts, script);
  while (d.step());
  return { opts, script, hashes: d.hashes, events: d.events, state: d.state };
}

/** The full digest after `index` scripted ticks of a fresh replay (index 0: at startsAtTick). */
function digestAt(run: Run, index: number): string {
  const d = drive(run.opts, run.script.slice(0, index));
  while (d.step());
  return stateDigest(d.state);
}

/** Index of the first differing hash, or -1. */
function firstDifference(a: { hashes: number[] }, b: { hashes: number[] }): number {
  const n = Math.max(a.hashes.length, b.hashes.length);
  for (let i = 0; i < n; i++) if (a.hashes[i] !== b.hashes[i]) return i;
  return -1;
}

/** Equal hashes after every tick; on a difference, replays both and shows the two full digests. */
function expectSameStates(a: Run, b: Run): void {
  const i = firstDifference(a, b);
  if (i >= 0) {
    expect(digestAt(b, i), `the states first differ after scripted tick ${i}`).toBe(digestAt(a, i));
  }
  expect(i, "first tick whose states differ").toBe(-1);
}

function nextFour(state: MatchState): number[] {
  return [state.rng.next(), state.rng.next(), state.rng.next(), state.rng.next()];
}

/** A complete Item (the digest test only needs one in the map). */
function anItem(id: number): Item {
  return {
    id,
    kind: "ingredient",
    def: "rice",
    state: "raw",
    method: null,
    progressVia: null,
    progressTicks: 0,
    burnTicks: 0,
    contents: [],
    dirty: null,
    home: null,
    loc: { kind: "onFloor", tx: 2, ty: 3 },
    lastHandler: null,
  };
}

describe("determinism", () => {
  it("gives equal states, events and rng on LEVEL_KITCHEN, seed 5, 2 players, 1200 ticks", () => {
    const opts = { level: LEVEL_KITCHEN, slots: [0, 1] as Slot[], seed: 5 };
    const script = makeScript(99, 1200, opts.slots);
    const a = play(opts, script);
    const b = play(opts, script);
    expect(a.hashes).toHaveLength(1201);
    expectSameStates(a, b);
    expect(a.events).toEqual(b.events);
    expect(nextFour(a.state)).toEqual(nextFour(b.state));
    // The script really moved the chefs and acknowledged inputs.
    expect(a.hashes[1200]).not.toBe(a.hashes[0]);
    expect(getPlayer(a.state, 0)?.input.ackSeq).toBe(1200);
  });

  const LEVELS = [LEVEL_OPEN, LEVEL_KITCHEN, LEVEL_WATER];
  const ROSTERS: Slot[][] = [
    [0, 1],
    [0, 2, 3],
    [0, 1, 2, 3],
  ];
  const CASES = LEVELS.flatMap((level) =>
    ROSTERS.map((slots) => [level.id, slots.length, level, slots] as const),
  );

  it.each(CASES)(
    "%s with %i players, with disconnects and reconnects, is equal after every tick",
    (_id, _n, level, slots) => {
      const opts = { level, slots, seed: 17 };
      const script = makeScript(1234, 360, slots, 0.02);
      const toggles = script.reduce(
        (n, tick) => n + [...tick.values()].filter((a) => a === "toggle").length,
        0,
      );
      expect(toggles).toBeGreaterThan(4); // the script does drop and restore players
      const a = play(opts, script);
      const b = play(opts, script);
      expectSameStates(a, b);
      expect(a.events).toEqual(b.events);
      expect(a.events.flat()).toContainEqual({ e: "playerBack", slot: expect.any(Number) });
      expect(nextFour(a.state)).toEqual(nextFour(b.state));
    },
  );

  it("two matches ticked alternately in one process each equal their solo run", () => {
    const optsA = { level: LEVEL_KITCHEN, slots: [0, 1] as Slot[], seed: 5 };
    const optsB = { level: LEVEL_WATER, slots: [3, 1, 0, 2] as Slot[], seed: 17 };
    const scriptA = makeScript(99, 600, optsA.slots);
    const scriptB = makeScript(7, 600, optsB.slots, 0.02);
    const soloA = play(optsA, scriptA);
    const soloB = play(optsB, scriptB);
    const a = drive(optsA, scriptA);
    const b = drive(optsB, scriptB);
    for (let more = true; more;) more = [a.step(), b.step()].some(Boolean);
    expectSameStates(soloA, { ...soloA, hashes: a.hashes, events: a.events, state: a.state });
    expectSameStates(soloB, { ...soloB, hashes: b.hashes, events: b.events, state: b.state });
    expect(a.events).toEqual(soloA.events);
    expect(b.events).toEqual(soloB.events);
    expect(nextFour(a.state)).toEqual(nextFour(soloA.state));
  });
});

describe("the digest is not blind", () => {
  const opts = { level: LEVEL_KITCHEN, slots: [0, 1] as Slot[], seed: 5 };

  it("a different seed changes the rng stream, and the digest (today only through the seed field: nothing draws from the rng yet)", () => {
    const script = makeScript(99, 60, opts.slots);
    const a = play(opts, script);
    const b = play({ ...opts, seed: 6 }, script);
    expect(firstDifference(a, b)).toBe(0);
    expect(nextFour(a.state)).not.toEqual(nextFour(b.state));
  });

  it("first differs on the tick that applies a single changed input", () => {
    const script = makeScript(99, 300, opts.slots);
    const changed = script.map((tick) => new Map(tick));
    const at = 100;
    const original = changed[at]?.get(0);
    if (original === undefined || original === "toggle") throw new Error("no input at tick 100");
    changed[at]?.set(0, { ...original, mx: original.mx === 1 ? -1 : 1 });
    const a = play(opts, script);
    const b = play(opts, changed);
    // hashes[at] is the state before script tick `at`; hashes[at + 1] is the first after it.
    expect(firstDifference(a, b)).toBe(at + 1);
    expect(digestAt(b, at + 1)).not.toBe(digestAt(a, at + 1));
    expect(digestAt(b, at)).toBe(digestAt(a, at));
  });

  it("hashes exactly the digest text", () => {
    const s = newMatch();
    startPlaying(s);
    const text = stateDigest(s);
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    expect(stateHash(s)).toBe(h >>> 0);
    const p = getPlayer(s, 0);
    if (p === null) throw new Error("no player 0");
    p.body.x += 1e-12;
    expect(stateHash(s)).not.toBe(h >>> 0);
  });

  it("canonicalises Maps, typed arrays and the rng, and refuses a NaN with its path", () => {
    const s = newMatch({ level: LEVEL_OPEN }); // no initial equipment: items starts empty
    const digest = stateDigest(s);
    expect(digest).toContain('"rng":"rng"');
    expect(digest).toContain(`"solid":[${Array.from(s.level.world.solid).join(",")}]`);
    expect(digest).toContain('"snapshot":{"env":"","items":[],"orderIds":""');
    s.items.set(7, anItem(7));
    expect(stateDigest(s)).toContain('"items":[[7,{"burnTicks":0,"contents":[],"def":"rice",');
    const p = getPlayer(s, 1);
    if (p === null) throw new Error("no player 1");
    p.body.x = Number.NaN;
    expect(() => stateDigest(s)).toThrow("NaN at state.players[1].body.x");
    expect(() => stateHash(s)).toThrow("NaN at state.players[1].body.x");
  });
});
