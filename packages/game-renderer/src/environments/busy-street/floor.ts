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

const slab = (color: number): PartSpec => block([-0.49, -0.04, -0.49], [0.49, 0, 0.49], color);

/**
 * The tiles of the Busy Street, placeholders. Tops of floor and road lie at y 0. The road runs along x (the level builder
 * turns it for a lane along y); the gate's front (+z) faces into the kitchen.
 */
export const TILES: ThemeTiles = {
  surroundings: "ground",
  floorKind: "solid",
  walls: { back: 0.8, side: 0.55, front: 0.28 },
  floorHalf: 0.49,
  wallHalf: [0.5, 0.5],
  floor: (alternate) => [slab(alternate ? THEME.floorB : THEME.floorA)],
  wall: (height) => [
    block([-0.5, 0, -0.5], [0.5, height - 0.1, 0.5], THEME.wallBody),
    block([-0.45, height - 0.1, -0.45], [0.45, height, 0.45], THEME.wallTrim),
  ],
  road: () => [block([-0.5, -0.04, -0.5], [0.5, 0, 0.5], COLORS.asphalt)],
  gate: () => [
    slab(THEME.floorA),
    block([-0.48, 0, -0.08], [-0.36, 0.5, 0.08], COLORS.bollard),
    block([0.36, 0, -0.08], [0.48, 0.5, 0.08], COLORS.bollard),
    block([-0.36, 0.38, -0.02], [0.36, 0.42, 0.02], COLORS.rope),
  ],
  // No level of this theme has planks.
  plank: () => [],
};
