import type { PartSpec } from "../geometry.js";
import type { StationType } from "../keys.js";
import { PALETTE } from "../style/palette.js";
import type { Vec3 } from "../types.js";
import { arc, roundedRect, type Layer } from "./shared.js";

type Point = readonly [number, number];
type Outline = readonly Point[];

/**
 * Centres an outline on its bounding box and scales it so its larger side spans exactly 1 ([-0.5, 0.5]), rounded to
 * 1e-4 so the table is stable text.
 */
function normalise(points: readonly Point[]): Outline {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const round = (v: number): number => Math.round(v * 1e4) / 1e4;
  return points.map(([x, y]) => [round((x - cx) / span), round((y - cy) / span)] as const);
}

function rotate(points: readonly Point[], angle: number): Point[] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return points.map(([x, y]) => [x * c - y * s, x * s + y * c] as const);
}

/** Quadratic Bezier from p0 to p2 through control p1, `steps` segments, p0 left out. */
function bezier(p0: Point, p1: Point, p2: Point, steps: number): Point[] {
  return Array.from({ length: steps }, (_, k) => {
    const t = (k + 1) / steps;
    const a = (1 - t) * (1 - t);
    const b = 2 * (1 - t) * t;
    const c = t * t;
    return [a * p0[0] + b * p1[0] + c * p2[0], a * p0[1] + b * p1[1] + c * p2[1]] as const;
  });
}

/**
 * Holes are cut through a narrow slit from the outer edge (the outline stays one simple polygon, as the table's type
 * asks). SLIT is its width in outline units: a few thousandths of a world unit on the decal, never seen.
 */
const SLIT = 0.008;

/** A kitchen knife leaning up to the right: a rounded handle, a bolster notch and a blade with a curved belly. */
function knife(): Outline {
  const flat: Point[] = [
    ...arc(-0.44, 0, 0.065, Math.PI / 2, (3 * Math.PI) / 2, 4),
    [-0.17, -0.065],
    [-0.17, -0.035],
    [-0.12, -0.035],
    [-0.12, -0.12],
    [0.08, -0.12],
    [0.26, -0.095],
    [0.4, -0.04],
    [0.5, 0.06],
    [0.5, 0.1],
    [-0.12, 0.1],
    [-0.12, 0.035],
    [-0.17, 0.035],
    [-0.17, 0.065],
  ];
  return normalise(rotate(flat, (35 * Math.PI) / 180));
}

/** A flame with a tongue on the left and a teardrop cut out of its heart. */
function flame(): Outline {
  const tip: Point = [0.04, 0.5];
  const outerRight: Point[] = [
    ...bezier(tip, [0.36, 0.12], [0.3, -0.22], 5),
    ...arc(0, -0.22, 0.3, 0, -Math.PI / 2 + 0.07, 5).slice(1),
  ];
  const outerLeft: Point[] = [
    ...arc(0, -0.22, 0.3, -Math.PI / 2 - 0.07, -Math.PI, 5),
    ...bezier([-0.3, -0.22], [-0.33, 0.02], [-0.22, 0.16], 3),
    ...bezier([-0.22, 0.16], [-0.17, 0.04], [-0.08, 0.06], 2),
    ...bezier([-0.08, 0.06], [-0.06, 0.32], tip, 4).slice(0, -1),
  ];
  // The heart: a small teardrop, walked clockwise (a hole), entered and left through the slit at the bottom.
  const heartTip: Point = [0.01, 0.1];
  const heartRight: Point[] = [
    ...bezier(heartTip, [0.15, -0.08], [0.13, -0.24], 4),
    ...arc(0, -0.24, 0.13, 0, -Math.PI / 2 + 0.12, 3).slice(1),
  ];
  const heartLeft: Point[] = [
    ...arc(0, -0.24, 0.13, -Math.PI / 2 - 0.12, -Math.PI, 3),
    ...bezier([-0.13, -0.24], [-0.14, -0.08], heartTip, 4).slice(0, -1),
  ];
  const half = SLIT / 2;
  const points: Point[] = [
    tip,
    ...outerLeft.reverse(),
    [-half, -0.52],
    [-half, -0.37],
    ...heartLeft,
    heartTip,
    ...heartRight,
    [half, -0.37],
    [half, -0.52],
    ...outerRight.reverse(),
  ];
  return normalise(points);
}

