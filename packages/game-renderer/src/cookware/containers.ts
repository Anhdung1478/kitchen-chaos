import { BufferGeometry, Float32BufferAttribute, type Object3D } from "three";
import { bakeParts, createPrng, linearRgb, recolor, type PartSpec } from "../geometry.js";
import type { ContainerId } from "../keys.js";
import type { RendererKit } from "../kit.js";
import type { ModelContext } from "../registry.js";
import { CHEF_STYLES, PALETTE, THEMES } from "../style/palette.js";
import type { ColorValue, Vec3 } from "../types.js";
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
/** Plates and bowls are one set of white enamel with a fine line of this blue near the lip. */
const LINE = CHEF_STYLES.blueberry.hat;
/** The inside of a plate is a cooler white than its rim, so that rice, egg and bread stand off it. */
const FLOOR_WHITE = lighten(PALETTE.steel, 0.45);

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
  const w = PALETTE.white;
  return sharpLathe(
    [
      { r: 0, y: 0, color: w },
      { r: 0.26, y: 0.012, color: w },
      { r: 0.335, y: 0.05, color: w },
      { r: 0.335, y: 0.05, color: w },
      { r: 0.324, y: 0.055, color: w },
      // Two points a hair apart on each side of the line keep its edges hard.
      { r: 0.3235, y: 0.05476, color: LINE },
      { r: 0.306, y: 0.04645, color: LINE },
      { r: 0.3055, y: 0.04621, color: w },
      { r: 0.26, y: 0.025, color: FLOOR_WHITE },
      { r: 0, y: 0.022, color: FLOOR_WHITE },
    ],
    PLATE_SEGMENTS,
  );
}

/** The gap under each dish of a pile: the line that parts it from the next. */
const GAP = lighten(PALETTE.ink, 0.12);

/** The two kinds of bowl: what the outside, the band round it, the lip and the inside are painted with. */
interface BowlPaint {
  readonly outside: ColorValue;
  readonly band: ColorValue;
  readonly lip: ColorValue;
  readonly inside: ColorValue;
  /** The lip of a bowl with another in it: bright, because only what faces up is in the light. */
  readonly pileLip: ColorValue;
}

const BLUE_AND_WHITE: BowlPaint = {
  outside: PALETTE.white,
  band: CHEF_STYLES.blueberry.uniform,
  lip: LINE,
  inside: PALETTE.white,
  pileLip: PALETTE.white,
};
/** Dark outside, red inside. */
const LACQUER: BowlPaint = {
  outside: PALETTE.ink,
  band: PALETTE.ink,
  lip: PALETTE.ink,
  inside: THEMES["starter-kitchen"].accentA,
  pileLip: THEMES["starter-kitchen"].accentA,
};

function bowlOf({ outside, band, lip, inside }: BowlPaint): BufferGeometry {
  // The outside wall climbs from (0.25, 0.12) to (0.27, 0.18); the band is y 0.13 to 0.16 on it.
  const wall = (y: number): number => 0.25 + (0.02 * (y - 0.12)) / 0.06;
  return paintedLathe(
    [
      { r: 0, y: 0, color: outside },
      { r: 0.12, y: 0, color: outside },
      { r: 0.14, y: 0.015, color: outside },
      { r: 0.25, y: 0.12, color: outside },
      { r: wall(0.13), y: 0.13, color: band },
      { r: wall(0.16), y: 0.16, color: band },
      { r: wall(0.168), y: 0.168, color: outside },
      { r: 0.27, y: 0.18, color: lip },
      { r: 0.255, y: 0.18, color: lip },
      { r: 0.2535, y: 0.175, color: inside },
      { r: 0.235, y: 0.12, color: inside },
      { r: 0.13, y: 0.035, color: inside },
      { r: 0, y: 0.035, color: inside },
    ],
    BOWL_SEGMENTS,
  );
}

const bowlClean = (): BufferGeometry => bowlOf(BLUE_AND_WHITE);

/** Fewer than a whole dish has: at most a line or two of each shows, and a pile has many. */
const RIM_SEGMENTS = 20;

/** A ring of one colour from one point (radius, height) of a profile to the next. */
interface Band {
  readonly from: readonly [number, number];
  readonly to: readonly [number, number];
  readonly color: ColorValue;
}

/** Bands with hard edges and hard colours between them, bottom outside first. */
const bandsOf = (bands: readonly Band[]): BufferGeometry =>
  bakeParts(
    bands.map(({ from, to, color }) => ({
      shape: { kind: "lathe", points: [from, to], segments: RIM_SEGMENTS },
      color,
    })),
  );

/**
 * What shows of a plate once another sits on it: the outside, a bright lip, and the dark gap under the plate above.
 * Pieces below the top of a stack use this; the lip has the height of the full plate's.
 */
function plateRim(): BufferGeometry {
  const w = PALETTE.white;
  return bandsOf([
    { from: [0.24, 0], to: [0.335, 0.045], color: w },
    { from: [0.335, 0.045], to: [0.325, 0.055], color: w },
    { from: [0.325, 0.055], to: [0.27, 0.028], color: GAP },
  ]);
}

/** What shows of a bowl with another in it: the wall, the lip and the dark gap inside. */
function bowlRim({ band, pileLip }: BowlPaint): BufferGeometry {
  return bandsOf([
    { from: [0.247, 0.115], to: [0.269, 0.172], color: band },
    { from: [0.269, 0.172], to: [0.256, 0.18], color: pileLip },
    // Flatter than the camera looks down, so it closes the gap; steeper than the wall above, so it stays under it.
    { from: [0.256, 0.18], to: [0.13, 0.06], color: GAP },
  ]);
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

/** The cached dark bowl that ramen is served in, "container:bowl:lacquer" (and ":dirty"): the shape of the other one. */
export function lacquerBowlGeometry(kit: RendererKit, dirty = false): BufferGeometry {
  return kit.geometries.get(`container:bowl:lacquer${dirty ? ":dirty" : ""}`, () =>
    dirty ? dirtyOf(bowlOf(LACQUER), "bowl") : bowlOf(LACQUER),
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
    dirty ? dirtyOf(bowlRim(BLUE_AND_WHITE), "bowl", false) : bowlRim(BLUE_AND_WHITE),
  );
}

/** The rim of a ramen bowl in a stack, "container:bowl:lacquer:rim" (and ":dirty:rim"). */
export function lacquerRimGeometry(kit: RendererKit, dirty = false): BufferGeometry {
  return kit.geometries.get(`container:bowl:lacquer${dirty ? ":dirty" : ""}:rim`, () =>
    dirty ? dirtyOf(bowlRim(LACQUER), "bowl", false) : bowlRim(LACQUER),
  );
}
