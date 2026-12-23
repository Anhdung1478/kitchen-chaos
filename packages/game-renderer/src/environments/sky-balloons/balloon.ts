import type { BufferGeometry } from "three";
import { deform, type PartSpec } from "../../geometry.js";
import { CAMERA_ELEVATION_DEG } from "../../scene/camera.js";
import type { LevelLayout, Vec3 } from "../../types.js";
import type { Basket } from "./baskets.js";
import { COLORS, type BalloonColors } from "./palette.js";
import { quads, type Quad } from "./quads.js";

/**
 * A balloon, its origin in the middle of its load ring. It leans away from the camera, so that the steep view shows
 * the whole pear shape and not only its crown.
 */
export const BALLOON = {
  radius: 1.35,
  /** From the load ring up to the middle of the envelope, and to its mouth, in radii. */
  middle: 1.85,
  mouth: 0.5,
  lean: Math.PI / 6,
  gores: 12,
  ring: { radius: 0.3, y: 2 },
  /** How far the envelope reaches over the grid's empty border, and how far a spar's end lies outside the grid. */
  over: 0.45,
  spar: 0.18,
  /** The room one takes on the screen: tiles across, and floor rows from the back of its crown to its load ring. */
  width: 2.8,
  rows: 4.4,
} as const;

/** What a thing's height adds to its place on the screen, in tiles of floor towards the back. */
const COT = 1 / Math.tan((CAMERA_ELEVATION_DEG * Math.PI) / 180);

export interface BalloonSpot {
  readonly side: "left" | "right" | "back";
  /** The middle of the load ring. */
  readonly ring: Vec3;
  /** The ends of the two spars under the basket, outside the grid, where the ropes are tied. */
  readonly ties: readonly [Vec3, Vec3];
  /** Where the spars leave the basket. */
  readonly roots: readonly [Vec3, Vec3];
}

/** Whether two balloons cover no common place on the screen: apart in x, or in the floor rows from crown to load ring. */
function apart(a: BalloonSpot, b: BalloonSpot): boolean {
  if (Math.abs(a.ring[0] - b.ring[0]) >= BALLOON.width) return true;
  const front = (spot: BalloonSpot): number => spot.ring[2] - spot.ring[1] * COT;
  return Math.abs(front(a) - front(b)) >= BALLOON.rows;
}

const SPAR_Y = -0.17;

/**
 * The spot of a basket's balloon on one side, its load ring `up` rows above the middle of the spars on the screen. The
 * balloon and its ropes stay beside or behind the grid. One at the back hangs `aside` tiles from the basket's middle.
 */
function spotAt(
  layout: LevelLayout,
  basket: Basket,
  side: BalloonSpot["side"],
  up = 1.5,
  aside = 0,
): BalloonSpot {
  const { radius, over, spar, ring } = BALLOON;
  if (side === "back") {
    const x = (basket.minX + basket.maxX) / 2;
    const tie = (dx: number): Vec3 => [x + dx, SPAR_Y, -spar];
    const root = (dx: number): Vec3 => [x + dx, SPAR_Y, basket.minZ + 0.3];
    return {
      side,
      ring: [x + aside, 1.02, -0.45],
      ties: [tie(-0.9), tie(0.9)],
      roots: [root(-0.9), root(0.9)],
    };
  }
  const left = side === "left";
  // As measured from the grid's left edge; the right side is its mirror image.
  const gap = left ? basket.minX : layout.width - basket.maxX;
  const reachIn = Math.min(over, gap - 0.35);
  const place = (inwards: number, y: number, z: number): Vec3 => [
    left ? inwards : layout.width - inwards,
    y,
    z,
  ];
  const near = basket.maxZ - 0.35;
  const far = Math.max(near - 1.7, basket.minZ + 0.35);
  return {
    side,
    ring: place(reachIn - radius, ring.y, (near + far) / 2 - up + ring.y * COT),
    ties: [place(-spar, SPAR_Y, far), place(-spar, SPAR_Y, near)],
    roots: [place(gap + 0.3, SPAR_Y, far), place(gap + 0.3, SPAR_Y, near)],
  };
}

