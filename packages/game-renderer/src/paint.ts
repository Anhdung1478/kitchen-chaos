import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Euler,
  Matrix3,
  Matrix4,
  Quaternion,
  Vector3,
} from "three";
import { buildShape, type ShapeSpec } from "./geometry";
import { PAINT_LIGHT } from "./style/painted";
import type { ColorValue } from "./types";

/**
 * A small toolkit for hand-painted models.
 *
 * A model is built from a few smooth forms (`surface`, `tube`, `revolve`), each painted per vertex by a function of
 * the point, its normal and its own (u, v), and finished with `relight`: a warm shadow underneath and near the ground,
 * a warm light on what faces up. Crisp marks (veins, grooves, speckles, sear lines) are not painted into the form,
 * which would need a dense mesh: they are thin strips and dabs a hair above it (`ribbon`, `dabs`), in the same mesh.
 */

export type Rgb = readonly [number, number, number];
export type V3 = readonly [number, number, number];

/** A hex colour (a number or "#rrggbb") as linear rgb. */
export function hex(value: ColorValue | string): Rgb {
  const c = new Color(value);
  return [c.r, c.g, c.b];
}

/** A palette as it is written: "#rrggbb" strings, alone or nested in objects and arrays. */
export type HexPalette = string | readonly HexPalette[] | { readonly [name: string]: HexPalette };
/** The same shape as a palette, with every colour as linear rgb. */
export type Toned<T> = T extends string ? Rgb : { readonly [K in keyof T]: Toned<T[K]> };

/** A palette of "#rrggbb" strings turned into the linear rgb colours the painters work with, keeping its shape. */
export function tones<const T extends HexPalette>(palette: T): Toned<T>;
export function tones(palette: HexPalette): unknown {
  return converted(palette);
}

/** The walk behind `tones`, typed loosely so that the compiler does not unfold the recursive types. */
function converted(palette: HexPalette): unknown {
  if (typeof palette === "string") return hex(palette);
  if (Array.isArray(palette)) return palette.map((entry: HexPalette) => converted(entry));
  return Object.fromEntries(
    Object.entries(palette).map(([name, entry]) => [name, converted(entry as HexPalette)]),
  );
}

/** Limits a number to [0, 1]. */
export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
/** From `a` (t = 0) to `b` (t = 1). */
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** 0 at `a`, 1 at `b`, smooth between; `a` may be larger than `b`. */
export function smooth(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
/** Between two colours: `a` at t = 0, `b` at t = 1. */
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
/** A colour along stops [at, colour], `at` rising. */
export function ramp(stops: readonly (readonly [number, Rgb])[], t: number): Rgb {
  const first = stops[0];
  if (first === undefined) return [1, 1, 1];
  if (t <= first[0]) return first[1];
  for (let i = 1; i < stops.length; i += 1) {
    const a = stops[i - 1] as readonly [number, Rgb];
    const b = stops[i] as readonly [number, Rgb];
    if (t <= b[0]) return mix(a[1], b[1], smooth(a[0], b[0], t));
  }
  return (stops[stops.length - 1] as readonly [number, Rgb])[1];
}

/** The vector helpers of the toolkit: sum, difference, scaling, dot and cross product, and unit length. */
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export function unit(a: V3): V3 {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
}

/** A stable number in [0, 1) for a place and a seed. */
export function hash(x: number, y: number, z: number, seed = 0): number {
  const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 19.19) * 43758.5453;
  return v - Math.floor(v);
}

/** Smooth value noise in [0, 1]: `freq` bumps per unit. */
export function noise(p: V3, freq: number, seed = 0): number {
  const x = p[0] * freq;
  const y = p[1] * freq;
  const z = p[2] * freq;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const f = (t: number): number => t * t * (3 - 2 * t);
  const fx = f(x - xi);
  const fy = f(y - yi);
  const fz = f(z - zi);
  // `hash` at the eight corners of the cell, with what they share worked out once: this runs for every point painted.
  const [x0, x1] = [xi * 127.1, (xi + 1) * 127.1];
  const [y0, y1] = [yi * 311.7, (yi + 1) * 311.7];
  const [z0, z1] = [zi * 74.7, (zi + 1) * 74.7];
  const s = seed * 19.19;
  const h = (v: number): number => {
    const w = Math.sin(v) * 43758.5453;
    return w - Math.floor(w);
  };
  const x00 = lerp(h(x0 + y0 + z0 + s), h(x1 + y0 + z0 + s), fx);
  const x10 = lerp(h(x0 + y1 + z0 + s), h(x1 + y1 + z0 + s), fx);
  const x01 = lerp(h(x0 + y0 + z1 + s), h(x1 + y0 + z1 + s), fx);
  const x11 = lerp(h(x0 + y1 + z1 + s), h(x1 + y1 + z1 + s), fx);
  return lerp(lerp(x00, x10, fy), lerp(x01, x11, fy), fz);
}

