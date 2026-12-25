// Fire spread and the extinguisher (contracts §3.8, §5.4 rules 1 and 7, §5.5, G7). Every expected call
// number is derived by hand from the fixture data: 60 ticks per second, fireSpreadSeconds 10 (600),
// extinguishSeconds 1.5 (90), burnSeconds 8 (480), igniteSeconds 6 (840). "Call n" is the n-th tickFire
// (or tickHeat + tickFire pair) of a scenario.
// LEVEL_KITCHEN stations: 9 B (1,3), 10 C (4,3), 11 C (5,3), 12 U (8,3, pot), 13 B (1,4), 14 C (4,4),
// 15 C (5,4), 16 F (8,4, pan), 17 G (1,5), 18 M (8,5, steamer), 19 R (1,7, dish rack), 20 K (2,7, sink), 23 X (5,7,
// counter with the extinguisher), 26 S (8,7, empty stove). Orthogonal neighbour stations: 16 → 12, 18;
// 12 → 16; 18 → 16.
import type { GameEvent } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { content } from "../content";
import {
  buildInteractView,
  resolveInteract,
  resolvePrep,
  selectInteractRule,
} from "../interaction";
import { checkInvariants, getItem, heldItem, moveItem, stationItem } from "../items";
import { isWalkableTile, stationAt } from "../level";
import type { MatchState } from "../match";
import { createRng } from "../rng";
import { useFixtureContent } from "../testing/content";
import { rngDraws } from "../testing/digest";
import { LEVEL_KITCHEN, withLevel } from "../testing/fixtures";
import { ingredientInit, putIn, putOn } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { eruptionOf, LEVEL_QUIET_VOLCANO } from "../testing/volcano";
import { tickFire } from "./fire";
import { igniteStation, tickHeat } from "./heat";

useFixtureContent();

const POT = 1;
const PAN = 2;
const COUNTER = 10;
const POT_STOVE = 12;
const PAN_STOVE = 16;
const STEAMER_STOVE = 18;
const EXTINGUISHER_COUNTER = 23;
const FLAMMABLE_TYPES = ["counter", "board", "stove", "grill"];

interface Logged {
  call: number;
  event: GameEvent;
}

function fresh(seed = 1): MatchState {
  const state = newMatch({ seed });
  expect(checkInvariants(state)).toEqual([]);
  expect(rngDraws(state)).toBe(0);
  return state;
}

function fireOf(state: MatchState, stationId: number) {
  const s = state.level.stations[stationId - 1];
  if (s?.id !== stationId) throw new Error(`no station ${stationId}`);
  return s.fire;
}

function burningIds(state: MatchState): number[] {
  return state.level.stations.filter((s) => s.fire !== null).map((s) => s.id);
}

function flammableIds(state: MatchState): number[] {
  return state.level.stations
    .filter((s) => content().stationTypes[s.type].flammable)
    .map((s) => s.id);
}

function ignite(state: MatchState, ...ids: number[]): void {
  const events: GameEvent[] = [];
  for (const id of ids) igniteStation(state, id, events);
}

/** Runs `n` tickFire calls numbered from `from` (with tickHeat first when `heat`); returns the events. */
function run(state: MatchState, n: number, opts?: { from?: number; heat?: boolean }): Logged[] {
  const from = opts?.from ?? 1;
  const log: Logged[] = [];
  for (let call = from; call < from + n; call++) {
    const events: GameEvent[] = [];
    if (opts?.heat === true) tickHeat(state, events);
    tickFire(state, events);
    for (const event of events) log.push({ call, event });
    const violations = checkInvariants(state);
    if (violations.length > 0) throw new Error(`call ${call}: ${violations.join("; ")}`);
  }
  return log;
}

/** The facing byte from a tile centre toward an orthogonally adjacent tile (0 right, 64 down, 128 left, 192 up). */
function facingToward(dx: number, dy: number): number {
  if (dx === 1) return 0;
  if (dy === 1) return 64;
  if (dx === -1) return 128;
  return 192;
}

/** Every (tile centre, facing) beside station `id` from which a chef stands on a walkable tile facing it. */
function standsBeside(state: MatchState, id: number): { x: number; y: number; facing: number }[] {
  const s = state.level.stations[id - 1];
  if (s === undefined) throw new Error(`no station ${id}`);
  const out: { x: number; y: number; facing: number }[] = [];
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ] as const) {
    const tx = s.x - dx;
    const ty = s.y - dy;
    if (isWalkableTile(state.level, tx, ty)) {
      out.push({ x: tx + 0.5, y: ty + 0.5, facing: facingToward(dx, dy) });
    }
  }
  return out;
}

