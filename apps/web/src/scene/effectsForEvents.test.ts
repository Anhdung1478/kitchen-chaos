import { fxColorFor } from "@kc/game-renderer";
import { describe, expect, it } from "vitest";
import { makeItemSnap, makePlayerSnap, makeKeyframe } from "../game/testing/snapshots";
import { EntityView } from "../game/entityView";
import { effectsForEvents } from "./effectsForEvents";

/** Station i (1-based) of `types` sits at tile (i, 1); its anchor is (id * 10, 1, 0). */
function viewOf(types: string[], items: Parameters<typeof makeItemSnap>[] = []): EntityView {
  const view = new EntityView(types.map((type, i) => ({ id: i + 1, type, x: i + 1, y: 1 })));
  view.apply(
    makeKeyframe(1, {
      players: [makePlayerSnap(0, { x: 150, y: 250 }), makePlayerSnap(1, { x: 750, y: 250 })],
      items: items.map((a) => makeItemSnap(...a)),
    }),
  );
  return view;
}
const anchor = (id: number) => ({ x: id * 10, y: 1, z: 0 });

describe("effectsForEvents", () => {
  it("throws chop flecks in the ingredient's colour at the board that holds the chopped item", () => {
    const types = ["counter", "counter", "counter", "counter", "counter", "counter", "board"];
    const view = viewOf(types, [[4, { t: "station", id: 7 }, { def: "pork", state: "chopped" }]]);
    expect(effectsForEvents([{ e: "chopDone", itemId: 4 }], view, anchor)).toEqual([
      { burst: "chopFlecks", at: { x: 70, y: 1, z: 0 }, color: fxColorFor("pork") },
    ]);
  });

  it("celebrates a served order at the serving window nearest the serving chef", () => {
    const view = viewOf([
      "serving-window",
      "counter",
      "counter",
      "counter",
      "counter",
      "serving-window",
    ]);
    // Chef 1 stands at x 7.5: window 6 (x 6.5) is nearer than window 1 (x 1.5).
    const served = {
      e: "orderServed",
      id: 1,
      slot: 1,
      base: 20,
      tip: 0,
      combo: 1,
      total: 20,
    } as const;
    expect(effectsForEvents([served], view, anchor)).toEqual([
      { burst: "confetti", at: { x: 60, y: 1, z: 0 } },
      { burst: "sparkle", at: { x: 60, y: 1, z: 0 } },
    ]);
  });

  it("puffs an extinguish burst where a fire went out, and nothing for other events", () => {
    const view = viewOf(["counter", "stove"]);
    expect(
      effectsForEvents(
        [
          { e: "fireOut", stationId: 2 },
          { e: "orderNew", id: 1, recipeId: "banh-mi" },
          { e: "pickup", slot: 0, itemId: 1 },
        ],
        view,
        anchor,
      ),
    ).toEqual([{ burst: "extinguish", at: { x: 20, y: 1, z: 0 } }]);
  });

  it("skips a chop whose item is not on a station, and an order served with no window or chef", () => {
    const view = viewOf(["counter"], [[4, { t: "held", slot: 0 }, { def: "pork" }]]);
    const served = {
      e: "orderServed",
      id: 1,
      slot: 3,
      base: 20,
      tip: 0,
      combo: 1,
      total: 20,
    } as const;
    expect(
      effectsForEvents(
        [{ e: "chopDone", itemId: 4 }, { e: "chopDone", itemId: 99 }, served],
        view,
        anchor,
      ),
    ).toEqual([]);
  });
});
