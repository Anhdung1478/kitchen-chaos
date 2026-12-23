import type { PartSpec } from "../../geometry.js";
import { boxFaces, darken, lighten, mix } from "../../stations/shared.js";
import type { ThemeTiles } from "../../stations/tiles.js";
import { COLORS, THEME } from "./palette.js";
import { quads, type Quad } from "./quads.js";

/** The wicker floor: blocks of strands per tile side, strands per block, and how the strands lie. */
const WEAVE = { blocks: 3, strands: 3, gap: 0.012, dip: 0.008 } as const;

/** The floor of a basket is this thick; the side of the basket goes on below it (basket-parts.ts). */
export const FLOOR_DEPTH = 0.12;

/** A box without a bottom face. */
const block = (
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  color: number,
): PartSpec => ({
  shape: { kind: "geometry", geometry: boxFaces(from, to, ["px", "nx", "py", "pz", "nz"]) },
  color,
});

/**
 * One strand of a block from (x0, z0) to (x1, z1), highest (y 0) in its middle, where it passes over the strands across
 * it, and `dip` lower at its ends, where it passes under them.
 */
function strand(x0: number, z0: number, x1: number, z1: number, alongX: boolean): Quad[] {
  const d = -WEAVE.dip;
  if (alongX) {
    const m = (x0 + x1) / 2;
    return [
      [
        [x0, d, z1],
        [m, 0, z1],
        [m, 0, z0],
        [x0, d, z0],
      ],
      [
        [m, 0, z1],
        [x1, d, z1],
        [x1, d, z0],
        [m, 0, z0],
      ],
    ];
  }
  const m = (z0 + z1) / 2;
  return [
    [
      [x0, 0, m],
      [x1, 0, m],
      [x1, d, z0],
      [x0, d, z0],
    ],
    [
      [x0, d, z1],
      [x1, d, z1],
      [x1, 0, m],
      [x0, 0, m],
    ],
  ];
}

/** Woven wicker: blocks of strands lying along x and along z in turn. The other tile of the checker starts the other way. */
function wicker(alternate: boolean): PartSpec[] {
  const size = 1 / WEAVE.blocks;
  const step = size / WEAVE.strands;
  // The strands of the two directions, and in each a middle one a touch lighter.
  const lists: Quad[][] = [[], [], [], []];
  for (let i = 0; i < WEAVE.blocks; i += 1) {
    for (let j = 0; j < WEAVE.blocks; j += 1) {
      const alongX = (i + j) % 2 === (alternate ? 1 : 0);
      const x = -0.5 + i * size;
      const z = -0.5 + j * size;
      for (let k = 0; k < WEAVE.strands; k += 1) {
        const from = k * step + WEAVE.gap / 2;
        const to = (k + 1) * step - WEAVE.gap / 2;
        lists[(alongX ? 0 : 2) + (k % 2)]?.push(
          ...(alongX
            ? strand(x, z + from, x + size, z + to, true)
            : strand(x + from, z, x + to, z + size, false)),
        );
      }
    }
  }
  const { floorA, floorB } = THEME;
  const colors = [floorA, lighten(floorA, 0.05), floorB, lighten(floorB, 0.05)];
  return lists.map((list, i) => ({
    shape: { kind: "geometry", geometry: quads(list) },
    color: colors[i] ?? floorA,
  }));
}

/** The side of a wicker block: `rows` courses of four pieces in turn light and dark, on the four sides of a cell. */
function wovenSides(half: number, bottom: number, top: number, rows: number): PartSpec[] {
  const lists: Quad[][] = [[], []];
  const columns = 4;
  const h = (top - bottom) / rows;
  const w = (2 * half) / columns;
  for (let r = 0; r < rows; r += 1) {
    const y0 = bottom + r * h;
    const y1 = y0 + h;
    for (let c = 0; c < columns; c += 1) {
      const a = -half + c * w;
      const b = a + w;
      lists[(r + c) % 2]?.push(
        [
          [a, y0, half],
          [b, y0, half],
          [b, y1, half],
          [a, y1, half],
        ],
        [
          [b, y0, -half],
          [a, y0, -half],
          [a, y1, -half],
          [b, y1, -half],
        ],
        [
          [half, y0, b],
          [half, y0, a],
          [half, y1, a],
          [half, y1, b],
        ],
        [
          [-half, y0, a],
          [-half, y0, b],
          [-half, y1, b],
          [-half, y1, a],
        ],
      );
    }
  }
  return lists.map((list, i) => ({
    shape: { kind: "geometry", geometry: quads(list) },
    color: i === 0 ? THEME.wallBody : darken(THEME.wallBody, 0.18),
  }));
}

/** A corner of a basket: a woven block under a wooden rim, with a leather pad inside the rim. */
function wall(height: number): PartSpec[] {
  const rim = 0.07;
  const inner = 0.4;
  const y0 = height - rim;
  return [
    ...wovenSides(0.47, 0, y0, 2),
    block([-0.5, y0, -0.5], [0.5, height, -inner], THEME.wallTrim),
    block([-0.5, y0, inner], [0.5, height, 0.5], THEME.wallTrim),
    block([-0.5, y0, -inner], [-inner, height, inner], THEME.wallTrim),
    block([inner, y0, -inner], [0.5, height, inner], THEME.wallTrim),
    {
      shape: {
        kind: "geometry",
        geometry: boxFaces([-inner, y0, -inner], [inner, height - 0.025, inner], ["py"]),
      },
      color: mix(THEME.wallTrim, THEME.floorA, 0.55),
    },
  ];
}

/**
 * The tiles of the Sky Balloons: baskets of woven wicker. A plank cell is open sky, drawn as nothing: the turning plank
 * (plank.ts) is the only thing to stand on there.
 */
export const TILES: ThemeTiles = {
  surroundings: "sky",
  floorKind: "deck",
  walls: { back: 0.35, side: 0.35, front: 0.22 },
  floorHalf: 0.5,
  wallHalf: [0.5, 0.5],
  floor: (alternate) => [
    // The gaps between the strands show this.
    block([-0.5, -FLOOR_DEPTH, -0.5], [0.5, -WEAVE.dip - 0.006, 0.5], COLORS.weaveGap),
    ...wicker(alternate),
  ],
  wall,
  road: () => [block([-0.5, -0.04, -0.5], [0.5, 0, 0.5], COLORS.board)],
  gate: () => [block([-0.5, -0.04, -0.5], [0.5, 0, 0.5], COLORS.board)],
  plank: () => [],
};
