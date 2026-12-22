import { listRecipes, type RecipeDef } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { dishValues, workSeconds } from "./dishes";

const RECIPES = listRecipes();
const FAMILIES = [...new Set(RECIPES.map((r) => r.family))];
const priced = (r: RecipeDef) => ({
  baseScore: r.baseScore,
  deadlineSeconds: r.deadlineSeconds,
  difficulty: r.difficulty,
});

describe("dish values", () => {
  it.each(RECIPES.map((r) => [r.id, r] as const))("%s is priced from its work", (_id, r) => {
    expect(priced(r)).toEqual(dishValues(workSeconds(r), r.components.length));
  });

  it("gives about 10 points for two ingredients, 15 to 20 for three, 20 to 30 for four", () => {
    const bands: Record<number, [number, number]> = { 2: [10, 12], 3: [15, 20], 4: [20, 30] };
    for (const r of RECIPES) {
      const [low, high] = bands[r.components.length] ?? [0, 0];
      expect(r.baseScore, r.id).toBeGreaterThanOrEqual(low);
      expect(r.baseScore, r.id).toBeLessThanOrEqual(high);
    }
  });

  it.each(FAMILIES)("%s: more work is never worth less, nor given less time", (family) => {
    const byWork = RECIPES.filter((r) => r.family === family).sort(
      (a, b) => workSeconds(a) - workSeconds(b),
    );
    for (const key of ["baseScore", "deadlineSeconds", "difficulty"] as const) {
      const values = byWork.map((r) => r[key]);
      expect(values, key).toEqual([...values].sort((a, b) => a - b));
    }
  });
});
