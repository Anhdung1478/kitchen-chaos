import { requiredModelKeys } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { makeItemSnap, makeStationSnap } from "../testing/snapshots";
import type { ItemSnap } from "../../net/protocol";
import { activeLoops, diffLoops } from "./ambientLoops";
import { viewWith } from "./testing";

const onS1 = { t: "station", id: 1 } as const;
// The burn timer is on the vessel, as the server sends it.
const panWith = (over: Partial<ItemSnap>, burn?: number): ItemSnap[] => [
  makeItemSnap(1, onS1, { def: "pan", burn }),
  makeItemSnap(2, { t: "in", item: 1, index: 0 }, { def: "egg", ...over }),
];

describe("activeLoops and diffLoops", () => {
  it("follows a pan from frying to done to burning", () => {
    const idle = activeLoops(viewWith(["stove"], panWith({ state: "raw" })));
    expect(idle.size).toBe(0);
    const frying = activeLoops(viewWith(["stove"], panWith({ state: "raw", progress: 30 })));
    expect(frying.get("cook:1")).toEqual({
      id: "cook:1",
      sound: "fry",
      fx: "frySpatter",
      stationId: 1,
    });
    expect(diffLoops(idle, frying).start.map((l) => l.id)).toEqual(["cook:1"]);
    // The burn timer still reads 0 for the first snapshots after the food is done: nothing stops there.
    const done = activeLoops(viewWith(["stove"], panWith({ state: "cooked", method: "fry" })));
    expect(diffLoops(frying, done)).toEqual({ start: [], stop: [] });
    const burning = activeLoops(
      viewWith(["stove"], panWith({ state: "cooked", method: "fry" }, 20)),
    );
    expect(diffLoops(done, burning)).toEqual({ start: [], stop: [] });
    const empty = activeLoops(viewWith(["stove"], [makeItemSnap(1, onS1, { def: "pan" })]));
    expect(diffLoops(burning, empty)).toEqual({ start: [], stop: [frying.get("cook:1")] });
  });
  it("gives each cookware its sound and effect", () => {
    for (const [def, sound, effects] of [
      ["pot", "boil", { "steam:1": "steam" }],
      ["pan", "fry", { "cook:1": "frySpatter" }],
      ["steamer", "steam", { "steam:1": "steam" }],
    ] as const) {
      const v = viewWith(
        ["stove"],
        [
          makeItemSnap(1, onS1, { def }),
          makeItemSnap(2, { t: "in", item: 1, index: 0 }, { def: "rice", progress: 10 }),
        ],
      );
      const loops = [...activeLoops(v).values()];
      expect(loops.filter((l) => l.sound !== null)).toMatchObject([{ id: "cook:1", sound }]);
      const shown = loops.filter((l) => l.fx !== null).map((l) => [l.id, l.fx]);
      expect(Object.fromEntries(shown)).toEqual(effects);
    }
  });
  it("keeps the sound and the steam of a pot and the sound of a grill when their food is done", () => {
    const pot = (over: Partial<ItemSnap>, burn?: number) =>
      activeLoops(
        viewWith(
          ["stove"],
          [
            makeItemSnap(1, onS1, { def: "pot", burn }),
            makeItemSnap(2, { t: "in", item: 1, index: 0 }, { def: "rice", ...over }),
          ],
        ),
      );
    const grill = (over: Partial<ItemSnap>) =>
      activeLoops(viewWith(["grill"], [makeItemSnap(1, onS1, { def: "pork", ...over })]));
    for (const [cooking, done, burning] of [
      [pot({ progress: 99 }), pot({ state: "cooked" }), pot({ state: "cooked" }, 1)],
      [grill({ progress: 99 }), grill({ state: "cooked" }), grill({ state: "cooked", burn: 1 })],
    ] as const) {
      expect(cooking.size).toBeGreaterThan(0);
      expect(diffLoops(cooking, done)).toEqual({ start: [], stop: [] });
      expect(diffLoops(done, burning)).toEqual({ start: [], stop: [] });
    }
  });
  it("starts a grill loop for an item cooking on a grill", () => {
    const v = viewWith(["grill"], [makeItemSnap(1, onS1, { def: "pork", progress: 20 })]);
    expect(activeLoops(v).get("cook:1")).toMatchObject({ sound: "grill", fx: "grillSteam" });
  });
  it("adds a silent smoke loop for burnt food on a heat station", () => {
    const g = viewWith(["grill"], [makeItemSnap(1, onS1, { def: "pork", state: "burnt" })]);
    expect(activeLoops(g).get("smoke:1")).toEqual({
      id: "smoke:1",
      sound: null,
      fx: "smoke",
      stationId: 1,
    });
    const s = viewWith(["stove"], panWith({ state: "burnt" }));
    expect(activeLoops(s).get("smoke:1")?.fx).toBe("smoke");
  });
  it("smokes from the moment the ring warns, on a grill and on a stove, not before", () => {
    const grilled = (burn: number) =>
      activeLoops(
        viewWith(["grill"], [makeItemSnap(1, onS1, { def: "pork", state: "cooked", burn })]),
      );
    const fried = (burn: number) =>
      activeLoops(viewWith(["stove"], panWith({ state: "cooked", method: "fry" }, burn)));
    for (const loops of [grilled, fried]) {
      expect(loops(0).has("smoke:1")).toBe(false);
      expect(loops(49).has("smoke:1")).toBe(false);
      expect(loops(50).get("smoke:1")).toMatchObject({ sound: null, fx: "smoke" });
      expect(loops(50).has("cook:1")).toBe(true);
    }
  });
  it("ends the white steam where the smoke begins, and lets the sound run on", () => {
    const potAt = (burn: number) =>
      activeLoops(
        viewWith(
          ["stove"],
          [
            makeItemSnap(1, onS1, { def: "pot", burn }),
            makeItemSnap(2, { t: "in", item: 1, index: 0 }, { def: "rice", state: "cooked" }),
          ],
        ),
      );
    expect([...potAt(49).keys()]).toEqual(["cook:1", "steam:1"]);
    expect([...potAt(50).keys()]).toEqual(["cook:1", "smoke:1"]);
    const d = diffLoops(potAt(49), potAt(50));
    expect(d.stop.map((l) => l.id)).toEqual(["steam:1"]);
    expect(d.start.map((l) => l.id)).toEqual(["smoke:1"]);
  });
  it("has a fire loop for a station on fire", () => {
    const v = viewWith(["counter"], [], [makeStationSnap(1, { onFire: true })]);
    expect(activeLoops(v).get("fire:1")).toEqual({
      id: "fire:1",
      sound: "fire",
      fx: "flames",
      stationId: 1,
    });
  });
  it("restarts a loop whose sound changed under the same id", () => {
    const a = new Map([
      ["cook:1", { id: "cook:1", sound: "fry", fx: "frySpatter", stationId: 1 } as const],
    ]);
    const b = new Map([
      ["cook:1", { id: "cook:1", sound: "boil", fx: "steam", stationId: 1 } as const],
    ]);
    const d = diffLoops(a, b);
    expect(d.stop).toHaveLength(1);
    expect(d.start).toHaveLength(1);
  });
  it("restarts a loop whose effect alone changed", () => {
    const a = new Map([
      ["cook:1", { id: "cook:1", sound: "steam", fx: "steam", stationId: 1 } as const],
    ]);
    const b = new Map([
      ["cook:1", { id: "cook:1", sound: "steam", fx: "smoke", stationId: 1 } as const],
    ]);
    const d = diffLoops(a, b);
    expect(d.stop).toHaveLength(1);
    expect(d.start).toHaveLength(1);
  });
  it("does nothing when the same loop only progresses", () => {
    const at30 = activeLoops(viewWith(["stove"], panWith({ state: "raw", progress: 30 })));
    const at60 = activeLoops(viewWith(["stove"], panWith({ state: "raw", progress: 60 })));
    expect(diffLoops(at30, at60)).toEqual({ start: [], stop: [] });
  });
  it("gives every cookware in the content a cooking loop", () => {
    const ids = requiredModelKeys()
      .filter((k) => k.startsWith("cookware:"))
      .map((k) => k.slice("cookware:".length));
    expect(ids.length).toBeGreaterThan(0);
    for (const def of ids) {
      const v = viewWith(
        ["stove"],
        [
          makeItemSnap(1, onS1, { def }),
          makeItemSnap(2, { t: "in", item: 1, index: 0 }, { def: "rice", progress: 10 }),
        ],
      );
      expect(activeLoops(v).get("cook:1")?.sound, def).not.toBeNull();
    }
  });
});
