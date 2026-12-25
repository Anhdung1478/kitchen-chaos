import { describe, expect, it } from "vitest";
import {
  findTransition,
  getChef,
  getContainer,
  getCookware,
  getIngredient,
  getLevel,
  getRecipe,
  hasLevel,
  isChefId,
  itemKindOf,
  listIngredients,
  listLevels,
  listRecipes,
} from "./accessors";

describe("levels", () => {
  const real = [
    "first-grill",
    "frying-corner",
    "starter-kitchen",
    "pho-stall",
    "steam-corner",
    "narrow-alley",
    "busy-stalls",
    "night-market",
    "twin-decks",
    "moving-plank",
    "boiling-deck",
    "slow-simmer",
    "wide-water",
    "dinner-rush",
    "floating-restaurant",
    "street-corner",
    "crowded-pavement",
    "zebra-crossing",
    "two-way-street",
    "rush-hour",
    "first-flight",
    "two-planks",
    "three-baskets",
    "paper-windmill",
    "above-the-clouds",
    "warm-ground",
    "ash-rain",
    "hot-stones",
    "lava-river",
    "crater-kitchen",
  ];
  it("lists the real levels by default and with includeTest false", () => {
    expect(listLevels().map((l) => l.id)).toEqual(real);
    expect(listLevels({ includeTest: false }).map((l) => l.id)).toEqual(real);
  });
  it("appends test-kitchen with includeTest", () => {
    const ids = listLevels({ includeTest: true }).map((l) => l.id);
    expect(ids).toEqual([...real, "test-kitchen"]);
  });
  it("sees test-kitchen through getLevel/hasLevel; only it is testOnly", () => {
    expect(hasLevel("test-kitchen")).toBe(true);
    expect(getLevel("test-kitchen").testOnly).toBe(true);
    expect(listLevels().some((l) => l.testOnly)).toBe(false);
  });
  it("returns a fresh array each call", () => {
    const a = listLevels();
    expect(listLevels()).not.toBe(a);
    a.push(getLevel("test-kitchen"));
    expect(listLevels()).toHaveLength(real.length);
  });
  it("throws on unknown ids, including prototype keys", () => {
    expect(() => getLevel("nope")).toThrow("unknown level: nope");
    expect(() => getLevel("__proto__")).toThrow("unknown level: __proto__");
    expect(hasLevel("constructor")).toBe(false);
  });
});

describe("recipes, ingredients, equipment, chefs", () => {
  it("lists in registry order", () => {
    const ids = listRecipes().map((r) => r.id);
    expect(ids).toHaveLength(37);
    expect([ids[0], ids.at(-1)]).toEqual(["banh-mi-pork", "curry-veggie"]);
    expect(listIngredients()).toHaveLength(18);
    expect(listRecipes()).not.toBe(listRecipes());
  });
  it("throws with exact messages", () => {
    expect(() => getRecipe("nope")).toThrow("unknown recipe: nope");
    expect(() => getRecipe("constructor")).toThrow("unknown recipe: constructor");
    expect(() => getRecipe("toString")).toThrow("unknown recipe: toString");
    expect(() => getIngredient("nope")).toThrow("unknown ingredient: nope");
    expect(() => getChef("nope")).toThrow("unknown chef: nope");
    expect(() => getCookware("nope" as never)).toThrow("unknown cookware: nope");
    expect(() => getContainer("nope" as never)).toThrow("unknown container: nope");
  });
  it("looks up cookware, containers and chefs", () => {
    expect(getCookware("pot").capacity).toBe(4);
    expect(getContainer("bowl").stack).toBe("bowl-stack");
    expect(isChefId("mango")).toBe(true);
    expect(isChefId("x")).toBe(false);
    expect(getChef("taro").hat).toBe("tall-leaf");
  });
});

describe("itemKindOf", () => {
  it("classifies defs", () => {
    expect(itemKindOf("pork")).toBe("ingredient");
    expect(itemKindOf("pot")).toBe("cookware");
    expect(itemKindOf("steamer")).toBe("cookware");
    expect(itemKindOf("plate")).toBe("container");
    expect(itemKindOf("extinguisher")).toBe("extinguisher");
    expect(itemKindOf("dirty-stack")).toBe("dirty-stack");
    expect(() => itemKindOf("spoon")).toThrow("unknown item def: spoon");
  });
  it("resolves all 25 defs", () => {
    const defs = [
      ...listIngredients().map((i) => i.id),
      "pot",
      "pan",
      "steamer",
      "plate",
      "bowl",
      "extinguisher",
      "dirty-stack",
    ];
    expect(defs).toHaveLength(25);
    for (const d of defs) expect(() => itemKindOf(d)).not.toThrow();
  });
});

describe("findTransition", () => {
  it("finds by from and via", () => {
    expect(findTransition(getIngredient("egg"), "raw", "fry")?.seconds).toBe(8);
    expect(findTransition(getIngredient("egg"), "raw", "boil")?.seconds).toBe(9);
    expect(findTransition(getIngredient("pork"), "raw", "grill")).toBeUndefined();
    expect(findTransition(getIngredient("pork"), "chopped", "grill")?.seconds).toBe(10);
    expect(findTransition(getIngredient("rice-paper"), "raw", "chop")).toBeUndefined();
    expect(findTransition(getIngredient("rice"), "cooked", "boil")).toBeUndefined();
    expect(findTransition(getIngredient("rice"), "burnt", "boil")).toBeUndefined();
  });
});
