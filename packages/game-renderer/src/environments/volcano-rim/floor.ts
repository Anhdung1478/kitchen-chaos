import type { PartSpec } from "../../geometry.js";
import { createPrng } from "../../prng.js";
import { boxFaces, darken, lighten } from "../../stations/shared.js";
import type { ThemeTiles } from "../../stations/tiles.js";
import type { Vec3 } from "../../types.js";
import { facetPart, flatFan, quad, type Flat } from "./facets.js";
import { COLORS, THEME } from "./palette.js";

/** The rock under a floor tile reaches down into the lava. */
const DEPTH = 0.35;
/** The stones of a floor tile: the joint between two, and the chamfer down into it. */
const STONE = { joint: 0.022, chamfer: 0.018, drop: 0.02 } as const;
/** The stones of the two tiles of the checker, as the points they lie round. */
const SEEDS: Readonly<Record<"a" | "b", readonly Flat[]>> = {
  a: [
    [-0.28, -0.22],
    [0.2, -0.3],
    [0.3, 0.16],
    [-0.12, 0.28],
  ],
  b: [
    [-0.24, -0.3],
    [0.27, -0.14],
    [-0.3, 0.16],
    [0.13, 0.3],
  ],
};

/** The corners of `polygon` where a·x + b·z ≤ c, with the points where its edges cross that line. */
function clip(polygon: readonly Flat[], a: number, b: number, c: number): Flat[] {
  const out: Flat[] = [];
  polygon.forEach((p, i) => {
    const q = polygon[(i + 1) % polygon.length] as Flat;
    const [dp, dq] = [a * p[0] + b * p[1] - c, a * q[0] + b * q[1] - c];
    if (dp <= 0) out.push(p);
    if (dp < 0 !== dq < 0 && dp !== dq) {
      const t = dp / (dp - dq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  });
  return out;
}

/** The part of the tile nearer to seed `i` than to any other, `inset` from its edges. */
function stone(seeds: readonly Flat[], i: number, inset: number): Flat[] {
  const [x, z] = seeds[i] as Flat;
  const h = 0.5 - inset;
  let polygon: Flat[] = [
    [h, h],
    [h, -h],
    [-h, -h],
    [-h, h],
  ];
  seeds.forEach(([ox, oz], j) => {
    if (j === i) return;
    const length = Math.hypot(ox - x, oz - z);
    const [a, b] = [(ox - x) / length, (oz - z) / length];
    polygon = clip(polygon, a, b, a * ((x + ox) / 2) + b * ((z + oz) / 2) - inset);
  });
  return polygon;
}

/** Basalt: four flat stones with chamfered edges on a dark slab whose foot glows red over the lava. */
function basalt(alternate: boolean): PartSpec[] {
  const seeds = alternate ? SEEDS.b : SEEDS.a;
  const next = createPrng(alternate ? 12 : 11);
  const color = alternate ? THEME.floorB : THEME.floorA;
  const { joint, chamfer, drop } = STONE;
  const stones = seeds.map((_, i): PartSpec => {
    const top = stone(seeds, i, joint / 2 + chamfer);
    const foot = stone(seeds, i, joint / 2);
    // The two outlines have the same corners unless the chamfer cuts a short edge off: then the edge stays upright.
    const sides =
      top.length === foot.length
        ? top.flatMap((p, k): Vec3[] => {
            const n = (k + 1) % top.length;
            const [q, fp, fq] = [top[n] as Flat, foot[k] as Flat, foot[n] as Flat];
            return quad(
              [fp[0], -drop, fp[1]],
              [fq[0], -drop, fq[1]],
              [q[0], 0, q[1]],
              [p[0], 0, p[1]],
            );
          })
        : [];
    const shade = next() * 0.05;
    return facetPart(
      [...flatFan(top, 0), ...sides],
      i % 2 === 0 ? lighten(color, shade) : darken(color, shade),
    );
  });
  return [
    ...stones,
    {
      shape: {
        kind: "geometry",
        geometry: boxFaces([-0.5, -drop - 0.01, -0.5], [0.5, -drop, 0.5], ["py"]),
      },
      color: THEME.floorSide,
    },
    {
      shape: {
        kind: "geometry",
        geometry: boxFaces([-0.5, -DEPTH, -0.5], [0.5, -drop, 0.5], ["px", "nx", "pz", "nz"]),
      },
      color: THEME.floorSide,
      gradient: { axis: "y", from: COLORS.heat, to: THEME.floorSide },
    },
  ];
}

/** Rough rock: the grid of its top, how far the top sinks and the front falls back. */
const WALL = { cells: 4, rows: 3, sink: 0.17, recess: 0.09 } as const;

/**
 * A block of rough rock `height` tall. Opposite edges have the same outline, so that a row of blocks reads as one
 * ridge; its front, the only side the camera sees, is red at the foot.
 */
function roughRock(height: number): PartSpec[] {
  const { cells, rows } = WALL;
  const next = createPrng(31);
  const sink = Math.min(WALL.sink, height * 0.3);
  const wave = (count: number): number[] => Array.from({ length: count }, next);
  const bumps = Array.from({ length: cells * cells }, next);
  const top = (i: number, j: number): number => {
    // One corner stands at the full height.
    if (i === 2 && j === 2) return height;
    return height - sink * (bumps[(j % cells) * cells + (i % cells)] ?? 0);
  };
  const recess = Array.from({ length: rows + 1 }, () => wave(cells));
  const front = (i: number, k: number): number =>
    0.5 - WALL.recess * (k / rows) * (recess[k]?.[i % cells] ?? 0);
  const x = (i: number): number => i / cells - 0.5;
  const at = (i: number, j: number): Vec3 => [
    x(i),
    top(i, j),
    j === cells ? front(i, rows) : j / cells - 0.5,
  ];
  const face = (i: number, k: number): Vec3 => [x(i), (top(i, cells) * k) / rows, front(i, k)];

  const light: Vec3[] = [];
  const dark: Vec3[] = [];
  const fronts: Vec3[] = [];
  const sides: Vec3[] = [];
  for (let i = 0; i < cells; i += 1) {
    for (let j = 0; j < cells; j += 1) {
      const [a, b, c, d] = [at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)];
      for (const triangle of (i + j) % 2 === 0
        ? [
            [a, b, c],
            [a, c, d],
          ]
        : [
            [a, b, d],
            [b, c, d],
          ])
        (next() < 0.42 ? light : dark).push(...triangle);
    }
    for (let k = 0; k < rows; k += 1)
      fronts.push(...quad(face(i, k), face(i + 1, k), face(i + 1, k + 1), face(i, k + 1)));
    const foot = (p: Vec3): Vec3 => [p[0], 0, p[2]];
    const [n0, n1] = [at(i, 0), at(i + 1, 0)];
    sides.push(...quad(foot(n1), foot(n0), n0, n1));
    for (const e of [0, cells]) {
      const [p, q] = [at(e, i), at(e, i + 1)];
      sides.push(...(e === 0 ? quad(foot(p), foot(q), q, p) : quad(foot(q), foot(p), p, q)));
    }
  }
  return [
    facetPart(light, THEME.wallTrim),
    facetPart(dark, THEME.wallBody),
    facetPart(sides, COLORS.rockDark),
    {
      ...facetPart(fronts, THEME.wallBody),
      gradient: { axis: "y", from: COLORS.coneFoot, to: THEME.wallBody },
    },
  ];
}

/** The tiles of the Volcano Rim. Its levels have lava (the tile water), no road, gate or plank: those are bare rock. */
export const TILES: ThemeTiles = {
  surroundings: "lava",
  floorKind: "deck",
  walls: { back: 1.1, side: 0.65, front: 0.28 },
  floorHalf: 0.5,
  wallHalf: [0.5, 0.5],
  floor: basalt,
  wall: roughRock,
  road: () => basalt(false),
  gate: () => basalt(true),
  plank: () => [],
};
