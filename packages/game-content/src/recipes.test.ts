import { describe, expect, it } from "vitest";
import { INGREDIENTS } from "./ingredients";
import { RECIPES } from "./recipes";
import type { CookMethod, CookwareId, RecipeDef, StationType } from "./schema";

type Comp = [string, string, CookMethod | undefined];
interface Row {
  id: string;
  container: string;
  components: Comp[];
  baseScore: number;
  deadlineSeconds: number;
  difficulty: number;
  stations: StationType[];
  cookware: CookwareId[];
}

const std = (stack: StationType, heat: StationType): StationType[] => [
  "crate",
  "board",
  heat,
  stack,
  "serving-window",
];

const TABLE: Row[] = [
  {
    id: "banh-mi",
    container: "plate",
    components: [
      ["bread", "cooked", "grill"],
      ["pork", "cooked", "grill"],
      ["cucumber", "chopped", undefined],
      ["carrot", "chopped", undefined],
    ],
    baseScore: 20,
    deadlineSeconds: 75,
    difficulty: 1,
    stations: std("plate-stack", "grill"),
    cookware: [],
  },
  {
    id: "fried-rice",
    container: "plate",
    components: [
      ["rice", "cooked", "boil"],
      ["egg", "cooked", "fry"],
      ["carrot", "chopped", undefined],
      ["onion", "chopped", undefined],
    ],
    baseScore: 20,
    deadlineSeconds: 80,
    difficulty: 1,
    stations: std("plate-stack", "stove"),
    cookware: ["pot", "pan"],
  },
  {
    id: "pho-bo",
    container: "bowl",
    components: [
      ["soup-bones", "cooked", "boil"],
      ["rice-noodles", "cooked", "boil"],
      ["beef", "chopped", undefined],
      ["herbs", "chopped", undefined],
    ],
    baseScore: 25,
    deadlineSeconds: 90,
    difficulty: 2,
    stations: std("bowl-stack", "stove"),
    cookware: ["pot"],
  },
  {
    id: "spring-rolls",
    container: "plate",
    components: [
      ["rice-paper", "raw", undefined],
      ["shrimp", "cooked", "steam"],
      ["lettuce", "chopped", undefined],
      ["rice-noodles", "cooked", "boil"],
    ],
    baseScore: 25,
    deadlineSeconds: 90,
    difficulty: 2,
    stations: std("plate-stack", "stove"),
    cookware: ["pot", "steamer"],
  },
  {
    id: "ramen",
    container: "bowl",
    components: [
      ["soup-bones", "cooked", "boil"],
      ["wheat-noodles", "cooked", "boil"],
      ["egg", "cooked", "boil"],
      ["chicken", "cooked", "boil"],
    ],
    baseScore: 30,
    deadlineSeconds: 100,
    difficulty: 3,
    stations: std("bowl-stack", "stove"),
    cookware: ["pot"],
  },
  {
    id: "curry-rice",
    container: "plate",
    components: [
      ["rice", "cooked", "boil"],
      ["chicken", "cooked", "boil"],
      ["potato", "cooked", "boil"],
      ["carrot", "cooked", "boil"],
      ["curry-block", "cooked", "boil"],
    ],
    baseScore: 35,
    deadlineSeconds: 110,
    difficulty: 3,
    stations: std("plate-stack", "stove"),
    cookware: ["pot"],
  },
];

const METHOD_COOKWARE: Record<CookMethod, CookwareId | undefined> = {
  boil: "pot",
  fry: "pan",
  steam: "steamer",
  grill: undefined,
};

/** Rule from "Assumptions" item 4, recomputed from the components. */
function derive(recipe: RecipeDef): { stations: StationType[]; cookware: CookwareId[] } {
  const needsBoard = recipe.components.some((c) => {
    if (c.state === "chopped") return true;
    if (c.state !== "cooked") return false;
    const def = INGREDIENTS.find((i) => i.id === c.ingredient);
    const cookStep = def?.transitions.find((t) => t.via === c.method);
    return cookStep?.from === "chopped";
  });
  const methods = recipe.components.flatMap((c) => (c.method ? [c.method] : []));
  const stations: StationType[] = ["crate"];
  if (needsBoard) stations.push("board");
  if (methods.some((m) => m !== "grill")) stations.push("stove");
  if (methods.includes("grill")) stations.push("grill");
  stations.push(recipe.container === "plate" ? "plate-stack" : "bowl-stack", "serving-window");
  const cookware: CookwareId[] = [];
  for (const m of methods) {
    const id = METHOD_COOKWARE[m];
    if (id !== undefined && !cookware.includes(id)) cookware.push(id);
  }
  return { stations, cookware };
}

const byIngredient = (a: { ingredient: string }, b: { ingredient: string }): number =>
  a.ingredient.localeCompare(b.ingredient);
const sortedSet = (xs: readonly string[]): string[] => [...xs].sort();

describe("RECIPES", () => {
  it("lists the 6 ids in registry order", () => {
    expect(RECIPES.map((r) => r.id)).toEqual([
      "banh-mi",
      "fried-rice",
      "pho-bo",
      "spring-rolls",
      "ramen",
      "curry-rice",
    ]);
  });

  it.each(TABLE.map((row) => [row.id, row] as const))("%s matches the table", (id, row) => {
    const r = RECIPES.find((x) => x.id === id);
    expect(r).toBeDefined();
    if (!r) return;
    expect(r.nameKey).toBe(`recipe.${id}`);
    expect(r.icon).toBe(`dish:${id}`);
    expect(r.container).toBe(row.container);
    expect(r.baseScore).toBe(row.baseScore);
    expect(r.deadlineSeconds).toBe(row.deadlineSeconds);
    expect(r.difficulty).toBe(row.difficulty);
    expect(r.stations).toEqual(row.stations);
    expect(r.cookware).toEqual(row.cookware);
    const expected = row.components
      .map(([ingredient, state, method]) => ({
        ingredient,
        state,
        ...(method ? { method } : {}),
      }))
      .sort(byIngredient);
    expect([...r.components].sort(byIngredient)).toEqual(expected);
  });

  it("has 4, 4, 4, 4, 4, 5 components", () => {
    expect(RECIPES.map((r) => r.components.length)).toEqual([4, 4, 4, 4, 4, 5]);
  });

  it("gives a method to exactly the cooked components", () => {
    for (const r of RECIPES)
      for (const c of r.components) expect(c.method !== undefined).toBe(c.state === "cooked");
  });

  it.each(RECIPES.map((r) => [r.id, r] as const))("%s stations and cookware derive", (_id, r) => {
    const d = derive(r);
    expect(sortedSet(r.stations)).toEqual(sortedSet(d.stations));
    expect(sortedSet(r.cookware)).toEqual(sortedSet(d.cookware));
  });

  it("is frozen", () => {
    expect(Object.isFrozen(RECIPES)).toBe(true);
    expect(Object.isFrozen(RECIPES[0])).toBe(true);
    expect(Object.isFrozen(RECIPES[0]?.components)).toBe(true);
  });
});