/**
 * Where each basket's balloon hangs: on the side of the grid the basket is next to, on the other side if another
 * balloon is there, and behind the grid for a basket in the middle, moved aside there if another balloon is in its way.
 */
export function balloonSpots(layout: LevelLayout, baskets: readonly Basket[]): BalloonSpot[] {
  const spots: BalloonSpot[] = [];
  for (const basket of baskets) {
    const gaps = { left: basket.minX, right: layout.width - basket.maxX };
    const sides = (["left", "right"] as const)
      .filter((side) => gaps[side] <= 1.5)
      .sort((a, b) => gaps[a] - gaps[b]);
    const free = sides
      // Lower where a balloon already hangs above, to leave its ropes free.
      .map((side) => spotAt(layout, basket, side, spots.some((s) => s.side === side) ? 0.9 : 1.5))
      .find((spot) => spots.every((other) => apart(spot, other)));
    if (free !== undefined) {
      spots.push(free);
      continue;
    }
    // Half a tile further to one side or the other each time. There is always room at last: the balloons are few.
    let back = spotAt(layout, basket, "back");
    for (let step = 1; !spots.every((other) => apart(back, other)); step += 1) {
      const aside = Math.ceil(step / 2) * (step % 2 === 0 ? -0.5 : 0.5);
      back = spotAt(layout, basket, "back", 0, aside);
    }
    spots.push(back);
  }
  return spots;
}

/** Which of its two colours the cloth has at gore `i` and row `j`: a different pattern for each balloon. */
const PATTERNS: readonly ((i: number, j: number) => boolean)[] = [
  // Upright stripes.
  (i) => i % 2 === 0,
  // Rings.
  (_, j) => Math.floor(j / 2) % 2 === 0,
  // A spiral.
  (i, j) => (i + j) % 4 < 2,
  // Squares.
  (i, j) => (i + Math.floor(j / 2)) % 2 === 0,
];

/** The envelope's outline from its crown to its mouth: radius and height above the load ring. */
function outline(): (readonly [number, number])[] {
  const { radius: r, middle, mouth } = BALLOON;
  const round = (125 * Math.PI) / 180;
  const points: (readonly [number, number])[] = [];
  for (let k = 0; k <= 10; k += 1) {
    const a = (round * k) / 10;
    points.push([r * Math.sin(a), r * (middle + Math.cos(a))]);
  }
  const [x0, y0] = points[10] ?? [0, 0];
  for (let k = 1; k <= 4; k += 1) {
    const t = k / 4;
    points.push([x0 + (0.27 * r - x0) * t, y0 + (mouth * r - y0) * t]);
  }
  return points;
}

/** The envelope: the cloth of each colour as one part, every gore a little rounded. */
export function envelopeParts(pattern: number, colors: BalloonColors): PartSpec[] {
  const points = outline();
  const columns = BALLOON.gores * 2;
  const lists: Quad[][] = [[], []];
  const isMain = PATTERNS[pattern % PATTERNS.length] ?? (() => true);
  const at = (c: number, j: number): Vec3 => {
    const [r, y] = points[j] ?? [0, 0];
    const a = (c / columns) * Math.PI * 2;
    // The seams between the gores lie deeper than their middles.
    const bulge = c % 2 === 0 ? 0.97 : 1.02;
    return [r * bulge * Math.sin(a), y, r * bulge * Math.cos(a)];
  };
  for (let j = 0; j < points.length - 1; j += 1) {
    for (let c = 0; c < columns; c += 1) {
      const main = isMain(Math.floor(c / 2), j);
      lists[main ? 0 : 1]?.push([at(c, j + 1), at(c + 1, j + 1), at(c + 1, j), at(c, j)]);
    }
  }
  const smooth = (list: readonly Quad[]): BufferGeometry => deform(quads(list), (p) => p);
  return lists.map((list, i) => ({
    shape: { kind: "geometry", geometry: smooth(list) },
    color: i === 0 ? colors.main : colors.second,
  }));
}

