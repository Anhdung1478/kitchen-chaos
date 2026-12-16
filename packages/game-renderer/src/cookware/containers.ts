import { BufferGeometry, Float32BufferAttribute, type Object3D } from "three";
import { bakeParts, createPrng, linearRgb, recolor, type PartSpec } from "../geometry.js";
import type { ContainerId } from "../keys.js";
import type { RendererKit } from "../kit.js";
import type { ModelContext } from "../registry.js";
import { CHEF_STYLES, FOOD, PALETTE, THEMES } from "../style/palette.js";
import type { Vec3 } from "../types.js";
import { combine, lighten, modelMesh, paintedLathe } from "./common.js";

export const PLATE_ANCHORS = {
  contents: [
    [0, 0.025, 0],
    [0.12, 0.025, 0],
    [-0.12, 0.025, 0],
    [0, 0.025, 0.12],
    [0, 0.025, -0.12],
  ],
  contentScale: 0.6,
  liquidRadius: 0.2,
  liquidY: 0.026,
} as const;

export const BOWL_ANCHORS = {
  contents: [
    [0, 0.1, 0],
    [0.1, 0.13, 0],
    [-0.05, 0.13, 0.087],
    [-0.05, 0.13, -0.087],
  ],
  contentScale: 0.55,
  liquidRadius: 0.22,
  liquidY: 0.12,
} as const;

/** Where the grime goes: the flat inside bottom of each vessel. */
const FLOOR = {
  plate: { y: 0.0225, radius: 0.2 },
  bowl: { y: 0.035, radius: 0.11 },
} as const;

/**
 * 24 segments, not 32: a dirty stack (3 plates and a bowl, each with its crumbs and smear) has to fit the 2500
 * triangle item budget.
 */
const PLATE_SEGMENTS = 24;
const BOWL_SEGMENTS = 24;
const PLATE_BAND_EDGE = 0.2998;

/**
 * A painted lathe whose profile may repeat a point (a sharp tip): the repeated point gives each side of the tip its own
 * normal, and the zero-area triangles that the repeat makes are dropped again, so the triangle count is unchanged.
 */
function sharpLathe(points: Parameters<typeof paintedLathe>[0], segments: number): BufferGeometry {
  const lathe = paintedLathe(points, segments);
  const pos = lathe.getAttribute("position");
  const keep: number[] = [];
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const [ax, ay, az] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const ux = pos.getX(i + 1) - ax;
    const uy = pos.getY(i + 1) - ay;
    const uz = pos.getZ(i + 1) - az;
    const vx = pos.getX(i + 2) - ax;
    const vy = pos.getY(i + 2) - ay;
    const vz = pos.getZ(i + 2) - az;
    const cx = uy * vz - uz * vy;
    const cy = uz * vx - ux * vz;
    const cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz > 1e-14) keep.push(i, i + 1, i + 2);
  }
  if (keep.length === pos.count) return lathe;
  const out = new BufferGeometry();
  for (const name of ["position", "normal", "uv", "color"] as const) {
    const source = lathe.getAttribute(name);
    const size = source.itemSize;
    const data = new Float32Array(keep.length * size);
    keep.forEach((from, to) => {
      for (let k = 0; k < size; k += 1) data[to * size + k] = source.array[from * size + k] ?? 0;
    });
    out.setAttribute(name, new Float32BufferAttribute(data, size));
  }
  lathe.dispose();
  return out;
}

function plateClean(): BufferGeometry {
  const rim = lighten(THEMES["starter-kitchen"].accentA, 0.25);
  const w = PALETTE.white;
  // The rim band is a ring of vertices at radius >= 0.30; the pair 0.2995 / 0.30 makes its inner edge hard.
  const point = (r: number, y: number): { r: number; y: number; color: number } => ({
    r,
    y,
    color: r >= PLATE_BAND_EDGE ? rim : w,
  });
  return sharpLathe(
    [
      point(0, 0),
      point(0.26, 0.012),
      point(0.335, 0.05),
      point(0.335, 0.05),
      point(0.32, 0.055),
      point(0.3, 0.045),
      point(0.2995, 0.04475),
      point(0.26, 0.025),
      point(0, 0.022),
    ],
    PLATE_SEGMENTS,
  );
}

