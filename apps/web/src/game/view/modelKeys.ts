// The most specific model key of an item. The renderer's registry.resolve() walks the fallbacks
// (cooked:<method> → cooked); the keys themselves come from @kc/game-content, never built by hand,
// but for bread with fillings: its looks are the renderer's own.
import {
  containerModelKey,
  cookwareModelKey,
  dishModelKey,
  equipmentModelKey,
  getContainer,
  getCookware,
  getIngredient,
  ingredientModelKeys,
  itemKindOf,
} from "@kc/game-content";
import type { ContainerKind, CookwareId, IngredientId, RecipeDef } from "@kc/game-content";
import { filledBreadKey } from "@kc/game-renderer";
import type { EntityView, ItemView } from "../entityView";
import { exactDish } from "./dishLookup";

/** Task 17 shows a blockout box for this key. */
export const UNKNOWN_ITEM_KEY = "item:unknown";

export function modelKeyForItem(
  item: ItemView,
  view: EntityView,
  menu: readonly RecipeDef[],
): string {
  let kind: string;
  try {
    kind = itemKindOf(item.def);
  } catch {
    return UNKNOWN_ITEM_KEY;
  }
  switch (kind) {
    case "ingredient": {
      const id: IngredientId = getIngredient(item.def).id;
      const fillings = view.contentsOf(item.id).map((i) => i.def);
      if (fillings.length > 0) {
        const filled = filledBreadKey(item.state === "burnt" ? "burnt" : "cooked", fillings);
        if (filled !== null) return filled;
      }
      return ingredientModelKeys(id, item.state ?? "raw", item.method)[0] ?? UNKNOWN_ITEM_KEY;
    }
    case "cookware":
      return cookwareModelKey(getCookware(item.def as CookwareId).id);
    case "container": {
      const id: ContainerKind = getContainer(item.def as ContainerKind).id;
      if (id === "plate" || id === "bowl") {
        const dish = exactDish(id, view.contentsOf(item.id), menu);
        if (dish !== null) return dishModelKey(dish);
      }
      return containerModelKey(id, false);
    }
    case "extinguisher":
    case "dirty-stack":
      return equipmentModelKey(kind);
    default:
      return UNKNOWN_ITEM_KEY;
  }
}