describe("tickFire: spread timing and the rng", () => {
  it.each([1, 2, 3])(
    "seed %i: stove 16 spreads nothing for 599 calls, then call 600 ignites [12, 18][int(2)] with one draw",
    (seed) => {
      const state = fresh(seed);
      ignite(state, PAN_STOVE);
      expect(run(state, 599)).toEqual([]);
      expect(fireOf(state, PAN_STOVE)?.spreadTicks).toBe(599);
      expect(rngDraws(state)).toBe(0);

      const expected = createRng(seed).int(2) === 0 ? POT_STOVE : STEAMER_STOVE;
      const log = run(state, 1, { from: 600 });
      expect(log).toEqual([{ call: 600, event: { e: "fireStart", stationId: expected } }]);
      expect(rngDraws(state)).toBe(1);
      expect(burningIds(state)).toEqual([expected, PAN_STOVE].sort((a, b) => a - b));
      expect(fireOf(state, PAN_STOVE)).toEqual({ spreadTicks: 0, sprayTicks: 0 });
      // Ignited during the call: it neither counted nor spread in it.
      expect(fireOf(state, expected)).toEqual({ spreadTicks: 0, sprayTicks: 0 });
    },
  );

  it.each([1, 2, 3])(
    "seed %i: at call 1200 stove 16 spreads to the last neighbour; the new fire has no candidate (2 draws in all)",
    (seed) => {
      const state = fresh(seed);
      ignite(state, PAN_STOVE);
      const first = run(state, 600);
      const rng = createRng(seed);
      const a = rng.int(2) === 0 ? POT_STOVE : STEAMER_STOVE;
      const other = a === POT_STOVE ? STEAMER_STOVE : POT_STOVE;
      expect(first).toEqual([{ call: 600, event: { e: "fireStart", stationId: a } }]);

      expect(run(state, 599, { from: 601 })).toEqual([]);
      expect(fireOf(state, a)?.spreadTicks).toBe(599);
      const second = run(state, 1, { from: 1200 });
      // Stove 16 has the single candidate `other`: int(1) is still drawn (n ≥ 1). `a` has none: no draw.
      expect(second).toEqual([{ call: 1200, event: { e: "fireStart", stationId: other } }]);
      expect(rngDraws(state)).toBe(2);
      expect(burningIds(state)).toEqual([POT_STOVE, PAN_STOVE, STEAMER_STOVE]);
      expect(fireOf(state, PAN_STOVE)?.spreadTicks).toBe(0);
      expect(fireOf(state, a)?.spreadTicks).toBe(0);
      expect(fireOf(state, other)?.spreadTicks).toBe(0);

      // From now on nothing can spread: no more draws, ever.
      expect(run(state, 1800, { from: 1201 })).toEqual([]);
      expect(rngDraws(state)).toBe(2);
    },
  );

  it.each([1, 2, 3])(
    "seed %i: a counter whose only neighbour is the trash burns 1200 calls alone and never touches the rng",
    (seed) => {
      const grid = LEVEL_KITCHEN.grid.map((row) => (row === "#3......4#" ? "#3..C...4#" : row));
      const state = newMatch({ seed, level: withLevel(LEVEL_KITCHEN, { grid }) });
      const lone = stationAt(state.level, 4, 6)?.id ?? 0;
      expect(stationAt(state.level, 4, 7)?.type).toBe("trash");
      ignite(state, lone);
      expect(run(state, 1200)).toEqual([]);
      expect(burningIds(state)).toEqual([lone]);
      expect(rngDraws(state)).toBe(0);
      expect(state.rng.next()).toBe(createRng(seed).next());
    },
  );

  it("a station tickHeat ignited earlier in the same tick is included: spread timer 1 after the tick (G7)", () => {
    const state = fresh();
    putIn(state, PAN, ingredientInit("egg", "burnt"), { method: "fry" });
    getItem(state, PAN).burnTicks = 839;
    const log = run(state, 1, { heat: true });
    expect(log).toEqual([{ call: 1, event: { e: "fireStart", stationId: PAN_STOVE } }]);
    expect(fireOf(state, PAN_STOVE)?.spreadTicks).toBe(1);
    // So its first spread comes 599 calls later, at call 600.
    expect(run(state, 598, { from: 2, heat: true })).toEqual([]);
    expect(run(state, 1, { from: 600, heat: true })).toHaveLength(1);
    expect(rngDraws(state)).toBe(1);
  });

  it("two fires with disjoint candidates draw in station id order, not in ignition order", () => {
    // 10 (4,3) → candidates [11, 14]; 16 (8,4) → candidates [12, 18]. Lit 16 first, then 10: still 10 takes the
    // first draw r1 and 16 the second draw r2. Seeds 1–4 and 6 have r1 ≠ r2 (seed 5: r1 = r2), so with the
    // order reversed the burning set itself differs, not only the order of the events.
    let differing = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const state = fresh(seed);
      ignite(state, PAN_STOVE, COUNTER);
      const log = run(state, 600);
      const rng = createRng(seed);
      const r1 = rng.int(2);
      const r2 = rng.int(2);
      if (r1 !== r2) differing += 1;
      const fromCounter = r1 === 0 ? 11 : 14;
      const fromStove = r2 === 0 ? POT_STOVE : STEAMER_STOVE;
      expect(burningIds(state)).toEqual(
        [COUNTER, fromCounter, fromStove, PAN_STOVE].sort((a, b) => a - b),
      );
      expect(log).toEqual([
        { call: 600, event: { e: "fireStart", stationId: fromCounter } },
        { call: 600, event: { e: "fireStart", stationId: fromStove } },
      ]);
      expect(rngDraws(state)).toBe(2);
    }
    expect(differing).toBe(5);
  });

  it("a later fire sees the candidates an earlier fire of the same call just took", () => {
    // 10 (4,3) and 15 (5,4) burning: the flammable neighbours of each are 11 and 14.
    // 10 goes first: it ignites [11, 14][r1]; 15 then has the one left: [that one][int(1)].
    for (const seed of [1, 2, 3, 4]) {
      const state = fresh(seed);
      ignite(state, COUNTER, 15);
      const log = run(state, 600);
      const rng = createRng(seed);
      const first = rng.int(2) === 0 ? 11 : 14;
      const second = first === 11 ? 14 : 11;
      expect(log).toEqual([
        { call: 600, event: { e: "fireStart", stationId: first } },
        { call: 600, event: { e: "fireStart", stationId: second } },
      ]);
      expect(rngDraws(state)).toBe(2);
    }
  });
});

