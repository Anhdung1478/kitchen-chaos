// What each dish is worth, from the work it takes in the kitchen that has everything
// (src/testing/allKitchen.ts). The numbers live in the content data; this is the rule they follow,
// and dishes.test.ts holds the content to it.
import type { RecipeDef } from "@kc/game-content";
import { loadLevel } from "../../src/level";
import { ALL_KITCHEN } from "../../src/testing/allKitchen";
import { MODEL, estimateRecipe } from "./model";

/**
 * The model's labour (chop, walk, every press) plus a share of the longest cook, without the seconds
 * of it that are not priced. The share is what the cooks lose by waiting; in the rest they do something else.
 */
export function workSeconds(recipe: RecipeDef): number {
  const e = estimateRecipe(loadLevel(ALL_KITCHEN, 1), recipe);
  const pricedCook = Math.max(0, e.cookWaitSeconds - MODEL.unpricedCookSeconds);
  return e.labourSeconds + MODEL.cookShare * pricedCook;
}

export interface DishValues {
  baseScore: number;
  deadlineSeconds: number;
  difficulty: 1 | 2 | 3;
}

/** Points by the number of ingredients and then by the work: rows of [work below, points]. */
const POINTS: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
  2: [
    [30, 10],
    [Infinity, 12],
  ],
  3: [
    [33, 15],
    [37, 17],
    [Infinity, 20],
  ],
  4: [
    [40, 22],
    [44, 25],
    [Infinity, 28],
  ],
};

export function dishValues(work: number, ingredients: number): DishValues {
  const step = POINTS[ingredients]?.find(([below]) => work < below);
  if (step === undefined) throw new Error(`no points for ${ingredients} ingredients`);
  return {
    baseScore: step[1],
    deadlineSeconds: Math.round((MODEL.deadlinePerWork * work) / 2.5) * 2.5,
    difficulty: work < 32 ? 1 : work < 40 ? 2 : 3,
  };
}
