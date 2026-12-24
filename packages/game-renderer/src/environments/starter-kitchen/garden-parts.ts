import { PlaneGeometry } from "three";
import type { PartSpec } from "../../geometry.js";
import { THEMES } from "../../style/palette.js";
import type { ColorValue, LevelLayout, Vec3 } from "../../types.js";
import { GARDEN } from "./palette.js";

/** How far the lawn runs past the grid: beyond the edge of the widest screens. */
export const LAWN_MARGIN = 24;
/** The lawn's height, and that of the sand under the floor. */
export const LAWN_Y = -0.05;
const SAND_Y = -0.04;
/** The sand ends under the middle of the walls, so that no edge of it shows on the lawn. */
const SAND_INSET = 0.3;

const FENCE = {
  z: -1.6,
  from: 1,
  to: 12,
  step: 0.5,
  width: 0.14,
  height: 0.62,
  tip: 0.76,
} as const;
const HEDGE = { beside: 1.1, start: 0.4, step: 1.05, count: 9, front: 1, frontStep: 1.02 } as const;

const at = <T>(list: readonly T[], i: number): T => list[i % list.length] as T;

/** A flat rectangle on the ground, facing up. */
function ground(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  y: number,
  color: ColorValue,
): PartSpec {
  return {
    shape: { kind: "geometry", geometry: new PlaneGeometry(x1 - x0, z1 - z0) },
    color,
    rotation: [-Math.PI / 2, 0, 0],
    position: [(x0 + x1) / 2, y, (z0 + z1) / 2],
  };
}

function box(size: Vec3, position: Vec3, color: ColorValue, radius = 0.015): PartSpec {
  return { shape: { kind: "roundedBox", size, radius, segments: 1 }, color, position };
}

/** The mown lawn, one strip per tile from back to front, and the sand under the floor. */
export function lawnParts({ width, height, theme }: LevelLayout): PartSpec[] {
  const parts: PartSpec[] = [];
  for (let x = -LAWN_MARGIN; x < width + LAWN_MARGIN; x += 1) {
    const color = x % 2 === 0 ? GARDEN.lawnStripe : THEMES[theme].ground;
    parts.push(ground(x, -LAWN_MARGIN, x + 1, height + LAWN_MARGIN, LAWN_Y, color));
  }
  const i = SAND_INSET;
  parts.push(ground(i, i, width - i, height - i, SAND_Y, GARDEN.sand));
  return parts;
}

/** A round bush with five flowers near its top; `k` turns its colours and flowers. */
function bush(x: number, z: number, size: number, k: number): PartSpec[] {
  const parts: PartSpec[] = [
    {
      shape: { kind: "sphere", radius: 0.42 * size, widthSegments: 14, heightSegments: 9 },
      color: at(GARDEN.bush, k),
      scale: [1, 0.8, 1],
      position: [x, 0.22 * size, z],
    },
  ];
  for (let j = 0; j < 5; j += 1) {
    const a = j * 1.3 + k;
    parts.push({
      shape: { kind: "sphere", radius: 0.07 * size, widthSegments: 6, heightSegments: 5 },
      color: at(GARDEN.flowers, k + j),
      position: [
        x + Math.cos(a) * 0.26 * size,
        0.42 * size + Math.sin(j * 2.1) * 0.05,
        z + Math.sin(a) * 0.26 * size,
      ],
    });
  }
  return parts;
}

/** The hedge along one side of the kitchen. */
function sideHedge(x: number, k: number): PartSpec[] {
  return Array.from({ length: HEDGE.count }, (_, i) =>
    bush(x, HEDGE.start + i * HEDGE.step, 1 + ((i + (k % 2)) % 3) * 0.12, i + k),
  ).flat();
}

/** The hedge in front, as wide as the kitchen with a bush past each corner; low, so that it hides nothing. */
export function frontHedge({ width, height }: LevelLayout): PartSpec[] {
  const count = width + 2;
  const start = width / 2 - ((count - 1) * HEDGE.frontStep) / 2;
  return Array.from({ length: count }, (_, i) =>
    bush(start + i * HEDGE.frontStep, height + HEDGE.front, i % 2 === 0 ? 0.92 : 1.04, i + 5),
  ).flat();
}

