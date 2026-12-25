import type { GameEvent } from "@kc/shared";
import { describe, expect, it } from "vitest";
import type { MatchState, Slot } from "../match";
import { useFixtureContent } from "../testing/content";
import { stateDigest } from "../testing/digest";
import { LEVEL_KITCHEN, LEVEL_OPEN, LEVEL_WATER, withLevel } from "../testing/fixtures";
import { give, ingredientInit, putIn, putOn } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { nearestCounter, putDownForChef, putOnNearestCounter } from "./counters";
import { checkInvariants, itemsOnFloor } from "./invariants";
import { contentsOf, getItem, heldItem, moveItem, stationItem, stationOf } from "./store";

useFixtureContent();

// LEVEL_KITCHEN's counters: 10 (4,3), 11 (5,3), 14 (4,4), 15 (5,4), 23 (5,7) with the extinguisher.
const COUNTERS = [10, 11, 14, 15];
const BURNING = { spreadTicks: 0, sprayTicks: 0 };

/** The nearest free counter to a point of the match, as the match sees it now. */
function near(s: MatchState, x: number, y: number): number | null {
  const free = (st: { itemId: number | null; fire: unknown }) =>
    st.itemId === null && st.fire === null;
  return nearestCounter(s.level, x, y, free)?.id ?? null;
}

describe("nearestCounter", () => {
  it("is the one whose middle is nearest to the point", () => {
    const s = newMatch();
    expect(near(s, 3.9, 3.4)).toBe(10);
    expect(near(s, 6.1, 3.4)).toBe(11);
    expect(near(s, 3.9, 6.1)).toBe(14);
  });

  it("of counters at the same distance, the one with the lower id, whichever way the point was reached", () => {
    const s = newMatch();
    // The corner shared by counters 10, 11, 14 and 15, and points that differ from it by rounding only.
    for (const e of [0, 1e-13, -1e-13]) expect(near(s, 5 + e, 4 - e)).toBe(10);
    putOn(s, 10, ingredientInit("egg"));
    for (const e of [0, 1e-13, -1e-13]) expect(near(s, 5 + e, 4 + e)).toBe(11);
  });

  it("passes over the counters the caller does not call free", () => {
    const s = newMatch();
    putOn(s, 10, ingredientInit("egg"));
    stationOf(s, 14).fire = { ...BURNING };
    expect(near(s, 3.9, 3.9)).toBe(11);
    for (const id of [11, 15]) putOn(s, id, ingredientInit("egg"));
    expect(near(s, 3.9, 3.9)).toBeNull(); // 23 has the extinguisher
  });

  it("never takes a crate, a board, a stove, a dish rack or a stack, however near", () => {
    const s = newMatch();
    expect(near(s, 1.5, 1.5)).toBe(10); // over the rice crate
    expect(near(s, 1.5, 3.5)).toBe(10); // over the board
    expect(near(s, 1.5, 7.5)).toBe(14); // over the dish rack
    expect(near(s, 7.5, 1.5)).toBe(11); // over the plate stack
  });

  it("never takes a counter that no chef can stand beside", () => {
    // (1,1) is the corner of an L of counters: only walls and counters around it.
    const level = withLevel(LEVEL_OPEN, {
      id: "fx-corner",
      grid: ["######", "#CC.1#", "#C.2.#", "#.3.4#", "######"],
    });
    const s = newMatch({ level });
    expect(near(s, 1.5, 1.5)).toBe(2); // (2,1): beside the floor of (3,1)
    putOn(s, 2, ingredientInit("egg"));
    putOn(s, 3, ingredientInit("egg"));
    expect(near(s, 1.5, 1.5)).toBeNull();
  });

  it("looks over water: the counter of the nearer deck", () => {
    const s = newMatch({ level: LEVEL_WATER }); // counters 1 X (1,1) with the extinguisher and 5 (2,4)
    expect(near(s, 5.9, 4.5)).toBe(5);
  });
});