/** `count` + 1 numbers from one value to another. */
export const span = (count: number, from = 0, to = 1): number[] =>
  Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);

/** A function that remembers its last answer: for what stays the same along a row of a surface. */
export function latest<T>(fn: (x: number) => T): (x: number) => T {
  let at = NaN;
  let value: T;
  return (x) => {
    if (x !== at) {
      value = fn(x);
      at = x;
    }
    return value;
  };
}

/** Every attribute of a painted geometry; `color` and `uv` are white and empty until something else is known. */
function geometryOf(
  position: Float32Array,
  normal: Float32Array,
  color: Float32Array = new Float32Array(position.length).fill(1),
  uv: Float32Array = new Float32Array((position.length / 3) * 2),
): BufferGeometry {
  const out = new BufferGeometry();
  out.setAttribute("position", new BufferAttribute(position, 3));
  out.setAttribute("normal", new BufferAttribute(normal, 3));
  out.setAttribute("color", new BufferAttribute(color, 3));
  out.setAttribute("uv", new BufferAttribute(uv, 2));
  return out;
}

/** How near two points must be to count as the same place of a skin: a ten-thousandth of a unit. */
const SAME_PLACE = 1e4;

/** For every point, the number of the place it lies at: points at the same place have the same number. */
function placesOf(points: Float32Array): Int32Array {
  const count = points.length / 3;
  const key = Int32Array.from(points, (v) => Math.round(v * SAME_PLACE));
  let size = 16;
  while (size < count * 2) size *= 2;
  /** An open hash table of the first point at each place, plus 1 (0 is an empty slot). */
  const table = new Int32Array(size);
  const place = new Int32Array(count);
  for (let i = 0; i < count; i += 1) {
    const x = key[i * 3] as number;
    const y = key[i * 3 + 1] as number;
    const z = key[i * 3 + 2] as number;
    const mixed = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
    let slot = (mixed ^ (mixed >>> 15)) & (size - 1);
    for (;;) {
      const first = (table[slot] as number) - 1;
      if (first < 0) {
        table[slot] = i + 1;
        place[i] = i;
        break;
      }
      if (key[first * 3] === x && key[first * 3 + 1] === y && key[first * 3 + 2] === z) {
        place[i] = first;
        break;
      }
      slot = (slot + 1) & (size - 1);
    }
  }
  return place;
}

/**
 * The normals of a skin of triangles: smooth across faces that meet at a place within 60 degrees of each other, so that
 * hard edges stay hard. The same normals as `deform` of the renderer's geometry gives, but a form is built from
 * points it knows, so only the points are looked up and not every corner of every triangle.
 */
