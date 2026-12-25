import type { GameEvent } from "@kc/shared";
import type { ContainerKind, LevelDef } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { content } from "../content";
import {
  checkInvariants,
  contentsOf,
  createItem,
  destroyItem,
  getItem,
  heldItem,
  moveItem,
  stationItem,
  type Item,
  type ItemLocation,
} from "../items";
import type { StationInstance } from "../level";
import { removePlayer, type MatchState, type Slot } from "../match";
import { tickReturnsAndRespawns } from "../processing";
import { componentOf, isExactDish, type Component } from "../recipes";
import { useFixtureContent } from "../testing/content";
import { stateDigest } from "../testing/digest";
import { LEVEL_KITCHEN, withLevel, withMenu } from "../testing/fixtures";
import { give, ingredientInit, putIn, putOn, putOnFloor } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { addIngredientToCookware, resolveInteract } from "./apply";
import type { RejectReason } from "./types";

useFixtureContent();

// LEVEL_KITCHEN, slots [0, 1]. Initial items: 1 pot on stove 12, 2 pan on 16, 3 steamer on 18,
// 4 extinguisher on counter 23. Plate stack 7: 3 clean; bowl stack 8: 2 clean.
const POT = 1;
const PAN = 2;
const STEAMER = 3;
const EXTINGUISHER = 4;

/** Chef points that target the named station at distance 1 and angle 0: [x, y, facing]. */
const AT = {
  crate1: [1.5, 2.5, 192],
  window6: [6.5, 2.5, 192],
  plates7: [7.5, 2.5, 192],
  bowls8: [8.5, 2.5, 192],
  board9: [2.5, 3.5, 128],
  counter10: [3.5, 3.5, 0],
  stove12: [7.5, 3.5, 0],
  stove16: [7.5, 4.5, 0],
  grill17: [2.5, 5.5, 128],
  steamer18: [7.5, 5.5, 0],
  rack19: [1.5, 6.5, 64],
  sink20: [2.5, 6.5, 64],
  return21: [3.5, 6.5, 64],
  trash22: [4.5, 6.5, 64],
  counter23: [5.5, 6.5, 64],
  stove26: [8.5, 6.5, 64],
} as const;
type Point = keyof typeof AT;

function stand(state: MatchState, slot: Slot, at: Point): void {
  const [x, y, facing] = AT[at];
  placeChef(state, slot, x, y, facing);
}

function station(state: MatchState, id: number): StationInstance {
  const s = state.level.stations[id - 1];
  if (s === undefined) throw new Error(`no station ${id}`);
  return s;
}

/** A plate or bowl taken off its level stack (keeps the supply counts), placed at `loc`. */
function container(state: MatchState, def: ContainerKind, loc: ItemLocation): Item {
  const stackId = def === "plate" ? 7 : 8;
  const stack = station(state, stackId);
  if (stack.clean < 1) throw new Error(`no clean ${def}`);
  stack.clean -= 1;
  return createItem(state, { kind: "container", def, home: stackId, loc });
}
const heldPlate = (state: MatchState, slot: Slot = 0) =>
  container(state, "plate", { kind: "held", slot });
function heldPlateFromRack(state: MatchState, slot: Slot): Item {
  station(state, 19).rackPlates -= 1;
  return createItem(state, {
    kind: "container",
    def: "plate",
    home: 7,
    loc: { kind: "held", slot },
  });
}
const platedOn = (state: MatchState, stationId: number) =>
  container(state, "plate", { kind: "onStation", stationId });

/** Moves `n` clean plates and `m` clean bowls from the stacks onto a sink or dirty return. */
function dirtyOn(state: MatchState, stationId: number, plates: number, bowls: number): void {
  station(state, 7).clean -= plates;
  station(state, 8).clean -= bowls;
  station(state, stationId).dirtyPlates += plates;
  station(state, stationId).dirtyBowls += bowls;
}

/** Presses E for `slot`, checks the invariants, and returns the events. */
function press(state: MatchState, slot: Slot = 0): GameEvent[] {
  const events: GameEvent[] = [];
  resolveInteract(state, slot, events);
  expect(checkInvariants(state)).toEqual([]);
  return events;
}

function lit(state: MatchState, stationId: number): void {
  station(state, stationId).fire = { spreadTicks: 0, sprayTicks: 0 };
}

function setup(level?: LevelDef): MatchState {
  const state = newMatch(level === undefined ? undefined : { level });
  expect(checkInvariants(state)).toEqual([]);
  return state;
}

// ---- one test per rule kind ------------------------------------------------------------------