describe("putOnNearestCounter", () => {
  it("puts the item there, records who handled it and emits place", () => {
    const s = newMatch();
    const rice = give(s, 1, ingredientInit("rice"));
    const events: GameEvent[] = [];
    putOnNearestCounter(s, rice.id, { x: 6.1, y: 3.4 }, 1, events);
    expect(rice.loc).toEqual({ kind: "onStation", stationId: 11 });
    expect(rice.lastHandler).toBe(1);
    expect(events).toEqual([{ e: "place", slot: 1, itemId: rice.id }]);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("with no free counter in the kitchen an ingredient is lost, without an event", () => {
    const s = newMatch();
    for (const id of COUNTERS) putOn(s, id, ingredientInit("egg"));
    const rice = give(s, 1, ingredientInit("rice"));
    const events: GameEvent[] = [];
    putOnNearestCounter(s, rice.id, { x: 6.1, y: 3.4 }, 1, events);
    expect(s.items.has(rice.id)).toBe(false);
    expect(s.pendingRespawns).toEqual([]);
    expect(events).toEqual([]);
    expect(checkInvariants(s)).toEqual([]);
  });
});

describe("the home of the extinguisher", () => {
  /** Slot 1 has the extinguisher in the hands; its home 23 (5,7) is empty. */
  function away() {
    const s = newMatch();
    const extinguisher = stationItem(s, 23)!;
    moveItem(s, extinguisher.id, { kind: "held", slot: 1 });
    return { s, extinguisher };
  }

  it("is no place for anything else while the extinguisher is away", () => {
    const { s } = away();
    const rice = give(s, 0, ingredientInit("rice"));
    putOnNearestCounter(s, rice.id, { x: 5.5, y: 6.9 }, 0, []);
    expect(rice.loc).not.toEqual({ kind: "onStation", stationId: 23 });
    placeChef(s, 0, 5.5, 6.5, 64);
    const egg = give(s, 0, ingredientInit("egg"));
    putDownForChef(s, 0, []);
    expect(egg.loc.kind).toBe("onStation");
    expect(egg.loc).not.toEqual({ kind: "onStation", stationId: 23 });
  });

  it("with only that one empty an ingredient is lost", () => {
    const { s } = away();
    for (const id of COUNTERS) putOn(s, id, ingredientInit("egg"));
    const rice = give(s, 0, ingredientInit("rice"));
    putOnNearestCounter(s, rice.id, { x: 5.5, y: 6.9 }, 0, []);
    expect(s.items.has(rice.id)).toBe(false);
  });

  it("takes the extinguisher itself when its chef leaves beside it", () => {
    const { s, extinguisher } = away();
    placeChef(s, 1, 5.5, 6.5, 64);
    putDownForChef(s, 1, []);
    expect(extinguisher.loc).toEqual({ kind: "onStation", stationId: 23 });
  });
});

describe("putDownForChef", () => {
  function takePlate(s: MatchState, slot: Slot) {
    stationOf(s, 7).clean -= 1;
    return give(s, slot, { kind: "container", def: "plate", home: 7 });
  }

  it("the held item goes to the free counter nearest to the chef", () => {
    const s = newMatch();
    placeChef(s, 0, 6.4, 4.6, 0);
    const plate = takePlate(s, 0);
    const events: GameEvent[] = [];
    putDownForChef(s, 0, events);
    expect(stationItem(s, 15)).toBe(plate);
    expect(heldItem(s, 0)).toBeNull();
    expect(plate.lastHandler).toBe(0);
    expect(events).toEqual([{ e: "place", slot: 0, itemId: plate.id }]);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("bread with fillings goes as one thing", () => {
    const s = newMatch();
    const bread = give(s, 0, ingredientInit("bread", "cooked"));
    const pork = putIn(s, bread.id, ingredientInit("pork", "cooked"));
    putDownForChef(s, 0, []);
    expect(bread.loc.kind).toBe("onStation");
    expect(contentsOf(s, bread)).toEqual([pork]);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("with no free counter equipment goes back to its home, after the time a lost one takes", () => {
    const s = newMatch();
    s.tick = 40;
    for (const id of COUNTERS) putOn(s, id, ingredientInit("egg"));
    const plate = takePlate(s, 0);
    const events: GameEvent[] = [];
    putDownForChef(s, 0, events);
    expect(s.items.has(plate.id)).toBe(false);
    expect(heldItem(s, 0)).toBeNull();
    expect(events).toEqual([]);
    expect(s.pendingRespawns).toEqual([
      { def: "plate", homeStationId: 7, atTick: 220, dirty: null },
    ]);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("does nothing for an empty hand or a slot not in the match", () => {
    const s = newMatch();
    const before = stateDigest(s);
    const events: GameEvent[] = [];
    putDownForChef(s, 0, events);
    putDownForChef(s, 3, events);
    expect(events).toEqual([]);
    expect(stateDigest(s)).toBe(before);
  });
});

describe("itemsOnFloor", () => {
  it("names every item that lies on the floor, and nothing else", () => {
    const s = newMatch({ level: LEVEL_KITCHEN });
    give(s, 0, ingredientInit("rice"));
    putOn(s, 10, ingredientInit("egg"));
    expect(itemsOnFloor(s)).toEqual([]);
    const pot = getItem(s, 1);
    stationOf(s, 12).itemId = null;
    pot.loc = { kind: "onFloor", tx: 3, ty: 5 };
    expect(itemsOnFloor(s)).toEqual(["on the floor: item 1 (pot) lies on (3,5)"]);
  });
});
