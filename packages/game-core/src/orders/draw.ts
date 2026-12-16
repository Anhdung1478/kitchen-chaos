import type { RecipeId } from "@kc/game-content";
import { tuning } from "../content";
import type { Rng } from "../rng";

/** Weighted draw over `menu` in menu order (§5.6). Exactly one rng.next() call. */
export function drawRecipe(
  rng: Rng,
  menu: readonly RecipeId[],
  weights: Readonly<Record<string, number>>,
  lastRecipeId: RecipeId | null,
): RecipeId {
  const base = menu.map((r) => weights[r] ?? 0);
  const positive = base.filter((w) => w > 0).length;
  const effective = base.map((w, i) =>
    lastRecipeId !== null && menu[i] === lastRecipeId && positive >= 2
      ? w * tuning().repeatRecipeWeightFactor
      : w,
  );
  let sum = 0;
  for (const w of effective) sum += w;
  if (!(sum > 0)) throw new Error("drawRecipe: the menu weights sum to zero");
  const x = rng.next() * sum;
  let running = 0;
  let lastPositive: RecipeId | null = null;
  for (let i = 0; i < menu.length; i++) {
    const w = effective[i] ?? 0;
    const recipe = menu[i];
    if (recipe === undefined || w <= 0) continue;
    running += w;
    if (running > x) return recipe;
    lastPositive = recipe;
  }
  if (lastPositive === null) throw new Error("drawRecipe: no recipe has a positive weight");
  return lastPositive;
}