function smoothNormals(points: Float32Array, corners: readonly number[]): Float32Array {
  const faces = corners.length / 3;
  const place = placesOf(points);
  // The normal of each face, as long as twice its area, and of length 1.
  const wide = new Float64Array(faces * 3);
  const unitOf = new Float64Array(faces * 3);
  // The faces at each place, in their order, one place after the other.
  const start = new Int32Array(points.length / 3 + 1);
  for (let f = 0; f < faces; f += 1) {
    const a = (corners[f * 3] as number) * 3;
    const b = (corners[f * 3 + 1] as number) * 3;
    const c = (corners[f * 3 + 2] as number) * 3;
    const bx = points[b] as number;
    const by = points[b + 1] as number;
    const bz = points[b + 2] as number;
    const ux = (points[c] as number) - bx;
    const uy = (points[c + 1] as number) - by;
    const uz = (points[c + 2] as number) - bz;
    const vx = (points[a] as number) - bx;
    const vy = (points[a + 1] as number) - by;
    const vz = (points[a + 2] as number) - bz;
    const x = uy * vz - uz * vy;
    const y = uz * vx - ux * vz;
    const z = ux * vy - uy * vx;
    const k = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    wide[f * 3] = x;
    wide[f * 3 + 1] = y;
    wide[f * 3 + 2] = z;
    unitOf[f * 3] = x * k;
    unitOf[f * 3 + 1] = y * k;
    unitOf[f * 3 + 2] = z * k;
    for (let i = f * 3; i < f * 3 + 3; i += 1) {
      const at = (place[corners[i] as number] as number) + 1;
      start[at] = (start[at] as number) + 1;
    }
  }
  for (let i = 1; i < start.length; i += 1) {
    start[i] = (start[i] as number) + (start[i - 1] as number);
  }
  const next = start.slice();
  const around = new Int32Array(corners.length);
  for (let i = 0; i < corners.length; i += 1) {
    const at = place[corners[i] as number] as number;
    const to = next[at] as number;
    around[to] = Math.floor(i / 3);
    next[at] = to + 1;
  }
  const out = new Float32Array(corners.length * 3);
  for (let i = 0; i < corners.length; i += 1) {
    const own = Math.floor(i / 3) * 3;
    const ox = unitOf[own] as number;
    const oy = unitOf[own + 1] as number;
    const oz = unitOf[own + 2] as number;
    const at = place[corners[i] as number] as number;
    const end = start[at + 1] as number;
    let x = 0;
    let y = 0;
    let z = 0;
    for (let k = start[at] as number; k < end; k += 1) {
      const f = (around[k] as number) * 3;
      const near =
        (unitOf[f] as number) * ox +
        (unitOf[f + 1] as number) * oy +
        (unitOf[f + 2] as number) * oz;
      if (near <= 0.5) continue;
      x += wide[f] as number;
      y += wide[f + 1] as number;
      z += wide[f + 2] as number;
    }
    const square = x * x + y * y + z * z;
    if (square === 0) y = 1;
    const l = 1 / (square === 0 ? 1 : Math.sqrt(square));
    out[i * 3] = x * l;
    out[i * 3 + 1] = y * l;
    out[i * 3 + 2] = z * l;
  }
  return out;
}

/**
 * A smooth skin of triangles over points: `corners` holds three places in the list of points for each triangle, `uvs`
 * two numbers for the painter for each point. Triangles smaller than `least` (the square of twice their area) are
 * left out; `flip` turns the rest round.
 */
export function skinOver(
  points: readonly V3[],
  uvs: readonly (readonly [number, number])[],
  corners: readonly number[],
  o: { flip?: boolean; least: number },
): BufferGeometry {
  const kept: number[] = [];
  for (let i = 0; i < corners.length; i += 3) {
    const [ia, ib, ic] = [corners[i], corners[i + 1], corners[i + 2]] as [number, number, number];
    const [a, b, c] = [points[ia], points[ib], points[ic]] as [V3, V3, V3];
    const n = cross(sub(b, a), sub(c, a));
    if (dot(n, n) < o.least) continue;
    if (o.flip) kept.push(ia, ic, ib);
    else kept.push(ia, ib, ic);
  }
  const places = new Float32Array(points.length * 3);
  points.forEach((p, i) => {
    places[i * 3] = p[0];
    places[i * 3 + 1] = p[1];
    places[i * 3 + 2] = p[2];
  });
  const position = new Float32Array(kept.length * 3);
  const uv = new Float32Array(kept.length * 2);
  kept.forEach((at, i) => {
    position[i * 3] = places[at * 3] as number;
    position[i * 3 + 1] = places[at * 3 + 1] as number;
    position[i * 3 + 2] = places[at * 3 + 2] as number;
    const [u, v] = uvs[at] as readonly [number, number];
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
  });
  return geometryOf(position, smoothNormals(places, kept), undefined, uv);
}

/**
 * A smooth surface through a grid of points. Its outside is the side from which the rows follow each other to the
 * right and each row runs upwards (normal = row direction x column direction). `wrap` joins the last column to the
 * first. Triangles without area (a row that is one point) are left out. uv holds `us[i]`, `vs[k]` (the indices if
 * not given), for the painter.
 */
export function loft(
  rows: readonly (readonly V3[])[],
  o: { wrap?: boolean; flip?: boolean; us?: readonly number[]; vs?: readonly number[] } = {},
): BufferGeometry {
  const points: V3[] = [];
  const uvs: [number, number][] = [];
  const starts: number[] = [];
  rows.forEach((row, i) => {
    starts.push(points.length);
    // Joined round, the first point of a row comes again as its last one, with a v of its own for the painter.
    (o.wrap ? [...row, row[0] as V3] : row).forEach((p, k) => {
      points.push(p);
      uvs.push([o.us?.[i] ?? i, o.vs?.[k] ?? k]);
    });
  });
  const corners: number[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const width = (rows[i] as readonly V3[]).length;
    const [from, to] = [starts[i - 1], starts[i]] as [number, number];
    const last = o.wrap ? width : width - 1;
    for (let k = 1; k <= last; k += 1) {
      const [a, b] = [from + k - 1, to + k - 1];
      corners.push(a, b, to + k, a, to + k, from + k);
    }
  }
  return skinOver(points, uvs, corners, { ...(o.flip ? { flip: true } : {}), least: 1e-16 });
}

