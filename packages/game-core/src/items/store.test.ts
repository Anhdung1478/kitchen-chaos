import { describe, expect, it } from "vitest";
import { removePlayer, type MatchState } from "../match";
import { useFixtureContent } from "../testing/content";
import { stateDigest } from "../testing/digest";
import { LEVEL_KITCHEN } from "../testing/fixtures";
import { give, ingredientInit, putIn, putOn, putOnFloor } from "../testing/items";
import { newMatch } from "../testing/match";
import { checkInvariants } from "./invariants";
import {
  contentsOf,
  createItem,
  destroyItem,
  floorItemAt,
  getItem,
  heldItem,
  moveItem,
  playerOf,
  stationItem,
  stationOf,
} from "./store";
import type { ItemLocation } from "./types";

useFixtureContent();

// LEVEL_KITCHEN stations used here: 7 plate stack, 10 and 11 counters, 12 pot stove, 16 pan stove,
// 17 grill, 18 steamer stove, 20 sink, 23 extinguisher counter, 26 empty stove. Floor: (2,2)…(7,2).

/** Runs `act`, expects it to throw `message`, and expects the state digest to be unchanged. */
function expectRejected(s: MatchState, act: () => unknown, message: RegExp): void {
  const before = stateDigest(s);
  const nextId = s.nextItemId;
  expect(act).toThrow(message);
  expect(stateDigest(s)).toBe(before);
  expect(s.nextItemId).toBe(nextId);
}

const FLYING: ItemLocation = {
  kind: "flying",
  x: 3.5,
  y: 2.5,
  dirX: 1,
  dirY: 0,
  travelled: 0,
  thrower: 0,
};

describe("the initial equipment", () => {
  it("a fresh LEVEL_KITCHEN match has pot (12), pan (16), steamer (18), extinguisher (23), each with home set", () => {
    const s = newMatch();
    expect(
      [...s.items.values()].map((i) => [i.id, i.kind, i.def, i.loc, i.home, i.contents, i.state]),
    ).toEqual([
      [1, "cookware", "pot", { kind: "onStation", stationId: 12 }, 12, [], null],
      [2, "cookware", "pan", { kind: "onStation", stationId: 16 }, 16, [], null],
      [3, "cookware", "steamer", { kind: "onStation", stationId: 18 }, 18, [], null],
      [4, "extinguisher", "extinguisher", { kind: "onStation", stationId: 23 }, 23, [], null],
    ]);
    expect([12, 16, 18, 23].map((id) => stationOf(s, id).itemId)).toEqual([1, 2, 3, 4]);
    expect(s.nextItemId).toBe(5);
    expect(checkInvariants(s)).toEqual([]);
  });
});

