import { listIngredients, listRecipes, requiredModelKeys } from "@kc/game-content";
import type { CookMethod, ItemState } from "@kc/game-content";
import { ALL_MODEL_KEYS } from "@kc/game-renderer";
import { describe, expect, it } from "vitest";
import type { ItemView } from "../entityView";
import { makeItemSnap } from "../testing/snapshots";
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
    const two = viewWith(COUNTER, [makeItemSnap(1, at, { def: "plate" }), ...parts.slice(2)]);
    expect(modelKeyForItem(two.items.get(1) as ItemView, two, menu)).toBe("container:plate");
  });
  it("shows bread by its fillings, whatever their order, on a real model for every part of a banh mi", () => {
    const filled = (state: ItemState, fillings: readonly { ingredient: string }[]): string => {
      const view = viewWith(COUNTER, [
        makeItemSnap(1, at, { def: "bread", state, method: "grill" }),
        ...fillings.map(({ ingredient }, index) =>
          makeItemSnap(index + 2, { t: "in", item: 1, index }, { def: ingredient, state }),
        ),
      ]);
      return modelKeyForItem(view.items.get(1) as ItemView, view, menu);
    };
    expect(filled("cooked", [{ ingredient: "pork" }, { ingredient: "carrot" }])).toBe(
      "filled-bread:cooked:carrot+pork",
    );
    expect(filled("burnt", [{ ingredient: "egg" }])).toBe("filled-bread:burnt:egg");
    expect(filled("cooked", [])).toBe("ingredient:bread:cooked:grill");
    for (const recipe of menu) {
      const fillings = recipe.components.filter((c) => c.ingredient !== "bread");
      if (fillings.length === recipe.components.length) continue;
      for (let n = 1; n <= fillings.length; n++) {
        for (const state of ["cooked", "burnt"] as const) {
          expect(ALL_MODEL_KEYS).toContain(filled(state, fillings.slice(0, n)));
          expect(ALL_MODEL_KEYS).toContain(filled(state, fillings.slice(-n)));
        }
      }
    }
  });
  it("keeps bread and fillings on a plate a sandwich until they are a dish of this menu, and burnt", () => {
    type Food = { def: string; state: ItemState; method?: "grill" | "fry" };
    const bread: Food = { def: "bread", state: "cooked", method: "grill" };
    const pork: Food = { def: "pork", state: "cooked", method: "grill" };
    const cucumber: Food = { def: "cucumber", state: "chopped" };
    const carrot: Food = { def: "carrot", state: "chopped" };
    const plated = (foods: readonly Food[], on = menu): string => {
      const view = viewWith(COUNTER, [
        makeItemSnap(1, at, { def: "plate" }),
        ...foods.map((food, index) => makeItemSnap(index + 2, { t: "in", item: 1, index }, food)),
      ]);
      return modelKeyForItem(view.items.get(1) as ItemView, view, on);
    };
    const only = (id: string) => menu.filter((r) => r.id === id);
    // Part of a dish, whatever went onto the plate first.
    expect(plated([cucumber, bread, carrot])).toBe("plated-bread:cooked:carrot+cucumber");
    expect(plated([bread, pork], only("banh-mi"))).toBe("plated-bread:cooked:pork");
    // All of a dish: the dish on its own menu, the sandwich in another kitchen.
    expect(plated([pork, cucumber, bread], only("banh-mi-pork-cucumber"))).toBe(
      "dish:banh-mi-pork-cucumber",
    );
    expect(plated([pork, cucumber, bread], only("banh-mi"))).toBe(
      "plated-bread:cooked:cucumber+pork",
    );
    // Burnt together, a finished dish as well.
    const burnt = [pork, cucumber, bread].map((food) => ({ ...food, state: "burnt" as const }));
    expect(plated(burnt)).toBe("plated-bread:burnt:cucumber+pork");
    // No sandwich: the plate with its things on it.
    for (const foods of [[], [bread], [pork], [pork, cucumber]]) {
      expect(plated(foods, only("banh-mi"))).toBe("container:plate");
    }
  });
  it("gives every ingredient state and method the content can produce a registered key", () => {
    const required = new Set(requiredModelKeys());
    for (const ing of listIngredients()) {
      const chops = ing.transitions.some((t) => t.via === "chop");
      const methods = ing.transitions
        .map((t) => t.via)
        .filter((v): v is CookMethod => v !== "chop");
      const states: ItemState[] = ["raw", "burnt"];
      if (chops) states.push("chopped");
      if (methods.length > 0) states.push("cooked");
      for (const state of states) {
        const k = key(ing.id, state);
        expect(k).toBe(`ingredient:${ing.id}:${state}`);
        expect(required.has(k), k).toBe(true);
        if (state === "cooked" || state === "burnt") {
          for (const m of methods) {
            const mk = key(ing.id, state, m);
            expect(mk).toBe(`ingredient:${ing.id}:${state}:${m}`);
            expect(required.has(k), mk).toBe(true);
          }
        }
      }
    }
  });
  it("gives every cookware, container, equipment item and dish a required key", () => {
    const required = requiredModelKeys();
    const prefixed = (p: string) =>
      required.filter((k) => k.startsWith(p) && k.split(":").length === 2);
    const cookware = prefixed("cookware:");
    expect(cookware.length).toBeGreaterThan(0);
    for (const k of cookware) expect(key(k.slice("cookware:".length)), k).toBe(k);
    const containers = prefixed("container:");
    expect(containers.length).toBeGreaterThan(0);
    for (const k of containers) expect(key(k.slice("container:".length)), k).toBe(k);
    const equipment = prefixed("item:");
    expect(equipment.sort()).toEqual(["item:dirty-stack", "item:extinguisher"]);
    for (const k of equipment) expect(key(k.slice("item:".length)), k).toBe(k);
    for (const r of menu) expect(required).toContain(`dish:${r.id}`);
  });
  it("only returns keys the renderer registers, directly or through its fallback", () => {
    const registered = new Set<string>(ALL_MODEL_KEYS);
    const keys: string[] = [];
    for (const ing of listIngredients()) {
      const cooks = ing.transitions.filter((t) => t.via !== "chop");
      const states: ItemState[] = ["raw", "burnt"];
      if (ing.transitions.some((t) => t.via === "chop")) states.push("chopped");
      if (cooks.length > 0) states.push("cooked");
      for (const state of states) {
        keys.push(key(ing.id, state));
        for (const t of cooks) if (t.via !== "chop") keys.push(key(ing.id, state, t.via));
      }
    }
    for (const k of requiredModelKeys()) {
      if (/^(cookware|container|item):/.test(k) && k.split(":").length === 2) {
        keys.push(key(k.slice(k.indexOf(":") + 1)));
      }
    }
    for (const k of keys) {
      const fallback = k.split(":").slice(0, 3).join(":");
      expect(registered.has(k) || registered.has(fallback), k).toBe(true);
    }
  });
});
