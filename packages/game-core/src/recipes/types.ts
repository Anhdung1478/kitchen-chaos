import type { ContainerKind, CookMethod, IngredientId, ItemState } from "@kc/game-content";

/** One ingredient as recipes see it. method is null unless the ingredient was cooked by a method. */
export interface Component {
  ingredient: IngredientId;
  state: ItemState;
  method: CookMethod | null;
}
export interface Dish {
  container: ContainerKind;
  contents: Component[];
}
