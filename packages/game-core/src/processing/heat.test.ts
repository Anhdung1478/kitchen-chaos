// Heat, cooking, burning and ignition (contracts §3.8, §5.5, O-13, G3, G7). Every expected call
// number is derived by hand from the fixture data: 60 ticks per second, burnWarnSeconds 4 (240),
// burnSeconds 8 (480), igniteSeconds 6 (burnSeconds + igniteSeconds = 840). "Call n" is the n-th
// tickHeat of a scenario. LEVEL_KITCHEN stations: 10 C, 12 U (pot, item 1), 16 F (pan, item 2),
// 17 G, 18 M (steamer, item 3), 9 B, 20 K (sink), 26 S (empty stove).
import type { GameEvent } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { checkInvariants, getItem, moveItem, playerOf, type Item } from "../items";
import type { MatchState } from "../match";
import { useFixtureContent } from "../testing/content";
import { ingredientInit, putIn, putOn } from "../testing/items";
import { newMatch } from "../testing/match";
import { burnEverythingOn, igniteStation, tickHeat } from "./heat";

useFixtureContent();

const POT = 1;
const PAN = 2;
const STEAMER = 3;
const COUNTER = 10;
const POT_STOVE = 12;
const PAN_STOVE = 16;
const GRILL = 17;
const STEAMER_STOVE = 18;
const BOARD = 9;
const SINK = 20;
const EMPTY_STOVE = 26;

interface Logged {
  call: number;
  event: GameEvent;
}

/** Runs `n` tickHeat calls, numbering them from `from`; returns every event with its call number. */
function run(state: MatchState, n: number, from = 1): Logged[] {
  const log: Logged[] = [];
  for (let call = from; call < from + n; call++) {
    const events: GameEvent[] = [];
    tickHeat(state, events);
    for (const event of events) log.push({ call, event });
  }
  return log;
}

/** Runs calls until (and including) call `to`, checking the invariants after each one. */
function runChecked(state: MatchState, to: number, from = 1): Logged[] {
  const log: Logged[] = [];
  for (let call = from; call <= to; call++) {
    log.push(...run(state, 1, call));
    const violations = checkInvariants(state);
    if (violations.length > 0) throw new Error(`call ${call}: ${violations.join("; ")}`);
  }
  return log;
}

function fresh(): MatchState {
  const state = newMatch();
  expect(checkInvariants(state)).toEqual([]);
  return state;
}

