import type { CookMethod, ItemKind, ItemState, ProcessVia } from "@kc/game-content";
import type { TilePos } from "../level";
import type { Slot } from "../match";

export interface DirtyCounts {
  plates: number;
  bowls: number;
}

/** Exactly one location per item. */
export type ItemLocation =
  | { kind: "held"; slot: Slot }
  | { kind: "onStation"; stationId: number }
  | { kind: "inContainer"; containerId: number } // index = position in the parent's contents
  | { kind: "onFloor"; tx: number; ty: number } // one item per floor tile, at the tile centre
  | {
      kind: "flying";
      x: number; // tiles (float)
      y: number;
      dirX: number; // unit vector = facingVector(thrower facing)
      dirY: number;
      travelled: number; // tiles so far (≤ throwRange)
      thrower: Slot;
      lastFreeTile: TilePos | null; // last free walkable floor tile passed over
    };

export interface Item {
  id: number;
  kind: ItemKind;
  def: string; // ingredient id | CookwareId | ContainerKind | "extinguisher" | "dirty-stack"
  state: ItemState | null; // ingredients only
  method: CookMethod | null; // set when cooked by a method, kept when it later burns
  progressVia: ProcessVia | null; // which transition progressTicks belongs to
  progressTicks: number; // work done on that transition. Reset to 0 when state changes or via changes
  burnTicks: number; // vessels only (cookware, or an ingredient lying directly on a grill), §5.5
  contents: number[]; // cookware, containers and grilled bread (its fillings): child item ids in insertion order
  dirty: DirtyCounts | null; // dirty-stack only
  home: number | null; // station id where equipment respawns. null for ingredients
  loc: ItemLocation;
  lastHandler: Slot | null; // last slot that held, placed, added, poured, threw or caught it (stats)
}

export interface NewItem {
  kind: ItemKind;
  def: string;
  state?: ItemState; // ingredients: "raw" when it comes from a crate
  loc: ItemLocation;
  home?: number | null;
  dirty?: DirtyCounts;
  lastHandler?: Slot | null;
}