/** A round tree: a trunk and a crown of three balls. */
function tree(x: number, z: number, size: number, k: number): PartSpec[] {
  return [
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.12 * size,
        radiusBottom: 0.16 * size,
        height: 0.9 * size,
        radialSegments: 8,
      },
      color: GARDEN.trunk,
      position: [x, 0.45 * size, z],
    },
    ...[0.75, 0.61, 0.47].map((radius, j): PartSpec => ({
      shape: { kind: "sphere", radius: radius * size, widthSegments: 16, heightSegments: 11 },
      color: at(GARDEN.crown, k + j),
      position: [x + (j - 1) * 0.3 * size, (1.2 + j * 0.28) * size, z + (j % 2) * 0.2 * size],
    })),
  ];
}

/** The picket fence behind the kitchen on one side of it, from beside the building outwards. */
function fence(corner: number, side: -1 | 1): PartSpec[] {
  const half = FENCE.width / 2;
  const parts: PartSpec[] = [];
  for (let d = FENCE.from; d <= FENCE.to; d += FENCE.step) {
    parts.push({
      shape: {
        kind: "extrude",
        outline: [
          [-half, 0],
          [half, 0],
          [half, FENCE.height],
          [0, FENCE.tip],
          [-half, FENCE.height],
        ],
        depth: 0.06,
      },
      color: GARDEN.fence,
      position: [corner + side * d, 0, FENCE.z],
    });
  }
  const length = FENCE.to - FENCE.from + 0.5;
  parts.push(
    box(
      [length, 0.07, 0.04],
      [corner + (side * (FENCE.from + FENCE.to)) / 2, 0.42, FENCE.z - 0.02],
      GARDEN.fence,
    ),
  );
  return parts;
}

/** A picnic table with a red cloth and a bench on each long side. */
function picnicTable(x: number, z: number): PartSpec[] {
  const wood = GARDEN.tableWood;
  return [
    box([1.6, 0.08, 1], [x, 0.46, z], wood),
    box([1.7, 0.03, 0.6], [x, 0.51, z], GARDEN.cloth, 0.01),
    ...([-1, 1] as const).flatMap((sx) => [
      box([0.1, 0.42, 0.7], [x + sx * 0.6, 0.21, z], wood),
      box([0.08, 0.07, 1.7], [x + sx * 0.6, 0.18, z], wood),
      // The cloth hangs over the two ends.
      box([0.03, 0.2, 0.6], [x + sx * 0.85, 0.425, z], GARDEN.cloth, 0.01),
    ]),
    ...([-1, 1] as const).map((sz) => box([1.6, 0.06, 0.28], [x, 0.25, z + sz * 0.76], wood)),
  ];
}

/** The stepping stones that lead away from the back door. */
export function pathParts({ width }: LevelLayout): PartSpec[] {
  return Array.from({ length: 9 }, (_, i) =>
    box(
      [0.8, 0.05, 0.55],
      [width / 2 + 0.5 + (i % 2 === 0 ? -0.12 : 0.12), -0.03, -0.9 - i * 0.75],
      at(GARDEN.stones, i),
    ),
  );
}

export function leftGarden({ height }: LevelLayout): PartSpec[] {
  return [
    ...sideHedge(-HEDGE.beside, 0),
    ...tree(-3.2, 1.5, 1.25, 0),
    ...tree(-3.6, height - 0.5, 1.1, 1),
    ...picnicTable(-3.2, 5.2),
    ...fence(0, -1),
  ];
}

/** The sun throws the shadows out here to the right: its shadow map ends behind the trees, so they stand no further back. */
export function rightGarden({ width }: LevelLayout): PartSpec[] {
  return [
    ...sideHedge(width + HEDGE.beside, 3),
    ...tree(width + 2.6, 3, 1, 0),
    ...tree(width + 3.2, 6.6, 1.3, 1),
    ...fence(width, 1),
  ];
}
