import type { ItemState } from "@kc/game-content";

/** The one ingredient that holds others. */
const BREAD = "bread";
/** The most fillings one bread takes. */
export const MAX_FILLINGS = 3;

export function isBread(item: { kind: string; def: string }): boolean {
  return item.kind === "ingredient" && item.def === BREAD;
}

/** Grilled bread, the only ingredient that takes fillings. Burnt bread keeps those it has. */
export function takesFillings(item: {
  kind: string;
  def: string;
  state: ItemState | null;
}): boolean {
  return isBread(item) && item.state === "cooked";
}

/** Ready food, as every filling of a dish with bread is: neither raw nor burnt. */
export function isReadyFilling(item: { state?: ItemState | null | undefined }): boolean {
  return item.state === "chopped" || item.state === "cooked";
}
