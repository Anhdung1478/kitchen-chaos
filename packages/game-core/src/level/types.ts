import type {
  CookwareId,
  EnvMechanicId,
  IngredientId,
  LevelDef,
  StationType,
  TileType,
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
  itemId: number | null; // the one item on top (holdsItem types). Index maintained only by items/
  clean: number; // plate-stack / bowl-stack: clean containers
  dirtyPlates: number; // sink, dirty-return
  dirtyBowls: number; // sink, dirty-return
  workTicks: number; // sink: washing work toward the next dish
  fire: FireState | null; // null = not burning
}

export interface InitialEquipment {
  stationId: number;
  def: CookwareId | "extinguisher";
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
  dynamicTiles: { pos: TilePos; mechanic: EnvMechanicId }[]; // row-major order
  initialEquipment: InitialEquipment[]; // station id order
  world: CollisionWorld; // solid map with dynamic tiles in their starting state
}
