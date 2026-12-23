import { describe, expect, it } from "vitest";
import type { ItemLoc } from "../../net/protocol";
import {
  makeDelta,
  makeItemSnap,
  makePlayerSnap,
  makeStationSnap,
} from "../../game/testing/snapshots";
import { PLAYER_FLAG } from "../../net/protocol";
import { viewWith } from "../../game/view/testing";
import {
  burnWarningActive,
  fireRingsOf,
  fieldSlots,
  floorRingsOf,
  heldRingsOf,
  ringsOf,
  sameFireRingSet,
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

  it("rings a burning station that is being put out in the same green, not the pan burning on it", () => {
    const burning = (progress: number) =>
      viewWith(
        ["stove"],
        [makeItemSnap(1, on(1), { def: "pan", burn: 100 })],
        [makeStationSnap(1, { onFire: true, progress })],
      );
    expect(ringsOf(burning(0))).toEqual([]);
    expect(ringsOf(burning(35))).toEqual([{ stationId: 1, variant: "progress", progress: 0.35 }]);
    expect(burnWarningActive(burning(35))).toBe(false);
  });

  it("rings the burning floor tiles that are being put out, by their tile", () => {
    const view = viewWith(["counter"], []);
    expect(fireRingsOf(view)).toEqual([]);
    const fires: [number, number, number][] = [
      [3, 2, 0],
      [4, 2, 35],
      [5, 2, 100],
    ];
    view.apply(makeDelta(4, { env: [{ id: "eruption", phase: 0, since: 1, fires }] }));
    const rings = fireRingsOf(view);
    expect(rings).toEqual([
      { key: "4,2", x: 4, y: 2, progress: 0.35 },
      { key: "5,2", x: 5, y: 2, progress: 1 },
    ]);
    expect(sameFireRingSet(rings, [{ ...rings[0]!, progress: 0.9 }, rings[1]!])).toBe(true);
    expect(sameFireRingSet(rings, [rings[1]!, rings[0]!])).toBe(false);
    expect(sameFireRingSet(rings, [rings[0]!])).toBe(false);
  });

  it("leaves a knocked-out chef out of those on the field", () => {
    const view = viewWith(["counter"], []);
    const flags = PLAYER_FLAG.connected | PLAYER_FLAG.out;
    view.apply(makeDelta(4, { players: [makePlayerSnap(0, { flags }), makePlayerSnap(1)] }));
    expect(fieldSlots(view)).toEqual([1]);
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
    expect(fieldSlots(view)).toEqual([0, 1]);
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

  it("shows the burn of a vessel taken off the heat: held, on a counter and on the floor", () => {
    const vessel = (id: number, loc: ItemLoc, burn: number) => [
      makeItemSnap(id, loc, { def: "pot", burn }),
      makeItemSnap(id + 1, { t: "in", item: id, index: 0 }, { def: "rice", state: "cooked" }),
    ];
    const view = viewWith(
      ["counter"],
      [
        ...vessel(1, on(1), 20),
        ...vessel(3, { t: "held", slot: 0 }, 60),
        ...vessel(5, { t: "floor", x: 2.5, y: 2.5 }, 49),
      ],
    );
    expect(ringsOf(view)).toEqual([{ stationId: 1, variant: "burn", progress: 0.2 }]);
    expect(heldRingsOf(view)).toEqual([{ slot: 0, variant: "warning", progress: 0.6 }]);
    expect(floorRingsOf(view)).toEqual([{ itemId: 5, variant: "burn", progress: 0.49 }]);
  });

  it("counts as an active burn warning only a vessel still on the heat", () => {
    const at = (type: string) =>
      viewWith([type], [makeItemSnap(1, on(1), { def: "pot", burn: 80 })]);
    expect(burnWarningActive(at("stove"))).toBe(true);
    expect(burnWarningActive(at("counter"))).toBe(false);
  });

  it("never runs backwards when a second item starts, and reads the same on and off the heat", () => {
    const pot = (type: string, second: Parameters<typeof makeItemSnap>[2]) =>
      ringsOf(
        viewWith(
          [type],
          [
            makeItemSnap(1, on(1), { def: "pot" }),
            makeItemSnap(2, { t: "in", item: 1, index: 0 }, { def: "rice", progress: 60 }),
            makeItemSnap(3, { t: "in", item: 1, index: 1 }, { def: "carrot", ...second }),
          ],
        ),
      )[0]?.progress;
    for (const type of ["stove", "counter"]) {
      expect(pot(type, {}), type).toBeCloseTo(0.3, 9);
      expect(pot(type, { progress: 2 }), type).toBeCloseTo(0.31, 9);
      expect(pot(type, { state: "cooked" }), type).toBeCloseTo(0.8, 9);
    }
  });
});
