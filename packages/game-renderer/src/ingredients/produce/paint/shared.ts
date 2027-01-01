import { BufferAttribute, BufferGeometry, Matrix4, Vector3 } from "three";
import { add, cross, mul, skinOver, sub, unit, type Rgb, type V3 } from "../../../paint";

/** The helpers of the produce family that the shared toolkit does not have. */

export interface Corner {
  readonly p: V3;
  /** What the painter gets as (u, v). */
  readonly u: number;
  readonly v: number;
}

/**
 * A smooth surface through rows that need not be as long as each other (a leaf: one point at its foot, many along
 * its frilled rim). Outside as with `loft`: row direction x column direction. A row of one point is a fan.
 */
export function strip(rows: readonly (readonly Corner[])[], flip = false): BufferGeometry {
  const points = rows.flat();
  const corners: number[] = [];
  /** The places of the first corners of the lower and the upper row in the list of points. */
  let from = 0;
  for (let r = 1; r < rows.length; r += 1) {
    const lower = rows[r - 1] as readonly Corner[];
    const upper = rows[r] as readonly Corner[];
    const to = from + lower.length;
    const at = (row: readonly Corner[], i: number): number =>
      row.length === 1 ? 0.5 : i / (row.length - 1);
    let i = 0;
    let j = 0;
    while (i < lower.length - 1 || j < upper.length - 1) {
      const nextLower = i < lower.length - 1 ? at(lower, i + 1) : Infinity;
      const nextUpper = j < upper.length - 1 ? at(upper, j + 1) : Infinity;
      if (nextUpper <= nextLower) {
        corners.push(from + i, to + j, to + j + 1);
        j += 1;
      } else {
        corners.push(from + i, to + j, from + i + 1);
        i += 1;
      }
    }
    from = to;
  }
  return skinOver(
    points.map((q) => q.p),
    points.map((q) => [q.u, q.v]),
    corners,
    { flip, least: 1e-18 },
  );
}

/** A surface function sampled into rows of different lengths: `widths[i]` points across at `us[i]`, v from -1 to 1. */
export function fanned(
  fn: (u: number, v: number) => V3,
  us: readonly number[],
  widths: readonly number[],
  flip = false,
): BufferGeometry {
  return strip(
    us.map((u, i) => {
      const n = widths[i] ?? 1;
      return Array.from({ length: n }, (_, k) => {
        const v = n === 1 ? 0 : -1 + (2 * k) / (n - 1);
        return { p: fn(u, v), u, v };
      });
    }),
    flip,
  );
}

/**
 * Puts a geometry built round the origin somewhere else: its own x along `along`, its own y as near `up` as that
 * allows, its origin at `at`. Changes the geometry and returns it.
 */
export function set(g: BufferGeometry, at: V3, along: V3, up: V3 = [0, 1, 0]): BufferGeometry {
  const x = unit(along);
  const z = unit(cross(x, up));
  const y = cross(z, x);
  const m = new Matrix4().makeBasis(new Vector3(...x), new Vector3(...y), new Vector3(...z));
  m.setPosition(at[0], at[1], at[2]);
  g.applyMatrix4(m);
  return g;
}

/**
 * Lays a flat piece built on y 0 (a round, a slice) so that its face looks along `normal`, turned by `spin` about
 * it first, its middle at `at`. Changes the geometry and returns it.
 */
export function laid(g: BufferGeometry, at: V3, normal: V3, spin = 0): BufferGeometry {
  const y = unit(normal);
  const ref: V3 = Math.abs(y[0]) > 0.9 ? [0, 0, 1] : [1, 0, 0];
  const z = unit(cross(ref, y));
  const x = cross(y, z);
  g.rotateY(spin);
  const m = new Matrix4().makeBasis(new Vector3(...x), new Vector3(...y), new Vector3(...z));
  m.setPosition(at[0], at[1], at[2]);
  g.applyMatrix4(m);
  return g;
}

/** A point between two. */
export const between = (a: V3, b: V3, t: number): V3 => add(a, mul(sub(b, a), t));

/** Triangles given corner by corner (position, normal, colour), as one geometry. */
export function triangles(corners: readonly { p: V3; n: V3; c: Rgb }[]): BufferGeometry {
  const position = new Float32Array(corners.length * 3);
  const normal = new Float32Array(corners.length * 3);
  const color = new Float32Array(corners.length * 3);
  corners.forEach((q, i) => {
    position.set(q.p, i * 3);
    normal.set(q.n, i * 3);
    color.set(q.c, i * 3);
  });
  const out = new BufferGeometry();
  out.setAttribute("position", new BufferAttribute(position, 3));
  out.setAttribute("normal", new BufferAttribute(normal, 3));
  out.setAttribute("color", new BufferAttribute(color, 3));
  out.setAttribute("uv", new BufferAttribute(new Float32Array(corners.length * 2), 2));
  return out;
}

/** -1 or 1 times |x| to a power: the corner of a rounded block. */
export const spow = (x: number, e: number): number => Math.sign(x) * Math.abs(x) ** e;
