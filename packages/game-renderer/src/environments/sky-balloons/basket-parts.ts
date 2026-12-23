import type { PartSpec } from "../../geometry.js";
import { boxFaces, darken } from "../../stations/shared.js";
import type { LevelLayout } from "../../types.js";
import type { Basket } from "./baskets.js";
import { FLOOR_DEPTH } from "./floor.js";
import { COLORS, type BalloonColors } from "./palette.js";
import { quads, type Quad } from "./quads.js";

/**
 * What the environment adds to the floor tiles so that they read as hanging baskets. All of it is flat on the floor or
 * below it: nothing of a basket stands up in the play field but its corner blocks (floor.ts).
 */
export const BASKET = {
  /** The flat wooden rim on the floor's edge: its width and height. */
  rim: { width: 0.09, y: 0.0009 },
  /** The side under the floor: how deep it hangs, and how far it tapers. */
  hull: { depth: 1.05, taper: 0.16, courses: 5, piece: 0.5 },
  /** The striped cloth round the side, in the colours of the basket's balloon. */
  cloth: { depth: 0.42, out: 0.03, flag: 0.5 },
  bag: { every: 2, width: 0.2, height: 0.3, y: -0.72 },
} as const;

type Edge = readonly [dx: number, dy: number];
const EDGES: readonly Edge[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

const keyOf = (x: number, y: number): string => `${x},${y}`;

const cellsOf = (basket: Basket): Set<string> =>
  new Set([...basket.floor, ...basket.walls].map(([x, y]) => keyOf(x, y)));

/** The flat box along one edge of the cell (x, y), inside the cell. */
function edgeStrip(x: number, y: number, [dx, dy]: Edge, width: number, color: number): PartSpec {
  const x0 = dx > 0 ? x + 1 - width : x;
  const x1 = dx < 0 ? x + width : x + 1;
  const z0 = dy > 0 ? y + 1 - width : y;
  const z1 = dy < 0 ? y + width : y + 1;
  const top = BASKET.rim.y;
  return {
    shape: {
      kind: "geometry",
      geometry: boxFaces([x0, top - 0.02, z0], [x1, top, z1], ["py"]),
    },
    color,
  };
}

/** The wooden rim on every open edge, and a pale sill where a plank can come to rest. */
function rimParts(layout: LevelLayout, basket: Basket): PartSpec[] {
  const own = cellsOf(basket);
  const parts: PartSpec[] = [];
  for (const [x, y] of basket.floor) {
    for (const edge of EDGES) {
      const nx = x + edge[0];
      const ny = y + edge[1];
      if (own.has(keyOf(nx, ny))) continue;
      const inGrid = nx >= 0 && ny >= 0 && nx < layout.width && ny < layout.height;
      const landing = inGrid && layout.tiles[ny * layout.width + nx] === "plank";
      parts.push(
        landing
          ? edgeStrip(x, y, edge, BASKET.rim.width * 1.4, COLORS.landing)
          : edgeStrip(x, y, edge, BASKET.rim.width, COLORS.rim),
      );
    }
  }
  return parts;
}

/** A run of cells whose south edge is open: from x0 to x1 at depth z. */
export interface SouthRun {
  readonly x0: number;
  readonly x1: number;
  readonly z: number;
}

/** The south edges of a basket: the only sides of it that the game's camera sees. */
export function southRuns(basket: Basket): SouthRun[] {
  const own = cellsOf(basket);
  const runs: SouthRun[] = [];
  for (let y = basket.minZ; y < basket.maxZ; y += 1) {
    let from: number | null = null;
    for (let x = basket.minX; x <= basket.maxX; x += 1) {
      const open = own.has(keyOf(x, y)) && !own.has(keyOf(x, y + 1));
      if (open && from === null) from = x;
      if (!open && from !== null) {
        runs.push({ x0: from, x1: x, z: y + 1 });
        from = null;
      }
    }
  }
  return runs;
}

/** The woven side under one run, tapering downwards, with a beam at its top and its foot. */
function hullParts({ x0, x1, z }: SouthRun): PartSpec[] {
  const { depth, taper, courses, piece } = BASKET.hull;
  const top = -FLOOR_DEPTH;
  const lists: Quad[][] = Array.from({ length: courses * 2 }, () => []);
  const columns = Math.round((x1 - x0) / piece);
  /** The point at `u` (0 to 1 along the run) and `v` (0 at the top to 1 at the foot). */
  const at = (u: number, v: number): readonly [number, number, number] => [
    x0 + taper * v + u * (x1 - x0 - 2 * taper * v),
    top - v * depth,
    z - taper * v,
  ];
  for (let r = 0; r < courses; r += 1) {
    for (let c = 0; c < columns; c += 1) {
      const [u0, u1] = [c / columns, (c + 1) / columns];
      const [v0, v1] = [r / courses, (r + 1) / courses];
      lists[r * 2 + ((r + c) % 2)]?.push([at(u0, v1), at(u1, v1), at(u1, v0), at(u0, v0)]);
    }
  }
  const parts = lists.map((list, i): PartSpec => {
    // Darker towards the foot, as the light from above fades.
    const deep = (0.3 * Math.floor(i / 2)) / courses;
    return {
      shape: { kind: "geometry", geometry: quads(list) },
      color: darken(i % 2 === 0 ? COLORS.hullLight : COLORS.hullDark, deep),
    };
  });
  const foot = top - depth;
  return [
    ...parts,
    {
      shape: {
        kind: "geometry",
        geometry: boxFaces([x0, top, z - 0.04], [x1, -0.02, z + 0.015], ["pz", "py", "px", "nx"]),
      },
      color: COLORS.rim,
    },
    {
      shape: {
        kind: "geometry",
        geometry: boxFaces(
          [x0 + taper, foot - 0.08, z - taper - 0.06],
          [x1 - taper, foot + 0.02, z - taper + 0.03],
          ["pz", "py", "px", "nx"],
        ),
      },
      color: darken(COLORS.rim, 0.2),
    },
  ];
}

/** The striped cloth over the top of the side: flags with a round hem, in turn in the balloon's two colours. */
function clothParts({ x0, x1, z }: SouthRun, colors: BalloonColors): PartSpec[] {
  const { depth, out, flag } = BASKET.cloth;
  const top = -FLOOR_DEPTH + 0.02;
  const face = z + out;
  const lists: Quad[][] = [[], []];
  const count = Math.round((x1 - x0) / flag);
  const steps = 4;
  for (let i = 0; i < count; i += 1) {
    const a = x0 + i * flag;
    const hem = (t: number): number => top - depth * (0.55 + 0.45 * Math.sin(Math.PI * t));
    for (let k = 0; k < steps; k += 1) {
      const t0 = k / steps;
      const t1 = (k + 1) / steps;
      lists[i % 2]?.push([
        [a + t0 * flag, hem(t0), face],
        [a + t1 * flag, hem(t1), face],
        [a + t1 * flag, top, face],
        [a + t0 * flag, top, face],
      ]);
    }
  }
  return lists.map((list, i) => ({
    shape: { kind: "geometry", geometry: quads(list) },
    color: i === 0 ? colors.main : colors.second,
  }));
}

/** Sandbags hanging on the side below the cloth. */
function bagParts({ x0, x1, z }: SouthRun): PartSpec[] {
  const { every, width, height, y } = BASKET.bag;
  const count = Math.floor((x1 - x0) / every);
  const step = (x1 - x0) / Math.max(count, 1);
  return Array.from({ length: count }, (_, i): PartSpec[] => {
    const x = x0 + (i + 0.5) * step;
    return [
      {
        shape: { kind: "sphere", radius: width / 2, widthSegments: 8, heightSegments: 6 },
        color: COLORS.sandbag,
        scale: [1, height / width, 0.8],
        position: [x, y, z + 0.02],
      },
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.05,
          radiusBottom: 0.035,
          height: 0.07,
          radialSegments: 6,
        },
        color: COLORS.sandbagTie,
        position: [x, y + height / 2 + 0.01, z + 0.02],
      },
    ];
  }).flat();
}

