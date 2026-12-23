import { describe, expect, it } from "vitest";
import {
  ALL_MODEL_KEYS,
  INGREDIENT_IDS,
  INGREDIENT_LOOKS,
  fallbackKeys,
  filledBreadKey,
  platedBreadKey,
  formatModelKey,
  modelKeyForItem,
  parseModelKey,
} from "./keys.js";

describe("model keys", () => {
  it("knows the keys of the walkers, vehicles, hazards and props", () => {
    const moving = ["walker", "vehicle", "hazard", "prop"];
    expect(ALL_MODEL_KEYS.filter((k) => moving.includes(k.split(":")[0] ?? ""))).toEqual([
      "walker:shopper",
      "walker:porter",
      "walker:tourist",
      "vehicle:van",
      "vehicle:scooter",
      "hazard:ember",
      "hazard:shadow",
      "hazard:floor-fire",
      "prop:car-sign",
      "prop:turning-plank",
    ]);
    expect(parseModelKey("walker:postman")).toBeNull();
    expect(parseModelKey("prop:car-sign:left")).toBeNull();
  });

  it("lists 206 unique keys that round-trip", () => {
    expect(ALL_MODEL_KEYS).toHaveLength(206);
    expect(new Set(ALL_MODEL_KEYS).size).toBe(206);
    for (const key of ALL_MODEL_KEYS) {
      const parsed = parseModelKey(key);
      expect(parsed, key).not.toBeNull();
      if (parsed) expect(formatModelKey(parsed)).toBe(key);
    }
  });

  it("parses a method-specific cooked key", () => {
    expect(parseModelKey("ingredient:egg:cooked:fry")).toEqual({
      family: "ingredient",
      ingredient: "egg",
      state: "cooked",
      method: "fry",
    });
  });

  it.each([
    "ingredient:egg:raw:fry",
    "ingredient:tofu:raw",
    "station:oven",
    "chef:",
    "container:plate:clean",
    "filled-bread:cooked",
    "filled-bread:raw:pork",
    "filled-bread:cooked:pork+cucumber",
    "filled-bread:cooked:shrimp",
    "plated-bread:raw:pork",
    "plated-bread:cooked:carrot+egg",
  ])("rejects %s", (key) => {
    expect(parseModelKey(key)).toBeNull();
  });

  it("rejects extra segments and unknown families", () => {
    expect(parseModelKey("station:sink:extra")).toBeNull();
    expect(parseModelKey("")).toBeNull();
    expect(parseModelKey("widget:x")).toBeNull();
  });

  it("parses a method on a burnt look, as id-registry.md allows", () => {
    expect(parseModelKey("ingredient:pork:burnt:grill")).toEqual({
      family: "ingredient",
      ingredient: "pork",
      state: "burnt",
      method: "grill",
    });
    expect(parseModelKey("ingredient:pork:raw:grill")).toBeNull();
    expect(fallbackKeys("ingredient:pork:burnt:grill")).toEqual([
      "ingredient:pork:burnt:grill",
      "ingredient:pork:burnt",
    ]);
  });

  it("builds fallback chains", () => {
    expect(fallbackKeys("ingredient:pork:cooked:grill")).toEqual([
      "ingredient:pork:cooked:grill",
      "ingredient:pork:cooked",
    ]);
    expect(fallbackKeys("station:sink")).toEqual(["station:sink"]);
  });

  it("maps items to keys", () => {
    expect(modelKeyForItem({ def: "egg", state: "cooked", method: "fry" })).toBe(
      "ingredient:egg:cooked:fry",
    );
    expect(modelKeyForItem({ def: "pork", state: "cooked", method: "grill" })).toBe(
      "ingredient:pork:cooked",
    );
    expect(modelKeyForItem({ def: "carrot" })).toBe("ingredient:carrot:raw");
    expect(modelKeyForItem({ def: "plate", dirty: true })).toBe("container:plate:dirty");
    expect(modelKeyForItem({ def: "bowl" })).toBe("container:bowl");
    expect(modelKeyForItem({ def: "pot" })).toBe("cookware:pot");
    expect(modelKeyForItem({ def: "extinguisher" })).toBe("item:extinguisher");
    expect(modelKeyForItem({ def: "spoon" })).toBeNull();
  });

  it("names bread by its fillings in any order, and has no name for a set that is no part of a dish", () => {
    expect(filledBreadKey("cooked", ["pork"])).toBe("filled-bread:cooked:pork");
    expect(filledBreadKey("burnt", ["pork", "carrot", "cucumber"])).toBe(
      "filled-bread:burnt:carrot+cucumber+pork",
    );
    expect(filledBreadKey("cooked", ["egg", "carrot"])).toBeNull();
    expect(filledBreadKey("cooked", [])).toBeNull();
    expect(ALL_MODEL_KEYS.filter((k) => k.startsWith("filled-bread:cooked:"))).toHaveLength(15);
    expect(platedBreadKey("cooked", ["pork", "cucumber"])).toBe(
      "plated-bread:cooked:cucumber+pork",
    );
    expect(platedBreadKey("burnt", ["egg", "carrot"])).toBeNull();
    expect(ALL_MODEL_KEYS.filter((k) => k.startsWith("plated-bread:"))).toHaveLength(30);
  });

  it("has raw and burnt looks for all 18 ingredients", () => {
    expect(Object.keys(INGREDIENT_LOOKS)).toHaveLength(18);
    for (const id of INGREDIENT_IDS) {
      expect(INGREDIENT_LOOKS[id]).toContain("raw");
      expect(INGREDIENT_LOOKS[id]).toContain("burnt");
    }
  });
});
