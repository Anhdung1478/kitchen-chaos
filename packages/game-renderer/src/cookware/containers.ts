import { BufferGeometry, Float32BufferAttribute, type Object3D } from "three";
import { bakeParts, createPrng, linearRgb, recolor, type PartSpec } from "../geometry.js";
import type { ContainerId } from "../keys.js";
import type { RendererKit } from "../kit.js";
import type { ModelContext } from "../registry.js";
import { CHEF_STYLES, PALETTE, THEMES } from "../style/palette.js";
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
  // The lip is the plate's rim colour, so bowls and plates read as one set.
  const rim = lighten(THEMES["starter-kitchen"].accentA, 0.25);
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
      { r: wall(0.168), y: 0.168, color: w },
      { r: 0.27, y: 0.18, color: rim },
      { r: 0.255, y: 0.18, color: rim },
      { r: 0.2535, y: 0.175, color: inside },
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

/** The top 0.06 of a bowl wall, the only part of a nested bowl that shows: the blue band and the rim-coloured lip. */
function bowlRim(): BufferGeometry {
  const blue = CHEF_STYLES.blueberry.uniform;
  const rim = lighten(THEMES["starter-kitchen"].accentA, 0.25);
  return paintedLathe(
    [
      { r: 0.2533, y: 0.13, color: blue },
      { r: 0.2633, y: 0.16, color: blue },
      { r: 0.27, y: 0.18, color: rim },
    ],
    RIM_SEGMENTS,
  );
}

/** How far every vertex of a dirty piece moves towards grime: a flat, even dinginess, no noise patterns. */
const DIRTY_TINT = 0.3;

/** The leftovers on the inside floor, as fractions of the floor radius: [angle, distance, length, width, dark]. */
const SMEARS = [
  [0.4, 0.35, 0.42, 0.24, false],
  [2.6, 0.5, 0.3, 0.17, false],
  [4.4, 0.42, 0.2, 0.14, true],
] as const;

/**
 * The clean lathe tinted evenly towards grime, plus three flat smears (muted brown-green, one darker) and four crumbs
 * lying on the inside floor. Simple, deliberate shapes read as "dirty" at game scale; vertex noise across the long lathe
 * triangles read as warped shading instead.
 */
function dirtyOf(clean: BufferGeometry, kind: ContainerId, withExtras = true): BufferGeometry {
  const grime = linearRgb(PALETTE.grime);
  const stained = recolor(clean, (rgb) => [
    (rgb[0] ?? 0) + ((grime[0] ?? 0) - (rgb[0] ?? 0)) * DIRTY_TINT,
    (rgb[1] ?? 0) + ((grime[1] ?? 0) - (rgb[1] ?? 0)) * DIRTY_TINT,
    (rgb[2] ?? 0) + ((grime[2] ?? 0) - (rgb[2] ?? 0)) * DIRTY_TINT,
  ]);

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
  const smearParts = SMEARS.map(([angle, distance, length, width, dark], i): PartSpec => ({
    shape: { kind: "cylinder", radiusTop: 1, radiusBottom: 1, height: 1, radialSegments: 9 },
    color: dark ? PALETTE.smearDark : PALETTE.smear,
    position: [
      Math.cos(angle) * distance * floor.radius,
      floor.y + 0.002 + 0.0005 * i,
      Math.sin(angle) * distance * floor.radius,
    ],
    rotation: [0, angle + 1.2, 0],
    scale: [length * floor.radius, 0.003, width * floor.radius],
  }));
  return combine([stained, bakeParts([...smearParts, ...crumbParts])]);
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
