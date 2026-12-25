import { describe, expect, it } from "vitest";
import { INGREDIENTS } from "./ingredients";
import { IngredientDefSchema, parseList } from "./schema";

type Row = [string, string, string, string, number];
const TRANSITIONS: Row[] = [
  ["bread", "grill", "raw", "cooked", 7],
  ["pork", "chop", "raw", "chopped", 2],
  ["pork", "grill", "chopped", "cooked", 10],
  ["cucumber", "chop", "raw", "chopped", 1.5],
  ["carrot", "chop", "raw", "chopped", 1.5],
  ["carrot", "boil", "chopped", "cooked", 8],
  ["onion", "chop", "raw", "chopped", 1.5],
  ["rice", "boil", "raw", "cooked", 12],
  ["egg", "fry", "raw", "cooked", 8],
  ["egg", "boil", "raw", "cooked", 9],
  ["soup-bones", "boil", "raw", "cooked", 14],
  ["rice-noodles", "boil", "raw", "cooked", 8],
  ["beef", "chop", "raw", "chopped", 2.5],
  ["herbs", "chop", "raw", "chopped", 1],
  ["shrimp", "steam", "raw", "cooked", 10],
  ["lettuce", "chop", "raw", "chopped", 1.5],
  ["wheat-noodles", "boil", "raw", "cooked", 10],
  ["chicken", "chop", "raw", "chopped", 2.5],
  ["chicken", "boil", "chopped", "cooked", 11],
  ["potato", "chop", "raw", "chopped", 2],
  ["potato", "boil", "chopped", "cooked", 11],
  ["curry-block", "boil", "raw", "cooked", 8],
];

describe("INGREDIENTS", () => {
  it("lists the 18 ids in registry order", () => {
    expect(INGREDIENTS.map((i) => i.id)).toEqual([
      "bread",
      "pork",
      "cucumber",
      "carrot",
      "onion",
      "rice",
      "egg",
      "soup-bones",
      "rice-noodles",
      "beef",
      "herbs",
      "rice-paper",
      "shrimp",
      "lettuce",
      "wheat-noodles",
      "chicken",
      "potato",
      "curry-block",
    ]);
  });

  it("has 22 transitions in total", () => {
    expect(TRANSITIONS).toHaveLength(22);
    expect(INGREDIENTS.flatMap((i) => i.transitions)).toHaveLength(22);
  });

  it.each(INGREDIENTS.map((i) => [i.id] as const))("%s has exactly the table transitions", (id) => {
    const def = INGREDIENTS.find((i) => i.id === id);
    const expected = TRANSITIONS.filter((r) => r[0] === id).map(([, via, from, to, seconds]) => ({
      via,
      from,
      to,
      seconds,
    }));
    expect(def?.transitions).toEqual(expected);
    expect(def?.nameKey).toBe(`ingredient.${id}`);
  });

  it("gives cookedNameKey only to soup-bones and curry-block", () => {
    const withKey = INGREDIENTS.filter((i) => i.cookedNameKey !== undefined);
    expect(withKey.map((i) => [i.id, i.cookedNameKey])).toEqual([
      ["soup-bones", "ingredient.soup-bones.cooked"],
      ["curry-block", "ingredient.curry-block.cooked"],
    ]);
  });

  it("leaves rice-paper without transitions", () => {
    expect(INGREDIENTS.find((i) => i.id === "rice-paper")?.transitions).toEqual([]);
  });

  it("lets egg be fried or boiled from raw", () => {
    const egg = INGREDIENTS.find((i) => i.id === "egg");
    const vias = egg?.transitions.filter((t) => t.from === "raw").map((t) => t.via);
    expect(vias).toEqual(["fry", "boil"]);
  });

  it("is frozen", () => {
    expect(Object.isFrozen(INGREDIENTS)).toBe(true);
    expect(Object.isFrozen(INGREDIENTS[0])).toBe(true);
    expect(Object.isFrozen(INGREDIENTS[1]?.transitions)).toBe(true);
  });

  it("rejects a typo with the entry name in the message", () => {
    expect(() =>
      parseList(
        IngredientDefSchema,
        [{ id: "pork", nameKey: "ingredient.porc", transitions: [] }],
        "ingredient",
      ),
    ).toThrow('ingredient "pork"');
  });
});