describe("tickFire: burning what is on a burning station", () => {
  it("a raw carrot put on burning counter 10 is burnt after one call", () => {
    const state = fresh();
    ignite(state, COUNTER);
    const carrot = putOn(state, COUNTER, ingredientInit("carrot"));
    expect(run(state, 1)).toEqual([]);
    expect(carrot.state).toBe("burnt");
  });

  it("ingredients in a container on a burning counter are burnt each call", () => {
    const state = fresh();
    ignite(state, COUNTER);
    const plate = putOn(state, COUNTER, { kind: "container", def: "plate" });
    // A plate item outside the stack breaks the plate count, so take one from the stack.
    const stack = state.level.stations.find((s) => s.type === "plate-stack");
    if (stack === undefined) throw new Error("no plate stack");
    stack.clean -= 1;
    const rice = putIn(state, plate.id, ingredientInit("rice", "cooked"), { method: "boil" });
    run(state, 1);
    expect(rice).toMatchObject({ state: "burnt", method: "boil" });
  });
});

describe("tickFire: safety", () => {
  it("fire never reaches a station that can't burn (20 seeds, 6000 calls); every draw ignites one station", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const state = fresh(seed);
      const pick = createRng(seed + 1000); // the test's own choice, not state.rng
      const candidates = flammableIds(state);
      const start = candidates[pick.int(candidates.length)] ?? 0;
      ignite(state, start);
      const log = run(state, 6000);
      for (const s of state.level.stations) {
        if (s.fire !== null) expect(FLAMMABLE_TYPES).toContain(s.type);
      }
      // A spread draws only with ≥ 1 candidate and always ignites it: draws = fires started by spread.
      expect(rngDraws(state)).toBe(log.filter((l) => l.event.e === "fireStart").length);
      expect(log.every((l) => l.event.e === "fireStart" && l.call % 600 === 0)).toBe(true);
    }
  });

  it("an item can always be taken off a burning station: the pot on burning stove 12 (rule 1)", () => {
    const state = fresh();
    ignite(state, POT_STOVE);
    placeChef(state, 0, 7.5, 3.5, 0);
    const events: GameEvent[] = [];
    resolveInteract(state, 0, events);
    expect(events).toEqual([{ e: "pickup", slot: 0, itemId: POT }]);
    expect(heldItem(state, 0)?.id).toBe(POT);
  });

  it("with every flammable station burning and holding an item, each item can be picked up from beside it", () => {
    for (const id of flammableIds(fresh())) {
      const state = fresh();
      for (const f of flammableIds(state)) {
        if (stationItem(state, f) === null) putOn(state, f, ingredientInit("carrot", "chopped"));
      }
      ignite(state, ...flammableIds(state));
      run(state, 1);
      expect(burningIds(state)).toEqual(flammableIds(state));
      const item = stationItem(state, id);
      if (item === null) throw new Error(`station ${id} lost its item`);
      const stands = standsBeside(state, id);
      expect(stands.length).toBeGreaterThan(0);
      for (const { x, y, facing } of stands) {
        placeChef(state, 0, x, y, facing);
        expect(selectInteractRule(buildInteractView(state, 0))).toEqual({ kind: "pickUp" });
      }
      const events: GameEvent[] = [];
      resolveInteract(state, 0, events);
      expect(events).toEqual([{ e: "pickup", slot: 0, itemId: item.id }]);
      expect(heldItem(state, 0)?.id).toBe(item.id);
      // Holding it, the burning station refuses it back (rule 7).
      const back: GameEvent[] = [];
      resolveInteract(state, 0, back);
      expect(back).toEqual([{ e: "interactRejected", slot: 0, reason: "on_fire" }]);
      expect(heldItem(state, 0)?.id).toBe(item.id);
      expect(checkInvariants(state)).toEqual([]);
    }
  });

  it("the extinguisher can always be used: off burning counter 23, it puts out every fire in the kitchen", () => {
    const state = fresh();
    ignite(state, ...flammableIds(state));
    expect(fireOf(state, EXTINGUISHER_COUNTER)).not.toBeNull();
    placeChef(state, 0, 5.5, 6.5, 64);
    const events: GameEvent[] = [];
    resolveInteract(state, 0, events);
    expect(heldItem(state, 0)?.kind).toBe("extinguisher");

    for (const id of flammableIds(state)) {
      const [stand] = standsBeside(state, id);
      if (stand === undefined) throw new Error(`station ${id} has no walkable side`);
      placeChef(state, 0, stand.x, stand.y, stand.facing);
      const out: GameEvent[] = [];
      for (let i = 0; i < 90; i++) resolvePrep(state, 0, true, out);
      expect(out).toEqual([{ e: "fireOut", stationId: id }]);
    }
    expect(burningIds(state)).toEqual([]);
  });
});

