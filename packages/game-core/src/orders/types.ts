import type { RecipeId } from "@kc/game-content";

export interface Order {
  id: number; // §5.1
  recipeId: RecipeId;
  spawnTick: number;
  durationTicks: number; // ticks(recipe.deadlineSeconds × profile.deadlineMultiplier)
  expiresAtTick: number; // spawnTick + durationTicks
}
