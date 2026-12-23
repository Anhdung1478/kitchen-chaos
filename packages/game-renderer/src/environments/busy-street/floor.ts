import type { PartSpec } from "../../geometry.js";
import type { ThemeTiles } from "../../stations/tiles.js";
import type { ColorValue } from "../../types.js";
import { COLORS, THEME } from "./palette.js";
import { ball, block, flat, flatRect, tube, wire } from "./shapes.js";

type Point = readonly [x: number, z: number];

/** Half a floor tile; the rest of the cell is the joint to the next one. */
const HALF = 0.49;
/** The coloured tile in the middle: half its diagonal. */
const INSET = 0.13;
/** Half the joint between the pavers of one tile, and how far their edges slope down into it. */
const JOINT = 0.006;
const SLOPE = 0.012;

/** A paver with a flat top at y 0 inside a darker edge. */
function paver(outline: readonly Point[], color: ColorValue): PartSpec[] {
  const cx = outline.reduce((sum, [x]) => sum + x, 0) / outline.length;
  const cz = outline.reduce((sum, [, z]) => sum + z, 0) / outline.length;
  const inner = outline.map(([x, z]): Point => {
    const share = 1 - SLOPE / Math.hypot(x - cx, z - cz);
    return [cx + (x - cx) * share, cz + (z - cz) * share];
  });
  return [flat(outline, -0.006, THEME.floorSide), flat(inner, 0, color)];
}

/** Four pavers with their inner corners cut off, round a small coloured tile. */
function paving(color: ColorValue, inset: ColorValue): PartSpec[] {
  const parts: PartSpec[] = [flatRect(-HALF, -HALF, HALF, HALF, -0.02, THEME.floorSide)];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const at = (x: number, z: number): Point => [sx * x, sz * z];
      parts.push(
        ...paver(
          [
            at(INSET + JOINT, JOINT),
            at(HALF, JOINT),
            at(HALF, HALF),
            at(JOINT, HALF),
            at(JOINT, INSET + JOINT),
          ],
          color,
        ),
      );
    }
  }
  const r = INSET - JOINT;
  return [
    ...parts,
    ...paver(
      [
        [r, 0],
        [0, r],
        [-r, 0],
        [0, -r],
      ],
      inset,
    ),
  ];
}

/** A long planter box under a clipped hedge: the back row. The planters of a row join up. */
function hedge(height: number): PartSpec[] {
  const rim = height * 0.52;
  const top = height - rim;
  // Lumps of leaves, close enough to read as one hedge across the cells. [x, z, width, height]
  const lumps = [
    [-0.33, 0.19, 0.17, 0.72],
    [0, 0.17, 0.23, 0.85],
    [0.32, 0.2, 0.18, 0.75],
    [-0.2, -0.16, 0.3, 1],
    [0.21, -0.18, 0.29, 0.94],
  ] as const;
  const leaves = [COLORS.leafLight, COLORS.leaf, COLORS.leafLight, COLORS.leaf, COLORS.leafDark];
  return [
    block([-0.5, 0, -0.46], [0.5, rim, 0.46], THEME.wallBody),
    block([-0.5, rim - 0.07, -0.5], [0.5, rim, 0.5], COLORS.planterRim),
    block([-0.5, rim, -0.34], [0.5, rim + top * 0.55, 0.34], COLORS.leafDark),
    ...lumps.map(([x, z, width, share], i) =>
      ball(1, [x, rim, z], leaves[i] ?? COLORS.leaf, [width, top * share, width], [6, 4]),
    ),
  ];
}