/** A surface from a function of (u, v), sampled at `us` (rows) and `vs` (columns). */
export function surface(
  fn: (u: number, v: number) => V3,
  us: readonly number[],
  vs: readonly number[],
  o: { wrap?: boolean; flip?: boolean } = {},
): BufferGeometry {
  const cols = o.wrap ? vs.slice(0, -1) : vs;
  return loft(
    us.map((u) => cols.map((v) => fn(u, v))),
    { ...o, us, vs },
  );
}

/** The point and the outside normal of a surface function at (u, v). */
export function onSurface(
  fn: (u: number, v: number) => V3,
  u: number,
  v: number,
  flip = false,
): { p: V3; n: V3 } {
  const e = 1e-3;
  const p = fn(u, v);
  const du = sub(fn(u + e, v), fn(u - e, v));
  const dv = sub(fn(u, v + e), fn(u, v - e));
  const n = unit(cross(du, dv));
  return { p, n: flip ? mul(n, -1) : n };
}

/**
 * A body of revolution about y: `profile(u)` gives [radius, height] for u in `us`, `shape(u, angle)` scales the
 * radius (1 = round). Outside is outwards when the profile runs upwards. v is the angle, 0 to 2 pi.
 */
export function revolve(
  profile: (u: number) => readonly [number, number],
  us: readonly number[],
  segments: number,
  shape: (u: number, angle: number) => number = () => 1,
): { fn: (u: number, v: number) => V3; geometry: BufferGeometry } {
  const outline = latest(profile);
  const fn = (u: number, v: number): V3 => {
    const [r, y] = outline(u);
    const rr = r * shape(u, v);
    return [rr * Math.cos(v), y, rr * Math.sin(v)];
  };
  return { fn, geometry: surface(fn, us, span(segments, 0, Math.PI * 2), { wrap: true }) };
}

/** The surface function of a `tube`, without building it: for a form that is then cut or bent. */
export function tubeFn(
  centre: (u: number) => V3,
  radius: (u: number, angle: number) => number,
  up: V3 = [0, 1, 0],
): (u: number, v: number) => V3 {
  /** The middle line at u, and the two directions across it. */
  const frame = latest((u) => {
    const e = 1e-3;
    const t = unit(sub(centre(u + e), centre(u - e)));
    const a = unit(sub(up, mul(t, dot(up, t))));
    return { at: centre(u), a, b: cross(a, t) };
  });
  return (u, v) => {
    const { at, a, b } = frame(u);
    const r = radius(u, v);
    return add(at, add(mul(a, r * Math.cos(v)), mul(b, r * Math.sin(v))));
  };
}

/**
 * A tube along a path: `centre(u)` is its middle line, `radius(u, angle)` how far the skin is from it at an angle
 * (0 is towards `up`, a quarter turn is towards `up` x tangent). Ends where the radius is 0 close themselves.
 */
export function tube(
  centre: (u: number) => V3,
  radius: (u: number, angle: number) => number,
  us: readonly number[],
  segments: number,
  up: V3 = [0, 1, 0],
): { fn: (u: number, v: number) => V3; geometry: BufferGeometry } {
  const fn = tubeFn(centre, radius, up);
  return { fn, geometry: surface(fn, us, span(segments, 0, Math.PI * 2), { wrap: true }) };
}

/** The array of an attribute of a geometry made here, for the loops that run over every corner. */
const arrayOf = (g: BufferGeometry, name: string): Float32Array =>
  g.getAttribute(name).array as Float32Array;

/** Whether two corners have the same `size` numbers in an attribute. */
function alike(list: Float32Array, size: number, i: number, j: number): boolean {
  for (let k = 0; k < size; k += 1) if (list[i * size + k] !== list[j * size + k]) return false;
  return true;
}

/**
 * The corner among the three before corner `i` that is the same point with the same normal and (u, v), or -1: a square
 * of a surface shares its corners with the square before it.
 */
function twinOf(pos: Float32Array, nor: Float32Array, uv: Float32Array, i: number): number {
  for (let j = i - 1; j >= 0 && j >= i - 3; j -= 1) {
    if (alike(pos, 3, i, j) && alike(nor, 3, i, j) && alike(uv, 2, i, j)) return j;
  }
  return -1;
}