/** Three wavy heat lines rising from a grate bar. */
function heatLines(): Outline {
  const barTop = -0.3;
  const bottom = -0.5;
  const top = 0.5;
  const half = 0.055;
  const wave = (x: number, y: number): number =>
    x + 0.07 * Math.sin(((y - barTop) / (top - barTop)) * Math.PI * 2.2);
  const steps = 10;
  const ys = Array.from({ length: steps + 1 }, (_, i) => barTop + ((top - barTop) * i) / steps);
  const line = (x: number): Point[] => [
    ...ys.map((y) => [wave(x, y) + half, y] as const),
    ...[...ys].reverse().map((y) => [wave(x, y) - half, y] as const),
  ];
  return normalise([
    [-0.46, bottom],
    [0.46, bottom],
    [0.46, barTop],
    ...line(0.3),
    ...line(0),
    ...line(-0.3),
    [-0.46, barTop],
  ]);
}

/** A droplet: a round bottom and straight sides meeting in a point at the top. */
function droplet(): Outline {
  const r = 0.31;
  const cy = -0.17;
  const tip: Point = [0, 0.5];
  // The sides touch the circle where the radius makes this angle with the vertical.
  const side = Math.acos(r / (tip[1] - cy));
  return normalise([tip, ...arc(0, cy, r, Math.PI / 2 + side, (5 * Math.PI) / 2 - side, 16)]);
}

/** A plate from above: a thick ring. */
function ring(): Outline {
  const half = SLIT / 2;
  const outer = 0.5;
  const inner = 0.29;
  const gapOuter = Math.asin(half / outer);
  const gapInner = Math.asin(half / inner);
  const bottom = -Math.PI / 2;
  return normalise([
    ...arc(0, 0, outer, bottom + gapOuter, bottom + 2 * Math.PI - gapOuter, 28),
    ...arc(0, 0, inner, bottom + 2 * Math.PI - gapInner, bottom + gapInner, 20),
  ]);
}

/** A bowl from the side: a flat rim on a half circle, standing on a foot. */
function bowl(): Outline {
  const r = 0.5;
  const rimY = 0.14;
  const foot = 0.17;
  const footBottom = -0.5;
  const footAngle = Math.asin(foot / r);
  return normalise([
    [-r, rimY],
    ...arc(0, rimY, r, Math.PI, (3 * Math.PI) / 2 - footAngle, 8).slice(1),
    [-foot, footBottom],
    [foot, footBottom],
    ...arc(0, rimY, r, (3 * Math.PI) / 2 + footAngle, 2 * Math.PI, 8),
  ]);
}

/** A plate standing in a rack: a disc between two posts on a bar. */
function rackedPlate(): Outline {
  const [half, post, bar] = [0.5, 0.1, 0.12];
  const bottom = -0.42;
  const floor = bottom + bar;
  const top = floor + 0.36;
  const r = 0.31;
  const cy = floor + 0.29;
  // The disc sinks into the bar: its outline starts and ends where it meets the bar's top.
  const side = Math.acos((cy - floor) / r);
  return normalise([
    [-half, bottom],
    [half, bottom],
    [half, top],
    [half - post, top],
    [half - post, floor],
    ...arc(0, cy, r, -Math.PI / 2 + side, (3 * Math.PI) / 2 - side, 20),
    [-half + post, floor],
    [-half + post, top],
    [-half, top],
  ]);
}

/** An arrow pointing down. */
function downArrow(): Outline {
  return normalise([
    [-0.13, 0.5],
    [-0.13, 0.02],
    [-0.4, 0.02],
    [0, -0.5],
    [0.4, 0.02],
    [0.13, 0.02],
    [0.13, 0.5],
  ]);
}

/** A five-pointed star, point up. */
function star(): Outline {
  return normalise(
    Array.from({ length: 10 }, (_, i) => {
      const r = i % 2 === 0 ? 0.5 : 0.21;
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      return [r * Math.cos(a), r * Math.sin(a)] as const;
    }),
  );
}

