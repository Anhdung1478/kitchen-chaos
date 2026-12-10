// Item builders for game-core tests: createItem at a location, then optional extra fields. Never
// imported by non-test source.
import type { ItemState } from "@kc/game-content";
import { createItem, type Item, type NewItem } from "../items";
import type { MatchState, Slot } from "../match";

export type ItemExtra = Partial<
  Pick<Item, "method" | "progressVia" | "progressTicks" | "burnTicks" | "lastHandler">
>;

/** An ingredient init: kind "ingredient", state default "raw". */
export function ingredientInit(def: string, state?: ItemState): Omit<NewItem, "loc"> {
  return { kind: "ingredient", def, state: state ?? "raw" };
}

function make(
  state: MatchState,
  init: Omit<NewItem, "loc">,
  loc: NewItem["loc"],
  extra?: ItemExtra,
): Item {
  const item = createItem(state, { ...init, loc });
  if (extra !== undefined) Object.assign(item, extra);
  return item;
}

/** A new item held by `slot`. */
export function give(
  state: MatchState,
  slot: Slot,
  init: Omit<NewItem, "loc">,
  extra?: ItemExtra,
): Item {
  return make(state, init, { kind: "held", slot }, extra);
}

/** A new item on station `stationId`. */
export function putOn(
  state: MatchState,
  stationId: number,
  init: Omit<NewItem, "loc">,
  extra?: ItemExtra,
): Item {
  return make(state, init, { kind: "onStation", stationId }, extra);
}

/** A new item inside item `parentId`. */
export function putIn(
  state: MatchState,
  parentId: number,
  init: Omit<NewItem, "loc">,
  extra?: ItemExtra,
): Item {
  return make(state, init, { kind: "inContainer", containerId: parentId }, extra);
}

/** A new item on floor tile (tx, ty). */
export function putOnFloor(
  state: MatchState,
  tx: number,
  ty: number,
  init: Omit<NewItem, "loc">,
  extra?: ItemExtra,
): Item {
  return make(state, init, { kind: "onFloor", tx, ty }, extra);
}
