import type {
  IngredientId,
  LevelTheme,
  StationType,
  TileType,
  VehicleId,
  WalkerLook,
} from "./keys";
export type Vec3 = readonly [number, number, number];
export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}
/** sRGB 0xRRGGBB. */
export type ColorValue = number;
export type QualityLevel = "low" | "medium" | "high";
/** 0 = +z (south, towards camera), 1 = +x, 2 = -z, 3 = -x. */
export type Facing = 0 | 1 | 2 | 3;

export interface LevelStationLayout {
  readonly id: number;
  readonly type: StationType;
  /** Grid cell. */
  readonly x: number;
  readonly y: number;
  /** Crates only. */
  readonly ingredient?: IngredientId;
  /** Default: inferred from the neighbours. */
  readonly facing?: Facing;
}

export interface LevelLayout {
  readonly theme: LevelTheme;
  readonly width: number;
  readonly height: number;
  /** Row-major, index y * width + x. A cell holding a station is "floor". */
  readonly tiles: readonly TileType[];
  readonly stations: readonly LevelStationLayout[];
  /** The car lanes, in the order of setCarWarnings. */
  readonly lanes?: readonly LaneLayout[];
  /** The turning planks, in the order of setPlanks. */
  readonly planks?: readonly PlankLayout[];
}

export interface LaneLayout {
  /** The direction the lane runs in. */
  readonly axis: "x" | "y";
  /** Its row (axis x) or column (axis y). */
  readonly at: number;
  /** 1 = towards larger x or y. */
  readonly direction: 1 | -1;
  readonly vehicle: VehicleId;
}

export interface PlankLayout {
  /** The plank tile the plank turns round. */
  readonly pivot: { readonly x: number; readonly y: number };
  /** Tiles, the pivot tile included. */
  readonly length: 2 | 3;
}

/*
 * What moves in a level, as the client hands it to a LevelView each frame. x and y are tiles, as in the grid (a tile's
 * centre is + 0.5). Angles are radians round the vertical axis, 0 = east, growing clockwise seen from above (towards
 * larger y).
 */

export interface WalkerPose {
  readonly look: WalkerLook;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  /** Tiles walked since the walker came in: drives the walk. */
  readonly walked: number;
}

export interface CarPose {
  readonly vehicle: VehicleId;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
}

export interface PlankPose {
  readonly angle: number;
  readonly joined: boolean;
  readonly warning: boolean;
}

export interface EruptionPose {
  /** 0 to 1. */
  readonly rumble: number;
  /** Tiles under a falling ember; grown 0 to 1, and the ember falls in the last 0.4. */
  readonly shadows: readonly { readonly x: number; readonly y: number; readonly grown: number }[];
  /** Burning tiles. */
  readonly fires: readonly { readonly x: number; readonly y: number }[];
}
