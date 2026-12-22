// Two players acting on the same thing in one tick (contracts §3.15 step 5, §5.4): every case runs
// through queueInput + tickMatch (the driver), and the lower slot always acts first, on the state
// before the later slot. Chefs may share a standing point: pushes run in step 6, after every
// interaction of the tick.
import type { GameEvent } from "@kc/shared";
import { PLAYER_FLAG } from "@kc/shared";
import type { ContainerKind } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import {
  checkInvariants,
  contentsOf,
  createItem,
  getItem,
  heldItem,
  moveItem,
  stationItem,
  stationOf,
  type Item,
  type ItemLocation,
} from "../items";
import { getPlayer, queueInput, type MatchState, type Slot } from "../match";
import { playerToSnap } from "../snapshot";
import { useFixtureContent } from "../testing/content";
import { createDriver, type Driver } from "../testing/driver";
import { LEVEL_KITCHEN, withMenu } from "../testing/fixtures";
import { give, ingredientInit, putIn, putOn } from "../testing/items";
import { input, newMatch, placeChef } from "../testing/match";
import { feed, startPlaying } from "../testing/run";
import { buildInteractView } from "./view";

useFixtureContent();

// LEVEL_KITCHEN. Initial items: 1 pot on stove 12, 2 pan on 16, 3 steamer on 18, 4 extinguisher on 23.
const POT = 1;
const CRATE_RICE = 1;
const WINDOW = 6;
const PLATES = 7;
const BOARD = 9;
const COUNTER = 10;
const DIRTY_RETURN = 21;

/** Chef points that target the named station at distance 1 and angle 0 (Task 16): [x, y, facing]. */
const AT = {
  crate1: [1.5, 2.5, 192],
  window6: [6.5, 2.5, 192],
  plates7: [7.5, 2.5, 192],
  board9: [2.5, 3.5, 128],
  counter10: [3.5, 3.5, 0],
} as const;
type Point = keyof typeof AT;

function stand(state: MatchState, slot: Slot, at: Point): void {
  const [x, y, facing] = AT[at];
  placeChef(state, slot, x, y, facing);
}

/** A playing match (tick 181, order 1 open) on LEVEL_KITCHEN, driven with an invariant check after every tick. */
function setup(slots: Slot[] = [0, 1], menu?: string[]): Driver {
  const level = menu === undefined ? LEVEL_KITCHEN : withMenu(LEVEL_KITCHEN, menu);
  const state = newMatch({ level, slots });
  startPlaying(state);
  return createDriver(state);
}

/** A plate taken off plate stack 7 (keeps the plate count), placed at `loc`. */
function plate(state: MatchState, loc: ItemLocation): Item {
  const def: ContainerKind = "plate";
  stationOf(state, PLATES).clean -= 1;
  return createItem(state, { kind: "container", def, home: PLATES, loc });
}

/** A complete fried-rice plate held by `slot`. */
function friedRicePlate(state: MatchState, slot: Slot): Item {
  const p = plate(state, { kind: "held", slot });
  putIn(state, p.id, ingredientInit("rice", "cooked"), { method: "boil" });
  putIn(state, p.id, ingredientInit("egg", "cooked"), { method: "fry" });
  putIn(state, p.id, ingredientInit("carrot", "chopped"));
  putIn(state, p.id, ingredientInit("onion", "chopped"));
  return p;
}

/** One tick; returns only that tick's events. */
function tick(d: Driver, inputs: Parameters<Driver["step"]>[0]): GameEvent[] {
  const from = d.events.length;
  d.step(inputs);
  return d.events.slice(from);
}

/** The interaction events of a tick (pickup, place, trash, rejections, serves). */
function actions(events: GameEvent[]): GameEvent[] {
  const kinds: GameEvent["e"][] = [
    "pickup",
    "place",
    "trash",
    "interactRejected",
    "orderServed",
    "dishRejected",
  ];
  return events.filter((e) => kinds.includes(e.e));
}

function countDef(state: MatchState, def: string): number {
  return [...state.items.values()].filter((i) => i.def === def).length;
}

const bothPress = { 0: { interact: true }, 1: { interact: true } } as const;