describe("resolveInteract: each rule kind", () => {
  it("takeFromCrate: a new raw ingredient of the crate's kind into the hands", () => {
    const state = setup();
    stand(state, 0, "crate1");
    expect(state.nextItemId).toBe(5);
    expect(press(state)).toEqual([{ e: "pickup", slot: 0, itemId: 5 }]);
    const rice = getItem(state, 5);
    expect(rice).toMatchObject({ kind: "ingredient", def: "rice", state: "raw", home: null });
    expect(rice.loc).toEqual({ kind: "held", slot: 0 });
    expect(rice.lastHandler).toBe(0);
  });

  it("pickUp: the pot from stove 12", () => {
    const state = setup();
    stand(state, 0, "stove12");
    expect(press(state)).toEqual([{ e: "pickup", slot: 0, itemId: POT }]);
    expect(heldItem(state, 0)?.id).toBe(POT);
    expect(station(state, 12).itemId).toBeNull();
    expect(getItem(state, POT).lastHandler).toBe(0);
  });

  it("pickUp: an item lying on the floor", () => {
    const state = setup();
    const onion = putOnFloor(state, 2, 3, ingredientInit("onion"));
    placeChef(state, 0, 2.5, 2.5, 64);
    expect(press(state)).toEqual([{ e: "pickup", slot: 0, itemId: onion.id }]);
    expect(onion.loc).toEqual({ kind: "held", slot: 0 });
    expect(onion.lastHandler).toBe(0);
  });

  it("pickUp: an item on top of a crate is picked up instead of a new ingredient (O-7)", () => {
    const state = setup();
    const onion = putOn(state, 1, ingredientInit("onion"));
    stand(state, 0, "crate1");
    expect(press(state)).toEqual([{ e: "pickup", slot: 0, itemId: onion.id }]);
    expect(state.nextItemId).toBe(onion.id + 1);
  });

  it("pickUp: the item on a burning station can still be taken (row 1)", () => {
    const state = setup();
    lit(state, 12);
    stand(state, 0, "stove12");
    expect(press(state)).toEqual([{ e: "pickup", slot: 0, itemId: POT }]);
  });

  it("takeClean: one plate from stack 7 with home 7, and one bowl from stack 8", () => {
    const state = setup();
    stand(state, 0, "plates7");
    expect(press(state)).toEqual([{ e: "pickup", slot: 0, itemId: 5 }]);
    expect(station(state, 7).clean).toBe(2);
    expect(getItem(state, 5)).toMatchObject({
      kind: "container",
      def: "plate",
      home: 7,
      loc: { kind: "held", slot: 0 },
      lastHandler: 0,
    });

    stand(state, 1, "bowls8");
    expect(press(state, 1)).toEqual([{ e: "pickup", slot: 1, itemId: 6 }]);
    expect(station(state, 8).clean).toBe(1);
    expect(getItem(state, 6)).toMatchObject({
      kind: "container",
      def: "bowl",
      home: 8,
      loc: { kind: "held", slot: 1 },
    });
  });

  it("takeClean: washed dishes from the rack, the kind of the oldest order without a dish first, with the stack as home", () => {
    const state = setup();
    const rack = station(state, 19);
    rack.rackPlates = 1;
    rack.rackBowls = 1;
    station(state, 7).clean -= 1;
    const dirty = state.level.stations.find((s) => s.type === "sink");
    if (dirty === undefined) throw new Error("no sink");
    dirty.dirtyBowls = 1; // no bowl is about, but plates are
    station(state, 8).clean = 0;
    state.orders = ["fried-rice", "ramen"].map((recipeId, i) => ({
      id: i + 1,
      recipeId,
      spawnTick: 0,
      durationTicks: 3600,
      expiresAtTick: 3600,
    }));
    stand(state, 0, "rack19");
    expect(press(state)).toEqual([{ e: "pickup", slot: 0, itemId: 5 }]);
    expect(getItem(state, 5)).toMatchObject({ def: "bowl", home: 8, contents: [] });
    expect([rack.rackPlates, rack.rackBowls]).toEqual([1, 0]);

    stand(state, 1, "rack19");
    expect(press(state, 1)).toEqual([{ e: "pickup", slot: 1, itemId: 6 }]);
    expect(getItem(state, 6)).toMatchObject({ def: "plate", home: 7 });
    expect([rack.rackPlates, rack.rackBowls]).toEqual([0, 0]);

    // A second press right away keeps the plate; later it goes back on its stack.
    expect(press(state, 1)[0]).toMatchObject({ e: "interactRejected", reason: "not_accepted" });
    stand(state, 1, "plates7");
    state.tick += 60;
    expect(press(state, 1)).toEqual([{ e: "place", slot: 1, itemId: 6 }]);
    expect(station(state, 7).clean).toBe(3);
  });

  it("putDown: a clean plate or bowl onto the rack, wherever it was taken from", () => {
    const state = setup();
    const rack = station(state, 19);
    for (const [slot, def, home] of [
      [0, "plate", 7],
      [1, "bowl", 8],
    ] as const) {
      station(state, home).clean -= 1;
      const dish = give(state, slot, { kind: "container", def, home });
      stand(state, slot, "rack19");
      expect(press(state, slot)).toEqual([{ e: "place", slot, itemId: dish.id }]);
      expect(state.items.has(dish.id)).toBe(false);
      expect(heldItem(state, slot)).toBeNull();
    }
    expect([rack.rackPlates, rack.rackBowls]).toEqual([1, 1]);
    expect([station(state, 7).clean, station(state, 8).clean]).toEqual([2, 1]);
    expect(checkInvariants(state)).toEqual([]);
  });

  it("addToContainer: onto the last plate of the stack, which then stands there with the food", () => {
    const state = setup();
    station(state, 7).clean = 1;
    station(state, 19).rackPlates = 2;
    const carrot = give(state, 0, ingredientInit("carrot", "chopped"));
    stand(state, 0, "plates7");
    expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: carrot.id }]);
    expect(station(state, 7).clean).toBe(0);
    const plate = stationItem(state, 7);
    expect(plate).toMatchObject({ def: "plate", home: 7, contents: [carrot.id] });

    // Nothing else goes there: no clean plate, no raw food. More food for the dish does.
    const spare = heldPlateFromRack(state, 1);
    stand(state, 1, "plates7");
    expect(press(state, 1)[0]).toMatchObject({ e: "interactRejected", reason: "occupied" });
    expect(heldItem(state, 1)?.id).toBe(spare.id);

    // Picked up as from a counter; the stack takes plates again.
    expect(press(state)).toEqual([{ e: "pickup", slot: 0, itemId: plate?.id }]);
    expect(stationItem(state, 7)).toBeNull();
    expect(press(state, 1)[0]).toMatchObject({ e: "place" });
    expect(station(state, 7).clean).toBe(1);
  });

  it("pourIntoContainer: from the pot onto the last plate of the stack", () => {
    const state = setup();
    station(state, 7).clean = 1;
    station(state, 19).rackPlates = 2;
    const rice = putIn(state, POT, ingredientInit("rice"));
    rice.state = "cooked";
    rice.method = "boil";
    moveItem(state, POT, { kind: "held", slot: 0 });
    stand(state, 0, "plates7");
    expect(press(state)).toHaveLength(1);
    expect(stationItem(state, 7)).toMatchObject({ def: "plate", contents: [rice.id] });
    expect(getItem(state, POT).contents).toEqual([]);
  });

  it("with two plates on the stack food needs a plate in the hands first", () => {
    const state = setup();
    station(state, 7).clean = 2;
    station(state, 19).rackPlates = 1;
    give(state, 0, ingredientInit("carrot", "chopped"));
    stand(state, 0, "plates7");
    expect(press(state)[0]).toMatchObject({ e: "interactRejected", reason: "not_accepted" });
    expect(station(state, 7).clean).toBe(2);
  });

  it("takeDirty: the whole stack into empty hands, then a merge into the held stack (O-9)", () => {
    const state = setup();
    dirtyOn(state, 21, 2, 1);
    stand(state, 0, "return21");
    expect(press(state)).toEqual([{ e: "pickup", slot: 0, itemId: 5 }]);
    const stack = getItem(state, 5);
    expect(stack).toMatchObject({
      kind: "dirty-stack",
      def: "dirty-stack",
      dirty: { plates: 2, bowls: 1 },
      home: 21,
      loc: { kind: "held", slot: 0 },
      lastHandler: 0,
    });
    expect(station(state, 21)).toMatchObject({ dirtyPlates: 0, dirtyBowls: 0 });

    dirtyOn(state, 21, 1, 0);
    expect(press(state)).toEqual([{ e: "pickup", slot: 0, itemId: 5 }]);
    expect(stack.dirty).toEqual({ plates: 3, bowls: 1 });
    expect(state.nextItemId).toBe(6);
    expect(station(state, 21)).toMatchObject({ dirtyPlates: 0, dirtyBowls: 0 });
  });

  it("loadSink: the held stack's counts go to the sink and the stack is destroyed", () => {
    const state = setup();
    station(state, 7).clean -= 2;
    station(state, 8).clean -= 1;
    const stack = createItem(state, {
      kind: "dirty-stack",
      def: "dirty-stack",
      dirty: { plates: 2, bowls: 1 },
      home: 21,
      loc: { kind: "held", slot: 0 },
    });
    stand(state, 0, "sink20");
    expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: stack.id }]);
    expect(station(state, 20)).toMatchObject({ dirtyPlates: 2, dirtyBowls: 1 });
    expect(state.items.has(stack.id)).toBe(false);
    expect(heldItem(state, 0)).toBeNull();
    expect(state.snapshot.removedItems).toContain(stack.id);
  });

  it("putDown: a plate onto counter 10", () => {
    const state = setup();
    const plate = heldPlate(state);
    stand(state, 0, "counter10");
    expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: plate.id }]);
    expect(stationItem(state, 10)?.id).toBe(plate.id);
    expect(heldItem(state, 0)).toBeNull();
    expect(plate.lastHandler).toBe(0);
  });

  it("putDown: a carrot onto a crate top and a pot onto an empty stove", () => {
    const state = setup();
    const carrot = give(state, 0, ingredientInit("carrot"));
    stand(state, 0, "crate1");
    expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: carrot.id }]);
    expect(carrot.loc).toEqual({ kind: "onStation", stationId: 1 });

    moveItem(state, POT, { kind: "held", slot: 1 });
    stand(state, 1, "stove26");
    expect(press(state, 1)).toEqual([{ e: "place", slot: 1, itemId: POT }]);
    expect(stationItem(state, 26)?.id).toBe(POT);
  });

  it("addToCookware: raw rice into pot 1 resets the pot's burnTicks from 100 to 0", () => {
    const state = setup();
    getItem(state, POT).burnTicks = 100;
    const rice = give(state, 0, ingredientInit("rice"));
    stand(state, 0, "stove12");
    expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: rice.id }]);
    expect(getItem(state, POT).contents).toEqual([rice.id]);
    expect(getItem(state, POT).burnTicks).toBe(0);
    expect(rice.loc).toEqual({ kind: "inContainer", containerId: POT });
    expect(rice.lastHandler).toBe(0);
  });

  it("addToContainer: a chopped carrot onto a plate on counter 10", () => {
    const state = setup();
    const plate = platedOn(state, 10);
    const carrot = give(state, 0, ingredientInit("carrot", "chopped"));
    stand(state, 0, "counter10");
    expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: carrot.id }]);
    expect(plate.contents).toEqual([carrot.id]);
    expect(heldItem(state, 0)).toBeNull();
    expect(carrot.lastHandler).toBe(0);
  });

  it("scoopIngredient: the chopped carrot on board 9 onto the held plate", () => {
    const state = setup();
    const plate = heldPlate(state);
    const carrot = putOn(state, 9, ingredientInit("carrot", "chopped"));
    stand(state, 0, "board9");
    expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: carrot.id }]);
    expect(plate.contents).toEqual([carrot.id]);
    expect(station(state, 9).itemId).toBeNull();
    expect(carrot.lastHandler).toBe(0);
  });

  it("scoopIngredient from a grill resets the ingredient's burnTicks (G5)", () => {
    const state = setup();
    const plate = heldPlate(state);
    const bread = putOn(state, 17, ingredientInit("bread", "cooked"), {
      method: "grill",
      burnTicks: 100,
    });
    stand(state, 0, "grill17");
    expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: bread.id }]);
    expect(plate.contents).toEqual([bread.id]);
    expect(bread.burnTicks).toBe(0);
  });

  it("pourIntoContainer: pan 2's fried egg onto the plate on counter 10; pan burnTicks 0", () => {
    const state = setup();
    moveItem(state, PAN, { kind: "held", slot: 0 });
    const egg = putIn(state, PAN, ingredientInit("egg", "cooked"), { method: "fry" });
    getItem(state, PAN).burnTicks = 77;
    const plate = platedOn(state, 10);
    stand(state, 0, "counter10");
    expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: plate.id }]);
    expect(plate.contents).toEqual([egg.id]);
    expect(getItem(state, PAN).contents).toEqual([]);
    expect(getItem(state, PAN).burnTicks).toBe(0);
    expect(heldItem(state, 0)?.id).toBe(PAN);
    expect(egg.lastHandler).toBe(0);
  });

  it("pourFromCookware: the cooked rice in pot 1 on stove 12 onto the held plate", () => {
    const state = setup();
    const plate = heldPlate(state);
    const rice = putIn(state, POT, ingredientInit("rice", "cooked"), { method: "boil" });
    getItem(state, POT).burnTicks = 30;
    stand(state, 0, "stove12");
    expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: plate.id }]);
    expect(plate.contents).toEqual([rice.id]);
    expect(getItem(state, POT).contents).toEqual([]);
    expect(getItem(state, POT).burnTicks).toBe(0);
    expect(stationItem(state, 12)?.id).toBe(POT);
    expect(rice.lastHandler).toBe(0);
  });

  it("pours move every content in order", () => {
    const state = setup();
    const potato = putIn(state, POT, ingredientInit("potato", "cooked"), { method: "boil" });
    const rice = putIn(state, POT, ingredientInit("rice", "cooked"), { method: "boil" });
    // Boiled potato is only in curry rice.
    state.menu = [content().recipe("curry-rice")];
    const plate = heldPlate(state);
    stand(state, 0, "stove12");
    expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: plate.id }]);
    expect(plate.contents).toEqual([potato.id, rice.id]);
  });

  it("serve: a matching fried-rice plate scores and is destroyed", () => {
    const state = setup();
    state.tick = 300;
    state.orders = [
      { id: 1, recipeId: "fried-rice", spawnTick: 200, durationTicks: 4800, expiresAtTick: 5000 },
    ];
    state.nextOrderId = 2;
    const plate = heldPlate(state);
    const parts = [
      putIn(state, plate.id, ingredientInit("rice", "cooked"), { method: "boil" }),
      putIn(state, plate.id, ingredientInit("egg", "cooked"), { method: "fry" }),
      putIn(state, plate.id, ingredientInit("carrot", "chopped")),
      putIn(state, plate.id, ingredientInit("onion", "chopped")),
    ];
    stand(state, 0, "window6");
    const events = press(state);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ e: "orderServed", id: 1, slot: 0 });
    expect(state.items.has(plate.id)).toBe(false);
    for (const p of parts) expect(state.items.has(p.id)).toBe(false);
    expect(heldItem(state, 0)).toBeNull();
    expect(state.orders).toEqual([]);
    expect(state.pendingReturns).toHaveLength(1);
  });

  it("serve: a dish that matches no order gives dishRejected, keeps the plate, no interactRejected", () => {
    const state = setup();
    state.tick = 300;
    state.orders = [
      { id: 1, recipeId: "fried-rice", spawnTick: 200, durationTicks: 4800, expiresAtTick: 5000 },
    ];
    const plate = heldPlate(state);
    putIn(state, plate.id, ingredientInit("carrot", "chopped"));
    stand(state, 0, "window6");
    const before = stateDigest(state);
    expect(press(state)).toEqual([{ e: "dishRejected", slot: 0 }]);
    expect(stateDigest(state)).toBe(before);
    expect(heldItem(state, 0)?.id).toBe(plate.id);
  });

  it("trash: a carrot is destroyed", () => {
    const state = setup();
    const carrot = give(state, 0, ingredientInit("carrot"));
    stand(state, 0, "trash22");
    expect(press(state)).toEqual([{ e: "trash", slot: 0, itemId: carrot.id }]);
    expect(state.items.has(carrot.id)).toBe(false);
    expect(heldItem(state, 0)).toBeNull();
    expect(state.snapshot.removedItems).toEqual([carrot.id]);
  });

  it("trash: a plate with 2 items is emptied and kept", () => {
    const state = setup();
    const plate = heldPlate(state);
    const a = putIn(state, plate.id, ingredientInit("carrot", "chopped"));
    const b = putIn(state, plate.id, ingredientInit("onion", "chopped"));
    stand(state, 0, "trash22");
    expect(press(state)).toEqual([{ e: "trash", slot: 0, itemId: plate.id }]);
    expect(plate.contents).toEqual([]);
    expect(state.items.has(a.id)).toBe(false);
    expect(state.items.has(b.id)).toBe(false);
    expect(heldItem(state, 0)?.id).toBe(plate.id);
    expect(state.snapshot.removedItems).toEqual([a.id, b.id]);
  });

  it("trash: a pot of burnt rice with burnTicks 900 is emptied with burnTicks 0", () => {
    const state = setup();
    moveItem(state, POT, { kind: "held", slot: 0 });
    const rice = putIn(state, POT, ingredientInit("rice", "burnt"), { method: "boil" });
    getItem(state, POT).burnTicks = 900;
    stand(state, 0, "trash22");
    expect(press(state)).toEqual([{ e: "trash", slot: 0, itemId: POT }]);
    expect(getItem(state, POT).contents).toEqual([]);
    expect(getItem(state, POT).burnTicks).toBe(0);
    expect(state.items.has(rice.id)).toBe(false);
    expect(heldItem(state, 0)?.id).toBe(POT);
  });
});

