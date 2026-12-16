import { describe, expect, it } from "vitest";
import type { ItemView } from "../../game/entityView";
import { makeItemSnap } from "../../game/testing/snapshots";
import { placeItem } from "./itemPlacement";
import { viewWith } from "./testing";

function place(loc: Parameters<typeof makeItemSnap>[1], hidden: number[] = []) {
  const items = [makeItemSnap(1, { t: "station", id: 2 }, { def: "plate" }), makeItemSnap(2, loc)];
  const view = viewWith(["counter", "counter", "counter"], loc.t === "station" ? [] : items);
  const item = view.items.get(2) as ItemView;
  return placeItem(item, view, new Set(hidden));
}

describe("placeItem", () => {
  it("attaches a held item to the chef's slot", () => {
    expect(place({ t: "held", slot: 1 })).toEqual({ parent: "chef", slot: 1 });
  });
  it("puts a station item on its station", () => {
    const view = viewWith(
      ["counter", "counter", "counter", "counter", "counter", "counter", "counter"],
      [makeItemSnap(1, { t: "station", id: 7 })],
    );
    expect(placeItem(view.items.get(1) as ItemView, view, new Set())).toEqual({
      parent: "station",
      stationId: 7,
    });
  });
  it("arranges contents in their container and hides them under a dish", () => {
    expect(place({ t: "in", item: 1, index: 2 })).toEqual({
      parent: "item",
      containerId: 1,
      index: 2,
      hidden: false,
    });
    expect(place({ t: "in", item: 1, index: 2 }, [1])).toMatchObject({ hidden: true });
  });
  it("puts a floor item at the tile position at floor height", () => {
    expect(place({ t: "floor", x: 350, y: 450 })).toEqual({
      parent: "world",
      x: 3.5,
      y: 0.05,
      z: 4.5,
    });
  });
  it("puts a flying item at flying height", () => {
    expect(place({ t: "fly", x: 350, y: 450, dx: 100, dy: 0 })).toEqual({
      parent: "world",
      x: 3.5,
      y: 0.9,
      z: 4.5,
    });
  });
});
