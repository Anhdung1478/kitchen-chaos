import type { ContainerKind, RecipeComponent, RecipeDef } from "@kc/game-content";
import { content } from "../content";
import type { Order } from "../orders";
import { componentMatches } from "./components";
import type { Component, Dish } from "./types";

/** Size of a maximum matching between contents and recipe components (Kuhn's augmenting paths). */
function maximumMatching(contents: readonly Component[], components: readonly RecipeComponent[]) {
  const dishOfRecipe: number[] = components.map(() => -1);

  const augment = (dishIndex: number, visited: boolean[]): boolean => {
    const c = contents[dishIndex];
    if (c === undefined) return false;
    for (let r = 0; r < components.length; r++) {
      const recipeComponent = components[r];
      if (recipeComponent === undefined || visited[r] === true) continue;
      if (!componentMatches(c, recipeComponent)) continue;
      visited[r] = true;
      const holder = dishOfRecipe[r];
      if (holder === undefined || holder === -1 || augment(holder, visited)) {
        dishOfRecipe[r] = dishIndex;
        return true;
      }
    }
    return false;
  };

  let size = 0;
  for (let d = 0; d < contents.length; d++) {
    if (
      augment(
        d,
        components.map(() => false),
      )
    )
      size++;
  }
  return size;
}

/** True if some menu recipe with this container has components that contain `contents` as a sub-multiset. Empty contents: true if any menu recipe uses the container. */
export function isValidPartial(
  contents: Component[],
  container: ContainerKind,
  menu: RecipeDef[],
): boolean {
  return menu.some(
    (recipe) =>
      recipe.container === container &&
      contents.length <= recipe.components.length &&
      maximumMatching(contents, recipe.components) === contents.length,
  );
}

/** Same container, and a one-to-one matching between dish.contents and recipe.components. */
export function isExactDish(dish: Dish, recipe: RecipeDef): boolean {
  return (
    dish.container === recipe.container &&
    dish.contents.length === recipe.components.length &&
    maximumMatching(dish.contents, recipe.components) === dish.contents.length
  );
}

/** The first (= oldest) order in openOrders whose recipe is matched exactly. */
export function matchOrder(dish: Dish, openOrders: Order[]): Order | null {
  for (const order of openOrders) {
    if (isExactDish(dish, content().recipe(order.recipeId))) return order;
  }
  return null;
}