function bowlClean(): BufferGeometry {
  const blue = CHEF_STYLES.blueberry.uniform;
  const inside = lighten(PALETTE.cream, 0.5);
  const w = PALETTE.white;
  // The outside wall climbs from (0.25, 0.12) to (0.27, 0.18); the band is y 0.13 to 0.16 on it.
  const wall = (y: number): number => 0.25 + (0.02 * (y - 0.12)) / 0.06;
  return paintedLathe(
    [
      { r: 0, y: 0, color: w },
      { r: 0.12, y: 0, color: w },
      { r: 0.14, y: 0.015, color: w },
      { r: 0.25, y: 0.12, color: w },
      { r: wall(0.13), y: 0.13, color: blue },
      { r: wall(0.16), y: 0.16, color: blue },
      { r: 0.27, y: 0.18, color: w },
      { r: 0.255, y: 0.18, color: inside },
      { r: 0.235, y: 0.12, color: inside },
      { r: 0.13, y: 0.035, color: inside },
      { r: 0, y: 0.035, color: inside },
    ],
    BOWL_SEGMENTS,
  );
}

const RIM_SEGMENTS = 24;

/**
 * What shows of a plate once another sits on it: the outside of the rim, its tip and a strip of the inside. Pieces below
 * the top of a stack use this; its colours match plateClean so the top piece blends in.
 */
function plateRim(): BufferGeometry {
  const rim = lighten(THEMES["starter-kitchen"].accentA, 0.25);
  return sharpLathe(
    [
      { r: 0.24, y: 0, color: PALETTE.white },
      { r: 0.3, y: 0.034, color: rim },
      { r: 0.335, y: 0.05, color: rim },
      { r: 0.335, y: 0.05, color: rim },
      { r: 0.28, y: 0.035, color: PALETTE.white },
    ],
    RIM_SEGMENTS,
  );
}

/** The top 0.06 of a bowl wall, the only part of a nested bowl that shows: the blue band and the lip. */
function bowlRim(): BufferGeometry {
  const blue = CHEF_STYLES.blueberry.uniform;
  return paintedLathe(
    [
      { r: 0.2533, y: 0.13, color: blue },
      { r: 0.2633, y: 0.16, color: blue },
      { r: 0.27, y: 0.18, color: PALETTE.white },
    ],
    RIM_SEGMENTS,
  );
}

/** Smooth 3-D value noise on a small lattice filled from one seeded generator. */
function createNoise(seed: number): (x: number, y: number, z: number) => number {
  const size = 8;
  const next = createPrng(seed);
  const lattice = Array.from({ length: size ** 3 }, () => next());
  const at = (i: number, j: number, k: number): number =>
    lattice[
      (((i % size) + size) % size) * size * size +
        (((j % size) + size) % size) * size +
        (((k % size) + size) % size)
    ] ?? 0;
  const smooth = (t: number): number => t * t * (3 - 2 * t);
  return (x, y, z) => {
    const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
    const [u, v, w] = [smooth(x - i), smooth(y - j), smooth(z - k)];
    const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
    return lerp(
      lerp(lerp(at(i, j, k), at(i + 1, j, k), u), lerp(at(i, j + 1, k), at(i + 1, j + 1, k), u), v),
      lerp(
        lerp(at(i, j, k + 1), at(i + 1, j, k + 1), u),
        lerp(at(i, j + 1, k + 1), at(i + 1, j + 1, k + 1), u),
        v,
      ),
      w,
    );
  };
}

const NOISE_SCALE = 9;
const GRIME_SHARE = 0.35;
const GRIME_MIX = 0.7;
const CRUMB_START = 0.85;
const CRUMB_MIX = 0.6;

/**
 * The clean lathe with 35% of its surface mixed 70% towards grime and the top of the noise towards crumbs, plus four
 * crumbs and a sauce smear lying on the inside floor. The noise is ranked over the vertices, so "35%" and "above 0.85"
 * mean the share of the surface, not the raw noise value (value noise rarely leaves the middle of its range).
 */
