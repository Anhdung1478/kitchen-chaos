import { describe, expect, it } from "vitest";
import { makeItemSnap, makeStationSnap } from "../../game/testing/snapshots";
import { viewWith } from "../../game/view/testing";
import {
  floorRingsOf,
  heldRingsOf,
  presentSlots,
  ringsOf,
  sameFloorRingSet,
  sameHeldRingSet,
  sameRingSet,
  sameStacks,
  servingWindowNear,
  stacksOf,
  stationOfItem,
} from "./worldLabelFeed";

const on = (id: number) => ({ t: "station", id }) as const;

describe("worldLabelFeed", () => {
  it("rings a board chopping, a stove cooking, and a burning pan as burn then warning", () => {
    const view = viewWith(
      ["board", "stove", "stove", "stove", "counter"],
      [
        makeItemSnap(1, on(1), { def: "pork", progress: 40 }),
        makeItemSnap(2, on(2), { def: "pot" }),
        makeItemSnap(3, { t: "in", item: 2, index: 0 }, { def: "rice", progress: 20 }),
        makeItemSnap(4, on(3), { def: "pan", burn: 20 }),
        makeItemSnap(5, on(4), { def: "pan", burn: 80 }),
        makeItemSnap(6, on(5), { def: "pork" }),
      ],
    );
    expect(ringsOf(view)).toEqual([
      { stationId: 1, variant: "progress", progress: 0.4 },
      { stationId: 2, variant: "progress", progress: 0.2 },
      { stationId: 3, variant: "burn", progress: 0.2 },
      { stationId: 4, variant: "warning", progress: 0.8 },
    ]);
  });

  it("compares ring sets by station and variant, not progress", () => {
    const a = [{ stationId: 1, variant: "progress", progress: 0.1 }] as const;
    expect(sameRingSet(a, [{ stationId: 1, variant: "progress", progress: 0.9 }])).toBe(true);
    expect(sameRingSet(a, [{ stationId: 1, variant: "burn", progress: 0.1 }])).toBe(false);
    expect(sameRingSet(a, [])).toBe(false);
  });

  it("counts clean plates and bowls on their stacks, skipping empty stacks", () => {
    const view = viewWith(
      ["plate-stack", "bowl-stack", "sink", "plate-stack"],
      [],
      [
        makeStationSnap(1, { plates: 3 }),
        makeStationSnap(2, { bowls: 2 }),
        makeStationSnap(3, { plates: 4 }),
      ],
    );
    const stacks = stacksOf(view);
    expect(stacks).toEqual([
      { stationId: 1, count: 3 },
      { stationId: 2, count: 2 },
    ]);
    expect(
      sameStacks(stacks, [
        { stationId: 1, count: 3 },
        { stationId: 2, count: 2 },
      ]),
    ).toBe(true);
    expect(
      sameStacks(stacks, [
        { stationId: 1, count: 2 },
        { stationId: 2, count: 2 },
      ]),
    ).toBe(false);
  });

  it("finds the station under an item, through its container", () => {
    const view = viewWith(
      ["stove"],
      [
        makeItemSnap(1, on(1), { def: "pan" }),
        makeItemSnap(2, { t: "in", item: 1, index: 0 }, { def: "egg" }),
        makeItemSnap(3, { t: "held", slot: 0 }, { def: "egg" }),
      ],
    );
    expect(stationOfItem(view, 2)).toBe(1);
    expect(stationOfItem(view, 1)).toBe(1);
    expect(stationOfItem(view, 3)).toBeNull();
    expect(stationOfItem(view, 99)).toBeNull();
  });

  it("picks the serving window nearest the chef, and lists present chefs", () => {
    // viewWith puts station i at tile (i - 1, 1); chef 0 stands at (1.5, 2.5), chef 1 at (2.5, 2.5).
    const view = viewWith(["serving-window", "counter", "counter", "serving-window"], []);
    expect(servingWindowNear(view, 0)).toBe(1);
    expect(servingWindowNear(view, 1)).toBe(4);
    expect(presentSlots(view)).toEqual([0, 1]);
  });

  it("rings held cookware when contents have cooking progress or are cooked, skipping empty, raw and burnt", () => {
    const view = viewWith(
      ["counter"],
      [
        makeItemSnap(1, { t: "held", slot: 0 }, { def: "pan" }),
        makeItemSnap(2, { t: "in", item: 1, index: 0 }, { def: "egg", progress: 65 }),
        makeItemSnap(3, { t: "held", slot: 1 }, { def: "pot" }),
        makeItemSnap(4, { t: "in", item: 3, index: 0 }, { def: "rice", state: "cooked" }),
      ],
    );
    expect(heldRingsOf(view)).toEqual([
      { slot: 0, variant: "progress", progress: 0.65 },
      { slot: 1, variant: "progress", progress: 1 },
    ]);
    expect(
      sameHeldRingSet(
        [{ slot: 0, variant: "progress", progress: 0.2 }],
        [{ slot: 0, variant: "progress", progress: 0.9 }],
      ),
    ).toBe(true);

    const idle = viewWith(
      ["counter"],
      [
        makeItemSnap(1, { t: "held", slot: 0 }, { def: "pan" }),
        makeItemSnap(2, { t: "in", item: 1, index: 0 }, { def: "egg", state: "raw", progress: 0 }),
        makeItemSnap(3, { t: "held", slot: 1 }, { def: "pot" }),
        makeItemSnap(4, { t: "in", item: 3, index: 0 }, { def: "rice", state: "burnt" }),
      ],
    );
    expect(heldRingsOf(idle)).toEqual([]);
  });

  it("rings cookware on a counter or on the floor when partially cooked or cooked", () => {
    const view = viewWith(
      ["counter"],
      [
        makeItemSnap(1, on(1), { def: "pan" }),
        makeItemSnap(2, { t: "in", item: 1, index: 0 }, { def: "egg", progress: 45 }),
        makeItemSnap(3, { t: "floor", x: 2.5, y: 2.5 }, { def: "pot" }),
        makeItemSnap(4, { t: "in", item: 3, index: 0 }, { def: "rice", state: "cooked" }),
      ],
    );
    expect(ringsOf(view)).toEqual([{ stationId: 1, variant: "progress", progress: 0.45 }]);
    expect(floorRingsOf(view)).toEqual([{ itemId: 3, variant: "progress", progress: 1 }]);
    expect(
      sameFloorRingSet(
        [{ itemId: 3, variant: "progress", progress: 0.2 }],
        [{ itemId: 3, variant: "progress", progress: 0.8 }],
      ),
    ).toBe(true);
  });
});