describe("tickHeat: cooking in cookware", () => {
  it("a pot of raw rice handled by slot 0 cooks by boiling at call 600", () => {
    const state = fresh();
    const rice = putIn(state, POT, ingredientInit("rice"), { lastHandler: 0 });
    const before = runChecked(state, 599);
    expect(before).toEqual([]);
    expect(rice.state).toBe("raw");
    expect(rice.progressVia).toBe("boil");
    expect(rice.progressTicks).toBe(599);

    const at = runChecked(state, 600, 600);
    expect(at).toEqual([{ call: 600, event: { e: "cookDone", itemId: rice.id } }]);
    expect(rice).toMatchObject({
      state: "cooked",
      method: "boil",
      progressTicks: 0,
      progressVia: null,
    });
    expect(playerOf(state, 0)?.stats.itemsCooked).toBe(1);
    expect(playerOf(state, 1)?.stats.itemsCooked).toBe(0);
    expect(getItem(state, POT).burnTicks).toBe(0);
  });

  it("a pan with a raw egg: cooked 360, warning 600, burnt 840, fire on its stove at 1200", () => {
    const state = fresh();
    const egg = putIn(state, PAN, ingredientInit("egg"));
    const log = runChecked(state, 1200);
    expect(log).toEqual([
      { call: 360, event: { e: "cookDone", itemId: egg.id } },
      { call: 600, event: { e: "burnWarning", itemId: PAN } },
      { call: 840, event: { e: "burnt", itemId: PAN } },
      { call: 1200, event: { e: "fireStart", stationId: PAN_STOVE } },
    ]);
    expect(egg).toMatchObject({ state: "burnt", method: "fry", progressTicks: 0 });
    expect(state.level.stations[PAN_STOVE - 1]?.fire).toEqual({ spreadTicks: 0, sprayTicks: 0 });
    expect(getItem(state, PAN).burnTicks).toBe(840);
    // No lastHandler: nobody is credited.
    expect(playerOf(state, 0)?.stats.itemsCooked).toBe(0);
  });

  it("checks each milestone exactly: the egg is cooked at 360, burnt at 840, not one call earlier", () => {
    const state = fresh();
    const egg = putIn(state, PAN, ingredientInit("egg"));
    run(state, 359);
    expect(egg.state).toBe("raw");
    run(state, 1, 360);
    expect(egg.state).toBe("cooked");
    run(state, 479, 361); // up to call 839
    expect(egg.state).toBe("cooked");
    expect(getItem(state, PAN).burnTicks).toBe(479);
    run(state, 1, 840);
    expect(egg).toMatchObject({ state: "burnt", progressVia: null });
    run(state, 359, 841); // up to call 1199
    expect(state.level.stations[PAN_STOVE - 1]?.fire).toBeNull();
  });

  it("each ingredient has its own clock: chopped carrot at 360, rice at 600; burn timer starts at 601", () => {
    const state = fresh();
    const rice = putIn(state, POT, ingredientInit("rice"), { lastHandler: 1 });
    const carrot = putIn(state, POT, ingredientInit("carrot", "chopped"), { lastHandler: 0 });
    const log = runChecked(state, 600);
    expect(log).toEqual([
      { call: 360, event: { e: "cookDone", itemId: carrot.id } },
      { call: 600, event: { e: "cookDone", itemId: rice.id } },
    ]);
    expect(carrot).toMatchObject({ state: "cooked", method: "boil" });
    expect(rice).toMatchObject({ state: "cooked", method: "boil" });
    expect(getItem(state, POT).burnTicks).toBe(0);
    expect(playerOf(state, 0)?.stats.itemsCooked).toBe(1);
    expect(playerOf(state, 1)?.stats.itemsCooked).toBe(1);
    runChecked(state, 601, 601);
    expect(getItem(state, POT).burnTicks).toBe(1);
  });

  it("while any ingredient is still raw, the burn timer does not advance", () => {
    const state = fresh();
    putIn(state, POT, ingredientInit("carrot", "cooked"), { method: "boil" });
    const rice = putIn(state, POT, ingredientInit("rice"));
    runChecked(state, 599);
    expect(getItem(state, POT).burnTicks).toBe(0);
    runChecked(state, 600, 600);
    expect(rice.state).toBe("cooked");
    expect(getItem(state, POT).burnTicks).toBe(0);
  });

  it("a raw ingredient the vessel cannot cook blocks the burn timer and never progresses", () => {
    const state = fresh();
    putIn(state, POT, ingredientInit("rice", "cooked"), { method: "boil" });
    const carrot = putIn(state, POT, ingredientInit("carrot")); // raw carrot has no boil transition
    runChecked(state, 300);
    expect(carrot).toMatchObject({ state: "raw", progressTicks: 0, progressVia: null });
    expect(getItem(state, POT).burnTicks).toBe(0);
  });

  it("an empty vessel neither cooks nor burns", () => {
    const state = fresh();
    expect(runChecked(state, 900)).toEqual([]);
    expect(getItem(state, POT).burnTicks).toBe(0);
    expect(getItem(state, PAN).burnTicks).toBe(0);
  });

  it("a steamer with two raw shrimp cooks both at call 480 by steaming", () => {
    const state = fresh();
    const a = putIn(state, STEAMER, ingredientInit("shrimp"));
    const b = putIn(state, STEAMER, ingredientInit("shrimp"));
    const log = runChecked(state, 480);
    expect(log).toEqual([
      { call: 480, event: { e: "cookDone", itemId: a.id } },
      { call: 480, event: { e: "cookDone", itemId: b.id } },
    ]);
    expect(a).toMatchObject({ state: "cooked", method: "steam" });
    expect(b).toMatchObject({ state: "cooked", method: "steam" });
    expect(state.level.stations[STEAMER_STOVE - 1]?.itemId).toBe(STEAMER);
  });

  it("progress made by another method is reset when the via changes", () => {
    const state = fresh();
    // An egg with 200 ticks of frying goes into the pot: boiling starts from 0 (boil egg = 7 s).
    const egg = putIn(state, POT, ingredientInit("egg"), {
      progressVia: "fry",
      progressTicks: 200,
    });
    runChecked(state, 1);
    expect(egg).toMatchObject({ progressVia: "boil", progressTicks: 1 });
    const log = runChecked(state, 420, 2);
    expect(log).toEqual([{ call: 420, event: { e: "cookDone", itemId: egg.id } }]);
    expect(egg.method).toBe("boil");
  });
});