describe("food a fire has burnt, once the fire is out", () => {
  it.each([
    ["in the pot on its stove", POT_STOVE, 200],
    ["on the grill", 17, 0],
  ])(
    "%s gives no burn warning and no second burnt event, and ignites after 6 s",
    (_, id, before) => {
      const state = fresh();
      const food =
        id === POT_STOVE
          ? putIn(state, POT, ingredientInit("rice", "cooked"), { method: "boil" })
          : putOn(state, id, ingredientInit("bread", "raw"));
      const vessel = id === POT_STOVE ? getItem(state, POT) : food;
      vessel.burnTicks = before;
      ignite(state, id);
      expect(food.state).toBe("burnt");
      expect(vessel.burnTicks).toBe(480);
      run(state, 100, { heat: true });
      const station = state.level.stations[id - 1];
      if (station === undefined) throw new Error("no station");
      station.fire = null; // put out
      expect(run(state, 360, { heat: true })).toEqual([
        { call: 360, event: { e: "fireStart", stationId: id } },
      ]);
    },
  );

  it("a pot of food that burnt on a counter is not about to burn on a stove; an empty pot stays at 0", () => {
    const state = fresh();
    const pot = getItem(state, POT);
    putIn(state, POT, ingredientInit("rice"));
    moveItem(state, POT, { kind: "onStation", stationId: COUNTER });
    ignite(state, COUNTER, PAN_STOVE);
    expect(pot.burnTicks).toBe(480);
    expect(getItem(state, PAN).burnTicks).toBe(0);
    moveItem(state, POT, { kind: "onStation", stationId: POT_STOVE });
    expect(run(state, 360, { heat: true })).toEqual([
      { call: 360, event: { e: "fireStart", stationId: POT_STOVE } },
    ]);
  });
});

