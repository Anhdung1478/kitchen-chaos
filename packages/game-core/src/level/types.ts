import type {
  CookwareId,
  EnvMechanicId,
  IngredientId,
  LevelDef,
  StationType,
  TileType,
  TurningPlank,
} from "@kc/game-content";
import type { PlayerCount } from "@kc/shared";
import type { CollisionWorld } from "../physics";

export interface TilePos {
  x: number;
  y: number;
}

export interface FireState {
  spreadTicks: number; // ticks since ignition or the last spread attempt
  sprayTicks: number; // extinguisher work on this fire (kept while not spraying)
}

export interface StationInstance {
  id: number; // 1-based, §2.2
  type: StationType;
  x: number; // tile
  y: number;
  symbol: string; // map character after overrides
  crateIngredient: IngredientId | null; // crates only
  /** The one item on top (holdsItem types). On a stack: its last dish, with food on it, while clean is 0. Index maintained only by items/ */
  itemId: number | null;
  clean: number; // plate-stack / bowl-stack: clean containers
  rackPlates: number; // dish-rack: washed plates
  rackBowls: number; // dish-rack: washed bowls
  dirtyPlates: number; // sink, dirty-return
  dirtyBowls: number; // sink, dirty-return
  workTicks: number; // sink: washing work toward the next dish
  fire: FireState | null; // null = not burning
}

export interface InitialEquipment {
  stationId: number;
  def: CookwareId | "extinguisher";
}

/** One plank of the turning-planks mechanic, with where it joins (worked out once, by the loader). */
export interface PlankRuntime {
  def: TurningPlank;
  /**
   * joins[i] belongs to def.directions[i]: the plank's tiles from the pivot outwards when the plank
   * joins two baskets in that direction, null when it does not (then its tiles stay solid).
   */
  joins: (TilePos[] | null)[];
}

export interface LevelRuntime {
  def: LevelDef;
  playerCount: PlayerCount;
  width: number;
  height: number;
  tiles: TileType[]; // row-major y * width + x. Station and spawn tiles are "floor"
  stationIdAt: number[]; // row-major; 0 = no station
  stations: StationInstance[]; // stations[id - 1]
  spawns: TilePos[]; // length 4; spawns[i] = tile of symbol String(i + 1)
  dynamicTiles: { pos: TilePos; mechanic: EnvMechanicId }[]; // gangplank and plank tiles, row-major order
  planks: PlankRuntime[]; // in the order of the turning-planks def; empty without one
  initialEquipment: InitialEquipment[]; // station id order
  world: CollisionWorld; // solid map with dynamic tiles in their starting state
}
