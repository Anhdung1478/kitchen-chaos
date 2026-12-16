import type { Facing, LevelLayout } from "../types.js";

/** South (y + 1), east, west, north: the order in which a station looks for floor to face. */
const NEIGHBOURS: readonly (readonly [dx: number, dy: number, facing: Facing])[] = [
  [0, 1, 0],
  [1, 0, 1],
  [-1, 0, 3],
  [0, -1, 2],
];

function isWalkable(layout: LevelLayout, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= layout.width || y >= layout.height) return false;
  const tile = layout.tiles[y * layout.width + x];
  if (tile !== "floor" && tile !== "gangplank") return false;
  return !layout.stations.some((s) => s.x === x && s.y === y);
}

/**
 * The facing of the station at (x, y): towards its first walkable neighbour (floor or gangplank, not a station cell)
 * in the order south → 0, east → 1, west → 3, north → 2; 0 when it has none.
 */
export function inferFacing(layout: LevelLayout, x: number, y: number): Facing {
  for (const [dx, dy, facing] of NEIGHBOURS) {
    if (isWalkable(layout, x + dx, y + dy)) return facing;
  }
  return 0;
}

/** The yaw that turns a model's front (+z) to `facing`: 0 → 0, 1 → π/2, 2 → π, 3 → 3π/2. */
export function facingYaw(facing: Facing): number {
  return (facing * Math.PI) / 2;
}
