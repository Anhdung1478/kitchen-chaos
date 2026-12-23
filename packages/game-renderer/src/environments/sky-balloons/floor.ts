import type { PartSpec } from "../../geometry.js";
import { boxFaces } from "../../stations/shared.js";
import type { ThemeTiles } from "../../stations/tiles.js";
import { COLORS, THEME } from "./palette.js";

/** A box from (x0, y0, z0) to (x1, y1, z1), without a bottom face. */
function block(
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  color: number,
): PartSpec {
  return {
    shape: { kind: "geometry", geometry: boxFaces(from, to, ["px", "nx", "py", "pz", "nz"]) },
    color,
  };
}

/** A basket floor is this thick: the sky is below it. */
const DEPTH = 0.3;

/**
 * The tiles of the Sky Balloons, placeholders. A plank cell shows the sky with a faint mark until the plank
 * (prop:turning-plank) covers it.
 */
export const TILES: ThemeTiles = {
  surroundings: "sky",
  floorKind: "deck",
  walls: { back: 0.35, side: 0.35, front: 0.22 },
  floorHalf: 0.5,
  wallHalf: [0.5, 0.5],
  floor: (alternate) => [
    block([-0.5, -DEPTH, -0.5], [0.5, 0, 0.5], alternate ? THEME.floorB : THEME.floorA),
  ],
  wall: (height) => [
    block([-0.45, 0, -0.45], [0.45, height - 0.08, 0.45], THEME.wallBody),
    block([-0.5, height - 0.08, -0.5], [0.5, height, 0.5], THEME.wallTrim),
  ],
  road: () => [block([-0.5, -0.04, -0.5], [0.5, 0, 0.5], COLORS.wood)],
  gate: () => [block([-0.5, -0.04, -0.5], [0.5, 0, 0.5], COLORS.wood)],
  // A faint mark under the floor's height: where a plank can come to rest.
  plank: () => [block([-0.3, -DEPTH, -0.3], [0.3, -DEPTH + 0.02, 0.3], COLORS.cloud)],
};
