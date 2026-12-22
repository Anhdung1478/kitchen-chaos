import type { IngredientId, LevelTheme, StationType, TileType } from "./keys";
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
}
