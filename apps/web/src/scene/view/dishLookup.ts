// Which finished dish a plate or bowl shows, for display only: the server decides what is served.
// The matching is game-core's (componentOf + isExactDish); nothing is matched here (contracts O-22).
import { itemKindOf } from "@kc/game-content";
import type { RecipeDef } from "@kc/game-content";
import { componentOf, isExactDish } from "@kc/game-core";
import type { Component } from "@kc/game-core";
import type { ItemView } from "../../game/entityView";

function safeKind(def: string): string | null {
  try {
    return itemKindOf(def);
  } catch {
    return null;
  }
}

/** The id of the first recipe in `menu` that `contents` on `container` makes exactly, else null. */
export function exactDish(
  container: "plate" | "bowl",
  contents: readonly ItemView[],
  menu: readonly RecipeDef[],
): string | null {
  if (contents.length === 0) return null;
  const components: Component[] = [];
  for (const item of contents) {
    const kind = safeKind(item.def);
    if (kind === null) return null;
    const c = componentOf({ kind, def: item.def, state: item.state, method: item.method });
    if (c === null) return null;
    components.push(c);
  }
  for (const recipe of menu) {
    if (isExactDish({ container, contents: components }, recipe)) return recipe.id;
  }
  return null;
}