describe("createItem", () => {
  it("allocates 5, 6, 7 with the defaults of the brief", () => {
    const s = newMatch();
    const a = createItem(s, {
      ...ingredientInit("rice"),
      loc: { kind: "onStation", stationId: 10 },
    });
    const b = createItem(s, {
      kind: "container",
      def: "plate",
      loc: { kind: "held", slot: 1 },
      home: 7,
      lastHandler: 1,
    });
    const c = createItem(s, {
      ...ingredientInit("carrot", "chopped"),
      loc: { kind: "inContainer", containerId: 1 },
    });
    expect([a.id, b.id, c.id]).toEqual([5, 6, 7]);
    expect(s.nextItemId).toBe(8);
    expect(a).toEqual({
      id: 5,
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
      loc: { kind: "onStation", stationId: 10 },
      lastHandler: null,
    });
    expect(b).toMatchObject({ state: null, home: 7, lastHandler: 1, dirty: null });
    expect(c.state).toBe("chopped");
    expect(stationOf(s, 10).itemId).toBe(5);
    expect(playerOf(s, 1)?.heldItemId).toBe(6);
    expect(getItem(s, 1).contents).toEqual([7]);
    expect([...s.items.keys()]).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("a dirty stack gets a copy of its counts; it needs counts with plates + bowls ≥ 1", () => {
    const s = newMatch();
    const counts = { plates: 2, bowls: 1 };
    const d = createItem(s, {
      kind: "dirty-stack",
      def: "dirty-stack",
      loc: { kind: "held", slot: 0 },
      dirty: counts,
      home: 21,
    });
    expect(d.dirty).toEqual({ plates: 2, bowls: 1 });
    expect(d.dirty).not.toBe(counts);
    const stack = {
      kind: "dirty-stack" as const,
      def: "dirty-stack",
      loc: { kind: "held" as const, slot: 1 as const },
    };
    expectRejected(s, () => createItem(s, stack), /dirty counts/);
    expectRejected(
      s,
      () => createItem(s, { ...stack, dirty: { plates: 0, bowls: 0 } }),
      /dirty counts/,
    );
  });

  it("copies the location, so the caller's object never becomes part of the state", () => {
    const s = newMatch();
    const loc: ItemLocation = { ...FLYING };
    const item = createItem(s, { ...ingredientInit("rice"), loc });
    expect(item.loc).toEqual(loc);
    expect(item.loc).not.toBe(loc);
  });

  it.each<[string, (s: MatchState) => void, ItemLocation, RegExp]>([
    [
      "an occupied station",
      () => undefined,
      { kind: "onStation", stationId: 12 },
      /station 12 already holds item 1/,
    ],
    [
      "a busy hand",
      (s) => give(s, 0, ingredientInit("egg")),
      { kind: "held", slot: 0 },
      /slot 0 already holds item 5/,
    ],
    [
      "an occupied floor tile",
      (s) => putOnFloor(s, 3, 2, ingredientInit("egg")),
      { kind: "onFloor", tx: 3, ty: 2 },
      /not a free floor tile/,
    ],
    [
      "a station that holds no items (sink)",
      () => undefined,
      { kind: "onStation", stationId: 20 },
      /does not hold items/,
    ],
    [
      "a station that does not exist",
      () => undefined,
      { kind: "onStation", stationId: 99 },
      /no station 99/,
    ],
    [
      "a slot not in the match",
      () => undefined,
      { kind: "held", slot: 3 },
      /slot 3 is not in the match/,
    ],
    ["a wall", () => undefined, { kind: "onFloor", tx: 0, ty: 0 }, /not a free floor tile/],
    [
      "a missing container",
      () => undefined,
      { kind: "inContainer", containerId: 42 },
      /no item 42/,
    ],
    [
      "the extinguisher (not a container)",
      () => undefined,
      { kind: "inContainer", containerId: 4 },
      /not cookware or a container/,
    ],
    ["a flight with a NaN", () => undefined, { ...FLYING, x: Number.NaN }, /finite/],
  ])("throws for %s and changes nothing", (_name, setup, loc, message) => {
    const s = newMatch();
    setup(s);
    expectRejected(s, () => createItem(s, { ...ingredientInit("rice"), loc }), message);
  });

  it("puts only ingredients into containers", () => {
    const s = newMatch();
    const plate = { kind: "container" as const, def: "plate", home: 7 };
    expectRejected(
      s,
      () => createItem(s, { ...plate, loc: { kind: "inContainer", containerId: 1 } }),
      /only ingredients/,
    );
  });
});

describe("moveItem: each pair of location kinds updates both indexes", () => {
  type Place = "held" | "station" | "container" | "floor" | "flying";
  const PAIRS: [Place, Place][] = [
    ["held", "station"],
    ["station", "held"],
    ["held", "container"],
    ["container", "held"],
    ["held", "floor"],
    ["floor", "held"],
    ["held", "flying"],
    ["flying", "station"],
    ["flying", "held"],
  ];
  const LOC: Record<Place, ItemLocation> = {
    held: { kind: "held", slot: 1 },
    station: { kind: "onStation", stationId: 11 },
    container: { kind: "inContainer", containerId: 1 },
    floor: { kind: "onFloor", tx: 4, ty: 2 },
    flying: FLYING,
  };
  /** Where each index says the item is (true = it points to the item). */
  function indexes(s: MatchState, id: number) {
    return {
      held: playerOf(s, 1)?.heldItemId === id,
      station: stationOf(s, 11).itemId === id,
      container: getItem(s, 1).contents.includes(id),
      floor: floorItemAt(s, 4, 2)?.id === id,
      flying: getItem(s, id).loc.kind === "flying",
    };
  }

  it.each(PAIRS)("%s → %s", (from, to) => {
    const s = newMatch();
    const item = createItem(s, { ...ingredientInit("carrot"), loc: LOC[from] });
    expect(indexes(s, item.id)[from]).toBe(true);
    moveItem(s, item.id, LOC[to]);
    expect(item.loc).toEqual(LOC[to]);
    const after = indexes(s, item.id);
    expect(after[from]).toBe(false);
    expect(after[to]).toBe(true);
    expect(Object.values(after).filter(Boolean)).toHaveLength(1);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("splices the item out of the middle of a container's contents and keeps the order", () => {
    const s = newMatch();
    const a = putIn(s, 1, ingredientInit("rice"));
    const b = putIn(s, 1, ingredientInit("egg"));
    const c = putIn(s, 1, ingredientInit("carrot"));
    moveItem(s, b.id, { kind: "held", slot: 0 });
    expect(getItem(s, 1).contents).toEqual([a.id, c.id]);
    expect(contentsOf(s, getItem(s, 1))).toEqual([a, c]);
    expect(heldItem(s, 0)).toBe(b);
  });

  it("puts ingredients into grilled bread, which then moves with them", () => {
    const s = newMatch();
    const bread = putOn(s, 10, ingredientInit("bread", "cooked"));
    const pork = give(s, 0, ingredientInit("pork", "cooked"));
    moveItem(s, pork.id, { kind: "inContainer", containerId: bread.id });
    moveItem(s, bread.id, { kind: "held", slot: 0 });
    expect(contentsOf(s, bread)).toEqual([pork]);
    expect(pork.loc).toEqual({ kind: "inContainer", containerId: bread.id });
    expect(checkInvariants(s)).toEqual([]);
  });

  it("moves equipment between stations and a hand", () => {
    const s = newMatch();
    moveItem(s, 1, { kind: "held", slot: 0 });
    expect(stationItem(s, 12)).toBeNull();
    expect(heldItem(s, 0)?.def).toBe("pot");
    moveItem(s, 1, { kind: "onStation", stationId: 26 });
    expect(stationItem(s, 26)?.def).toBe("pot");
    expect(heldItem(s, 0)).toBeNull();
    expect(checkInvariants(s)).toEqual([]);
  });
});

describe("moveItem: rejected moves throw by name and change nothing", () => {
  it("onto an occupied station", () => {
    const s = newMatch();
    const rice = give(s, 0, ingredientInit("rice"));
    expectRejected(
      s,
      () => moveItem(s, rice.id, { kind: "onStation", stationId: 16 }),
      /station 16 already holds item 2/,
    );
  });

  it("onto a stack that has clean dishes, or anything but its own dish; and onto a dish rack", () => {
    const s = newMatch();
    stationOf(s, 7).clean -= 1;
    const plate = give(s, 0, { kind: "container", def: "plate", home: 7 });
    const rice = give(s, 1, ingredientInit("rice"));
    const to = (id: number, stationId: number) => () =>
      moveItem(s, id, { kind: "onStation", stationId });
    expectRejected(s, to(plate.id, 7), /station 7 \(plate-stack\) holds only its last plate/);
    stationOf(s, 7).clean = 0;
    stationOf(s, 8).clean = 0;
    expectRejected(s, to(plate.id, 8), /station 8 \(bowl-stack\) holds only its last bowl/);
    expectRejected(s, to(rice.id, 7), /holds only its last plate/);
    expectRejected(s, to(plate.id, 19), /station 19 \(dish-rack\)/);
    to(plate.id, 7)();
    expect(stationItem(s, 7)?.id).toBe(plate.id);
  });

  it("into a full pan (capacity 1)", () => {
    const s = newMatch();
    putIn(s, 2, ingredientInit("egg"));
    const rice = give(s, 0, ingredientInit("rice"));
    expectRejected(
      s,
      () => moveItem(s, rice.id, { kind: "inContainer", containerId: 2 }),
      /item 2 \(pan\) is full \(capacity 1\)/,
    );
  });

  it("into itself", () => {
    const s = newMatch();
    expectRejected(
      s,
      () => moveItem(s, 1, { kind: "inContainer", containerId: 1 }),
      /cannot go into itself/,
    );
  });

  it("into its own child", () => {
    const s = newMatch();
    const child = putIn(s, 1, ingredientInit("rice"));
    expectRejected(
      s,
      () => moveItem(s, 1, { kind: "inContainer", containerId: child.id }),
      /is inside item 1/,
    );
  });

  it("into a removed player's hands", () => {
    const s = newMatch();
    removePlayer(s, 1);
    const rice = give(s, 0, ingredientInit("rice"));
    expectRejected(s, () => moveItem(s, rice.id, { kind: "held", slot: 1 }), /slot 1 was removed/);
  });

  it("to where it already is", () => {
    const s = newMatch();
    const rice = give(s, 0, ingredientInit("rice"));
    const inPot = putIn(s, 1, ingredientInit("egg"));
    const onFloor = putOnFloor(s, 3, 2, ingredientInit("carrot"));
    expectRejected(s, () => moveItem(s, rice.id, { kind: "held", slot: 0 }), /already there/);
    expectRejected(s, () => moveItem(s, 1, { kind: "onStation", stationId: 12 }), /already there/);
    expectRejected(
      s,
      () => moveItem(s, inPot.id, { kind: "inContainer", containerId: 1 }),
      /already there/,
    );
    expectRejected(
      s,
      () => moveItem(s, onFloor.id, { kind: "onFloor", tx: 3, ty: 2 }),
      /already there/,
    );
  });

  it("into an occupied hand, a non-container, or as a non-ingredient into a container", () => {
    const s = newMatch();
    const rice = give(s, 0, ingredientInit("rice"));
    const egg = give(s, 1, ingredientInit("egg"));
    expectRejected(
      s,
      () => moveItem(s, rice.id, { kind: "held", slot: 1 }),
      /slot 1 already holds item 6/,
    );
    expectRejected(
      s,
      () => moveItem(s, rice.id, { kind: "inContainer", containerId: egg.id }),
      /not cookware or a container/,
    );
    expectRejected(
      s,
      () => moveItem(s, 4, { kind: "inContainer", containerId: 1 }),
      /only ingredients/,
    );
  });

  it("into bread: raw or full bread, bread inside something, food that is not ready or there already, and anything that has contents itself", () => {
    const s = newMatch();
    const pork = give(s, 0, ingredientInit("pork", "cooked"));
    const into = (id: number) => () =>
      moveItem(s, pork.id, { kind: "inContainer", containerId: id });
    const raw = putOn(s, 10, ingredientInit("bread"));
    expectRejected(s, into(raw.id), /nor grilled bread/);
    raw.state = "burnt";
    expectRejected(s, into(raw.id), /nor grilled bread/);

    const bread = putOnFloor(s, 3, 2, ingredientInit("bread", "cooked"));
    for (const state of ["raw", "burnt"] as const) {
      pork.state = state;
      expectRejected(s, into(bread.id), new RegExp(`pork is no filling, it is ${state}`));
    }
    pork.state = "cooked";
    const other = putIn(s, bread.id, ingredientInit("pork", "cooked"));
    expectRejected(s, into(bread.id), /has pork already/);
    destroyItem(s, other.id);
    for (const def of ["egg", "carrot", "cucumber"])
      putIn(s, bread.id, ingredientInit(def, "chopped"));
    expectRejected(s, into(bread.id), /full \(3 fillings\)/);
    expectRejected(
      s,
      () => moveItem(s, bread.id, { kind: "inContainer", containerId: 1 }),
      /contents of its own/,
    );
    expectRejected(s, () => moveItem(s, bread.id, FLYING), /with fillings is not thrown/);

    const inPot = putIn(s, 1, ingredientInit("bread", "cooked"));
    expectRejected(s, into(inPot.id), /is bread/);
  });

  it("with a NaN in a flight, onto a wall, or for an unknown item", () => {
    const s = newMatch();
    const rice = give(s, 0, ingredientInit("rice"));
    expectRejected(
      s,
      () => moveItem(s, rice.id, { ...FLYING, dirY: Number.POSITIVE_INFINITY }),
      /finite/,
    );
    expectRejected(
      s,
      () => moveItem(s, rice.id, { kind: "onFloor", tx: 9, ty: 2 }),
      /not a free floor tile/,
    );
    expectRejected(s, () => moveItem(s, 77, { kind: "held", slot: 1 }), /no item 77/);
  });

  it("when the item's own index is broken (a bug elsewhere), before writing anything", () => {
    const s = newMatch();
    const rice = give(s, 0, ingredientInit("rice"));
    const p = playerOf(s, 0);
    if (p === null) throw new Error("no player 0");
    p.heldItemId = null;
    expectRejected(
      s,
      () => moveItem(s, rice.id, { kind: "onStation", stationId: 10 }),
      /index is broken/,
    );
  });
});

describe("destroyItem", () => {
  it("a pot holding 2 ingredients removes 3 items and appends [pot, a, b] to removedItems", () => {
    const s = newMatch();
    const a = putIn(s, 1, ingredientInit("rice"));
    const b = putIn(s, 1, ingredientInit("egg"));
    destroyItem(s, 1);
    expect([1, a.id, b.id].map((id) => s.items.has(id))).toEqual([false, false, false]);
    expect(s.items.size).toBe(3);
    expect(s.snapshot.removedItems).toEqual([1, a.id, b.id]);
    expect(stationOf(s, 12).itemId).toBeNull();
  });

  it("an ingredient inside a pot leaves the pot's contents", () => {
    const s = newMatch();
    const a = putIn(s, 1, ingredientInit("rice"));
    const b = putIn(s, 1, ingredientInit("egg"));
    destroyItem(s, a.id);
    expect(getItem(s, 1).contents).toEqual([b.id]);
    expect(s.snapshot.removedItems).toEqual([a.id]);
  });

  it("throws, changing nothing, for a missing item or a content that is missing", () => {
    const s = newMatch();
    expectRejected(s, () => destroyItem(s, 50), /no item 50/);
    getItem(s, 1).contents.push(99);
    expectRejected(s, () => destroyItem(s, 1), /contains item 99, which is missing/);
  });
});

describe("burn timers (G5)", () => {
  it("an ingredient with burnTicks 50 on the grill (17), moved to a hand, has burnTicks 0", () => {
    const s = newMatch();
    const pork = putOn(s, 17, ingredientInit("pork", "chopped"), { burnTicks: 50 });
    moveItem(s, pork.id, { kind: "held", slot: 0 });
    expect(pork.burnTicks).toBe(0);
  });

  it("any route off the grill resets it; cookware keeps its own timer", () => {
    const s = newMatch();
    const pork = putOn(s, 17, ingredientInit("pork", "chopped"), { burnTicks: 50 });
    moveItem(s, pork.id, { kind: "onFloor", tx: 2, ty: 5 });
    expect(pork.burnTicks).toBe(0);
    getItem(s, 2).burnTicks = 30;
    moveItem(s, 2, { kind: "held", slot: 1 });
    expect(getItem(s, 2).burnTicks).toBe(30);
  });
});

describe("lookups", () => {
  it("getItem and stationOf throw on unknown ids; playerOf finds removed players and null for absent slots", () => {
    const s = newMatch({ level: LEVEL_KITCHEN, slots: [0, 2] });
    expect(() => getItem(s, 9)).toThrow(/no item 9/);
    expect(() => stationOf(s, 0)).toThrow(/no station 0/);
    expect(() => stationOf(s, 27)).toThrow(/no station 27/);
    expect(stationOf(s, 26).type).toBe("stove");
    removePlayer(s, 2);
    expect(playerOf(s, 2)?.present).toBe(false);
    expect(playerOf(s, 1)).toBeNull();
    expect(heldItem(s, 1)).toBeNull();
    expect(stationItem(s, 12)?.def).toBe("pot");
    expect(stationItem(s, 10)).toBeNull();
  });

  it("floorItemAt finds the item on a tile and nothing elsewhere", () => {
    const s = newMatch();
    const a = putOnFloor(s, 3, 2, ingredientInit("rice"));
    expect(floorItemAt(s, 3, 2)).toBe(a);
    expect(floorItemAt(s, 4, 2)).toBeNull();
  });
});
