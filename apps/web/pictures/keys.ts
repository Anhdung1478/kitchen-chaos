import { CHEFS, listIngredients, listRecipes } from "@kc/game-content";

/** One sheet: square cells of `cell` pixels, filled row by row in the order of `keys` (model keys). */
export interface SheetPlan {
  readonly name: "food" | "chefs";
  /** About twice the largest size the UI shows its pictures at, for dense screens. */
  readonly cell: number;
  readonly columns: number;
  readonly keys: readonly string[];
}

/** What How to play shows on the way to a dish and no recipe asks for. */
export const HOW_TO_KEYS: readonly string[] = ["ingredient:pork:chopped"];

/**
 * Every dish, then every ingredient in each state a recipe asks for (raw, chopped, cooked and how),
 * then what How to play shows besides, then every ingredient raw, as it lies in its crate.
 */
function foodKeys(): string[] {
  const recipes = listRecipes();
  const ingredients = recipes.flatMap((r) =>
    r.components.map(
      (c) => `ingredient:${c.ingredient}:${c.state}${c.method ? `:${c.method}` : ""}`,
    ),
  );
  const raw = listIngredients().map((i) => `ingredient:${i.id}:raw`);
  return [
    ...recipes.map((r) => `dish:${r.id}`),
    ...new Set([...ingredients, ...HOW_TO_KEYS, ...raw]),
  ];
}

const plan = (name: SheetPlan["name"], cell: number, keys: string[]): SheetPlan => ({
  name,
  cell,
  columns: Math.ceil(Math.sqrt(keys.length)),
  keys,
});

/** Everything the app shows a picture of. Food shows at up to 75 CSS pixels, chefs at up to 128. */
export function sheetPlans(): SheetPlan[] {
  return [
    plan("food", 160, foodKeys()),
    plan(
      "chefs",
      256,
      CHEFS.map((c) => `chef:${c.id}`),
    ),
  ];
}
