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