// ---- rejections ------------------------------------------------------------------------------

interface RejectCase {
  name: string;
  arrange: (state: MatchState) => void;
  reason: RejectReason;
}

const REJECTS: RejectCase[] = [
  // Row 1: empty hands at a burning empty station.
  {
    name: "row 1: empty hands at a burning empty board",
    arrange: (s) => {
      lit(s, 9);
      stand(s, 0, "board9");
    },
    reason: "on_fire",
  },
  // Row 4: an empty plate stack.
  {
    name: "row 4: an empty plate stack",
    arrange: (s) => {
      dirtyOn(s, 20, 3, 0);
      stand(s, 0, "plates7");
    },
    reason: "nothing_to_take",
  },
  // Row 5: an empty dirty return.
  {
    name: "row 5: an empty dirty return",
    arrange: (s) => stand(s, 0, "return21"),
    reason: "nothing_to_take",
  },
  // Row 6.
  {
    name: "row 6: empty hands out of range (1.5 tiles away)",
    arrange: (s) => placeChef(s, 0, 3.0, 3.5, 0),
    reason: "no_target",
  },
  {
    name: "row 6: empty hands facing the wrong way",
    arrange: (s) => placeChef(s, 0, 3.5, 3.5, 128),
    reason: "no_target",
  },
  {
    name: "row 6: empty hands at a bare counter",
    arrange: (s) => stand(s, 0, "counter10"),
    reason: "nothing_to_take",
  },
  // Row 7.
  {
    name: "row 7: a carrot at a burning board",
    arrange: (s) => {
      give(s, 0, ingredientInit("carrot"));
      lit(s, 9);
      stand(s, 0, "board9");
    },
    reason: "on_fire",
  },
  // Row 9.
  {
    name: "row 9: raw rice on a board (no chop transition)",
    arrange: (s) => {
      give(s, 0, ingredientInit("rice"));
      stand(s, 0, "board9");
    },
    reason: "cannot_process",
  },
  {
    name: "row 9: a plate on a board",
    arrange: (s) => {
      heldPlate(s);
      stand(s, 0, "board9");
    },
    reason: "not_accepted",
  },
  {
    name: "row 9: a cucumber on a grill (no grill transition)",
    arrange: (s) => {
      give(s, 0, ingredientInit("cucumber"));
      stand(s, 0, "grill17");
    },
    reason: "cannot_process",
  },
  {
    name: "row 9: a plate on an empty stove",
    arrange: (s) => {
      heldPlate(s);
      stand(s, 0, "stove26");
    },
    reason: "not_accepted",
  },
  // Row 10.
  {
    name: "row 10: a third shrimp into a full steamer",
    arrange: (s) => {
      putIn(s, STEAMER, ingredientInit("shrimp"));
      putIn(s, STEAMER, ingredientInit("shrimp"));
      give(s, 0, ingredientInit("shrimp"));
      stand(s, 0, "steamer18");
    },
    reason: "full",
  },
  {
    name: "row 10: raw rice into a pot of burnt food",
    arrange: (s) => {
      putIn(s, POT, ingredientInit("rice", "burnt"), { method: "boil" });
      give(s, 0, ingredientInit("rice"));
      stand(s, 0, "stove12");
    },
    reason: "burnt",
  },
  {
    name: "row 10: a raw carrot into a pot (no boil from raw)",
    arrange: (s) => {
      give(s, 0, ingredientInit("carrot"));
      stand(s, 0, "stove12");
    },
    reason: "cannot_process",
  },
  {
    name: "row 10: a raw carrot onto a plate",
    arrange: (s) => {
      platedOn(s, 10);
      give(s, 0, ingredientInit("carrot"));
      stand(s, 0, "counter10");
    },
    reason: "not_in_recipe",
  },
  {
    name: "row 10: a burnt carrot onto a plate",
    arrange: (s) => {
      platedOn(s, 10);
      give(s, 0, ingredientInit("carrot", "burnt"));
      stand(s, 0, "counter10");
    },
    reason: "burnt",
  },
  {
    name: "row 10: pouring raw rice onto a plate",
    arrange: (s) => {
      moveItem(s, POT, { kind: "held", slot: 0 });
      putIn(s, POT, ingredientInit("rice"));
      platedOn(s, 10);
      stand(s, 0, "counter10");
    },
    reason: "not_cooked",
  },
  {
    name: "row 10: pouring burnt rice onto a plate",
    arrange: (s) => {
      moveItem(s, POT, { kind: "held", slot: 0 });
      putIn(s, POT, ingredientInit("rice", "burnt"), { method: "boil" });
      platedOn(s, 10);
      stand(s, 0, "counter10");
    },
    reason: "burnt",
  },
  {
    name: "row 10: pouring from a pot of soup bones onto a plate (no plate recipe)",
    arrange: (s) => {
      heldPlate(s);
      putIn(s, POT, ingredientInit("soup-bones", "cooked"), { method: "boil" });
      stand(s, 0, "stove12");
    },
    reason: "not_in_recipe",
  },
  {
    name: "row 10: scooping a raw onion onto the held plate",
    arrange: (s) => {
      heldPlate(s);
      putOn(s, 10, ingredientInit("onion"));
      stand(s, 0, "counter10");
    },
    reason: "not_in_recipe",
  },
  {
    name: "row 10: a plate at the counter holding the extinguisher",
    arrange: (s) => {
      heldPlate(s);
      stand(s, 0, "counter23");
    },
    reason: "occupied",
  },
  // Row 11.
  {
    name: "row 11: an empty plate at the serving window",
    arrange: (s) => {
      heldPlate(s);
      stand(s, 0, "window6");
    },
    reason: "nothing_to_serve",
  },
  {
    name: "row 11: a bare carrot at the serving window",
    arrange: (s) => {
      give(s, 0, ingredientInit("carrot", "chopped"));
      stand(s, 0, "window6");
    },
    reason: "nothing_to_serve",
  },
  // Row 12.
  {
    name: "row 12: an empty plate at the trash",
    arrange: (s) => {
      heldPlate(s);
      stand(s, 0, "trash22");
    },
    reason: "nothing_to_trash",
  },
  {
    name: "row 12: an empty pot at the trash",
    arrange: (s) => {
      moveItem(s, POT, { kind: "held", slot: 0 });
      stand(s, 0, "trash22");
    },
    reason: "nothing_to_trash",
  },
  // Row 13: held, no target.
  {
    name: "row 13: a carrot over open floor",
    arrange: (s) => {
      give(s, 0, ingredientInit("carrot"));
      placeChef(s, 0, 2.5, 2.5, 64);
    },
    reason: "no_target",
  },
  {
    name: "row 13: a pot over open floor",
    arrange: (s) => {
      moveItem(s, POT, { kind: "held", slot: 0 });
      placeChef(s, 0, 2.5, 2.5, 64);
    },
    reason: "no_target",
  },
  {
    name: "row 13: a plate at a wall",
    arrange: (s) => {
      heldPlate(s);
      placeChef(s, 0, 1.4, 2.5, 128);
    },
    reason: "no_target",
  },
  // Row 14.
  {
    name: "row 14: a carrot at the sink",
    arrange: (s) => {
      give(s, 0, ingredientInit("carrot"));
      stand(s, 0, "sink20");
    },
    reason: "not_accepted",
  },
  {
    name: "row 14: a carrot at a plate stack",
    arrange: (s) => {
      give(s, 0, ingredientInit("carrot"));
      stand(s, 0, "plates7");
    },
    reason: "not_accepted",
  },
  {
    name: "row 14: an empty plate at a bowl stack",
    arrange: (s) => {
      heldPlate(s);
      stand(s, 0, "bowls8");
    },
    reason: "not_accepted",
  },
];

