import type { BufferGeometry } from "three";
import {
  clamp01,
  lerp,
  merge,
  mix,
  place,
  recoloured,
  relight,
  trianglesOf,
  type Light,
  type Rgb,
  type V3,
} from "../paint";
import { CAMERA_ELEVATION_DEG } from "../scene/camera";
import type { DishComponentName } from "./table";

/**
 * How a piece of a dish takes the painter's light: dry (raw vegetables), glazed (what is cooked), or wet (a sauce).
 * It is baked into the colours; in the kitchen's light the whole dish is one glossy mesh.
 */
export type Finish = "dry" | "glazed" | "wet";
/** The painter's light of a dish on each finish, where it is not the usual one. */
export type Lights = Partial<Record<Finish, Light>>;

/** A piece of a dish: painted geometry, not yet lit, in the place where it lies, and the component it shows. */
export interface Part {
  readonly component: DishComponentName;
  readonly finish: Finish;
  readonly geometry: BufferGeometry;
  /**
   * Keeps its faces that look down, which nobody sees and every other part loses: shadows are drawn from the faces
   * turned away from the light, so what casts a shadow that is seen needs some.
   */
  readonly shades?: boolean;
}
export const part = (
  component: DishComponentName,
  finish: Finish,
  ...pieces: readonly BufferGeometry[]
): Part => ({ component, finish, geometry: merge(pieces) });

/** A plain underside for a piece of a dish whose shadow is seen: few triangles, looking down. */
export const shade = (...of: Parameters<typeof part>): Part => ({ ...part(...of), shades: true });

/** A named place in a dish. A topping is built round the origin and then put into the slot it is given. */
export interface Slot {
  readonly at: V3;
  /** Turned about the vertical, and tipped towards the player, in radians. */
  readonly yaw?: number;
  readonly tip?: number;
  readonly size?: number;
}
export const into = (slot: Slot, geometry: BufferGeometry): BufferGeometry =>
  place(place(geometry, { rotation: [slot.tip ?? 0, 0, 0], scale: slot.size ?? 1 }), {
    rotation: [0, slot.yaw ?? 0, 0],
    position: slot.at,
  });

/** Radians from degrees, for readable placements. */
export const rad = (degrees: number): number => (degrees * Math.PI) / 180;

/** Moves every part of a dish the same way. */
export const moved = (parts: readonly Part[], at: Parameters<typeof place>[1]): Part[] =>
  parts.map((p) => ({ ...p, geometry: place(p.geometry, at) }));

/**
 * Lays a piece over uneven ground: every point goes up by the height of the ground under it, its normal turned with
 * the slope. Changes the geometry and returns it.
 */
export function drape(
  geometry: BufferGeometry,
  high: (x: number, z: number) => number,
): BufferGeometry {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const e = 4e-3;
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const sx = (high(x + e, z) - high(x - e, z)) / (2 * e);
    const sz = (high(x, z + e) - high(x, z - e)) / (2 * e);
    position.setY(i, position.getY(i) + high(x, z));
    const ny = normal.getY(i);
    const n: V3 = [normal.getX(i) - sx * ny, ny, normal.getZ(i) - sz * ny];
    const l = Math.hypot(...n) || 1;
    normal.setXYZ(i, n[0] / l, n[1] / l, n[2] / l);
  }
  return geometry;
}

/** Takes the colours of a piece some way towards one colour, so that it stands off what it lies in. In place. */
export const tint = (geometry: BufferGeometry, towards: Rgb, amount: number): BufferGeometry =>
  recoloured(geometry, (c) => mix(c, towards, amount));

/** The inside of a vessel: how far from its middle food may reach at a height, and how softly it is held in there. */
export interface Vessel {
  readonly wall: (y: number) => number;
  readonly give: number;
}
/** From a height on, this much further out for every bit of height, between two radii. */
const slope =
  (from: number, to: number, y0: number, y1: number) =>
  (y: number): number =>
    lerp(from, to, clamp01((y - y0) / (y1 - y0)));
/** The flat of a plate up to the inside of its rim. */
export const PLATE: Vessel = { wall: slope(0.2645, 0.3045, 0.025, 0.045), give: 0.004 };
/** A bowl from its broth up to its lip. */
export const BOWL: Vessel = { wall: slope(0.238, 0.258, 0.12, 0.18), give: 0.012 };

/** Draws in what would reach over the rim of a vessel or into its wall, the further out the more. In place. */
function heldIn(geometry: BufferGeometry, { wall, give }: Vessel): BufferGeometry {
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i += 1) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const r = Math.hypot(x, z);
    const free = wall(y) - give;
    if (r <= free) continue;
    const k = (free + give * (1 - Math.exp(-(r - free) / give))) / r;
    position.setXYZ(i, x * k, y, z * k);
  }
  return geometry;
}

/** Which triangles of a food mesh show a component: from `from` up to, but not including, `to`. */
export interface ComponentRange {
  readonly component: DishComponentName;
  readonly from: number;
  readonly to: number;
}
const RANGES = "components";

/** Which triangles of a food geometry show which component; nothing of this goes to the graphics card. */
export const componentRanges = (food: BufferGeometry): readonly ComponentRange[] =>
  (food.userData[RANGES] as readonly ComponentRange[] | undefined) ?? [];

/** A chef who carries a dish leans with it: by 18 degrees in a dash, a little more with the sway of a run. */
const CARRY_TILT_DEG = 15;
/**
 * The camera looks down so steeply that, whichever way a dish is turned and however a chef who carries it leans, it
 * never sees a face that looks further down than this.
 */
const UNSEEN_NORMAL = -Math.cos(rad(CAMERA_ELEVATION_DEG - CARRY_TILT_DEG));

/** A piece without the faces under it that nobody sees. The source is disposed. */
export function fromAbove(geometry: BufferGeometry): BufferGeometry {
  const at = geometry.getAttribute("position").array;
  const keep: number[] = [];
  for (let i = 0; i < at.length; i += 9) {
    const [ax, ay, az] = [at[i], at[i + 1], at[i + 2]] as [number, number, number];
    const [bx, by, bz] = [at[i + 3], at[i + 4], at[i + 5]] as [number, number, number];
    const [cx, cy, cz] = [at[i + 6], at[i + 7], at[i + 8]] as [number, number, number];
    const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (ny >= UNSEEN_NORMAL * Math.hypot(nx, ny, nz)) keep.push(i / 3);
  }
  const out = trianglesOf(geometry, keep);
  geometry.dispose();
  return out;
}

/**
 * The food of a dish as one geometry: the painter's light baked over every part as it lies there, above the ground at
 * `floor`, then all parts merged and held in by the vessel they are in, if there is one. It remembers which triangles belong to which component (`componentRanges`).
 */
export function serve(
  parts: readonly Part[],
  light: Light & { readonly floor: number },
  lights: Lights = {},
  vessel?: Vessel,
): BufferGeometry {
  const ranges: ComponentRange[] = [];
  let from = 0;
  const lit = parts.map(({ component, finish, geometry: whole, shades }) => {
    const geometry = shades ? whole : fromAbove(whole);
    const to = from + geometry.getAttribute("position").count / 3;
    ranges.push({ component, from, to });
    from = to;
    return relight(geometry, { ...light, ...lights[finish] });
  });
  const food = merge(lit);
  if (vessel !== undefined) heldIn(food, vessel);
  food.userData[RANGES] = ranges;
  return food;
}
