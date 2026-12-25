import { describe, expect, it } from "vitest";
import { useFixtureContent } from "../testing/content";
import { stateDigest } from "../testing/digest";
import { LEVEL_WATER } from "../testing/fixtures";
import { ingredientInit, putIn, putOnFloor } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { loseToWater } from "./floor";
import { checkInvariants } from "./invariants";
import { createItem, getItem, isFreeFloorTile, stationOf } from "./store";

useFixtureContent();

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