describe("two players, one tick: the lower slot acts first", () => {
  it("1. both take the plate on counter 10: slot 0 picks it up, slot 1 has nothing to take", () => {
    const d = setup();
    const p = plate(d.state, { kind: "onStation", stationId: COUNTER });
    stand(d.state, 0, "counter10");
    stand(d.state, 1, "counter10");
    expect(actions(tick(d, bothPress))).toEqual([
      { e: "pickup", slot: 0, itemId: p.id },
      { e: "interactRejected", slot: 1, reason: "nothing_to_take" },
    ]);
    expect(heldItem(d.state, 0)?.id).toBe(p.id);
    expect(heldItem(d.state, 1)).toBeNull();
    expect(countDef(d.state, "plate")).toBe(1);
    expect(checkInvariants(d.state)).toEqual([]);
  });

  it("2. sparse slots [1, 3]: slot 1 wins, though slot 3's input was fed first with a higher seq", () => {
    const d = setup([1, 3]);
    const p = plate(d.state, { kind: "onStation", stationId: COUNTER });
    stand(d.state, 1, "counter10");
    stand(d.state, 3, "counter10");
    queueInput(d.state, 3, input(7, { interact: true }));
    const fed = feed(d.state, 1, { interact: true });
    expect(fed.seq).toBe(1);
    expect(actions(tick(d, {}))).toEqual([
      { e: "pickup", slot: 1, itemId: p.id },
      { e: "interactRejected", slot: 3, reason: "nothing_to_take" },
    ]);
    expect(getPlayer(d.state, 3)?.input.ackSeq).toBe(7);
    expect(heldItem(d.state, 1)?.id).toBe(p.id);
    expect(countDef(d.state, "plate")).toBe(1);
    expect(checkInvariants(d.state)).toEqual([]);
  });

  it("3. both put a raw onion on empty counter 10: slot 0 puts it down, slot 1 finds it occupied", () => {
    const d = setup();
    const a = give(d.state, 0, ingredientInit("onion"));
    const b = give(d.state, 1, ingredientInit("onion"));
    stand(d.state, 0, "counter10");
    stand(d.state, 1, "counter10");
    expect(actions(tick(d, bothPress))).toEqual([
      { e: "place", slot: 0, itemId: a.id },
      { e: "interactRejected", slot: 1, reason: "occupied" },
    ]);
    expect(stationItem(d.state, COUNTER)?.id).toBe(a.id);
    expect(heldItem(d.state, 1)?.id).toBe(b.id);
    expect(countDef(d.state, "onion")).toBe(2);
    expect(checkInvariants(d.state)).toEqual([]);
  });

  it("4. both take from rice crate 1: two new raw rice, slot 0's with the lower id", () => {
    const d = setup();
    stand(d.state, 0, "crate1");
    stand(d.state, 1, "crate1");
    const next = d.state.nextItemId;
    expect(actions(tick(d, bothPress))).toEqual([
      { e: "pickup", slot: 0, itemId: next },
      { e: "pickup", slot: 1, itemId: next + 1 },
    ]);
    for (const slot of [0, 1] as const) {
      expect(heldItem(d.state, slot)).toMatchObject({ def: "rice", state: "raw" });
    }
    expect(stationItem(d.state, CRATE_RICE)).toBeNull();
    expect(countDef(d.state, "rice")).toBe(2);
    expect(checkInvariants(d.state)).toEqual([]);
  });

  it("5. plate stack 7 with one clean plate: one takeClean, one nothing_to_take, clean 0", () => {
    const d = setup();
    const stack = stationOf(d.state, PLATES);
    const dirty = stationOf(d.state, DIRTY_RETURN);
    // Keep the plate count: the other two plates wait dirty on the return.
    dirty.dirtyPlates += stack.clean - 1;
    stack.clean = 1;
    stand(d.state, 0, "plates7");
    stand(d.state, 1, "plates7");
    const next = d.state.nextItemId;
    expect(actions(tick(d, bothPress))).toEqual([
      { e: "pickup", slot: 0, itemId: next },
      { e: "interactRejected", slot: 1, reason: "nothing_to_take" },
    ]);
    expect(stack.clean).toBe(0);
    expect(heldItem(d.state, 0)?.def).toBe("plate");
    expect(countDef(d.state, "plate")).toBe(1);
    expect(checkInvariants(d.state)).toEqual([]);
  });

  it.each([
    { who: "both press", inputs: bothPress, slot1: "not_in_recipe" },
    { who: "slot 1 alone", inputs: { 1: { interact: true } }, slot1: "pours" },
  ] as const)(
    "6. an empty plate on counter 10, slot 0 adds grilled bread and slot 1 pours a pot of rice ($who): slot 1 is refused only after slot 0",
    ({ inputs, slot1 }) => {
      const d = setup();
      const p = plate(d.state, { kind: "onStation", stationId: COUNTER });
      const bread = give(d.state, 0, ingredientInit("bread", "cooked"), { method: "grill" });
      moveItem(d.state, POT, { kind: "held", slot: 1 });
      const rice = putIn(d.state, POT, ingredientInit("rice", "cooked"), { method: "boil" });
      stand(d.state, 0, "counter10");
      stand(d.state, 1, "counter10");
      const acted = actions(tick(d, inputs));
      if (slot1 === "pours") {
        // Rice alone is a valid start of fried rice: the pour succeeds on the empty plate.
        expect(acted).toEqual([{ e: "place", slot: 1, itemId: p.id }]);
        expect(p.contents).toEqual([rice.id]);
        expect(getItem(d.state, POT).contents).toEqual([]);
      } else {
        // Bread (banh mi) and rice (fried rice) are in no recipe together.
        expect(acted).toEqual([
          { e: "place", slot: 0, itemId: bread.id },
          { e: "interactRejected", slot: 1, reason: "not_in_recipe" },
        ]);
        expect(p.contents).toEqual([bread.id]);
        expect(getItem(d.state, POT).contents).toEqual([rice.id]);
      }
      expect(countDef(d.state, "rice")).toBe(1);
      expect(countDef(d.state, "bread")).toBe(1);
      expect(checkInvariants(d.state)).toEqual([]);
    },
  );

  it.each([
    {
      order: "slot 0 takes, slot 1 places",
      taker: 0,
      placer: 1,
      expected: (plateId: number, onionId: number): GameEvent[] => [
        { e: "pickup", slot: 0, itemId: plateId },
        { e: "place", slot: 1, itemId: onionId },
      ],
      onCounter: "onion",
    },
    {
      order: "reversed: slot 0 places, slot 1 takes",
      taker: 1,
      placer: 0,
      expected: (plateId: number): GameEvent[] => [
        { e: "interactRejected", slot: 0, reason: "not_in_recipe" },
        { e: "pickup", slot: 1, itemId: plateId },
      ],
      onCounter: null,
    },
  ] as const)(
    "10. a plate on counter 10 taken while a raw onion is put there in the same tick ($order)",
    ({ taker, placer, expected, onCounter }) => {
      const d = setup();
      const p = plate(d.state, { kind: "onStation", stationId: COUNTER });
      const onion = give(d.state, placer, ingredientInit("onion"));
      stand(d.state, 0, "counter10");
      stand(d.state, 1, "counter10");
      // Taken first, the counter is empty for the onion; placed first, the raw onion meets the plate
      // (H ingredient, I container: a raw onion is in no recipe) and is refused.
      expect(actions(tick(d, bothPress))).toEqual(expected(p.id, onion.id));
      expect(heldItem(d.state, taker)?.id).toBe(p.id);
      expect(stationItem(d.state, COUNTER)?.def ?? null).toBe(onCounter);
      expect(heldItem(d.state, placer)?.id ?? null).toBe(onCounter === null ? onion.id : null);
      expect(p.contents).toEqual([]);
      expect(countDef(d.state, "plate")).toBe(1);
      expect(checkInvariants(d.state)).toEqual([]);
    },
  );

  it("7. one open fried-rice order, two complete plates served: slot 0 is served, slot 1 is rejected and keeps its plate", () => {
    const d = setup([0, 1], ["fried-rice"]);
    expect(d.state.orders.map((o) => o.recipeId)).toEqual(["fried-rice"]);
    friedRicePlate(d.state, 0);
    const second = friedRicePlate(d.state, 1);
    stand(d.state, 0, "window6");
    stand(d.state, 1, "window6");
    const acted = actions(tick(d, bothPress));
    expect(acted).toEqual([
      expect.objectContaining({ e: "orderServed", id: 1, slot: 0 }),
      { e: "dishRejected", slot: 1 },
    ]);
    // Order 1 is gone; with none open, step 12 spawned order 2 in the same tick.
    expect(d.state.orders.map((o) => o.id)).toEqual([2]);
    expect(heldItem(d.state, 0)).toBeNull();
    expect(heldItem(d.state, 1)?.id).toBe(second.id);
    expect(countDef(d.state, "plate")).toBe(1);
    expect(contentsOf(d.state, second)).toHaveLength(4);
    expect(stationItem(d.state, WINDOW)).toBeNull();
    expect(checkInvariants(d.state)).toEqual([]);
  });

  it("8. both hold Space at board 9 with a raw carrot: +1 progress per tick, and only slot 0 is chopping", () => {
    const d = setup();
    const carrot = putOn(d.state, BOARD, ingredientInit("carrot"));
    for (let k = 1; k <= 5; k++) {
      // The step-6 push separates the two chefs; put them back on the point before each tick.
      stand(d.state, 0, "board9");
      stand(d.state, 1, "board9");
      for (const slot of [0, 1] as const) {
        const target = buildInteractView(d.state, slot).target;
        expect(target?.kind === "station" ? target.station.id : null).toBe(BOARD);
      }
      tick(d, { 0: { prep: true }, 1: { prep: true } });
      expect(carrot.progressTicks).toBe(k);
      const flags = (slot: Slot): number => {
        const p = getPlayer(d.state, slot);
        if (p === null) throw new Error(`no player ${slot}`);
        return playerToSnap(d.state, p, false).flags & PLAYER_FLAG.chopping;
      };
      expect(flags(0)).toBe(PLAYER_FLAG.chopping);
      expect(flags(1)).toBe(0);
    }
    expect(carrot.state).toBe("raw");
    expect(countDef(d.state, "carrot")).toBe(1);
    expect(checkInvariants(d.state)).toEqual([]);
  });

  it("9. one chef, two E inputs taken in one catch-up tick: takeFromCrate, then putDown on the crate, in order", () => {
    const d = setup();
    stand(d.state, 0, "crate1");
    feed(d.state, 0, { interact: true });
    feed(d.state, 0, { interact: true });
    feed(d.state, 0, {}); // a third waiting input makes it a catch-up tick (INPUT_CATCHUP_THRESHOLD 3)
    const next = d.state.nextItemId;
    expect(actions(tick(d, {}))).toEqual([
      { e: "pickup", slot: 0, itemId: next },
      { e: "place", slot: 0, itemId: next },
    ]);
    expect(getPlayer(d.state, 0)?.input.ackSeq).toBe(2);
    expect(heldItem(d.state, 0)).toBeNull();
    expect(stationItem(d.state, CRATE_RICE)).toMatchObject({ id: next, def: "rice", state: "raw" });
    expect(countDef(d.state, "rice")).toBe(1);
    expect(checkInvariants(d.state)).toEqual([]);
  });
});