/** A market barrier along z: a wooden trestle under a broad striped board, on a kerb stone. */
function barrier(height: number): PartSpec[] {
  const stripes = 2;
  const board = 0.09;
  return [
    block([-0.5, 0, -0.5], [0.5, 0.05, 0.5], THEME.wallTrim),
    block([-0.22, 0.05, -0.5], [0.22, height - board, 0.5], COLORS.wood),
    block([-0.24, height * 0.32, -0.5], [0.24, height * 0.42, 0.5], COLORS.woodDark),
    ...Array.from({ length: stripes }, (_, i) =>
      block(
        [-0.29, height - board, -0.5 + i / stripes],
        [0.29, height, -0.5 + (i + 1) / stripes],
        i % 2 === 0 ? COLORS.barrierRed : COLORS.barrierWhite,
      ),
    ),
  ];
}

/** A low flower box: the front row, which must not hide the stations behind it. */
function flowerBox(height: number): PartSpec[] {
  const rim = height * 0.62;
  const top = height - rim;
  const lumps = [
    [-0.29, 0.1, 0.21, 1],
    [-0.07, -0.14, 0.22, 0.95],
    [0.19, 0.12, 0.21, 1],
    [0.33, -0.12, 0.17, 0.9],
  ] as const;
  return [
    block([-0.5, 0, -0.46], [0.5, rim, 0.46], THEME.wallBody),
    block([-0.5, rim - 0.05, -0.5], [0.5, rim, 0.5], COLORS.planterRim),
    block([-0.5, rim, -0.4], [0.5, rim + 0.015, 0.4], COLORS.soil, ["py"]),
    ...lumps.map(([x, z, width, share], i) =>
      ball(
        1,
        [x, rim, z],
        i % 2 === 0 ? COLORS.leaf : COLORS.leafLight,
        [width, top * share, width],
        [7, 4],
      ),
    ),
  ];
}

/** Two bollards with a slack rope between them, lying low enough in the middle to step over. */
function gateParts(): PartSpec[] {
  const x = 0.42;
  const height = 0.52;
  const bollard = (side: number): PartSpec[] => [
    tube(
      [0.06, 0.07],
      height - 0.06,
      [side * x, (height - 0.06) / 2, 0],
      COLORS.bollard,
      [0, 0, 0],
      8,
    ),
    tube(0.066, 0.07, [side * x, height * 0.62, 0], COLORS.bollardBand, [0, 0, 0], 8),
    ball(0.072, [side * x, height - 0.06, 0], COLORS.bollard, [1, 0.85, 1], [8, 4]),
  ];
  return [
    ...paving(THEME.floorA, COLORS.insetRed),
    // A warning yellow strip, as at every kerb: here the kitchen ends.
    flatRect(-HALF, 0.24, HALF, 0.4, 0.0006, COLORS.tactile),
    ...bollard(-1),
    ...bollard(1),
    wire(
      [
        [-x, 0.38, 0.07],
        [-0.31, 0.16, 0.08],
        [-0.17, 0.035, 0.08],
        [0, 0.022, 0.08],
        [0.17, 0.035, 0.08],
        [0.31, 0.16, 0.08],
        [x, 0.38, 0.07],
      ],
      0.022,
      COLORS.rope,
      12,
      4,
    ),
  ];
}

/**
 * The tiles of the Busy Street. The road runs along x (the level builder turns it for a lane along y) and is plain
 * asphalt: its lines depend on the lanes, so the environment paints them (ground.ts). The gate's front (+z) faces
 * into the kitchen.
 */
export const TILES: ThemeTiles = {
  surroundings: "ground",
  floorKind: "solid",
  walls: { back: 0.8, side: 0.55, front: 0.28 },
  floorHalf: HALF,
  wallHalf: [0.5, 0.5],
  floor: (alternate) =>
    alternate ? paving(THEME.floorB, COLORS.insetTeal) : paving(THEME.floorA, COLORS.insetRed),
  wall: (height) =>
    height > 0.7 ? hedge(height) : height > 0.4 ? barrier(height) : flowerBox(height),
  road: () => [block([-0.5, -0.04, -0.5], [0.5, 0, 0.5], COLORS.asphalt)],
  gate: gateParts,
  // No level of this theme has planks.
  plank: () => [],
};
