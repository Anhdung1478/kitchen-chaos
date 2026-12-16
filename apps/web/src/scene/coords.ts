// Grid ↔ world coordinates (contracts §5.3). Plain numbers: no `three` import.
// One tile is one world unit; grid x is world x, grid y is world z, y is up.

/** Height of an item lying on the floor. */
export const FLOOR_ITEM_Y = 0.05;
/** Height of a flying (thrown) item. */
export const FLY_Y = 0.9;

/** Structurally compatible with three's Vector3. */
export interface XYZ {
  x: number;
  y: number;
  z: number;
}

/** The world centre of tile (tx, ty) on the floor plane. */
export function tileCenter(tx: number, ty: number): { x: number; z: number } {
  return { x: tx + 0.5, z: ty + 0.5 };
}

/** Writes the world position of grid point (x, y) at `height` into `out` and returns it. */
export function gridToWorld<T extends XYZ>(x: number, y: number, height: number, out: T): T {
  out.x = x;
  out.y = height;
  out.z = y;
  return out;
}

/**
 * The model's rotation.y for a grid facing in radians (0 = +x, π/2 = +y). Models face +z at
 * rotation 0, so this is π/2 − θ, wrapped to [−π, π) (the renderer's yawFromGridDirection range).
 */
export function facingToRotationY(facingRadians: number): number {
  const r = Math.PI / 2 - facingRadians;
  return r - 2 * Math.PI * Math.floor((r + Math.PI) / (2 * Math.PI));
}