/**
 * Paints a geometry in place: `fn` gets the point, its normal and its (u, v), and its colour must depend on nothing
 * else. Most corners of a surface are a point that has just been painted: those take its colour.
 */
export function paint(
  g: BufferGeometry,
  fn: (p: V3, n: V3, uv: readonly [number, number]) => Rgb,
): BufferGeometry {
  const pos = arrayOf(g, "position");
  const nor = arrayOf(g, "normal");
  const uv = arrayOf(g, "uv");
  const data = new Float32Array(pos.length);
  for (let i = 0; i * 3 < pos.length; i += 1) {
    const twin = twinOf(pos, nor, uv, i);
    if (twin >= 0) {
      data.copyWithin(i * 3, twin * 3, twin * 3 + 3);
      continue;
    }
    const at = i * 3;
    const c = fn(
      [pos[at] as number, pos[at + 1] as number, pos[at + 2] as number],
      [nor[at] as number, nor[at + 1] as number, nor[at + 2] as number],
      [uv[i * 2] as number, uv[i * 2 + 1] as number],
    );
    data[at] = c[0];
    data[at + 1] = c[1];
    data[at + 2] = c[2];
  }
  g.setAttribute("color", new BufferAttribute(data, 3));
  return g;
}

/** Changes the colours a geometry has, in place: `fn` gets the colour of a corner and its point. */
export function recoloured(g: BufferGeometry, fn: (c: Rgb, p: V3) => Rgb): BufferGeometry {
  const pos = arrayOf(g, "position");
  const col = arrayOf(g, "color");
  const data = new Float32Array(pos.length);
  for (let at = 0; at < pos.length; at += 3) {
    const c = fn(
      [col[at] as number, col[at + 1] as number, col[at + 2] as number],
      [pos[at] as number, pos[at + 1] as number, pos[at + 2] as number],
    );
    data[at] = c[0];
    data[at + 1] = c[1];
    data[at + 2] = c[2];
  }
  g.setAttribute("color", new BufferAttribute(data, 3));
  return g;
}

/** A shape of the renderer (sphere, capsule, ...), ready to paint. */
export const shape = (spec: ShapeSpec): BufferGeometry => buildShape(spec);

