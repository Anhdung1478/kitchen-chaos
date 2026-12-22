import { CHEFS, listRecipes } from "@kc/game-content";

/** One sheet: square cells of `cell` pixels, filled row by row in the order of `keys` (model keys). */
export interface SheetPlan {
  readonly name: "food" | "chefs";
  /** Twice the largest size the UI shows its pictures at, for dense screens. */
  readonly cell: number;
  readonly columns: number;
  readonly keys: readonly string[];
}

/** Every dish, then every ingredient in each state a recipe asks for (raw, chopped, cooked and how). */
function foodKeys(): string[] {
  const recipes = listRecipes();
  const ingredients = recipes.flatMap((r) =>
    r.components.map(
      (c) => `ingredient:${c.ingredient}:${c.state}${c.method ? `:${c.method}` : ""}`,
    ),
  );
  return [...recipes.map((r) => `dish:${r.id}`), ...new Set(ingredients)];
}

const plan = (name: SheetPlan["name"], cell: number, keys: string[]): SheetPlan => ({
  name,
  cell,
  columns: Math.ceil(Math.sqrt(keys.length)),
  keys,
});

/** Everything the app shows a picture of. Dishes show at up to 38 CSS pixels, chefs at up to 88. */
export function sheetPlans(): SheetPlan[] {
  return [
    plan("food", 128, foodKeys()),
    plan(
      "chefs",
      176,
      CHEFS.map((c) => `chef:${c.id}`),
    ),
  ];
}
