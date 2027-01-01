import type { BufferGeometry } from "three";
import { RICE, riceMound, type RiceFinish } from "../ingredients/pantry/paint";
import { triangles } from "../ingredients/produce/paint/shared";
import {
  add,
  cross,
  hash,
  merge,
  mix,
  mul,
  noise,
  recoloured,
  smooth,
  sub,
  unit,
  type Rgb,
  type V3,
} from "../paint";

/** The ground a topping lies on: its height at a place, and the way it slopes there. */
export interface Ground {
  readonly high: (x: number, z: number) => number;
  readonly at: (x: number, z: number) => { p: V3; n: V3 };
}

/** The width of the squares the triangles of a ground are sorted into, so that only the few near a place are asked. */
const SQUARE = 0.03;
const squareOf = (v: number): number => Math.floor(v / SQUARE);

/** The upper side of a geometry as ground: the highest triangle over a place (0 where there is none). */
function groundOf(g: BufferGeometry): Ground {
  const pos = g.getAttribute("position");
  const corner = (i: number): V3 => [pos.getX(i), pos.getY(i), pos.getZ(i)];
  const squares = new Map<string, (readonly [V3, V3, V3])[]>();
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const t = [corner(i), corner(i + 1), corner(i + 2)] as const;
    const [xs, zs] = [t.map((c) => squareOf(c[0])), t.map((c) => squareOf(c[2]))];
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += 1) {
      for (let z = Math.min(...zs); z <= Math.max(...zs); z += 1) {
        const list = squares.get(`${x} ${z}`);
        if (list === undefined) squares.set(`${x} ${z}`, [t]);
        else list.push(t);
      }
    }
  }
  const high = (x: number, z: number): number => {
    let best = 0;
    for (const [a, b, c] of squares.get(`${squareOf(x)} ${squareOf(z)}`) ?? []) {
      const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
      if (Math.abs(d) < 1e-12) continue;
      const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d;
      const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      best = Math.max(best, u * a[1] + v * b[1] + (1 - u - v) * c[1]);
    }
    return best;
  };
  const at = (x: number, z: number): { p: V3; n: V3 } => {
    const e = 0.012;
    const sx = (high(x + e, z) - high(x - e, z)) / (2 * e);
    const sz = (high(x, z + e) - high(x, z - e)) / (2 * e);
    return { p: [x, high(x, z), z], n: unit([-sx, 1, -sz]) };
  };
  return { high, at };
}

/** Plump single grains of rice: each a spindle of four triangles, half sunk where it lies. */
function grains(
  list: readonly { p: V3; n: V3; long: number; turn: number; colour: Rgb }[],
): BufferGeometry {
  const corners: { p: V3; n: V3; c: Rgb }[] = [];
  for (const m of list) {
    const ref: V3 = Math.abs(m.n[0]) > 0.9 ? [0, 0, 1] : [1, 0, 0];
    const a0 = unit(cross(m.n, ref));
    const b0 = cross(m.n, a0);
    const a = add(mul(a0, Math.cos(m.turn)), mul(b0, Math.sin(m.turn)));
    const b = cross(m.n, a);
    const r = m.long * 0.24;
    const tip = (s: number): V3 => add(m.p, mul(a, (s * m.long) / 2));
    // Round the waist from one side over the top to the other.
    const ring = [-1.5, 0, 1.5].map((t) => {
      const n = add(mul(m.n, Math.cos(t)), mul(b, Math.sin(t)));
      return { p: add(m.p, mul(n, r)), n };
    });
    for (let k = 0; k < 2; k += 1) {
      const [u, v] = [ring[k] as { p: V3; n: V3 }, ring[k + 1] as { p: V3; n: V3 }];
      for (const s of [1, -1]) {
        const end = { p: tip(s), n: unit(add(add(u.n, v.n), mul(a, 0.8 * s))), c: m.colour };
        const [q, w] = s > 0 ? [v, u] : [u, v];
        corners.push(end, { ...q, c: m.colour }, { ...w, c: m.colour });
      }
    }
  }
  return triangles(corners);
}

