import { listIngredients, listRecipes, requiredModelKeys, getCookware } from "@kc/game-content";
import type { CookMethod, ItemState } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import type { ItemView } from "../../game/entityView";
import { makeItemSnap } from "../../game/testing/snapshots";
import { modelKeyForItem } from "./modelKeys";
import { viewWith } from "./testing";

const menu = listRecipes();
const COUNTER = ["counter"];
const at = { t: "station", id: 1 } as const;

function key(def: string, state?: ItemState, method?: CookMethod): string {
  const view = viewWith(COUNTER, [makeItemSnap(1, at, { def, state, method })]);
  const item = view.items.get(1);
  if (item === undefined) throw new Error("missing");
  return modelKeyForItem(item, view, menu);
}

describe("modelKeyForItem", () => {
  it("uses the specific ingredient key", () => {
    expect(key("pork", "chopped")).toBe("ingredient:pork:chopped");
    expect(key("egg", "cooked", "fry")).toBe("ingredient:egg:cooked:fry");
  });
  it("gives equipment keys", () => {
    expect(key("dirty-stack")).toBe("item:dirty-stack");
    expect(key("extinguisher")).toBe("item:extinguisher");
  });
  it("shows an unknown def as item:unknown", () => {
    expect(key("nonsense")).toBe("item:unknown");
  });
  it("shows a plate with all four fried-rice components as the dish", () => {
    const parts = [
      makeItemSnap(
        2,
        { t: "in", item: 1, index: 0 },
        { def: "rice", state: "cooked", method: "boil" },
      ),
      makeItemSnap(
        3,
        { t: "in", item: 1, index: 1 },
        { def: "egg", state: "cooked", method: "fry" },
      ),
      makeItemSnap(4, { t: "in", item: 1, index: 2 }, { def: "carrot", state: "chopped" }),
      makeItemSnap(5, { t: "in", item: 1, index: 3 }, { def: "onion", state: "chopped" }),
    ];
    const view = viewWith(COUNTER, [makeItemSnap(1, at, { def: "plate" }), ...parts]);
    const plate = view.items.get(1) as ItemView;
    expect(modelKeyForItem(plate, view, menu)).toBe("dish:fried-rice");
    const two = viewWith(COUNTER, [makeItemSnap(1, at, { def: "plate" }), ...parts.slice(0, 2)]);
    expect(modelKeyForItem(two.items.get(1) as ItemView, two, menu)).toBe("container:plate");
  });
  it("has a registered key for every ingredient state and every cookware, container and dish", () => {
    const required = new Set(requiredModelKeys());
    for (const ing of listIngredients()) {
      for (const state of ["raw", "chopped", "cooked", "burnt"] as const) {
        const methods = ing.transitions.filter((t) => t.via !== "chop").map((t) => t.via);
        const k = key(ing.id, state);
        if (state === "chopped" && !ing.transitions.some((t) => t.via === "chop")) continue;
        if (state === "cooked" && methods.length === 0) continue;
        expect(required.has(k), k).toBe(true);
        for (const m of methods as CookMethod[]) {
          if (state === "cooked" || state === "burnt") {
            expect(key(ing.id, state, m)).toBe(`ingredient:${ing.id}:${state}:${m}`);
          }
        }
      }
    }
    for (const id of ["pot", "pan", "steamer"] as const) {
      expect(key(getCookware(id).id)).toBe(`cookware:${id}`);
      expect(required.has(`cookware:${id}`)).toBe(true);
    }
    for (const id of ["plate", "bowl"]) {
      expect(required.has(key(id))).toBe(true);
    }
    for (const r of menu) expect(required.has(`dish:${r.id}`)).toBe(true);
  });
});
