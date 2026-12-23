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

/** The rock under a floor tile reaches down into the lava. */
const DEPTH = 0.35;

const rock = (alternate: boolean): PartSpec =>
  block([-0.5, -DEPTH, -0.5], [0.5, 0, 0.5], alternate ? THEME.floorB : THEME.floorA);

/** The tiles of the Volcano Rim, placeholders. Its levels have lava (the tile water), no road, gate or plank. */
export const TILES: ThemeTiles = {
  surroundings: "lava",
  floorKind: "deck",
  walls: { back: 1.1, side: 0.65, front: 0.28 },
  floorHalf: 0.5,
  wallHalf: [0.5, 0.5],
  floor: (alternate) => [rock(alternate)],
  wall: (height) => [
    block([-0.5, 0, -0.5], [0.5, height - 0.12, 0.5], THEME.wallBody),
    block([-0.38, height - 0.12, -0.4], [0.42, height, 0.36], THEME.wallTrim),
  ],
  road: () => [rock(false)],
  gate: () => [block([-0.5, -DEPTH, -0.5], [0.5, 0, 0.5], COLORS.rock)],
  plank: () => [],
};