// ---- a kitchen with no free place: every item can still leave the hands -------------------------

describe("resolveInteract: hands can always be emptied", () => {
  it.each([
    ["plate", "plates7", 7, 3],
    ["bowl", "bowls8", 8, 2],
  ] as const)("a clean, empty %s goes back on its stack", (def, at, stackId, full) => {
    const state = setup();
    const item = container(state, def, { kind: "held", slot: 0 });
    stand(state, 0, at);
    expect(station(state, stackId).clean).toBe(full - 1);
    expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: item.id }]);
    expect(station(state, stackId).clean).toBe(full);
    expect(state.items.has(item.id)).toBe(false);
    expect(heldItem(state, 0)).toBeNull();
  });

  it("a second press within half a second of taking a plate is refused; a later one puts it back", () => {
    const state = setup();
    stand(state, 0, "plates7");
    press(state);
    const plate = heldItem(state, 0)?.id;
    state.tick += 29;
    expect(press(state)).toEqual([{ e: "interactRejected", slot: 0, reason: "not_accepted" }]);
    expect(heldItem(state, 0)?.id).toBe(plate);
    state.tick += 1;
    expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: plate }]);
    expect(station(state, 7).clean).toBe(3);
  });

  it("an empty pot goes back on a burning stove, but not within half a second of taking it", () => {
    const state = setup();
    lit(state, 12);
    stand(state, 0, "stove12");
    press(state);
    expect(press(state)).toEqual([{ e: "interactRejected", slot: 0, reason: "on_fire" }]);
    state.tick += 30;
    expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: POT }]);
    expect(stationItem(state, 12)?.id).toBe(POT);
    expect(station(state, 12).fire).not.toBeNull();
  });

  it("the extinguisher given to the trash comes back to its counter, once that is free", () => {
    const state = setup();
    moveItem(state, EXTINGUISHER, { kind: "held", slot: 0 });
    const onion = putOn(state, 23, ingredientInit("onion"));
    stand(state, 0, "trash22");
    expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: EXTINGUISHER }]);
    expect(heldItem(state, 0)).toBeNull();
    state.tick += 180;
    tickReturnsAndRespawns(state, []);
    expect(stationItem(state, 23)?.id).toBe(onion.id);
    destroyItem(state, onion.id);
    tickReturnsAndRespawns(state, []);
    expect(stationItem(state, 23)?.def).toBe("extinguisher");
    expect(checkInvariants(state)).toEqual([]);
  });
});

