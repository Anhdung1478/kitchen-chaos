import type { CookMethod, ItemState, RecipeComponent } from "@kc/game-content";
import type { Component } from "./types";

/** Component of an ingredient item or view. null for anything that is not an ingredient. */
export function componentOf(item: {
  kind: string;
  def: string;
  state: ItemState | null;
  method: CookMethod | null;
}): Component | null {
  if (item.kind !== "ingredient" || item.state === null) return null;
  return { ingredient: item.def, state: item.state, method: item.method };
}

/** ingredient and state equal, and (r.method === undefined || r.method === c.method). */
export function componentMatches(c: Component, r: RecipeComponent): boolean {
  return (
    c.ingredient === r.ingredient &&
    c.state === r.state &&
    (r.method === undefined || r.method === c.method)
  );
}