/** `count` places strewn evenly over the skin of a geometry (its underside left out), steep sides as thickly as the top. */
function strewn(g: BufferGeometry, count: number, seed: number): { p: V3; n: V3; k: number }[] {
  const pos = g.getAttribute("position");
  const nor = g.getAttribute("normal");
  const corner = (of: typeof pos, i: number): V3 => [of.getX(i), of.getY(i), of.getZ(i)];
  const faces: { at: number; area: number }[] = [];
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const a = corner(pos, i);
    const c = cross(sub(corner(pos, i + 1), a), sub(corner(pos, i + 2), a));
    const area = Math.hypot(...c) / 2;
    if (c[1] > -0.1 * area && area > 1e-9) faces.push({ at: i, area });
  }
  const step = faces.reduce((sum, f) => sum + f.area, 0) / count;
  const out: { p: V3; n: V3; k: number }[] = [];
  let due = 0.5 * step;
  for (const { at, area } of faces) {
    for (due -= area; due < 0; due += step) {
      const k = out.length;
      const r = Math.sqrt(hash(k, seed, 5));
      const t = hash(k, seed, 6);
      const w: V3 = [1 - r, r * (1 - t), r * t];
      const blend = (of: typeof pos): V3 =>
        add(
          add(mul(corner(of, at), w[0]), mul(corner(of, at + 1), w[1])),
          mul(corner(of, at + 2), w[2]),
        );
      out.push({ p: blend(pos), n: unit(blend(nor)), k });
    }
  }
  return out;
}

export interface Heap {
  readonly radius: number;
  readonly height: number;
  readonly finish: RiceFinish;
  /** Single grains on it: four triangles each. */
  readonly grains: number;
  /** Where something lies over the heap: no grains are made there. */
  readonly covered?: (x: number, z: number) => boolean;
  readonly grainLong?: number;
  readonly columns?: number;
  readonly seed?: number;
}

/**
 * A heap of cooked rice on y 0 with plump single grains all over it, so that its outline is made of rice: the
 * pantry's mound under them, a shade deeper towards its foot. Gives the heap and the ground it makes for toppings.
 */
export function riceHeap(o: Heap): { geometry: BufferGeometry; ground: Ground } {
  const seed = o.seed ?? 2;
  const fried = o.finish === "fried";
  const mound = riceMound({
    radius: o.radius,
    height: o.height,
    finish: o.finish,
    grains: 0,
    columns: o.columns ?? 18,
    seed,
  });
  const ground = groundOf(mound);
  const [low, white, bright] = fried
    ? [RICE.friedShade, RICE.fried, RICE.friedBright]
    : [RICE.shade, RICE.white, RICE.bright];
  // The mound itself is what shows between the grains: a step darker than they are.
  recoloured(mound, (c, p) => {
    return mix(
      fried ? c : mix(c, white, 0.5),
      low,
      (fried ? 0.55 : 0.08) + (fried ? 0.4 : 0.3) * smooth(0.5 * o.height, 0, p[1]),
    );
  });
  const list = [];
  for (const { p, n, k } of strewn(mound, o.grains, seed)) {
    if (o.covered?.(p[0], p[2])) continue;
    const vary = hash(k, seed, 4);
    const tone = mix(
      mix(white, bright, vary),
      low,
      (fried ? 1 : 0.5) *
        (0.55 * smooth(0.55, 0.25, noise(p, 15, seed + 1)) + (vary < 0.14 ? 0.3 : 0)),
    );
    list.push({
      p,
      n,
      long: (o.grainLong ?? 0.036) * (0.85 + 0.35 * hash(k, seed, 2)),
      turn: hash(k, seed, 3) * Math.PI,
      colour: tone,
    });
  }
  return { geometry: merge([mound, grains(list)]), ground };
}
