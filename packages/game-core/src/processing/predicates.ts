import type { CookwareId, ProcessVia } from "@kc/game-content";
import { content, transitionFor } from "../content";
import type { RejectReason } from "../interaction";
import type { Item } from "../items";

type IngredientLike = Pick<Item, "kind" | "def" | "state">;

/** An ingredient with a `via` transition from its current state. */
function hasTransition(item: IngredientLike, via: ProcessVia): boolean {
  if (item.kind !== "ingredient" || item.state === null) return false;
  return transitionFor(content().ingredient(item.def), item.state, via) !== undefined;
}

/** Board accepts it: an ingredient with a "chop" transition from its current state. */
export function canChop(item: IngredientLike): boolean {
  return hasTransition(item, "chop");
}

/** Grill accepts it: an ingredient with a "grill" transition from its current state. */
export function canGrill(item: IngredientLike): boolean {
  return hasTransition(item, "grill");
}

/** null = accepted. Checks in order: cookware contents not burnt ("burnt"), room left ("full"), transition (state, cookware method) exists ("cannot_process"). */
export function cookwareRejects(
  cookware: Pick<Item, "def">,
  contents: readonly Pick<Item, "state">[],
  ingredient: IngredientLike,
): RejectReason | null {
  if (contents.some((c) => c.state === "burnt")) return "burnt";
  // A cookware item's def is a CookwareId (§3.6); the adapter throws on anything else.
  const def = content().cookware(cookware.def as CookwareId);
  if (contents.length >= def.capacity) return "full";
  if (!hasTransition(ingredient, def.method)) return "cannot_process";
  return null;
}