/** A moved copy; the source is disposed. */
export function place(
  g: BufferGeometry,
  at: { position?: V3; rotation?: V3; scale?: V3 | number },
): BufferGeometry {
  const [rx, ry, rz] = at.rotation ?? [0, 0, 0];
  const scale = at.scale ?? 1;
  const matrix = new Matrix4().compose(
    new Vector3(...(at.position ?? [0, 0, 0])),
    new Quaternion().setFromEuler(new Euler(rx, ry, rz, "XYZ")),
    typeof scale === "number" ? new Vector3(scale, scale, scale) : new Vector3(...scale),
  );
  const m = matrix.elements;
  const t = new Matrix3().getNormalMatrix(matrix).elements;
  const pos = arrayOf(g, "position");
  const nor = arrayOf(g, "normal");
  const position = new Float32Array(pos.length);
  const normal = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i] as number;
    const y = pos[i + 1] as number;
    const z = pos[i + 2] as number;
    position[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
    position[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    position[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    const nx = nor[i] as number;
    const ny = nor[i + 1] as number;
    const nz = nor[i + 2] as number;
    const ux = t[0] * nx + t[3] * ny + t[6] * nz;
    const uy = t[1] * nx + t[4] * ny + t[7] * nz;
    const uz = t[2] * nx + t[5] * ny + t[8] * nz;
    const l = 1 / (Math.sqrt(ux * ux + uy * uy + uz * uz) || 1);
    normal[i] = ux * l;
    normal[i + 1] = uy * l;
    normal[i + 2] = uz * l;
  }
  const out = geometryOf(position, normal, arrayOf(g, "color").slice(), arrayOf(g, "uv").slice());
  g.dispose();
  return out;
}

/** Some triangles of a geometry as a new one: `first` holds the first corner of each. The source is not changed. */
export function trianglesOf(g: BufferGeometry, first: readonly number[]): BufferGeometry {
  const pick = (name: string, size: number): Float32Array => {
    const from = arrayOf(g, name);
    const out = new Float32Array(first.length * 3 * size);
    first.forEach((corner, i) => {
      for (let k = 0; k < 3 * size; k += 1) {
        out[i * 3 * size + k] = from[corner * size + k] as number;
      }
    });
    return out;
  };
  return geometryOf(pick("position", 3), pick("normal", 3), pick("color", 3), pick("uv", 2));
}

/** One geometry from many (position, normal, colour, uv); the sources are disposed. */
export function merge(list: readonly BufferGeometry[]): BufferGeometry {
  let count = 0;
  for (const g of list) count += g.getAttribute("position").count;
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const color = new Float32Array(count * 3).fill(1);
  let at = 0;
  for (const g of list) {
    const source = g.index ? g.toNonIndexed() : g;
    const n = source.getAttribute("position").count;
    position.set(source.getAttribute("position").array.subarray(0, n * 3), at * 3);
    normal.set(source.getAttribute("normal").array.subarray(0, n * 3), at * 3);
    const c = source.getAttribute("color");
    if (c) color.set(c.array.subarray(0, n * 3), at * 3);
    at += n;
    if (source !== g) source.dispose();
    g.dispose();
  }
  return geometryOf(position, normal, color);
}

/** The same surface seen from both sides (a leaf): the triangles again, turned round, `back` as bright. Paint first. */
export function bothSides(g: BufferGeometry, back = 0.82): BufferGeometry {
  const pos = g.getAttribute("position");
  const nor = g.getAttribute("normal");
  const col = g.getAttribute("color");
  const n = pos.count;
  const position = new Float32Array(n * 6);
  const normal = new Float32Array(n * 6);
  const color = new Float32Array(n * 6);
  for (let i = 0; i < n; i += 1) {
    // The copy of a triangle keeps its first corner and swaps the other two.
    const k = i % 3 === 0 ? i : i % 3 === 1 ? i + 1 : i - 1;
    for (let c = 0; c < 3; c += 1) {
      position[i * 3 + c] = pos.array[i * 3 + c] ?? 0;
      normal[i * 3 + c] = nor.array[i * 3 + c] ?? 0;
      color[i * 3 + c] = col.array[i * 3 + c] ?? 1;
      position[(n + i) * 3 + c] = pos.array[k * 3 + c] ?? 0;
      normal[(n + i) * 3 + c] = -(nor.array[k * 3 + c] ?? 0);
      color[(n + i) * 3 + c] = (col.array[k * 3 + c] ?? 1) * back;
    }
  }
  const out = geometryOf(position, normal, color);
  g.dispose();
  return out;
}

/** How the painter's light falls on one model. */
export interface Light {
  /** The ground under the model, and how high its shadow reaches up the form. */
  readonly floor?: number;
  readonly reach?: number;
  /** How strong the shadow and the light are (1 = the standard). */
  readonly shade?: number;
  readonly glow?: number;
}

/** Where the painted light comes from: almost straight above, a little from the front, so a turned model still works. */
const SUN: V3 = unit([-0.12, 1, 0.26]);
/**
 * What shadow does to a colour: darker, and warmer (red holds longest, blue goes first). Greens are the exception:
 * a warm shadow turns them olive and old, so theirs goes deeper and cooler instead.
 */
const SHADOW: Rgb = PAINT_LIGHT.shadow;
const GREEN_SHADOW: Rgb = PAINT_LIGHT.greenShadow;
const WARM_LIGHT: Rgb = hex(PAINT_LIGHT.warm);

/**
 * The painter's light on a colour: a warm shadow on what faces down and near the ground, a warm light on what
 * faces up. This is the step that makes a form look painted instead of merely lit.
 */
export function lit(c: Rgb, p: V3, n: V3, o: Light = {}): Rgb {
  const out: [number, number, number] = [c[0], c[1], c[2]];
  light(out, 0, p[1], n[0], n[1], n[2], o);
  return out;
}

/**
 * `lit` on the three numbers of a colour in a list, in place: at the height `y`, with the normal (nx, ny, nz). It runs
 * over every corner of every model, so it makes no arrays.
 */
function light(
  color: Float32Array | [number, number, number],
  at: number,
  y: number,
  nx: number,
  ny: number,
  nz: number,
  { floor = 0, reach = 0.06, shade = 1, glow = 1 }: Light,
): void {
  const r = color[at] as number;
  const g = color[at + 1] as number;
  const b = color[at + 2] as number;
  const d = nx * SUN[0] + ny * SUN[1] + nz * SUN[2];
  const under = smooth(0.3, -0.7, d);
  const ground = 1 - smooth(floor, floor + reach, y);
  const dark = clamp01(under * 0.8 + ground * 0.55) * shade * 0.8;
  const green = clamp01(((g - Math.max(r, b)) / Math.max(g, 1e-4)) * 3);
  const bright = clamp01(smooth(0.4, 1, d) * glow * 0.85);
  const shone = (c: number, k: 0 | 1 | 2): number => {
    const shaded = c * lerp(1, lerp(SHADOW[k], GREEN_SHADOW[k], green), dark);
    return lerp(shaded, Math.min(1, shaded * 1.1 + WARM_LIGHT[k] * 0.09), bright);
  };
  color[at] = shone(r, 0);
  color[at + 1] = shone(g, 1);
  color[at + 2] = shone(b, 2);
}

/** How far marks float above the form they are painted on. */
export const LIFT = 0.0016;

/**
 * A painted line on a form: a thin strip through `points` (each with the form's normal there), `width(s)` wide and
 * `colour(s)` at s from 0 to 1 along it. It tapers to nothing where the width is 0.
 */
export function ribbon(
  points: readonly { p: V3; n: V3 }[],
  width: (s: number) => number,
  colour: (s: number, p: V3, n: V3) => Rgb,
  lift = LIFT,
): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const last = points.length - 1;
  const edge = (i: number): { l: V3; r: V3; n: V3; c: Rgb } => {
    const at = points[i] as { p: V3; n: V3 };
    const before = (points[Math.max(0, i - 1)] as { p: V3 }).p;
    const after = (points[Math.min(last, i + 1)] as { p: V3 }).p;
    const t = unit(sub(after, before));
    const side = unit(cross(t, at.n));
    const s = i / last;
    const w = width(s) / 2;
    const base = add(at.p, mul(at.n, lift));
    return {
      l: add(base, mul(side, w)),
      r: sub(base, mul(side, w)),
      n: at.n,
      c: colour(s, at.p, at.n),
    };
  };
  const push = (p: V3, n: V3, c: Rgb): void => {
    position.push(p[0], p[1], p[2]);
    normal.push(n[0], n[1], n[2]);
    color.push(c[0], c[1], c[2]);
  };
  let a = edge(0);
  for (let i = 1; i <= last; i += 1) {
    const b = edge(i);
    push(a.r, a.n, a.c);
    push(a.l, a.n, a.c);
    push(b.l, b.n, b.c);
    push(a.r, a.n, a.c);
    push(b.l, b.n, b.c);
    push(b.r, b.n, b.c);
    a = b;
  }
  return raw(position, normal, color);
}

