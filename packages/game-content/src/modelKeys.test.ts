import { describe, expect, it } from "vitest";
import {
  chefModelKey,
  containerModelKey,
  cookwareModelKey,
  dishModelKey,
  envModelKey,
  equipmentModelKey,
  ingredientModelKeys,
  requiredModelKeys,
  stationModelKey,
  tileModelKey,
} from "./modelKeys";

const PATTERN =
  /^(chef:[a-z-]+|ingredient:[a-z-]+:(raw|chopped|cooked|burnt)(:(boil|fry|grill|steam))?|cookware:[a-z-]+|container:[a-z-]+(:dirty)?|item:[a-z-]+|dish:[a-z-]+|station:[a-z-]+|tile:[a-z-]+|env:[a-z-]+)$/;

function ids(prefix: string): string[] {
  return requiredModelKeys()
    .filter((k) => k.startsWith(prefix))
    .map((k) => k.slice(prefix.length));
}

describe("single-key helpers", () => {
  it("format keys", () => {
    expect(chefModelKey("tomato")).toBe("chef:tomato");
    expect(cookwareModelKey("pot")).toBe("cookware:pot");
    expect(containerModelKey("plate", false)).toBe("container:plate");
    expect(containerModelKey("plate", true)).toBe("container:plate:dirty");
    expect(equipmentModelKey("extinguisher")).toBe("item:extinguisher");
    expect(equipmentModelKey("dirty-stack")).toBe("item:dirty-stack");
    expect(dishModelKey("banh-mi")).toBe("dish:banh-mi");
    expect(stationModelKey("stove")).toBe("station:stove");
    expect(tileModelKey("water")).toBe("tile:water");
    expect(envModelKey("night-market")).toBe("env:night-market");
  });
});

describe("ingredientModelKeys", () => {
  it("lists the method key first for cooked and burnt with a method", () => {
    expect(ingredientModelKeys("egg", "cooked", "fry")).toEqual([
      "ingredient:egg:cooked:fry",
      "ingredient:egg:cooked",
    ]);
    expect(ingredientModelKeys("egg", "burnt", "boil")).toEqual([
      "ingredient:egg:burnt:boil",
      "ingredient:egg:burnt",
    ]);
  });
  it("returns a single key otherwise", () => {
    expect(ingredientModelKeys("egg", "cooked", null)).toEqual(["ingredient:egg:cooked"]);
    expect(ingredientModelKeys("egg", "raw", "fry")).toEqual(["ingredient:egg:raw"]);
    expect(ingredientModelKeys("rice", "chopped", null)).toEqual(["ingredient:rice:chopped"]);
  });
});

describe("requiredModelKeys", () => {
  const keys = requiredModelKeys();
  it("has 135 unique keys, first and last as specified", () => {
    expect(keys).toHaveLength(135);
    expect(new Set(keys).size).toBe(135);
    expect(keys[0]).toBe("chef:tomato");
    expect(keys[keys.length - 1]).toBe("env:test-kitchen");
  });
  it("derives ingredient states from transitions", () => {
    expect(keys).toContain("ingredient:rice-paper:raw");
    expect(keys).toContain("ingredient:rice-paper:burnt");
    expect(keys).not.toContain("ingredient:rice-paper:chopped");
    expect(keys).not.toContain("ingredient:rice-paper:cooked");
    expect(keys).toContain("ingredient:pork:chopped");
    expect(keys).toContain("ingredient:pork:cooked");
    expect(keys).toContain("ingredient:cucumber:chopped");
    expect(keys).not.toContain("ingredient:cucumber:cooked");
    expect(keys.filter((k) => k.startsWith("ingredient:"))).toHaveLength(57);
  });
  it("covers every family exactly", () => {
    expect(ids("dish:")).toEqual([
      "banh-mi-pork",
      "banh-mi-egg",
      "banh-mi-pork-lettuce",
      "banh-mi-pork-cucumber",
      "banh-mi-egg-cucumber",
      "banh-mi-veggie",
      "banh-mi",
      "banh-mi-pork-egg",
      "rice-egg",
      "rice-pork",
      "fried-rice-carrot",
      "fried-rice-onion",
      "rice-pork-cucumber",
      "fried-rice",
      "rice-pork-egg",
      "pho-plain",
      "pho-beef",
      "pho-chicken",
      "pho-bo",
      "pho-chicken-herbs",
      "rolls-shrimp",
      "rolls-shrimp-lettuce",
      "rolls-veggie",
      "rolls-pork",
      "spring-rolls",
      "rolls-pork-noodles",
      "ramen-plain",
      "ramen-egg",
      "ramen-chicken",
      "ramen-shrimp",
      "ramen",
      "ramen-shrimp-egg",
      "curry-plain",
      "curry-chicken",
      "curry-potato",
      "curry-rice",
      "curry-veggie",
    ]);
    expect(ids("env:")).toEqual([
      "starter-kitchen",
      "night-market",
      "floating-restaurant",
      "busy-street",
      "sky-balloons",
      "volcano-rim",
      "test-kitchen",
    ]);
    expect(ids("station:")).toEqual([
      "counter",
      "crate",
      "board",
      "stove",
      "grill",
      "sink",
      "dish-rack",
      "plate-stack",
      "bowl-stack",
      "dirty-return",
      "serving-window",
      "trash",
    ]);
    expect(ids("tile:")).toEqual(["floor", "wall", "water", "gangplank", "road", "gate", "plank"]);
    expect(ids("chef:")).toHaveLength(6);
    expect(ids("cookware:")).toEqual(["pot", "pan", "steamer"]);
    expect(ids("container:")).toEqual(["plate", "plate:dirty", "bowl", "bowl:dirty"]);
    expect(ids("item:")).toEqual(["extinguisher", "dirty-stack"]);
  });
  it("has no method-specific keys and matches the registry patterns", () => {
    for (const k of keys) expect(k).toMatch(PATTERN);
    expect(keys.filter((k) => /^ingredient:[^:]+:[^:]+:/.test(k))).toEqual([]);
  });
  it("returns a fresh array each call", () => {
    const a = requiredModelKeys();
    const b = requiredModelKeys();
    expect(a).not.toBe(b);
    expect(a).toEqual(b);
  });
});