describe("one player, one tick: inputs in seq order, then prep once", () => {
  /** Chef 0 at (1.5, 2.5): crate 1 (1,1) is up, board 9 (1,3) is down. Crate 1's top holds a raw carrot. */
  function between(): { d: Driver; carrot: Item } {
    const d = setup();
    placeChef(d.state, 0, 1.5, 2.5, 192);
    const carrot = putOn(d.state, CRATE_RICE, ingredientInit("carrot"));
    return { d, carrot };
  }
  const UP = { mx: 0, my: -0.05 };
  const DOWN = { mx: 0, my: 0.05 };

  it.each([
    { firstPrep: true, lastPrep: false, progress: 0 },
    { firstPrep: false, lastPrep: true, progress: 1 },
  ])(
    "a catch-up tick resolves both E presses in order, then prep once with the last input's value ($lastPrep)",
    ({ firstPrep, lastPrep, progress }) => {
      const { d, carrot } = between();
      feed(d.state, 0, { ...UP, interact: true, prep: firstPrep }); // takes the carrot off crate 1
      feed(d.state, 0, { ...DOWN, interact: true, prep: lastPrep }); // puts it on board 9
      feed(d.state, 0, { prep: !lastPrep }); // waits: makes the tick a catch-up tick (threshold 3)
      expect(actions(tick(d, {}))).toEqual([
        { e: "pickup", slot: 0, itemId: carrot.id },
        { e: "place", slot: 0, itemId: carrot.id },
      ]);
      const p = getPlayer(d.state, 0);
      expect(p?.input.ackSeq).toBe(2);
      expect(p?.input.queue).toHaveLength(1);
      expect(stationItem(d.state, BOARD)?.id).toBe(carrot.id);
      // Prep ran once, after both presses: one tick of chopping at most, on the carrot just put down.
      expect(carrot.progressTicks).toBe(progress);
      expect(p?.activity.chopping).toBe(lastPrep);
      expect(checkInvariants(d.state)).toEqual([]);
    },
  );

  it("prep runs exactly once per tick: two queued inputs at board 9, both with Space, chop the carrot 1 tick, not 2", () => {
    const d = setup();
    stand(d.state, 0, "board9");
    const carrot = give(d.state, 0, ingredientInit("carrot"));
    feed(d.state, 0, { interact: true, prep: true }); // puts the carrot on board 9
    feed(d.state, 0, { prep: true });
    feed(d.state, 0, { prep: true }); // waits: makes the tick a catch-up tick
    expect(actions(tick(d, {}))).toEqual([{ e: "place", slot: 0, itemId: carrot.id }]);
    expect(getPlayer(d.state, 0)?.input.ackSeq).toBe(2);
    expect(carrot.progressTicks).toBe(1);
    expect(checkInvariants(d.state)).toEqual([]);
  });

  it("control for the row above: the same two inputs in two ticks chop it 2 ticks, so a prep per input would show", () => {
    const d = setup();
    stand(d.state, 0, "board9");
    const carrot = give(d.state, 0, ingredientInit("carrot"));
    tick(d, { 0: { interact: true, prep: true } });
    tick(d, { 0: { prep: true } });
    expect(carrot.progressTicks).toBe(2);
  });

  it("within one input, E comes before Space: a carrot put on board 9 is chopped in the same tick", () => {
    const d = setup();
    stand(d.state, 0, "board9");
    const carrot = give(d.state, 0, ingredientInit("carrot"));
    expect(actions(tick(d, { 0: { interact: true, prep: true } }))).toEqual([
      { e: "place", slot: 0, itemId: carrot.id },
    ]);
    expect(stationItem(d.state, BOARD)?.id).toBe(carrot.id);
    expect(carrot.progressTicks).toBe(1);
    expect(getPlayer(d.state, 0)?.activity.chopping).toBe(true);
    expect(checkInvariants(d.state)).toEqual([]);
  });
});