describe("resolveInteract: rejections change nothing", () => {
  it.each(REJECTS)("$name → $reason", ({ arrange, reason }) => {
    const state = setup();
    arrange(state);
    expect(checkInvariants(state)).toEqual([]);
    const before = stateDigest(state);
    expect(press(state)).toEqual([{ e: "interactRejected", slot: 0, reason }]);
    expect(stateDigest(state)).toBe(before);
  });

  it("does nothing for a removed slot or a slot not in the match", () => {
    const state = setup();
    removePlayer(state, 1);
    stand(state, 0, "crate1");
    const before = stateDigest(state);
    const events: GameEvent[] = [];
    resolveInteract(state, 1, events);
    resolveInteract(state, 3, events);
    expect(events).toEqual([]);
    expect(stateDigest(state)).toBe(before);
  });
});

// ---- addIngredientToCookware -----------------------------------------------------------------

describe("addIngredientToCookware", () => {
  it("keeps the burn timer when the ingredient is already cooked", () => {
    const state = setup();
    getItem(state, POT).burnTicks = 50;
    const rice = give(state, 1, ingredientInit("rice", "cooked"), { method: "boil" });
    addIngredientToCookware(state, rice.id, POT, 1);
    expect(getItem(state, POT).burnTicks).toBe(50);
    expect(rice.loc).toEqual({ kind: "inContainer", containerId: POT });
    expect(rice.lastHandler).toBe(1);
    expect(checkInvariants(state)).toEqual([]);
  });
});

