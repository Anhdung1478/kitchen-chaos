import type { PartSpec } from "../../geometry.js";
import { boxFaces, mix } from "../../stations/shared.js";
import { THEMES } from "../../style/palette.js";
import { DIMENSIONS } from "../../style/proportions.js";
import type { ColorValue, LevelLayout, Vec3 } from "../../types.js";
import { WALL } from "./wall-parts.js";
import { GARDEN } from "./palette.js";

/** A ledge along both edges of a wall's top, and a line of tiles between them. */
const LEDGE = { width: 0.13, height: 0.045 } as const;
const TILES = { size: 0.3, gap: 0.045, height: 0.022, bed: 0.012 } as const;

/** The low flower boxes on the front wall. Nothing on it reaches higher than this above its top. */
const PLANTER = { length: 1.1, depth: 0.26, height: 0.1 } as const;
export const FRONT_WALL_MAX_Y = DIMENSIONS.wallHeight.front + 0.3;

/** A box that stands on something: every face but the bottom, ten triangles. */
function block(from: Vec3, to: Vec3, color: ColorValue): PartSpec {
  return {
    shape: { kind: "geometry", geometry: boxFaces(from, to, ["px", "nx", "py", "pz", "nz"]) },
    color,
  };
}

/** The finish of one wall's top: `x0` to `x1` and `z0` to `z1` at height `y`, along its longer side. */
function wallTop(x0: number, z0: number, x1: number, z1: number, y: number): PartSpec[] {
  const theme = THEMES["starter-kitchen"];
  const alongX = x1 - x0 > z1 - z0;
  const [from, to, near, far] = alongX ? [x0, x1, z0, z1] : [z0, z1, x0, x1];
  /** A block from `a` to `b` along the wall and from `c` to `d` across it. */
  const run = (a: number, b: number, c: number, d: number, top: number, color: ColorValue) =>
    alongX ? block([a, y, c], [b, y + top, d], color) : block([c, y, a], [d, y + top, b], color);
  const parts = [
    run(from, to, near, near + LEDGE.width, LEDGE.height, theme.wallBody),
    run(from, to, far - LEDGE.width, far, LEDGE.height, theme.wallBody),
  ];
  const middle = (near + far) / 2;
  const half = TILES.size / 2;
  const bed = half + TILES.gap;
  parts.push(run(from, to, middle - bed, middle + bed, TILES.bed, theme.counterPanel));
  const count = Math.floor((to - from - TILES.gap) / (TILES.size + TILES.gap));
  const pitch = (to - from - TILES.gap) / count;
  // Quiet: cream, with every third tile in a pale blue of the worktops, the same from both ends.
  const blue = mix(theme.counterTop, theme.wallBody, 0.3);
  for (let i = 0; i < count; i += 1) {
    const a = from + TILES.gap + i * pitch;
    const color = Math.min(i, count - 1 - i) % 3 === 1 ? blue : theme.wallBody;
    parts.push(run(a, a + pitch - TILES.gap, middle - half, middle + half, TILES.height, color));
  }
  return parts;
}

/** A long low box of herbs and small flowers. */
function planter(x: number, z: number, k: number): PartSpec[] {
  const y = DIMENSIONS.wallHeight.front;
  const [l, d] = [PLANTER.length / 2, PLANTER.depth / 2];
  const parts = [block([x - l, y, z - d], [x + l, y + PLANTER.height, z + d], GARDEN.trunk)];
  for (let i = 0; i < 5; i += 1) {
    const at = x + (i - 2) * 0.21;
    parts.push(
      {
        shape: { kind: "sphere", radius: 0.12, widthSegments: 8, heightSegments: 6 },
        color: GARDEN.bush[(i + k) % 2] as ColorValue,
        scale: [1, 0.75, 1],
        position: [at, y + PLANTER.height + 0.02, z],
      },
      {
        shape: { kind: "sphere", radius: 0.045, widthSegments: 6, heightSegments: 4 },
        color: GARDEN.flowers[(i + k) % GARDEN.flowers.length] as ColorValue,
        position: [at + (i % 2 === 0 ? 0.03 : -0.03), y + PLANTER.height + 0.11, z + 0.02],
      },
    );
  }
  return parts;
}

/** What finishes the tops of the four walls, one group of matte parts per wall. */
export function wallTops({
  width,
  height,
}: LevelLayout): readonly { name: string; parts: PartSpec[] }[] {
  const { back, side, front } = DIMENSIONS.wallHeight;
  const last = height - 1;
  return [
    // The upper wall stands on the back of the back wall.
    { name: "env-top-back", parts: wallTop(0, WALL.halfDepth + 0.04, width, 1, back) },
    { name: "env-top-left", parts: wallTop(0, 1, 1, last, side) },
    { name: "env-top-right", parts: wallTop(width - 1, 1, width, last, side) },
    {
      name: "env-top-front",
      parts: [
        ...wallTop(0, last, width, height, front),
        ...[1, 3].flatMap((n) => planter((width * n) / 4, last + 0.5, n)),
      ],
    },
  ];
}
