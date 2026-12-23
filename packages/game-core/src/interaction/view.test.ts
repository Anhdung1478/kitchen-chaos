import { describe, expect, it } from "vitest";
import { checkInvariants, moveItem } from "../items";
import type { MatchState } from "../match";
import { useFixtureContent } from "../testing/content";
import { give, ingredientInit, putIn, putOn, putOnFloor } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { dropEmbers, LEVEL_QUIET_VOLCANO } from "../testing/volcano";
import { startPlaying } from "../testing/run";
import { buildInteractView } from "./view";

useFixtureContent();

// LEVEL_KITCHEN, slots [0, 1]. Initial items: 1 pot on stove 12, 2 pan on 16, 3 steamer on 18,
// 4 extinguisher on 23. Plate stack 7 holds 3 clean plates, bowl stack 8 holds 2 clean bowls.
const BOARD = 9;
const PLATE_STACK = 7;

function setup(): MatchState {
  return newMatch();
}

function expectSound(state: MatchState): void {
  expect(checkInvariants(state)).toEqual([]);
}

describe("buildInteractView", () => {
  it("targets the board in front with the carrot on it as an item view", () => {
    const state = setup();
    const carrot = putOn(state, BOARD, ingredientInit("carrot"));
    placeChef(state, 0, 2.5, 3.5, 128);
    const view = buildInteractView(state, 0);
    expect(view.held).toBeNull();
    expect(view.target).toEqual({
      kind: "station",
      station: {
        id: BOARD,
        type: "board",
        onFire: false,
        item: {
          id: carrot.id,
          kind: "ingredient",
          def: "carrot",
          state: "raw",
          method: null,
          contents: [],
        },
        count: 0,
        crateIngredient: null,
      },
    });
    expect(view.menu).toBe(state.menu);
    expectSound(state);
  });

  it("counts the clean plates of a plate stack", () => {
    const state = setup();
    placeChef(state, 0, 7.5, 2.5, 192);
    const view = buildInteractView(state, 0);
    expect(view.target?.kind === "station" ? view.target.station : null).toMatchObject({
      id: PLATE_STACK,
      type: "plate-stack",
      count: 3,
      item: null,
    });
    expectSound(state);
  });

  it("counts dirtyPlates + dirtyBowls at the sink and the dirty return, and 0 elsewhere", () => {
    const state = setup();
    const plates = state.level.stations[PLATE_STACK - 1];
    const bowls = state.level.stations[8 - 1];
    const sink = state.level.stations[20 - 1];
    const ret = state.level.stations[21 - 1];
    if (!plates || !bowls || !sink || !ret) throw new Error("fixture stations missing");
    plates.clean = 0;
    bowls.clean = 0;
    sink.dirtyPlates = 2;
    sink.dirtyBowls = 1;
    ret.dirtyPlates = 1;
    ret.dirtyBowls = 1;
    placeChef(state, 0, 2.5, 6.5, 64);
    const atSink = buildInteractView(state, 0).target;
    expect(atSink?.kind === "station" ? atSink.station.count : null).toBe(3);
    placeChef(state, 0, 3.5, 6.5, 64);
    const atReturn = buildInteractView(state, 0).target;
    expect(atReturn?.kind === "station" ? atReturn.station.count : null).toBe(2);
    placeChef(state, 0, 1.5, 2.5, 192);
    const atCrate = buildInteractView(state, 0).target;
    expect(atCrate?.kind === "station" ? atCrate.station : null).toMatchObject({
      id: 1,
      type: "crate",
      count: 0,
      crateIngredient: "rice",
    });
    expectSound(state);
  });

  it("has no target and the tile in front as dropTile when facing open floor", () => {
    const state = setup();
    placeChef(state, 0, 2.5, 2.5, 64);
    const view = buildInteractView(state, 0);
    expect(view.target).toBeNull();
    expect(view.dropTile).toEqual({ x: 2, y: 3 });
    expectSound(state);
  });

  it("falls back to the chef's own tile, then null, when the tile in front is taken", () => {
    const state = setup();
    putOnFloor(state, 2, 3, ingredientInit("onion"));
    placeChef(state, 0, 2.5, 2.5, 64);
    // The onion is a floor item in front, so it is the target; dropTile is still computed.
    const view = buildInteractView(state, 0);
    expect(view.dropTile).toEqual({ x: 2, y: 2 });
    putOnFloor(state, 2, 2, ingredientInit("onion"));
    expect(buildInteractView(state, 0).dropTile).toBeNull();
    expectSound(state);
  });

  it("offers only onFloor items as floor candidates", () => {
    const state = setup();
    const onion = putOnFloor(state, 2, 3, ingredientInit("onion"));
    placeChef(state, 0, 2.5, 2.5, 64);
    expect(buildInteractView(state, 0).target).toEqual({
      kind: "floorItem",
      item: {
        id: onion.id,
        kind: "ingredient",
        def: "onion",
        state: "raw",
        method: null,
        contents: [],
      },
    });
    // Picked up by slot 1: no longer on the floor, so not a candidate.
    moveItem(state, onion.id, { kind: "held", slot: 1 });
    expect(buildInteractView(state, 0).target).toBeNull();
    expectSound(state);
  });

  it("gives the held item with its contents, recursively, and marks a burning station", () => {
    const state = setup();
    const plates = state.level.stations[PLATE_STACK - 1];
    if (!plates) throw new Error("fixture station missing");
    plates.clean -= 1;
    const plate = give(state, 0, { kind: "container", def: "plate", home: PLATE_STACK });
    const rice = putIn(state, plate.id, ingredientInit("rice", "cooked"), { method: "boil" });
    const board = state.level.stations[BOARD - 1];
    if (!board) throw new Error("fixture station missing");
    board.fire = { spreadTicks: 0, sprayTicks: 0 };
    placeChef(state, 0, 2.5, 3.5, 128);
    const view = buildInteractView(state, 0);
    expect(view.held).toEqual({
      id: plate.id,
      kind: "container",
      def: "plate",
      state: null,
      method: null,
      contents: [
        {
          id: rice.id,
          kind: "ingredient",
          def: "rice",
          state: "cooked",
          method: "boil",
          contents: [],
        },
      ],
    });
    expect(view.target?.kind === "station" ? view.target.station.onFire : null).toBe(true);
    expectSound(state);
  });

  it("shows cookware on a stove with its contents", () => {
    const state = setup();
    const rice = putIn(state, 1, ingredientInit("rice"));
    placeChef(state, 0, 7.5, 3.5, 0);
    const target = buildInteractView(state, 0).target;
    expect(target?.kind === "station" ? target.station.item : null).toEqual({
      id: 1,
      kind: "cookware",
      def: "pot",
      state: null,
      method: null,
      contents: [
        { id: rice.id, kind: "ingredient", def: "rice", state: "raw", method: null, contents: [] },
      ],
    });
    expectSound(state);
  });

  it("throws for a slot that is not in the match", () => {
    const state = setup();
    expect(() => buildInteractView(state, 3)).toThrow();
  });
});

describe("buildInteractView at a burning floor tile", () => {
  it("does not see the pot that lies there, nor the tile as a place to drop on", () => {
    const s = newMatch({ level: LEVEL_QUIET_VOLCANO });
    startPlaying(s);
    moveItem(s, 2, { kind: "onFloor", tx: 3, ty: 5 });
    placeChef(s, 0, 4.5, 5.5, 128);
    expect(buildInteractView(s, 0).target).toMatchObject({ kind: "floorItem", item: { id: 2 } });
    dropEmbers(s, [3, 5]);
    expect(buildInteractView(s, 0)).toMatchObject({ target: null, dropTile: { x: 4, y: 5 } });
    // An item beside the fire is still a target.
    const carrot = putOnFloor(s, 3, 4, ingredientInit("carrot"));
    placeChef(s, 0, 4.4, 4.9, 144);
    expect(buildInteractView(s, 0).target).toMatchObject({ item: { id: carrot.id } });
  });
});