/** A straight rope. */
function rope(from: Vec3, to: Vec3, radius = 0.028): PartSpec {
  return {
    shape: { kind: "tube", points: [from, to], radius, tubularSegments: 1, radialSegments: 5 },
    color: COLORS.rope,
  };
}

/** The load ring with the burner in it, and the lines from the ring to the envelope's mouth; not leaning. */
export function burnerParts(): PartSpec[] {
  const { radius: r, mouth, ring } = BALLOON;
  return [
    {
      shape: {
        kind: "torus",
        radius: ring.radius,
        tube: 0.04,
        radialSegments: 6,
        tubularSegments: 16,
      },
      color: COLORS.iron,
      rotation: [Math.PI / 2, 0, 0],
    },
    {
      shape: { kind: "roundedBox", size: [2 * ring.radius, 0.05, 0.06], radius: 0.01, segments: 1 },
      color: COLORS.iron,
    },
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.13,
        radiusBottom: 0.1,
        height: 0.16,
        radialSegments: 10,
      },
      color: COLORS.ironLight,
      position: [0, 0.08, 0],
    },
    ...[0, 1, 2, 3].map((i): PartSpec => {
      const a = ((i + 0.5) * Math.PI) / 2;
      return rope(
        [ring.radius * Math.sin(a), 0, ring.radius * Math.cos(a)],
        [0.26 * r * Math.sin(a), mouth * r + 0.02, 0.26 * r * Math.cos(a)],
        0.018,
      );
    }),
  ];
}

/** The ropes from the ends of the spars up to the load ring, with a knot at each end. In the world. */
export function ropeParts(spot: BalloonSpot): PartSpec[] {
  const [x, y, z] = spot.ring;
  const r = BALLOON.ring.radius;
  return spot.ties.flatMap((tie, i): PartSpec[] => {
    const across = i === 0 ? -r : r;
    // The ring leans with the balloon.
    const top: Vec3 =
      spot.side === "back"
        ? [x + across, y, z]
        : [x, y + across * Math.sin(BALLOON.lean), z + across * Math.cos(BALLOON.lean)];
    return [
      rope(tie, top),
      {
        shape: { kind: "icosahedron", radius: 0.075, detail: 0 },
        color: COLORS.rope,
        position: tie,
      },
    ];
  });
}

/** The two wooden spars that reach from under the basket out of the grid, lower than its floor. In the world. */
export function sparParts(spot: BalloonSpot): PartSpec[] {
  return spot.ties.map((tie, i): PartSpec => {
    const root = spot.roots[i] ?? tie;
    const size: Vec3 = [Math.abs(tie[0] - root[0]) + 0.09, 0.09, Math.abs(tie[2] - root[2]) + 0.09];
    return {
      shape: { kind: "roundedBox", size, radius: 0.02, segments: 1 },
      color: COLORS.rim,
      position: [(tie[0] + root[0]) / 2, SPAR_Y, (tie[2] + root[2]) / 2],
    };
  });
}

/** The burner's flame, its origin at its foot. */
export const FLAME: readonly PartSpec[] = [
  {
    shape: {
      kind: "lathe",
      points: [
        [0, 0],
        [0.09, 0.08],
        [0.06, 0.24],
        [0, 0.44],
      ],
      segments: 8,
    },
    color: COLORS.flame,
  },
  {
    shape: {
      kind: "lathe",
      points: [
        [0, -0.01],
        [0.1, 0.05],
        [0.06, 0.12],
        [0, 0.2],
      ],
      segments: 8,
    },
    color: COLORS.flameCore,
  },
];