/**
 * Painted dabs on a form: small flat flecks (a speckle, a crumb, a bubble of fat), each at a point with the form's
 * normal, `size` long, `aspect` wide, turned by `turn`.
 */
export function dabs(
  marks: readonly {
    p: V3;
    n: V3;
    size: number;
    colour: Rgb;
    aspect?: number;
    turn?: number;
    /** The colour of the rim, for a dab that melts into the form (costs 6 triangles instead of 2, or `sides`). */
    rim?: Rgb;
    sides?: number;
  }[],
  lift = LIFT,
): BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const push = (p: V3, n: V3, c: Rgb): void => {
    position.push(p[0], p[1], p[2]);
    normal.push(n[0], n[1], n[2]);
    color.push(c[0], c[1], c[2]);
  };
  for (const m of marks) {
    const ref: V3 = Math.abs(m.n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const a0 = unit(cross(ref, m.n));
    const b0 = cross(m.n, a0);
    const turn = m.turn ?? 0;
    const a = add(mul(a0, Math.cos(turn)), mul(b0, Math.sin(turn)));
    const b = cross(m.n, a);
    const c = add(m.p, mul(m.n, lift));
    const long = m.size / 2;
    const wide = long * (m.aspect ?? 1);
    const sides = m.rim ? (m.sides ?? 6) : 4;
    const ringAt = (k: number): V3 => {
      const t = (k / sides) * Math.PI * 2;
      return add(c, add(mul(a, long * Math.cos(t)), mul(b, wide * Math.sin(t))));
    };
    if (m.rim) {
      for (let k = 0; k < sides; k += 1) {
        // a x b = n, so going round from a to b is anticlockwise seen from outside.
        push(c, m.n, m.colour);
        push(ringAt(k), m.n, m.rim);
        push(ringAt(k + 1), m.n, m.rim);
      }
    } else {
      push(ringAt(0), m.n, m.colour);
      push(ringAt(1), m.n, m.colour);
      push(ringAt(2), m.n, m.colour);
      push(ringAt(0), m.n, m.colour);
      push(ringAt(2), m.n, m.colour);
      push(ringAt(3), m.n, m.colour);
    }
  }
  return raw(position, normal, color);
}