/** Everything of one basket that lies on or below its floor. */
export function basketParts(
  layout: LevelLayout,
  basket: Basket,
  colors: BalloonColors,
): PartSpec[] {
  return [
    ...rimParts(layout, basket),
    ...southRuns(basket).flatMap((run) => [
      ...hullParts(run),
      ...clothParts(run, colors),
      ...bagParts(run),
    ]),
  ];
}

/** Two things that lie on the corner blocks: a coil of rope, and a sandbag kept ready. Origin on the block's top. */
export const COIL: readonly PartSpec[] = [0, 1].map((i) => ({
  shape: {
    kind: "torus",
    radius: 0.19 - 0.04 * i,
    tube: 0.045,
    radialSegments: 6,
    tubularSegments: 14,
  },
  color: COLORS.rope,
  rotation: [Math.PI / 2, 0, 0],
  position: [0, 0.03 + 0.07 * i, 0],
}));
export const SPARE_BAG: readonly PartSpec[] = [
  {
    shape: { kind: "sphere", radius: 0.2, widthSegments: 10, heightSegments: 7 },
    color: COLORS.sandbag,
    scale: [1.1, 0.65, 0.85],
    position: [0, 0.1, 0],
  },
  {
    shape: {
      kind: "cylinder",
      radiusTop: 0.07,
      radiusBottom: 0.04,
      height: 0.08,
      radialSegments: 7,
    },
    color: COLORS.sandbagTie,
    position: [0, 0.24, 0],
  },
];
