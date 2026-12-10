// The standing determinism guard: the same seed and the same inputs give the same state after
// every tick. Later tasks add features to tickMatch but never change this file; it must keep passing.
import type { LevelDef } from "@kc/game-content";
import type { GameEvent, InputMsg } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { TICK_DT } from "../physics";
import { createRng } from "../rng";
import { useFixtureContent } from "../testing/content";
import { stateDigest } from "../testing/digest";
import { LEVEL_KITCHEN, LEVEL_OPEN, LEVEL_WATER } from "../testing/fixtures";
import { newMatch } from "../testing/match";
import { feed, startPlaying } from "../testing/run";
import { getPlayer, setPlayerConnected } from "./players";
import { tickMatch } from "./tick";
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

interface Run {
  digests: string[]; // digests[0] at startsAtTick, then one after every scripted tick
  events: GameEvent[][];
  state: MatchState;
}

function play(opts: { level: LevelDef; slots: Slot[]; seed: number }, script: ScriptTick[]): Run {
  const state = newMatch(opts);
  const events = [startPlaying(state)];
  const digests = [stateDigest(state)];
  for (const tick of script) {
    for (const [slot, action] of tick) {
      if (action === "toggle") {
        setPlayerConnected(state, slot, !(getPlayer(state, slot)?.connected ?? false));
      } else {
        feed(state, slot, action);
      }
    }
    events.push(tickMatch(state, TICK_DT));
    digests.push(stateDigest(state));
  }
  return { digests, events, state };
}

/** Index of the first differing digest, or -1. */
function firstDifference(a: Run, b: Run): number {
  const n = Math.max(a.digests.length, b.digests.length);
  for (let i = 0; i < n; i++) if (a.digests[i] !== b.digests[i]) return i;
  return -1;
}

function nextFour(state: MatchState): number[] {
  return [state.rng.next(), state.rng.next(), state.rng.next(), state.rng.next()];
}

describe("determinism", () => {
  it("gives equal digests, events and rng on LEVEL_KITCHEN, seed 5, 2 players, 1200 ticks", () => {
    const opts = { level: LEVEL_KITCHEN, slots: [0, 1] as Slot[], seed: 5 };
    const script = makeScript(99, 1200, opts.slots);
    const a = play(opts, script);
    const b = play(opts, script);
    expect(a.digests).toHaveLength(1201);
    expect(firstDifference(a, b), "first tick whose digests differ").toBe(-1);
    expect(a.events).toEqual(b.events);
    expect(nextFour(a.state)).toEqual(nextFour(b.state));
    // The script really moved the chefs and acknowledged inputs.
    expect(a.digests[1200]).not.toBe(a.digests[0]);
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
      expect(firstDifference(a, b), "first tick whose digests differ").toBe(-1);
      expect(a.events).toEqual(b.events);
      expect(a.events.flat()).toContainEqual({ e: "playerBack", slot: expect.any(Number) });
      expect(nextFour(a.state)).toEqual(nextFour(b.state));
    },
  );
});

describe("the digest is not blind", () => {
  const opts = { level: LEVEL_KITCHEN, slots: [0, 1] as Slot[], seed: 5 };

  it("differs for a different seed", () => {
    const script = makeScript(99, 60, opts.slots);
    const a = play(opts, script);
    const b = play({ ...opts, seed: 6 }, script);
    expect(firstDifference(a, b)).toBe(0);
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
    // digests[at] is the state before script tick `at`; digests[at + 1] is the first after it.
    expect(firstDifference(a, b)).toBe(at + 1);
  });

  it("canonicalises Maps, typed arrays and the rng, and refuses a NaN with its path", () => {
    const s = newMatch();
    const digest = stateDigest(s);
    expect(digest).toContain('"rng":"rng"');
    expect(digest).toContain(`"solid":[${Array.from(s.level.world.solid).join(",")}]`);
    expect(digest).toContain('"snapshot":{"env":"","items":[],"orderIds":""');
    s.items.set(7, { id: 7 } as never);
    expect(stateDigest(s)).toContain('"items":[[7,{"id":7}]]');
    const p = getPlayer(s, 1);
    if (p === null) throw new Error("no player 1");
    p.body.x = Number.NaN;
    expect(() => stateDigest(s)).toThrow("NaN at state.players[1].body.x");
  });
});