/** A geometry of plain triangles from flat lists, with an empty uv. */
function raw(position: number[], normal: number[], color: number[]): BufferGeometry {
  return geometryOf(new Float32Array(position), new Float32Array(normal), new Float32Array(color));
}

/** Points of a surface function along a line from (u0, v0) to (u1, v1), for a ribbon. */
export function trace(
  fn: (u: number, v: number) => V3,
  from: readonly [number, number],
  to: readonly [number, number],
  steps: number,
  o: { flip?: boolean; bend?: (s: number) => readonly [number, number] } = {},
): { p: V3; n: V3 }[] {
  return span(steps).map((s) => {
    const [bu, bv] = o.bend?.(s) ?? [0, 0];
    return onSurface(fn, lerp(from[0], to[0], s) + bu, lerp(from[1], to[1], s) + bv, o.flip);
  });
}

/** A smooth curve through stops [at, value] (`at` rising), flat beyond its ends. */
export function curve(stops: readonly (readonly [number, number])[], t: number): number {
  const n = stops.length;
  const first = stops[0] as readonly [number, number];
  const lastStop = stops[n - 1] as readonly [number, number];
  if (t <= first[0]) return first[1];
  if (t >= lastStop[0]) return lastStop[1];
  let i = 1;
  while ((stops[i] as readonly [number, number])[0] < t) i += 1;
  const [x1, y1] = stops[i - 1] as readonly [number, number];
  const [x2, y2] = stops[i] as readonly [number, number];
  const [x0, y0] = stops[i - 2] ?? [x1 - (x2 - x1), y1 - (y2 - y1)];
  const [x3, y3] = stops[i + 1] ?? [x2 + (x2 - x1), y2 + (y2 - y1)];
  const m1 = (y2 - y0) / (x2 - x0);
  const m2 = (y3 - y1) / (x3 - x1);
  const h = x2 - x1;
  const s = (t - x1) / h;
  const s2 = s * s;
  const s3 = s2 * s;
  return (
    (2 * s3 - 3 * s2 + 1) * y1 +
    (s3 - 2 * s2 + s) * h * m1 +
    (-2 * s3 + 3 * s2) * y2 +
    (s3 - s2) * h * m2
  );
}

/** Moves a geometry so that the middle of its bounding box is on x 0 and z 0. */
export function centred(g: BufferGeometry): BufferGeometry {
  g.computeBoundingBox();
  const box = g.boundingBox;
  if (box) g.translate(-(box.min.x + box.max.x) / 2, 0, -(box.min.z + box.max.z) / 2);
  return g;
}

/**
 * The last step of every model: the painter's light (`lit`) over the colours it has, with the points and normals
 * as they finally are. The ground is the lowest point of the model unless `floor` says otherwise.
 */
export function relight(g: BufferGeometry, o: Light = {}): BufferGeometry {
  g.computeBoundingBox();
  const floor = o.floor ?? g.boundingBox?.min.y ?? 0;
  const pos = arrayOf(g, "position");
  const nor = arrayOf(g, "normal");
  const color = arrayOf(g, "color").slice();
  const under = { ...o, floor };
  for (let i = 0; i < pos.length; i += 3) {
    light(
      color,
      i,
      pos[i + 1] as number,
      nor[i] as number,
      nor[i + 1] as number,
      nor[i + 2] as number,
      under,
    );
  }
  g.setAttribute("color", new BufferAttribute(color, 3));
  return g;
}

/**
 * Where a painted highlight belongs on a form that is then turned by `rotation`: the point of the surface function
 * whose normal, once turned, looks most towards `towards` (up and a little to the front left by default).
 */
export function brightest(
  fn: (u: number, v: number) => V3,
  rotation: V3,
  range: { u: readonly [number, number]; v: readonly [number, number] },
  towards: V3 = [-0.3, 1, 0.4],
): { p: V3; n: V3; u: number; v: number } {
  const turn = new Matrix4().makeRotationFromEuler(
    new Euler(rotation[0], rotation[1], rotation[2], "XYZ"),
  );
  const want = unit(towards);
  let best = { ...onSurface(fn, range.u[0], range.v[0]), u: range.u[0], v: range.v[0] };
  let score = -Infinity;
  for (const u of span(16, range.u[0], range.u[1])) {
    for (const v of span(24, range.v[0], range.v[1])) {
      const at = onSurface(fn, u, v);
      const n = new Vector3(at.n[0], at.n[1], at.n[2]).applyMatrix4(turn);
      const d = n.x * want[0] + n.y * want[1] + n.z * want[2];
      if (d > score) {
        score = d;
        best = { ...at, u, v };
      }
    }
  }
  return best;
}
