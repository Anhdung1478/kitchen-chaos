import { IcosahedronGeometry, type BufferGeometry } from "three";
import { deform, type PartSpec } from "../../geometry.js";
import { createPrng } from "../../prng.js";
import { mix } from "../../stations/shared.js";
import type { LevelLayout, Vec3 } from "../../types.js";
import { facetPart, quad, type Flat } from "./facets.js";
import { LAVA } from "./lava.js";
import { COLORS } from "./palette.js";
import type { RingCell, Side } from "./ring.js";

/** A lump of rock of about radius 1, 20 facets, the same for the same seed. */
export function lump(seed: number): BufferGeometry {
  const next = createPrng(seed);
  // One push for each corner, whichever facets meet in it.
  const pushes = new Map<string, number>();
  return deform(new IcosahedronGeometry(1, 0), ([x, y, z]): Vec3 => {
    const key = [x, y, z].map((v) => v.toFixed(3)).join();
    const push = pushes.get(key) ?? 0.75 + 0.35 * next();
    pushes.set(key, push);
    return [x * push, y * push, z * push];
  });
}

/** How far a boulder may rise over its wall: in front, no further than hides the wall itself. */
const BOULDER = { back: 0.34, front: 0.1, left: 0.24, right: 0.24 } as const;

/** Boulders on the wall, sunk in it, so that the ridge is never the same twice. */
export function boulderParts(boulders: readonly RingCell[]): PartSpec[] {
  return boulders.map(({ x, z, top, side }): PartSpec => {
    const next = createPrng(1000 + 40 * Math.floor(z) + Math.floor(x));
    const rise = BOULDER[side] * (0.7 + 0.3 * next());
    const wide = 0.32 + 0.12 * next();
    return {
      shape: { kind: "geometry", geometry: lump(100 + Math.floor(next() * 7)) },
      color: mix(COLORS.rock, COLORS.rockLight, next()),
      position: [x + 0.12 * (next() - 0.5), top - 0.08, z],
      rotation: [0, next() * Math.PI * 2, 0],
      scale: [wide, rise + 0.08, wide * 0.9],
    };
  });
}

/** A six-sided basalt column with its foot in the lava, red there. */
function column(x: number, z: number, radius: number, top: number, turn: number): PartSpec[] {
  const bottom = LAVA.y - 0.05;
  const rim = radius * 0.92;
  const corner = (i: number): Vec3 => {
    const a = turn + (i / 6) * Math.PI * 2 + Math.PI / 2;
    return [x + rim * Math.cos(a), top, z - rim * Math.sin(a)];
  };
  return [
    {
      shape: {
        kind: "cylinder",
        radiusTop: rim,
        radiusBottom: radius,
        height: top - bottom,
        radialSegments: 6,
        openEnded: true,
      },
      color: COLORS.rockDark,
      gradient: { axis: "y", from: COLORS.heat, to: COLORS.rockDark },
      position: [x, (top + bottom) / 2, z],
      rotation: [0, turn, 0],
    },
    facetPart(
      [1, 2, 3, 4].flatMap((i) => [corner(0), corner(i), corner(i + 1)]),
      COLORS.rock,
    ),
  ];
}

/**
 * Clusters of basalt columns out in the lava: tall ones left and right, low ones in front, where nothing may rise
 * between the camera and the kitchen, and a far ridge behind for screens that show more than the kitchen.
 */
export function columnParts(layout: LevelLayout): Record<Side, PartSpec[]> {
  const { width, height } = layout;
  const next = createPrng(91);
  const parts: Record<Side, PartSpec[]> = { back: [], front: [], left: [], right: [] };
  const cluster = (side: Side, cx: number, cz: number, count: number, tallest: number): void => {
    for (let i = 0; i < count; i += 1) {
      const a = i * 2.4;
      const r = 0.3 * Math.sqrt(i);
      const top = tallest * (1 - 0.75 * Math.sqrt(i / count)) * (0.8 + 0.2 * next());
      parts[side].push(
        ...column(cx + r * Math.cos(a), cz + r * Math.sin(a), 0.23 + 0.05 * next(), top, next()),
      );
    }
  };
  for (const side of ["left", "right"] as const) {
    const out = (d: number): number => (side === "left" ? -d : width + d);
    const shift = side === "left" ? 0 : 0.05;
    cluster(side, out(1.7), height * (0.2 + shift), 11, 1.3);
    cluster(side, out(2.5), height * (0.62 - 2 * shift), 8, 0.9);
    cluster(side, out(1.3), height * (0.95 - shift), 6, 0.5);
    cluster(side, out(4.6), height * (0.4 + 4 * shift), 12, 1.6);
  }
  cluster("front", width * 0.18, height + 1.5, 6, 0.28);
  cluster("front", width * 0.8, height + 1.7, 7, 0.3);
  for (let i = 0; i < 7; i += 1) {
    const at = (i / 6 - 0.5) * (width + 14) + width / 2;
    cluster("back", at, -6.5 - 1.5 * next(), 7, 1.4 + next());
  }
  return parts;
}

/** The cracks: width at the start, height over the floor (it counts as flat), length of a step, and how many cells. */
const CRACK = { width: 0.034, y: 0.0008, step: 0.24, steps: 8, share: 0.16 } as const;

/**
 * Thin dim cracks that wander over the floor, thinning out, never over lava or a wall. They lie flat on the tiles, so
 * that no two parts of the floor are alike.
 */
export function crackParts(layout: LevelLayout): PartSpec[] {
  const { width, height, tiles } = layout;
  const next = createPrng(101);
  const near = [-0.04, 0.04];
  const onFloor = ([x, z]: Flat): boolean =>
    near.every((dx) =>
      near.every((dz) => tiles[Math.floor(z + dz) * width + Math.floor(x + dx)] === "floor"),
    );
  const points: Vec3[] = [];
  const wander = (from: Flat, heading: number, steps: number, wide: number): void => {
    let at = from;
    let angle = heading;
    let edge: readonly [Vec3, Vec3] | null = null;
    for (let i = 0; i <= steps; i += 1) {
      const half = (wide / 2) * (1 - i / steps);
      const [dx, dz] = [-Math.sin(angle) * half, Math.cos(angle) * half];
      const now: readonly [Vec3, Vec3] = [
        [at[0] + dx, CRACK.y, at[1] + dz],
        [at[0] - dx, CRACK.y, at[1] - dz],
      ];
      if (edge !== null) points.push(...quad(edge[0], now[0], now[1], edge[1]));
      edge = now;
      if (i === 3 && steps === CRACK.steps && next() < 0.6)
        wander(at, angle + (next() < 0.5 ? 0.9 : -0.9), 4, half * 1.8);
      angle += (next() - 0.5) * 1.5;
      const step: Flat = [
        at[0] + CRACK.step * Math.cos(angle),
        at[1] + CRACK.step * Math.sin(angle),
      ];
      if (!onFloor(step)) return;
      at = step;
    }
  };
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const [roll, dx, dz, heading] = [next(), next(), next(), next() * Math.PI * 2];
      const from: Flat = [x + 0.2 + 0.6 * dx, y + 0.2 + 0.6 * dz];
      if (roll < CRACK.share && onFloor(from)) wander(from, heading, CRACK.steps, CRACK.width);
    }
  }
  return points.length > 0 ? [facetPart(points, COLORS.crack)] : [];
}
