import type { ItemSnap, StationSnap } from "@kc/shared";
import type {
  ContainerKind,
  CookMethod,
  IngredientId,
  ItemKind,
  ItemState,
  RecipeDef,
  StationType,
} from "@kc/game-content";
import type { LevelRuntime, TilePos } from "../level";
import type { Slot } from "../match";
import type { ChefBody } from "../physics";

export type Target = { kind: "station"; stationId: number } | { kind: "floorItem"; itemId: number };

/** What the extinguisher reaches: a burning station, or a burning floor tile. */
export type FireTarget = { kind: "station"; id: number } | { kind: "tile"; x: number; y: number };

export interface TargetCandidates {
  stations: readonly { id: number; x: number; y: number }[]; // tiles; every station (stations are never removed, G14)
  floorItems: readonly { id: number; tx: number; ty: number }[];
}

export interface ItemView {
  id: number;
  kind: ItemKind;
  def: string;
  state: ItemState | null;
  method: CookMethod | null;
  contents: ItemView[];
}
export interface StationView {
  id: number;
  type: StationType;
  onFire: boolean;
  item: ItemView | null;
  /** plate-stack, bowl-stack: clean count. dish-rack: washed plates + bowls. sink, dirty-return: dirtyPlates + dirtyBowls. Otherwise 0. */
  count: number;
  /** plate-stack, bowl-stack, dish-rack: the kind of clean dish E takes here, null when there is none. Otherwise null. */
  gives: ContainerKind | null;
  crateIngredient: IngredientId | null;
}
export interface InteractView {
  held: ItemView | null;
  target: { kind: "station"; station: StationView } | { kind: "floorItem"; item: ItemView } | null;
  menu: RecipeDef[];
  /** The chef took the held item less than SECOND_PRESS_TICKS ago: it does not go back on a stack or a burning stove yet. */
  justTook: boolean;
}

export type RejectReason =
  | "no_target" // nothing in front
  | "nothing_to_take" // empty hands and nothing here to take (empty stack, rack or return, bare counter)
  | "occupied" // the target holds an item that does not combine with the held one
  | "not_accepted" // this station never takes this item (a plate on a stove, a pot in the sink, ...)
  | "on_fire"
  | "cannot_process" // no transition for this ingredient in its state here
  | "full" // cookware at capacity, or bread with 3 fillings
  | "burnt" // burnt food can't be added or poured
  | "not_cooked" // cookware contents are not all cooked
  | "not_in_recipe" // the result would not be a valid partial
  | "nothing_to_serve" // nothing, or an empty container, at the serving window
  | "nothing_to_trash" // empty container or cookware, or a dirty stack at the trash
  | "not_throwable"; // Q without a single uncontained ingredient (bread with fillings is not single)

export type InteractRule =
  | { kind: "takeFromCrate" } // new raw ingredient into hands
  | { kind: "pickUp" } // the target item into hands
  | { kind: "takeClean"; dish: ContainerKind } // one clean container from a stack or a dish rack
  | { kind: "takeDirty" } // the whole dirty stack from the dirty return (merged into a held dirty stack)
  | { kind: "loadSink" } // held dirty stack into the sink
  // held item onto the empty target station (counter, crate top, board, grill, stove), or an empty plate or bowl back
  // on its stack or onto a dish rack
  | { kind: "putDown" }
  | { kind: "sendBack" } // the extinguisher into the trash, from where it goes back to its home
  | { kind: "addToCookware" } // held ingredient into the target cookware
  // held ingredient (bread with its fillings) onto the target plate/bowl, or onto the last dish of a stack, which then
  // stands on the stack station with the food on it
  | { kind: "addToContainer" }
  | { kind: "scoopIngredient" } // target ingredient (bread with its fillings) onto the held plate/bowl (O-11)
  | { kind: "addToBread" } // held ingredient, or held cookware's contents, into the target bread
  | { kind: "fillBread" } // target ingredient, or target cookware's contents, into the held bread
  | { kind: "pourIntoContainer" } // held cookware's contents onto the target plate/bowl, or the last dish of a stack
  | { kind: "pourFromCookware" } // target cookware's contents onto the held plate/bowl
  | { kind: "serve" }
  | { kind: "trash" }
  | { kind: "reject"; reason: RejectReason };

export type PrepKind = "chop" | "wash" | "spray";

export interface SnapViewInput {
  slot: Slot;
  body: ChefBody; // the predicted local chef
  level: LevelRuntime;
  items: ReadonlyMap<number, ItemSnap>; // the client's current item table
  stations: ReadonlyMap<number, StationSnap>;
  menu: RecipeDef[];
  /** The open orders, the oldest first: they decide which dish a rack with plates and bowls gives. */
  orders: readonly { recipeId: string }[];
  /** The burning floor tiles, from EnvSnap.fires of the eruption. Left out: none burns. */
  fires?: readonly TilePos[];
  /** As InteractView.justTook. The snapshot does not carry it: the client notes when the held item changed. */
  justTook: boolean;
}
export interface Prompt {
  target: Target | null; // for the highlight outline
  interact: InteractRule; // label key "prompt.<kind>" (§9). Hidden when it is a reject
  prep: PrepKind | null; // label key "prompt.<prepKind>"
  subject: string | null; // def shown in the label, e.g. "pork" for "E: Take Pork"
}