/** An X: two crossed bars. */
function cross(): Outline {
  const w = 0.12;
  const e = 0.5;
  // Each bar's edges are 2k from its diagonal along an axis; its square end is cut across the bar.
  const k = w * Math.SQRT1_2;
  const reach = e - 2 * k;
  return normalise([
    [0, 2 * k],
    [reach, e],
    [e, reach],
    [2 * k, 0],
    [e, -reach],
    [reach, -e],
    [0, -2 * k],
    [-reach, -e],
    [-e, -reach],
    [-2 * k, 0],
    [-e, reach],
    [-reach, e],
  ]);
}

/**
 * The icon of each station type as one simple polygon normalised to [-0.5, 0.5] (larger side exactly 1), or null for
 * the counter and the crate, which carry no icon. Holes (the flame's heart, the plate's middle) are cut through a
 * slit too narrow to see.
 */
export const STATION_ICON_OUTLINES: Readonly<Record<StationType, Outline | null>> = {
  counter: null,
  crate: null,
  board: knife(),
  stove: flame(),
  grill: heatLines(),
  sink: droplet(),
  "dish-rack": rackedPlate(),
  "plate-stack": ring(),
  "bowl-stack": bowl(),
  "dirty-return": downArrow(),
  "serving-window": star(),
  trash: cross(),
};

/**
 * Icon sizes in world units. The brief's 0.16 symbol on a 0.22 backing came out 11 x 6 pixels at 70 pixels per tile
 * (the front is seen at 55 degrees, so it shows 0.57 of its height): too small to tell a knife from a flame. The
 * symbol is 0.28 on a 0.36 backing, which fills the front between the toe kick and the slab.
 */
export const ICON = {
  /** Width of the symbol's larger side. */
  symbol: 0.28,
  symbolDepth: 0.012,
  backing: 0.36,
  backingDepth: 0.02,
  /** How far the backing stands proud of the surface it is placed on. */
  backingProud: 0.01,
  /** Default height of the icon centre on a counter front. */
  y: 0.3,
} as const;

/**
 * The icon decal of `type`, facing +z: an ink rounded square standing `backingProud` in front of `surfaceZ` (and as
 * deep again into it, so it never floats) with the white extruded symbol on it. `scale` scales both. Null outline
 * (counter, crate): no parts.
 */
export function iconParts(
  type: StationType,
  centre: { readonly x?: number; readonly y: number; readonly surfaceZ: number },
  scale = 1,
  /** Extra depth into the surface, for a curved surface behind the backing. */
  embed = 0,
): PartSpec[] {
  const outline = STATION_ICON_OUTLINES[type];
  if (outline === null) return [];
  const x = centre.x ?? 0;
  const backingSize = ICON.backing * scale;
  const depth = ICON.backingProud + ICON.backingDepth / 2 + embed;
  const front = centre.surfaceZ + ICON.backingProud;
  const backing: PartSpec = {
    shape: {
      kind: "extrude",
      outline: roundedRect(backingSize, backingSize, 0.05 * scale, 3),
      depth,
    },
    color: PALETTE.ink,
    position: [x, centre.y, front - depth] as Vec3,
  };
  const symbol: PartSpec = {
    shape: {
      kind: "extrude",
      outline: outline.map(([px, py]) => [px * ICON.symbol * scale, py * ICON.symbol * scale]),
      depth: ICON.symbolDepth * scale,
    },
    color: PALETTE.white,
    position: [x, centre.y, front] as Vec3,
  };
  return [backing, symbol];
}

/** The icon as its own mesh, "icon": matte, not outlined (a decal), so a view can hide it to judge silhouettes. */
export function iconLayer(
  type: StationType,
  centre: { readonly x?: number; readonly y: number; readonly surfaceZ: number },
  scale = 1,
  embed = 0,
): Layer {
  return {
    name: "icon",
    material: "matte",
    outline: false,
    parts: () => iconParts(type, centre, scale, embed),
  };
}
