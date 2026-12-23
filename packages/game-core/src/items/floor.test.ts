import type { GameEvent } from "@kc/shared";
import { describe, expect, it } from "vitest";
import type { MatchState, Slot } from "../match";
import { useFixtureContent } from "../testing/content";
import { stateDigest } from "../testing/digest";
import { LEVEL_OPEN, LEVEL_WATER, withLevel } from "../testing/fixtures";
import { give, ingredientInit, putIn, putOnFloor } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { dropHeldNearChef, findFreeFloorTile, loseToWater } from "./floor";
import { checkInvariants } from "./invariants";
import { createItem, floorItemAt, getItem, heldItem, isFreeFloorTile, stationOf } from "./store";
import type { Item } from "./types";

useFixtureContent();

/** Takes a clean plate from LEVEL_KITCHEN's plate stack (station 7) into the hands of `slot`. */
function takePlate(s: MatchState, slot: Slot, stackId = 7): Item {
  stationOf(s, stackId).clean -= 1;
  return give(s, slot, { kind: "container", def: "plate", home: stackId });
}

describe("isFreeFloorTile", () => {
  it("is true on floor and false on a station, a wall, water or a tile with an item", () => {
    const s = newMatch();
    expect(isFreeFloorTile(s, 3, 2)).toBe(true);
    expect(isFreeFloorTile(s, 4, 3)).toBe(false); // counter 10
    expect(isFreeFloorTile(s, 0, 0)).toBe(false); // wall
    expect(isFreeFloorTile(s, -1, 2)).toBe(false); // outside the grid
    putOnFloor(s, 3, 2, ingredientInit("rice"));
    expect(isFreeFloorTile(s, 3, 2)).toBe(false);
    const w = newMatch({ level: LEVEL_WATER });
    expect(isFreeFloorTile(w, 4, 1)).toBe(false); // water
    expect(isFreeFloorTile(w, 3, 1)).toBe(true);
  });

  it("does not care about a chef standing on the tile", () => {
    const s = newMatch();
    placeChef(s, 0, 3.5, 2.5, 0);
    expect(isFreeFloorTile(s, 3, 2)).toBe(true);
  });
});

describe("findFreeFloorTile", () => {
  it("returns the start tile when it is free", () => {
    expect(findFreeFloorTile(newMatch(), 2, 2)).toEqual({ x: 2, y: 2 });
  });

  it("from (2,2) holding an item returns (3,2): +x first", () => {
    const s = newMatch();
    putOnFloor(s, 2, 2, ingredientInit("rice"));
    expect(findFreeFloorTile(s, 2, 2)).toEqual({ x: 3, y: 2 });
  });

  it("falls back in BFS order (+x, +y, −x, −y) as the tiles around fill up", () => {
    const s = newMatch();
    // From (2,2): queue (3,2) (2,3) (1,2); then (3,2) adds (4,2) (3,3); (2,3) adds (2,4); …
    const order: [number, number][] = [
      [2, 2],
      [3, 2],
      [2, 3],
      [1, 2],
      [4, 2],
      [3, 3],
      [2, 4],
    ];
    for (let i = 0; i < order.length - 1; i++) {
      const [x, y] = order[i] ?? [0, 0];
      putOnFloor(s, x, y, ingredientInit("rice"));
      const [nx, ny] = order[i + 1] ?? [0, 0];
      expect(findFreeFloorTile(s, 2, 2), `after filling ${i + 1} tiles`).toEqual({ x: nx, y: ny });
    }
  });

  it("starts from a tile that is not walkable and searches its walkable neighbours", () => {
    const s = newMatch();
    expect(findFreeFloorTile(s, 1, 3)).toEqual({ x: 2, y: 3 }); // board 9; its +x neighbour
    expect(findFreeFloorTile(s, 0, 0)).toBeNull(); // a corner wall with no walkable neighbour
  });

  it("does not cross water or walls", () => {
    // LEVEL_WATER with the gangplank retracted cannot be modelled here; a wall pocket instead:
    const s = newMatch({ level: POCKET });
    putOnFloor(s, 0, 0, ingredientInit("rice"));
    expect(findFreeFloorTile(s, 0, 0)).toBeNull();
    expect(findFreeFloorTile(s, 2, 0)).toEqual({ x: 2, y: 0 });
  });
});

