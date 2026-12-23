import {
  CHEFS,
  getLevel,
  ingredientModelKeys,
  listIngredients,
  listLevels,
  listRecipes,
  requiredModelKeys,
} from "@kc/game-content";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DISH_COMPONENTS, DISH_FAMILIES, DISH_TABLE, dishComponents } from "../dishes/table";
import { layoutFromAscii } from "../environments/ascii-layout";
import { LEVEL_FIXTURES } from "../environments/fixtures";
import {
  ALL_MODEL_KEYS,
  CHEF_IDS,
  COOK_METHODS,
  INGREDIENT_IDS,
  INGREDIENT_LOOKS,
  LEVEL_THEMES,
  RECIPE_IDS,
  parseModelKey,
  type CookMethod,
  type IngredientId,
  type ModelKey,
} from "../keys";
import { createRendererKit, type RendererKit } from "../kit";
import { captureConsole } from "../testing/model-assertions";
import { fixtureLayout } from "./helpers";

const console_ = captureConsole();
let kit: RendererKit;
beforeAll(() => {
  kit = createRendererKit();
});
afterAll(() => {
  kit.dispose();
  console_.restore();
});

const sorted = (values: readonly string[]): string[] => [...values].sort();
const ingredients = listIngredients();

describe("content consistency: chefs and ingredients", () => {
  it("has the content chef ids and no others", () => {
    expect(sorted(CHEFS.map((c) => c.id))).toEqual(sorted(CHEF_IDS));
  });

  it("has the content ingredient ids and no others", () => {
    expect(sorted(ingredients.map((i) => i.id))).toEqual(sorted(INGREDIENT_IDS));
  });

  it.each(ingredients.map((i) => [i.id, i] as const))(
    "%s has the looks its transitions reach",
    (id, def) => {
      const looks = INGREDIENT_LOOKS[id as IngredientId];
      const chops = def.transitions.some((t) => t.via === "chop");
      const cooks = def.transitions.filter((t) => t.via !== "chop");
      expect(looks.includes("raw")).toBe(true);
      expect(looks.includes("burnt")).toBe(true);
      expect(looks.includes("chopped")).toBe(chops);
      expect(looks.includes("cooked")).toBe(cooks.length > 0);
      const methods = new Set(cooks.map((t) => t.via));
      for (const method of COOK_METHODS) {
        if (looks.includes(`cooked:${method}`)) {
          expect(
            methods.has(method),
            `${id} has a cooked:${method} look but no ${method} transition`,
          ).toBe(true);
        }
      }
    },
  );
});

/** The themes of the chapters that are not open yet: no level of the content has them. */
const UPCOMING: readonly string[] = ["busy-street", "sky-balloons", "volcano-rim"];

describe("content consistency: model keys against content", () => {
  const required = requiredModelKeys();

  it("requires 131 keys, every one of them a renderer key", () => {
    expect(required).toHaveLength(131);
    expect(required.filter((k) => !ALL_MODEL_KEYS.includes(k))).toEqual([]);
  });

  it("resolves every required key to a real model in a fresh kit", () => {
    const missing = required.filter((k) => kit.registry.resolve(k) === null);
    expect(missing).toEqual([]);
    // Every required key, the three level environments included, is a real model.
    expect(required.filter((k) => kit.registry.isBlockout(k))).toEqual([]);
  });

  it("has no renderer key the content does not require, except the method looks of the egg and filled bread", () => {
    // What moves in a level is not in the content's list of keys: a mechanic has no model key of its own.
    const moving = /^(walker|vehicle|hazard|prop):/;
    const upcoming = UPCOMING.map((theme) => `env:${theme}`);
    const extra = ALL_MODEL_KEYS.filter(
      (k) =>
        !required.includes(k) &&
        !upcoming.includes(k) &&
        !moving.test(k) &&
        !/^(filled|plated)-bread:/.test(k),
    );
    expect(extra.sort()).toEqual(["ingredient:egg:cooked:boil", "ingredient:egg:cooked:fry"]);
    for (const key of extra) {
      const parsed = parseModelKey(key);
      if (parsed?.family !== "ingredient" || parsed.method === null) throw new Error(key);
      const def = ingredients.find((i) => i.id === parsed.ingredient);
      expect(def?.transitions.some((t) => t.via === parsed.method)).toBe(true);
    }
  });

  it("finds a look for every state, method and ingredient the content can reach", () => {
    const unresolved: string[] = [];
    for (const def of ingredients) {
      const methods = new Set<CookMethod>();
      for (const t of def.transitions) if (t.via !== "chop") methods.add(t.via);
      const asks: ["raw" | "chopped" | "cooked" | "burnt", CookMethod | null][] = [["raw", null]];
      if (def.transitions.some((t) => t.via === "chop")) asks.push(["chopped", null]);
      for (const method of methods) asks.push(["cooked", method]);
      if (methods.size > 0) asks.push(["cooked", null]);
      asks.push(["burnt", null]);
      for (const method of methods) asks.push(["burnt", method]);
      for (const [state, method] of asks) {
        const keys: ModelKey[] = ingredientModelKeys(def.id, state, method);
        if (!keys.some((k) => kit.registry.resolve(k) !== null)) {
          unresolved.push(`${def.id} ${state} ${method ?? ""}`);
        }
      }
    }
    expect(unresolved).toEqual([]);
  });

  it("never registers a method-specific burnt key (the second key, ingredient:<id>:burnt, resolves)", () => {
    expect(ALL_MODEL_KEYS.filter((k) => /^ingredient:[^:]+:burnt:/.test(k))).toEqual([]);
    expect(kit.registry.resolve("ingredient:egg:burnt")).toBe("ingredient:egg:burnt");
  });
});