function dirtyOf(clean: BufferGeometry, kind: ContainerId, withExtras = true): BufferGeometry {
  const noise = createNoise(51);
  const pos = clean.getAttribute("position");
  const raw = Array.from({ length: pos.count }, (_, i) =>
    noise(
      pos.getX(i) * NOISE_SCALE + 4,
      pos.getY(i) * NOISE_SCALE + 4,
      pos.getZ(i) * NOISE_SCALE + 4,
    ),
  );
  const sorted = [...raw].sort((a, b) => a - b);
  const rank = (value: number): number => {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((sorted[mid] ?? 0) < value) lo = mid + 1;
      else hi = mid;
    }
    return lo / sorted.length;
  };
  const grime = linearRgb(PALETTE.grime);
  const crumbs = linearRgb(PALETTE.crumbs);
  const mixed = (
    a: readonly number[],
    b: readonly number[],
    t: number,
  ): [number, number, number] => [
    (a[0] ?? 0) + ((b[0] ?? 0) - (a[0] ?? 0)) * t,
    (a[1] ?? 0) + ((b[1] ?? 0) - (a[1] ?? 0)) * t,
    (a[2] ?? 0) + ((b[2] ?? 0) - (a[2] ?? 0)) * t,
  ];
  const stained = recolor(clean, (rgb, _p, i) => {
    const r = rank(raw[i] ?? 0);
    let out: readonly number[] = rgb;
    if (r >= 1 - GRIME_SHARE) out = mixed(out, grime, GRIME_MIX);
    if (r >= CRUMB_START) out = mixed(out, crumbs, CRUMB_MIX);
    return [out[0] ?? 0, out[1] ?? 0, out[2] ?? 0];
  });

  if (!withExtras) return stained;
  const floor = FLOOR[kind];
  const next = createPrng(52);
  const crumbParts: PartSpec[] = Array.from({ length: 4 }, () => {
    const angle = next() * Math.PI * 2;
    const radius = floor.radius * (0.35 + 0.6 * next());
    return {
      shape: { kind: "icosahedron", radius: 0.015, detail: 0 },
      color: PALETTE.crumbs,
      position: [
        Math.cos(angle) * radius,
        floor.y + 0.006,
        Math.sin(angle) * radius,
      ] satisfies Vec3,
    };
  });
  const extras = bakeParts([
    ...crumbParts,
    {
      shape: { kind: "sphere", radius: 1, widthSegments: 8, heightSegments: 4 },
      color: FOOD["curry-block"].swirl,
      position: [floor.radius * 0.3, floor.y, -floor.radius * 0.1],
      rotation: [0, 0.5, 0],
      scale: [0.08, 0.01, 0.05],
    },
  ]);
  return combine([stained, extras]);
}

/** The cached plate: id "container:plate" or "container:plate:dirty". Shared with stations and dishes. */
export function plateGeometry(kit: RendererKit, dirty: boolean): BufferGeometry {
  return kit.geometries.get(dirty ? "container:plate:dirty" : "container:plate", () =>
    dirty ? dirtyOf(plateClean(), "plate") : plateClean(),
  );
}

/** The cached bowl: id "container:bowl" or "container:bowl:dirty". */
export function bowlGeometry(kit: RendererKit, dirty: boolean): BufferGeometry {
  return kit.geometries.get(dirty ? "container:bowl:dirty" : "container:bowl", () =>
    dirty ? dirtyOf(bowlClean(), "bowl") : bowlClean(),
  );
}

export function createPlate(ctx: ModelContext, dirty: boolean): Object3D {
  const { kit } = ctx;
  return modelMesh(
    ctx,
    plateGeometry(kit, dirty),
    dirty ? kit.materials.matte : kit.materials.glossy,
    { family: "container", anchors: PLATE_ANCHORS, footprint: [0.335, 0.335] },
  );
}

export function createBowl(ctx: ModelContext, dirty: boolean): Object3D {
  const { kit } = ctx;
  return modelMesh(
    ctx,
    bowlGeometry(kit, dirty),
    dirty ? kit.materials.matte : kit.materials.glossy,
    { family: "container", anchors: BOWL_ANCHORS, footprint: [0.27, 0.27] },
  );
}

/** The cheap geometry for the pieces of a stack below the top one: "container:plate:rim" or "container:plate:dirty:rim". */
export function plateRimGeometry(kit: RendererKit, dirty: boolean): BufferGeometry {
  return kit.geometries.get(dirty ? "container:plate:dirty:rim" : "container:plate:rim", () =>
    dirty ? dirtyOf(plateRim(), "plate", false) : plateRim(),
  );
}

export function bowlRimGeometry(kit: RendererKit, dirty: boolean): BufferGeometry {
  return kit.geometries.get(dirty ? "container:bowl:dirty:rim" : "container:bowl:rim", () =>
    dirty ? dirtyOf(bowlRim(), "bowl", false) : bowlRim(),
  );
}