describe("tickHeat: off heat (O-13) and movable cookware", () => {
  it("a pot taken off the stove keeps its progress, then finishes on the empty stove", () => {
    const state = fresh();
    const rice = putIn(state, POT, ingredientInit("rice"));
    runChecked(state, 300);
    expect(rice.progressTicks).toBe(300);
    moveItem(state, POT, { kind: "onStation", stationId: COUNTER });
    expect(runChecked(state, 400, 301)).toEqual([]);
    expect(rice).toMatchObject({ state: "raw", progressVia: "boil", progressTicks: 300 });

    moveItem(state, POT, { kind: "onStation", stationId: EMPTY_STOVE });
    const log = runChecked(state, 700, 401);
    expect(log).toEqual([{ call: 700, event: { e: "cookDone", itemId: rice.id } }]);
    expect(rice).toMatchObject({ state: "cooked", method: "boil" });
  });

  it("off heat, a burn timer of 100 is kept and does not advance", () => {
    const state = fresh();
    putIn(state, POT, ingredientInit("rice", "cooked"), { method: "boil" });
    getItem(state, POT).burnTicks = 100;
    moveItem(state, POT, { kind: "onStation", stationId: COUNTER });
    expect(runChecked(state, 200)).toEqual([]);
    expect(getItem(state, POT).burnTicks).toBe(100);
    // Back on heat, it carries on from 100: the warning comes at burn tick 240, 140 calls later.
    moveItem(state, POT, { kind: "onStation", stationId: EMPTY_STOVE });
    const log = runChecked(state, 340, 201);
    expect(log).toEqual([{ call: 340, event: { e: "burnWarning", itemId: POT } }]);
  });

  it("nothing else is heated: an ingredient on a stove, cookware on a grill or on a counter, a held pan", () => {
    const state = fresh();
    const loose = putOn(state, EMPTY_STOVE, ingredientInit("rice"));
    moveItem(state, POT, { kind: "onStation", stationId: GRILL });
    const inPot = putIn(state, POT, ingredientInit("rice"));
    moveItem(state, STEAMER, { kind: "onStation", stationId: COUNTER });
    const inSteamer = putIn(state, STEAMER, ingredientInit("shrimp"));
    moveItem(state, PAN, { kind: "held", slot: 0 });
    const inPan = putIn(state, PAN, ingredientInit("egg"));
    expect(runChecked(state, 900)).toEqual([]);
    for (const item of [loose, inPot, inSteamer, inPan]) {
      expect(item).toMatchObject({ state: "raw", progressTicks: 0, progressVia: null });
    }
    for (const id of [POT, PAN, STEAMER]) expect(getItem(state, id).burnTicks).toBe(0);
  });
});

describe("tickHeat: the grill", () => {
  it("raw bread: cooked 300 (grill), warning 540, burnt 780, ignition 1140", () => {
    const state = fresh();
    const bread = putOn(state, GRILL, ingredientInit("bread"), { lastHandler: 1 });
    const log = runChecked(state, 1140);
    expect(log).toEqual([
      { call: 300, event: { e: "cookDone", itemId: bread.id } },
      { call: 540, event: { e: "burnWarning", itemId: bread.id } },
      { call: 780, event: { e: "burnt", itemId: bread.id } },
      { call: 1140, event: { e: "fireStart", stationId: GRILL } },
    ]);
    expect(bread).toMatchObject({ state: "burnt", method: "grill", progressTicks: 0 });
    expect(bread.burnTicks).toBe(840);
    expect(state.level.stations[GRILL - 1]?.fire).toEqual({ spreadTicks: 0, sprayTicks: 0 });
    expect(playerOf(state, 1)?.stats.itemsCooked).toBe(1);
  });

  it("chopped pork on the grill cooks at 480", () => {
    const state = fresh();
    const pork = putOn(state, GRILL, ingredientInit("pork", "chopped"));
    const log = runChecked(state, 480);
    expect(log).toEqual([{ call: 480, event: { e: "cookDone", itemId: pork.id } }]);
    expect(pork).toMatchObject({ state: "cooked", method: "grill" });
  });

  it("raw pork (no grill transition) neither cooks nor starts the burn timer", () => {
    const state = fresh();
    const pork = putOn(state, GRILL, ingredientInit("pork"));
    expect(runChecked(state, 600)).toEqual([]);
    expect(pork).toMatchObject({ state: "raw", progressTicks: 0, burnTicks: 0 });
  });

  it("a cooked ingredient taken off the grill loses its burn timer (G5) and stops burning", () => {
    const state = fresh();
    const bread = putOn(state, GRILL, ingredientInit("bread"));
    runChecked(state, 400);
    expect(bread.burnTicks).toBe(100);
    moveItem(state, bread.id, { kind: "onStation", stationId: COUNTER });
    expect(runChecked(state, 1500, 401)).toEqual([]);
    expect(bread).toMatchObject({ state: "cooked", burnTicks: 0 });
  });
});

