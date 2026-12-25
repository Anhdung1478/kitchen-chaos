import { describe, expect, it } from "vitest";
import { INGREDIENTS } from "./ingredients";
import { RECIPES } from "./recipes";
import type {
  ContainerKind,
  CookMethod,
  CookwareId,
  RecipeDef,
  RecipeFamily,
  StationType,
} from "./schema";

/** The fixed component shorthand of the Milestone 10 table. */
const PART = {
  bread: ["bread", "cooked", "grill"],
  pork: ["pork", "cooked", "grill"],
  eggF: ["egg", "cooked", "fry"],
  eggB: ["egg", "cooked", "boil"],
  rice: ["rice", "cooked", "boil"],
  broth: ["soup-bones", "cooked", "boil"],
  rn: ["rice-noodles", "cooked", "boil"],
  wn: ["wheat-noodles", "cooked", "boil"],
  chickenB: ["chicken", "cooked", "boil"],
  potatoB: ["potato", "cooked", "boil"],
  carrotB: ["carrot", "cooked", "boil"],
  curry: ["curry-block", "cooked", "boil"],
  shrimp: ["shrimp", "cooked", "steam"],
  paper: ["rice-paper", "raw", undefined],
  beef: ["beef", "chopped", undefined],
  herbs: ["herbs", "chopped", undefined],
  lettuce: ["lettuce", "chopped", undefined],
  cucumber: ["cucumber", "chopped", undefined],
  carrot: ["carrot", "chopped", undefined],
  onion: ["onion", "chopped", undefined],
} as const satisfies Record<string, readonly [string, string, CookMethod | undefined]>;

/** id, components, base score, deadline (s), difficulty. */
type Row = [string, string, number, number, number];

const FAMILIES: Record<RecipeFamily, { container: ContainerKind; rows: Row[] }> = {
  "banh-mi": {
    container: "plate",
    rows: [
      ["banh-mi-pork", "bread pork", 12, 32.5, 1],
      ["banh-mi-egg", "bread eggF", 10, 25, 1],
      ["banh-mi-pork-lettuce", "bread pork lettuce", 20, 40, 2],
      ["banh-mi-pork-cucumber", "bread pork cucumber", 20, 40, 2],
      ["banh-mi-egg-cucumber", "bread eggF cucumber", 15, 35, 2],
      ["banh-mi-veggie", "bread cucumber lettuce", 17, 35, 2],
      ["banh-mi", "bread pork cucumber carrot", 28, 50, 3],
      ["banh-mi-pork-egg", "bread pork eggF lettuce", 28, 47.5, 3],
    ],
  },
  rice: {
    container: "plate",
    rows: [
      ["rice-egg", "rice eggF", 10, 27.5, 1],
      ["rice-pork", "rice pork", 12, 32.5, 1],
      ["fried-rice-carrot", "rice eggF carrot", 17, 37.5, 2],
      ["fried-rice-onion", "rice eggF onion", 17, 37.5, 2],
      ["rice-pork-cucumber", "rice pork cucumber", 20, 42.5, 2],
      ["fried-rice", "rice eggF carrot onion", 25, 45, 3],
      ["rice-pork-egg", "rice pork eggF cucumber", 28, 47.5, 3],
    ],
  },
  pho: {
    container: "bowl",
    rows: [
      ["pho-plain", "broth rn", 10, 25, 1],
      ["pho-beef", "broth rn beef", 17, 35, 2],
      ["pho-chicken", "broth rn chickenB", 17, 35, 2],
      ["pho-bo", "broth rn beef herbs", 28, 47.5, 3],
      ["pho-chicken-herbs", "broth rn chickenB herbs", 25, 45, 3],
    ],
  },
  rolls: {
    container: "plate",
    rows: [
      ["rolls-shrimp", "paper shrimp", 10, 25, 1],
      ["rolls-shrimp-lettuce", "paper shrimp lettuce", 15, 35, 2],
      ["rolls-veggie", "paper lettuce cucumber", 15, 30, 1],
      ["rolls-pork", "paper pork lettuce", 17, 35, 2],
      ["spring-rolls", "paper shrimp lettuce rn", 22, 40, 2],
      ["rolls-pork-noodles", "paper pork lettuce rn", 25, 42.5, 3],
    ],
  },
  ramen: {
    container: "bowl",
    rows: [
      ["ramen-plain", "broth wn", 10, 27.5, 1],
      ["ramen-egg", "broth wn eggB", 15, 30, 1],
      ["ramen-chicken", "broth wn chickenB", 17, 37.5, 2],
      ["ramen-shrimp", "broth wn shrimp", 17, 37.5, 2],
      ["ramen", "broth wn eggB chickenB", 22, 42.5, 2],
      ["ramen-shrimp-egg", "broth wn shrimp eggB", 22, 40, 2],
    ],
  },
  curry: {
    container: "plate",
    rows: [
      ["curry-plain", "rice curry", 10, 27.5, 1],
      ["curry-chicken", "rice curry chickenB", 17, 37.5, 2],
      ["curry-potato", "rice curry potatoB", 17, 37.5, 2],
      ["curry-rice", "rice curry chickenB potatoB", 28, 47.5, 3],
      ["curry-veggie", "rice curry potatoB carrotB", 28, 47.5, 3],
    ],
  },
};

const TABLE = Object.entries(FAMILIES).flatMap(([family, { container, rows }]) =>
  rows.map(([id, parts, baseScore, deadlineSeconds, difficulty]) => ({
    id,
    family,
    container,
    components: parts.split(" ").map((p) => PART[p as keyof typeof PART]),
    baseScore,
    deadlineSeconds,
    difficulty,
  })),
);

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
  it("lists the 37 ids, family by family", () => {
    expect(RECIPES.map((r) => r.id)).toEqual(TABLE.map((r) => r.id));
    expect(RECIPES).toHaveLength(37);
  });

  it.each(TABLE.map((row) => [row.id, row] as const))("%s matches the table", (id, row) => {
    const r = RECIPES.find((x) => x.id === id);
    expect(r).toBeDefined();
    if (!r) return;
    expect(r.family).toBe(row.family);
    expect(r.nameKey).toBe(`recipe.${id}`);
    expect(r.icon).toBe(`dish:${id}`);
    expect(r.container).toBe(row.container);
    expect(r.baseScore).toBe(row.baseScore);
    expect(r.deadlineSeconds).toBe(row.deadlineSeconds);
    expect(r.difficulty).toBe(row.difficulty);
    const expected = row.components
      .map(([ingredient, state, method]) => ({
        ingredient,
        state,
        ...(method ? { method } : {}),
      }))
      .sort(byIngredient);
    expect([...r.components].sort(byIngredient)).toEqual(expected);
  });

  it("has 8 dishes of two ingredients, 17 of three and 12 of four", () => {
    const count = (n: number): number => RECIPES.filter((r) => r.components.length === n).length;
    expect([count(2), count(3), count(4)]).toEqual([8, 17, 12]);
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