// ---- the curry walk-through (contracts §7) ---------------------------------------------------

describe("curry rice with two pots (contracts §7)", () => {
  it("two pours fill a plate with the exact curry-rice dish", () => {
    // Stove 16 holds a second pot instead of the pan.
    const level = withLevel(withMenu(LEVEL_KITCHEN, ["curry-rice"]), {
      grid: [
        "##########",
        "#recokOPW#",
        "#1......2#",
        "#B..CC..U#",
        "#B..CC..U#",
        "#G......M#",
        "#3......4#",
        "#RKDTXbuS#",
        "##########",
      ],
    });
    const state = setup(level);
    const potA = getItem(state, 1);
    const potB = getItem(state, 2);
    expect([potA.def, potB.def]).toEqual(["pot", "pot"]);

    // 1. Pot A: raw rice.
    give(state, 0, ingredientInit("rice"));
    stand(state, 0, "stove12");
    expect(press(state)[0]).toMatchObject({ e: "place" });
    // 2. Pot B: chopped chicken, potato and a raw curry block.
    stand(state, 0, "stove16");
    for (const [def, st] of [
      ["chicken", "chopped"],
      ["potato", "chopped"],
      ["curry-block", "raw"],
    ] as const) {
      const it = give(state, 0, ingredientInit(def, st));
      expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: it.id }]);
    }
    // Heat (Task 11) cooks everything by boiling; pot B has started its burn timer.
    for (const pot of [potA, potB]) {
      for (const part of contentsOf(state, pot)) {
        part.state = "cooked";
        part.method = "boil";
      }
    }
    potB.burnTicks = 120;
    expect(checkInvariants(state)).toEqual([]);

    // 3. A clean plate onto counter 10; pot B poured onto it.
    stand(state, 0, "plates7");
    const [take] = press(state);
    if (take?.e !== "pickup") throw new Error("expected a pickup");
    const plate = getItem(state, take.itemId);
    stand(state, 0, "counter10");
    expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: plate.id }]);
    stand(state, 0, "stove16");
    expect(press(state)).toEqual([{ e: "pickup", slot: 0, itemId: potB.id }]);
    stand(state, 0, "counter10");
    expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: plate.id }]);
    expect(plate.contents).toHaveLength(3);
    expect(potB.contents).toEqual([]);
    expect(potB.burnTicks).toBe(0);

    // 4. Pot B back on its stove; pot A poured the same way.
    stand(state, 0, "stove16");
    expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: potB.id }]);
    stand(state, 0, "stove12");
    expect(press(state)).toEqual([{ e: "pickup", slot: 0, itemId: potA.id }]);
    stand(state, 0, "counter10");
    expect(press(state)).toEqual([{ e: "place", slot: 0, itemId: plate.id }]);
    expect(plate.contents).toHaveLength(4);

    const components: Component[] = [];
    for (const part of contentsOf(state, plate)) {
      const c = componentOf(part);
      if (c !== null) components.push(c);
    }
    expect(components).toHaveLength(4);
    expect(
      isExactDish({ container: "plate", contents: components }, content().recipe("curry-rice")),
    ).toBe(true);
  });
});

// ---- two players in one tick -----------------------------------------------------------------

describe("two players press E on the same plate", () => {
  it("slot 0 picks it up and slot 1 sees an empty counter", () => {
    const state = setup();
    const plate = platedOn(state, 10);
    placeChef(state, 0, 3.5, 3.5, 0);
    placeChef(state, 1, 4.5, 2.5, 64);
    const events: GameEvent[] = [];
    resolveInteract(state, 0, events);
    resolveInteract(state, 1, events);
    expect(events).toEqual([
      { e: "pickup", slot: 0, itemId: plate.id },
      { e: "interactRejected", slot: 1, reason: "nothing_to_take" },
    ]);
    expect(heldItem(state, 0)?.id).toBe(plate.id);
    expect(heldItem(state, 1)).toBeNull();
    expect(checkInvariants(state)).toEqual([]);
  });
});