describe("fire → spray → clamp → re-ignite, end to end", () => {
  it("the pan burns and ignites stove 16 by heat; sprayed out after 90 ticks; burnTicks 480; re-ignites 360 calls later", () => {
    const state = fresh();
    const egg = putIn(state, PAN, ingredientInit("egg", "cooked"), { method: "fry" });
    const before = run(state, 840, { heat: true });
    expect(before.map((l) => [l.call, l.event.e])).toEqual([
      [240, "burnWarning"],
      [480, "burnt"],
      [840, "fireStart"],
    ]);
    expect(egg.state).toBe("burnt");
    expect(getItem(state, PAN).burnTicks).toBe(840);
    // Every other flammable station burning too, counter 23 with the extinguisher included.
    ignite(state, ...flammableIds(state));
    expect(burningIds(state)).toEqual(flammableIds(state));

    placeChef(state, 0, 5.5, 6.5, 64);
    const picked: GameEvent[] = [];
    resolveInteract(state, 0, picked);
    expect(heldItem(state, 0)?.kind).toBe("extinguisher");
    placeChef(state, 0, 7.5, 4.5, 0);
    const spray: GameEvent[] = [];
    for (let i = 1; i <= 89; i++) resolvePrep(state, 0, true, spray);
    expect(spray).toEqual([]);
    expect(fireOf(state, PAN_STOVE)?.sprayTicks).toBe(89);
    resolvePrep(state, 0, true, spray);
    expect(spray).toEqual([{ e: "fireOut", stationId: PAN_STOVE }]);
    expect(fireOf(state, PAN_STOVE)).toBeNull();
    expect(getItem(state, PAN).burnTicks).toBe(480);

    const draws = rngDraws(state);
    const after = run(state, 360, { heat: true });
    expect(after).toEqual([{ call: 360, event: { e: "fireStart", stationId: PAN_STOVE } }]);
    expect(getItem(state, PAN).burnTicks).toBe(840);
    expect(rngDraws(state)).toBe(draws);
  });
});

// LEVEL_QUIET_VOLCANO: 11 C (2,4) stands alone; 12 B (5,5) too; 17 U (5,7), 18 F (6,7), 19 M (7,7) and
// 20 G (8,7) are side by side, and 13 C (1,7) has only the sink beside it.
describe("tickFire: burning floor tiles", () => {
  function burning(tiles: [number, number][], seed = 1): MatchState {
    const state = newMatch({ level: LEVEL_QUIET_VOLCANO, seed });
    eruptionOf(state).fires = tiles.map(([x, y]) => ({
      x,
      y,
      sinceTick: 0,
      spreadTicks: 0,
      sprayTicks: 0,
    }));
    return state;
  }
  const fires = (state: MatchState) => eruptionOf(state).fires;

  it("lights the counter beside it at call 600, with one draw, and the next call counts again", () => {
    const state = burning([[3, 4]]);
    expect(run(state, 599)).toEqual([]);
    expect(rngDraws(state)).toBe(0);
    expect(run(state, 1, { from: 600 })).toEqual([
      { call: 600, event: { e: "fireStart", stationId: 11 } },
    ]);
    expect(rngDraws(state)).toBe(1);
    expect(fires(state)[0]?.spreadTicks).toBe(0);
    expect(fireOf(state, 11)).toEqual({ spreadTicks: 0, sprayTicks: 0 });
    // Nothing is left to light: no more draws.
    expect(run(state, 1200, { from: 601 })).toEqual([]);
    expect(rngDraws(state)).toBe(1);
  });

  it("never lights another floor tile or a station that cannot burn; nor does a station fire", () => {
    const state = burning([
      [2, 6], // above the sink 14
      [4, 2], // below the crate 4
    ]);
    ignite(state, 11);
    expect(run(state, 1200)).toEqual([]);
    expect(fires(state).map((f) => [f.x, f.y])).toEqual([
      [2, 6],
      [4, 2],
    ]);
    expect(burningIds(state)).toEqual([11]);
    expect(rngDraws(state)).toBe(0);
  });

  it("comes after the burning stations, tile by tile", () => {
    // 18 F has 17 and 19 beside it; tile (3,4) has 11; tile (4,5) has 12.
    for (const seed of [1, 2, 3, 4, 5]) {
      const state = burning(
        [
          [3, 4],
          [4, 5],
        ],
        seed,
      );
      ignite(state, 18);
      const first = createRng(seed).int(2) === 0 ? 17 : 19;
      expect(run(state, 600).map((l) => l.event)).toEqual([
        { e: "fireStart", stationId: first },
        { e: "fireStart", stationId: 11 },
        { e: "fireStart", stationId: 12 },
      ]);
      expect(rngDraws(state)).toBe(3);
    }
  });
});