describe("two players, one tick, one bread on counter 10", () => {
  /** Grilled bread with these fillings (ready food) on counter 10, both chefs in front of it. */
  function breadOnCounter(fillings: readonly string[]): { d: Driver; bread: Item } {
    const d = setup([0, 1], ["banh-mi"]);
    const bread = putOn(d.state, COUNTER, ingredientInit("bread", "cooked"), { method: "grill" });
    for (const def of fillings) filling(d.state, def, (init) => putIn(d.state, bread.id, init));
    stand(d.state, 0, "counter10");
    stand(d.state, 1, "counter10");
    return { d, bread };
  }
  function filling(
    state: MatchState,
    def: string,
    make: (init: ReturnType<typeof ingredientInit>) => Item,
  ): Item {
    const item = make(ingredientInit(def, def === "pork" ? "cooked" : "chopped"));
    if (def === "pork") item.method = "grill";
    return item;
  }
  const hold = (state: MatchState, slot: Slot, def: string): Item =>
    filling(state, def, (init) => give(state, slot, init));
  const inside = (state: MatchState, bread: Item) => contentsOf(state, bread).map((i) => i.def);

  it("both bring the third filling: slot 0 adds it, for slot 1 the bread is full", () => {
    const { d, bread } = breadOnCounter(["pork", "cucumber"]);
    const third = hold(d.state, 0, "carrot");
    const late = hold(d.state, 1, "carrot");
    expect(actions(tick(d, bothPress))).toEqual([
      { e: "place", slot: 0, itemId: third.id },
      { e: "interactRejected", slot: 1, reason: "full" },
    ]);
    expect(inside(d.state, bread)).toEqual(["pork", "cucumber", "carrot"]);
    expect(heldItem(d.state, 0)).toBeNull();
    expect(heldItem(d.state, 1)?.id).toBe(late.id);
    expect(checkInvariants(d.state)).toEqual([]);
  });

  it("slot 0 picks it up, slot 1 fills it: the bread is gone, so the cucumber goes onto the counter", () => {
    const { d, bread } = breadOnCounter(["pork"]);
    const cucumber = hold(d.state, 1, "cucumber");
    expect(actions(tick(d, bothPress))).toEqual([
      { e: "pickup", slot: 0, itemId: bread.id },
      { e: "place", slot: 1, itemId: cucumber.id },
    ]);
    expect(heldItem(d.state, 0)?.id).toBe(bread.id);
    expect(inside(d.state, bread)).toEqual(["pork"]);
    expect(stationItem(d.state, COUNTER)?.id).toBe(cucumber.id);
    expect(checkInvariants(d.state)).toEqual([]);
  });

  it("slot 0 fills it, slot 1 picks it up: with the new filling in it", () => {
    const { d, bread } = breadOnCounter(["pork"]);
    const cucumber = hold(d.state, 0, "cucumber");
    expect(actions(tick(d, bothPress))).toEqual([
      { e: "place", slot: 0, itemId: cucumber.id },
      { e: "pickup", slot: 1, itemId: bread.id },
    ]);
    expect(heldItem(d.state, 1)?.id).toBe(bread.id);
    expect(inside(d.state, bread)).toEqual(["pork", "cucumber"]);
    expect(stationItem(d.state, COUNTER)).toBeNull();
    expect(checkInvariants(d.state)).toEqual([]);
  });
});