describe("content consistency: dishes", () => {
  const recipes = listRecipes();
  const contents = (parts: readonly { ingredient: string; state: string; method?: string }[]) =>
    parts.map((p) => `${p.ingredient} ${p.state} ${p.method ?? "-"}`).sort();

  it("has the content recipe ids and no others", () => {
    expect(sorted(recipes.map((r) => r.id))).toEqual(sorted(RECIPE_IDS));
  });

  it.each(RECIPE_IDS)("%s has the family, container and components of its recipe", (id) => {
    const recipe = recipes.find((r) => r.id === id);
    if (recipe === undefined) throw new Error(`no recipe ${id}`);
    const { family } = DISH_TABLE[id];
    expect(recipe.family).toBe(family);
    expect(recipe.container).toBe(DISH_FAMILIES[family].container);
    expect(contents(dishComponents(id).map((name) => DISH_COMPONENTS[name]))).toEqual(
      contents(recipe.components),
    );
  });
});

describe("content consistency: bread with fillings", () => {
  // What a player can put into bread: any part of what a banh mi has besides its bread (contracts §5.4, row 10).
  const reachable = new Set<string>();
  for (const recipe of listRecipes()) {
    const ids = recipe.components.map((c) => c.ingredient);
    if (!ids.includes("bread")) continue;
    const fillings = ids.filter((id) => id !== "bread");
    for (let mask = 1; mask < 1 << fillings.length; mask += 1) {
      const set = fillings.filter((_, i) => (mask & (1 << i)) !== 0).sort();
      reachable.add(set.join("+"));
    }
  }

  it("has a model for every set the recipes reach, grilled and burnt, alone and on a plate, and no others", () => {
    const keys = [...reachable].flatMap((set) => [
      `filled-bread:cooked:${set}`,
      `filled-bread:burnt:${set}`,
      `plated-bread:cooked:${set}`,
      `plated-bread:burnt:${set}`,
    ]);
    expect(sorted(keys)).toEqual(
      sorted(ALL_MODEL_KEYS.filter((k) => /^(filled|plated)-bread:/.test(k))),
    );
    expect(keys.filter((k) => kit.registry.isBlockout(k))).toEqual([]);
  });
});

describe("content consistency: level fixtures", () => {
  const themes = listLevels({ includeTest: true }).map((l) => l.theme);

  it("has a fixture for every content theme and no others, but for the upcoming chapters", () => {
    expect(sorted([...new Set(themes), ...UPCOMING])).toEqual(sorted(LEVEL_THEMES));
  });

  // A theme's fixture is the kitchen that carries the theme's name: its chapter's last stage.
  it.each(LEVEL_THEMES.filter((t) => !UPCOMING.includes(t)))(
    "%s: fixture rows and crate legend equal the content grid",
    (theme) => {
      const level = getLevel(theme);
      const fixture = LEVEL_FIXTURES[theme];
      expect(level.theme).toBe(theme);
      expect([...fixture.rows]).toEqual([...level.grid]);
      expect({ ...fixture.crates }).toEqual({ ...level.crates });
      expect(() => fixtureLayout(theme)).not.toThrow();
      expect(layoutFromAscii(theme, level.grid, fixture.crates).stations.length).toBeGreaterThan(0);
    },
  );

  it("is silent", () => {
    expect(console_.warnings).toEqual([]);
  });
});