describe("tickHeat: burning stations", () => {
  it("a burning stove heats nothing: no cooking, no burn timer", () => {
    const state = fresh();
    const egg = putIn(state, PAN, ingredientInit("egg"));
    const station = state.level.stations[PAN_STOVE - 1];
    if (station === undefined) throw new Error("no station 16");
    station.fire = { spreadTicks: 0, sprayTicks: 0 };
    expect(runChecked(state, 600)).toEqual([]);
    expect(egg).toMatchObject({ state: "raw", progressTicks: 0, progressVia: null });

    const cooked = putIn(state, POT, ingredientInit("rice", "cooked"), { method: "boil" });
    const potStove = state.level.stations[POT_STOVE - 1];
    if (potStove === undefined) throw new Error("no station 12");
    potStove.fire = { spreadTicks: 0, sprayTicks: 0 };
    expect(runChecked(state, 900, 601)).toEqual([]);
    expect(getItem(state, POT).burnTicks).toBe(0);
    expect(cooked.state).toBe("cooked");
  });

  it("the burn timer goes on past burnt and re-ignites after an extinguish clamp to 480 (360 calls)", () => {
    const state = fresh();
    putIn(state, PAN, ingredientInit("egg", "burnt"), { method: "fry" });
    const pan = getItem(state, PAN);
    pan.burnTicks = 480; // as left by an extinguish (§5.5)
    const log = runChecked(state, 360);
    expect(log).toEqual([{ call: 360, event: { e: "fireStart", stationId: PAN_STOVE } }]);
    expect(pan.burnTicks).toBe(840);
  });

  it("a pan past the ignition count (carried off its fire) sets the next stove alight on its first heated call", () => {
    const state = fresh();
    putIn(state, PAN, ingredientInit("egg", "burnt"), { method: "fry" });
    const pan = getItem(state, PAN);
    pan.burnTicks = 840; // as left by its ignition on stove 16
    igniteStation(state, PAN_STOVE, []);
    moveItem(state, PAN, { kind: "onStation", stationId: EMPTY_STOVE });
    const log = runChecked(state, 1);
    expect(log).toEqual([{ call: 1, event: { e: "fireStart", stationId: EMPTY_STOVE } }]);
    expect(pan.burnTicks).toBe(841);
    // Burning, the stove heats it no more: the count stays and nothing more is emitted.
    expect(runChecked(state, 600, 2)).toEqual([]);
    expect(pan.burnTicks).toBe(841);
  });

  it("a slot that is not in the match earns no stat and does not throw", () => {
    const state = fresh();
    const rice = putIn(state, POT, ingredientInit("rice"), { lastHandler: 3 });
    runChecked(state, 600);
    expect(rice.state).toBe("cooked");
    expect(state.players.map((p) => p.stats.itemsCooked)).toEqual([0, 0]);
  });
});