/** A 3 × 3 level: every spawn is a one-tile pocket; station 1 is a plate stack (1 plate). */
const POCKET = withLevel(LEVEL_OPEN, {
  id: "fx-pocket",
  grid: ["1#2", "#P#", "3#4"],
  profiles: {
    "1": { ...LEVEL_OPEN.profiles["1"], plateCount: 1 },
    "2": { ...LEVEL_OPEN.profiles["2"], plateCount: 1 },
    "3": { ...LEVEL_OPEN.profiles["3"], plateCount: 1 },
    "4": { ...LEVEL_OPEN.profiles["4"], plateCount: 1 },
  },
});

describe("dropHeldNearChef", () => {
  it("drops onto the chef's tile when it is free, sets lastHandler and emits place", () => {
    const s = newMatch();
    const plate = takePlate(s, 0); // chef 0 stands on (1,2)
    const events: GameEvent[] = [];
    dropHeldNearChef(s, 0, events);
    expect(plate.loc).toEqual({ kind: "onFloor", tx: 1, ty: 2 });
    expect(plate.lastHandler).toBe(0);
    expect(heldItem(s, 0)).toBeNull();
    expect(events).toEqual([{ e: "place", slot: 0, itemId: plate.id }]);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("drops onto the BFS tile when the chef's tile is taken", () => {
    const s = newMatch();
    putOnFloor(s, 1, 2, ingredientInit("rice"));
    const plate = takePlate(s, 0);
    const events: GameEvent[] = [];
    dropHeldNearChef(s, 0, events);
    expect(plate.loc).toEqual({ kind: "onFloor", tx: 2, ty: 2 });
    expect(events).toEqual([{ e: "place", slot: 0, itemId: plate.id }]);
  });

  it("uses the tile under the chef's centre", () => {
    const s = newMatch();
    placeChef(s, 1, 5.99, 6.01, 0);
    const rice = give(s, 1, ingredientInit("rice"));
    dropHeldNearChef(s, 1, []);
    expect(floorItemAt(s, 5, 6)).toBe(rice);
  });

  it("with no free tile at all the held plate is lost to water and a plate respawn appears", () => {
    const s = newMatch({ level: POCKET });
    s.tick = 40;
    putOnFloor(s, 0, 0, ingredientInit("rice")); // the only floor chef 0 can reach
    const plate = takePlate(s, 0, 1);
    const events: GameEvent[] = [];
    dropHeldNearChef(s, 0, events);
    expect(s.items.has(plate.id)).toBe(false);
    expect(heldItem(s, 0)).toBeNull();
    expect(events).toEqual([]);
    expect(s.pendingRespawns).toEqual([
      { def: "plate", homeStationId: 1, atTick: 220, dirty: null },
    ]);
    expect(s.snapshot.removedItems).toEqual([plate.id]);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("does nothing for an empty hand or a slot not in the match", () => {
    const s = newMatch();
    const before = stateDigest(s);
    const events: GameEvent[] = [];
    dropHeldNearChef(s, 0, events);
    dropHeldNearChef(s, 3, events);
    expect(events).toEqual([]);
    expect(stateDigest(s)).toBe(before);
  });
});

describe("loseToWater", () => {
  it("an ingredient is destroyed and leaves no respawn", () => {
    const s = newMatch();
    const rice = putOnFloor(s, 3, 2, ingredientInit("rice"));
    loseToWater(s, rice.id);
    expect(s.items.has(rice.id)).toBe(false);
    expect(s.pendingRespawns).toEqual([]);
    expect(s.snapshot.removedItems).toEqual([rice.id]);
  });

  it("a pot with 2 ingredients → 3 ids removed and PendingRespawn { pot, 12, tick + 180, null }", () => {
    const s = newMatch();
    s.tick = 500;
    const a = putIn(s, 1, ingredientInit("rice"));
    const b = putIn(s, 1, ingredientInit("egg"));
    loseToWater(s, 1);
    expect(s.snapshot.removedItems).toEqual([1, a.id, b.id]);
    expect(s.pendingRespawns).toEqual([
      { def: "pot", homeStationId: 12, atTick: 680, dirty: null },
    ]);
    expect(stationOf(s, 12).itemId).toBeNull();
    expect(checkInvariants(s)).toEqual([]); // the pot waiting to respawn still counts
  });

  it("a dirty stack {plates 2, bowls 1} → a respawn with a copy of its counts", () => {
    const s = newMatch();
    stationOf(s, 7).clean -= 2;
    stationOf(s, 8).clean -= 1;
    const stack = createItem(s, {
      kind: "dirty-stack",
      def: "dirty-stack",
      loc: { kind: "held", slot: 1 },
      dirty: { plates: 2, bowls: 1 },
      home: 21,
    });
    expect(checkInvariants(s)).toEqual([]);
    loseToWater(s, stack.id);
    expect(s.pendingRespawns).toEqual([
      { def: "dirty-stack", homeStationId: 21, atTick: 180, dirty: { plates: 2, bowls: 1 } },
    ]);
    expect(s.pendingRespawns[0]?.dirty).not.toBe(stack.dirty);
    expect(checkInvariants(s)).toEqual([]); // G1: the waiting stack's counts still count
  });

  it("equipment with no home throws and changes nothing", () => {
    const s = newMatch();
    getItem(s, 4).home = null;
    const before = stateDigest(s);
    expect(() => loseToWater(s, 4)).toThrow(/no home/);
    expect(stateDigest(s)).toBe(before);
  });
});

describe("avoidRoad", () => {
  const ROAD = withLevel(LEVEL_OPEN, {
    id: "fx-floor-road",
    grid: [
      "#####", // y 0
      "H:::H", // y 1
      "H:::H", // y 2
      "#1.2#", // y 3
      "#3.4#", // y 4
      "#####", // y 5
    ],
    environment: [
      {
        id: "cars",
        lanes: [
          { axis: "x", at: 1, direction: 1, everySeconds: 9, offsetSeconds: 6, vehicle: "van" },
        ],
      },
    ],
  });

  it("walks over road tiles to the nearest free tile that is not road", () => {
    const s = newMatch({ level: ROAD });
    expect(findFreeFloorTile(s, 2, 1)).toEqual({ x: 2, y: 1 });
    expect(findFreeFloorTile(s, 2, 1, { avoidRoad: true })).toEqual({ x: 2, y: 3 });
    expect(findFreeFloorTile(s, 1, 4, { avoidRoad: true })).toEqual({ x: 1, y: 4 });
  });

  it("drops there; with no such tile the item is lost, although the road is free", () => {
    const s = newMatch({ level: ROAD });
    placeChef(s, 0, 2.5, 1.5, 0);
    const rice = give(s, 0, ingredientInit("rice"));
    dropHeldNearChef(s, 0, [], { avoidRoad: true });
    expect(rice.loc).toEqual({ kind: "onFloor", tx: 2, ty: 3 });
    for (let y = 3; y <= 4; y++) {
      for (let x = 1; x <= 3; x++) {
        if (isFreeFloorTile(s, x, y)) putOnFloor(s, x, y, ingredientInit("egg"));
      }
    }
    const lost = give(s, 0, ingredientInit("rice"));
    const events: GameEvent[] = [];
    dropHeldNearChef(s, 0, events, { avoidRoad: true });
    expect(s.items.has(lost.id)).toBe(false);
    expect(events).toEqual([]);
  });
});