describe("igniteStation", () => {
  it("sets the fire, emits fireStart and burns what is on the station", () => {
    const state = fresh();
    const carrot = putOn(state, BOARD, ingredientInit("carrot", "chopped"));
    const events: GameEvent[] = [];
    igniteStation(state, BOARD, events);
    expect(events).toEqual([{ e: "fireStart", stationId: BOARD }]);
    expect(state.level.stations[BOARD - 1]?.fire).toEqual({ spreadTicks: 0, sprayTicks: 0 });
    expect(carrot).toMatchObject({ state: "burnt", method: null, progressTicks: 0 });
    expect(checkInvariants(state)).toEqual([]);
  });

  it("on a burning station it emits no second fireStart and leaves the fire as it is", () => {
    const state = fresh();
    const events: GameEvent[] = [];
    igniteStation(state, COUNTER, events);
    const station = state.level.stations[COUNTER - 1];
    if (station?.fire == null) throw new Error("counter should be burning");
    station.fire.spreadTicks = 77;
    station.fire.sprayTicks = 5;
    igniteStation(state, COUNTER, events);
    expect(events).toEqual([{ e: "fireStart", stationId: COUNTER }]);
    expect(station.fire).toEqual({ spreadTicks: 77, sprayTicks: 5 });
    expect(checkInvariants(state)).toEqual([]);
  });

  it("on the sink (not flammable) it does nothing", () => {
    const state = fresh();
    const events: GameEvent[] = [];
    igniteStation(state, SINK, events);
    expect(events).toEqual([]);
    expect(state.level.stations[SINK - 1]?.fire).toBeNull();
    expect(checkInvariants(state)).toEqual([]);
  });
});

describe("burnEverythingOn", () => {
  function expectBurnt(item: Item, method: Item["method"]): void {
    expect(item).toMatchObject({ state: "burnt", method, progressTicks: 0, progressVia: null });
  }

  it("a board with a carrot: the carrot is burnt, chop progress reset", () => {
    const state = fresh();
    const carrot = putOn(state, BOARD, ingredientInit("carrot"), {
      progressVia: "chop",
      progressTicks: 40,
    });
    burnEverythingOn(state, BOARD);
    expectBurnt(carrot, null);
    expect(checkInvariants(state)).toEqual([]);
  });

  it("a counter holding a plate with 2 ingredients: both burnt, methods kept", () => {
    const state = fresh();
    const plate = putOn(state, COUNTER, { kind: "container", def: "plate" });
    // A plate item outside the stack breaks the plate count, so take one from the stack.
    const stack = state.level.stations.find((s) => s.type === "plate-stack");
    if (stack === undefined) throw new Error("no plate stack");
    stack.clean -= 1;
    const rice = putIn(state, plate.id, ingredientInit("rice", "cooked"), { method: "boil" });
    const onion = putIn(state, plate.id, ingredientInit("onion", "chopped"));
    burnEverythingOn(state, COUNTER);
    expectBurnt(rice, "boil");
    expectBurnt(onion, null);
    expect(checkInvariants(state)).toEqual([]);
  });

  it("a counter with filled bread: the bread and every filling are burnt, still together", () => {
    const state = fresh();
    const bread = putOn(state, COUNTER, ingredientInit("bread", "cooked"), { method: "grill" });
    const pork = putIn(state, bread.id, ingredientInit("pork", "cooked"), { method: "grill" });
    const carrot = putIn(state, bread.id, ingredientInit("carrot", "chopped"));
    burnEverythingOn(state, COUNTER);
    expectBurnt(bread, "grill");
    expectBurnt(pork, "grill");
    expectBurnt(carrot, null);
    expect(bread.contents).toEqual([pork.id, carrot.id]);
    expect(checkInvariants(state)).toEqual([]);
  });

  it("a stove with a pot: its contents are burnt, the pot's burn timer moves to the burnt mark", () => {
    const state = fresh();
    const rice = putIn(state, POT, ingredientInit("rice"), {
      progressVia: "boil",
      progressTicks: 50,
    });
    const egg = putIn(state, POT, ingredientInit("egg", "cooked"), { method: "boil" });
    getItem(state, POT).burnTicks = 30;
    burnEverythingOn(state, POT_STOVE);
    expectBurnt(rice, null);
    expectBurnt(egg, "boil");
    expect(getItem(state, POT).burnTicks).toBe(480);
    expect(checkInvariants(state)).toEqual([]);
  });

  it("is idempotent, emits nothing, and ignores empty stations and stations without items", () => {
    const state = fresh();
    const bread = putOn(state, GRILL, ingredientInit("bread", "cooked"), {
      method: "grill",
      burnTicks: 12,
    });
    burnEverythingOn(state, GRILL);
    const once = { ...bread, loc: { ...bread.loc } };
    burnEverythingOn(state, GRILL);
    expect(bread).toEqual(once);
    expectBurnt(bread, "grill");
    burnEverythingOn(state, COUNTER); // empty counter
    burnEverythingOn(state, SINK); // holds no items
    expect(checkInvariants(state)).toEqual([]);
  });
});
