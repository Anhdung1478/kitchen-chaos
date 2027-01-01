import type { BufferGeometry } from "three";
import {
  add,
  bothSides,
  cross,
  hash,
  lerp,
  merge,
  mix,
  mul,
  noise,
  paint,
  place,
  ribbon,
  smooth,
  span,
  sub,
  surface,
  tube,
  unit,
  tones,
  type Rgb,
  type V3,
} from "../../../paint";
import { set, strip, triangles, type Corner } from "./shared";
import { HERBS_HEAP_PAINT, HERBS_PAINT } from "../../../style/paint-produce";

/** Herbs are the cool, dark green of the set: lettuce is the light yellow green, cucumber the striped one. */
export const HERBS = tones(HERBS_PAINT);

/** The tones of chopped herbs, from dark to light. */
type ChoppedTones = Pick<
  typeof HERBS,
  "choppedShade" | "choppedDeep" | "chopped" | "choppedLight" | "choppedTip"
>;

/** The heap on a counter is lighter than the garnish on a dish. */
const HEAP: ChoppedTones = tones(HERBS_HEAP_PAINT);

/** How a leaf made by `herbLeaf` arches along its length `t`. */
const archAt = (long: number, t: number): number =>
  long * (0.2 * Math.sin(Math.PI * Math.min(1, t * 0.95)) - 0.11 * t * t);

/**
 * One leaf round the origin, from its stalk along x: a pointed oval `long` by `wide`, hollow along its pale vein,
 * its tip hanging. `tone` runs from 0 (an old dark leaf) to 1 (a young light one). Seen from above only.
 */
export function herbLeaf(long: number, wide: number, tone: number, seed = 0): BufferGeometry {
  const stations: [number, number][] = [
    [0, 0],
    [0.1, 0.5],
    [0.3, 0.94],
    [0.55, 1],
    [0.8, 0.64],
    [1, 0],
  ];
  const rows: Corner[][] = stations.map(([t, w]) => {
    const x = long * t;
    const y = archAt(long, t);
    const half = (wide / 2) * w * (1 + 0.1 * Math.sin(seed * 3.1 + t * 7));
    if (w === 0) return [{ p: [x, y, 0], u: t, v: 0 }];
    const fold = half * 0.26;
    return [
      { p: [x, y + fold, half], u: t, v: 1 },
      { p: [x, y, 0.06 * half * Math.sin(seed)], u: t, v: 0 },
      { p: [x, y + fold, -half], u: t, v: -1 },
    ];
  });
  const g = strip(rows);
  const dark = mix(HERBS.shade, HERBS.deep, tone);
  const blade = mix(HERBS.deep, HERBS.light, tone);
  const tip = mix(HERBS.leaf, HERBS.young, tone);
  return paint(g, (_p, _n, [t, v]) => {
    // Dark where the leaf comes out from under the others, light at its tip: that is what keeps the leaves apart.
    const along = mix(dark, mix(blade, tip, smooth(0.4, 1, t)), smooth(0.05, 0.5, t));
    // Lighter along the vein, deeper at the edges.
    return Math.abs(v) < 0.5
      ? mix(along, mix(HERBS.leaf, HERBS.light, tone), 0.3 * smooth(1, 0.2, t))
      : mix(along, dark, 0.25);
  });
}

/**
 * One large leaf of the bunch round the origin, from its stalk along x: dark at its foot and in the blade, a clear
 * light rim all round and a bold pale midrib. The light rim of one leaf on the dark blade of the next is what keeps
 * them apart at the size of play.
 */
function bunchLeaf(long: number, wide: number, tone: number, seed: number): BufferGeometry {
  const stations: [number, number][] = [
    [0, 0],
    [0.12, 0.5],
    [0.3, 0.94],
    [0.5, 1],
    [0.7, 0.8],
    [0.87, 0.42],
    [1, 0],
  ];
  const rows: Corner[][] = stations.map(([t, w]) => {
    const x = long * t;
    const y = archAt(long, t);
    if (w === 0) return [{ p: [x, y, 0], u: t, v: 0 }];
    const half = (wide / 2) * w * (1 + 0.07 * Math.sin(seed * 3.1 + t * 7));
    const inner = Math.max(0.4, 1 - 0.0085 / half);
    // The inner line is there twice, once in the colour of the rim (|v| = 2) and once in that of the blade: a crisp edge.
    const across: readonly (readonly [side: number, v: number])[] = [
      [1, 2],
      [inner, 2],
      [inner, 1],
      [0, 0],
      [-inner, 1],
      [-inner, 2],
      [-1, 2],
    ];
    return across.map(([side, v]) => ({
      p: [x, y + half * 0.24 * Math.abs(side), half * side] as V3,
      u: t,
      v,
    }));
  });
  const blade = mix(HERBS.deep, mix(HERBS.leaf, HERBS.light, 0.6), tone);
  const rim = mix(mix(HERBS.light, HERBS.young, 0.6), HERBS.vein, 0.5 * tone);
  const g = paint(strip(rows), (_p, _n, [t, v]) => {
    const inside = mix(
      HERBS.shade,
      mix(blade, mix(HERBS.leaf, HERBS.light, tone), 0.7 * smooth(0.45, 1, t)),
      smooth(0, 0.45, t),
    );
    if (t > 0.99) return rim;
    return v > 1.5 ? mix(inside, rim, smooth(0.02, 0.3, t)) : inside;
  });
  const up: V3 = [0, 1, 0];
  const vein = ribbon(
    [0.03, 0.12, 0.3, 0.5, 0.7, 0.87].map((t) => ({
      p: [long * t, archAt(long, t), 0] as V3,
      n: up,
    })),
    (s) => 0.0145 * (1 - 0.7 * s) * (s === 0 ? 0.3 : 1),
    (s) => mix(HERBS.stemCut, HERBS.vein, s),
    0.002,
  );
  return merge([g, vein]);
}

/** A leaf of the bunch growing from `at` towards `yaw` (0 = +x, a quarter turn = -z), lifted by `pitch`, rolled by `roll`. */
function leafAt(
  at: V3,
  yaw: number,
  pitch: number,
  roll: number,
  long: number,
  wide: number,
  tone: number,
  seed: number,
  under = false,
): BufferGeometry {
  const flat: V3 = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const along: V3 = unit([flat[0] * Math.cos(pitch), Math.sin(pitch), flat[2] * Math.cos(pitch)]);
  const side = unit(cross(along, [0, 1, 0]));
  const up = unit(add(cross(side, along), mul(side, Math.sin(roll))));
  const leaf = bunchLeaf(long, wide, tone, seed);
  if (!under) return set(leaf, at, along, up);
  // Its underside is hardly seen: a plain dark leaf of few triangles that casts its shadow.
  const back = surface(
    (t, v) => [long * t, archAt(long, t) - 0.002, (wide / 2) * v * Math.sin(Math.PI * t) ** 0.8],
    [0, 0.25, 0.55, 1],
    [-1, 1],
  );
  return set(merge([leaf, paint(back, () => mul(HERBS.shade, 0.6))]), at, along, up);
}

/** Where the stems are tied (the bunch lies along x, its leaves to the right). */
const TIE: V3 = [-0.1, 0.04, 0];

/**
 * A bunch of fresh herbs lying on the counter: thick pale stems tied with string on the left, and from the tie an
 * open fan of a few large pointed leaves in three layers, each leaf with a light rim and a pale midrib.
 */
export function herbsRaw(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  // The upper layers stand a little nearer to the player, so that seen from above they do not cover the back of the
  // fan and leave its front bare. Each layer: how many leaves, how far they fan, how far from the tie they start, how high, how long and wide.
  const layers = [
    { count: 5, fan: 0.95, out: 0.075, y: 0.02, pitch: 0.08, long: 0.225, wide: 0.122, tone: 0 },
    { count: 3, fan: 0.68, out: 0.07, y: 0.07, pitch: 0.36, long: 0.19, wide: 0.118, tone: 0.55 },
    { count: 1, fan: 0, out: 0.055, y: 0.125, pitch: 0.5, long: 0.17, wide: 0.108, tone: 1 },
  ];
  for (const [l, o] of layers.entries()) {
    for (let k = 0; k < o.count; k += 1) {
      const f = o.count === 1 ? 0 : (k / (o.count - 1)) * 2 - 1;
      const yaw = -f * o.fan + 0.06 * Math.sin(k * 2.7 + l);
      const long = o.long * (1 - 0.1 * Math.abs(f) + 0.05 * Math.sin(k * 1.9 + l * 2));
      const at: V3 = [TIE[0] + o.out * Math.cos(yaw), o.y, -o.out * Math.sin(yaw) + o.y * 0.55];
      parts.push(
        leafAt(
          at,
          yaw,
          o.pitch * (1 - 0.3 * f * f),
          -f * 0.15,
          long,
          o.wide,
          o.tone,
          k * 3 + l,
          l === 0,
        ),
      );
    }
  }
  // The stems: thick, pale, spread a little beyond the tie.
  for (let j = 0; j < 6; j += 1) {
    const f = (j / 5) * 2 - 1;
    const high = j % 2;
    const end: V3 = [-0.232 + 0.012 * Math.sin(j * 3.1), 0.014 + 0.024 * high, f * 0.062];
    const out: V3 = [TIE[0] + 0.12, 0.03 + 0.034 * high, f * 0.085];
    const path = (u: number): V3 => {
      const t = (u - 0.55) / (u < 0.55 ? 0.55 : 0.45);
      const to = t < 0 ? end : out;
      const s = Math.abs(t);
      return [
        lerp(TIE[0], to[0], s),
        lerp(TIE[1] - 0.01 + 0.02 * high, to[1], s),
        lerp(f * 0.022, to[2], s ** 1.3),
      ];
    };
    const stem = tube(
      path,
      (u) => (u <= 0 ? 0 : 0.0125 - 0.003 * u),
      [0, 0.02, 0.5, 1],
      5,
    ).geometry;
    parts.push(
      paint(stem, (_p, n, [u]) =>
        mix(
          mix(HERBS.stem, HERBS.stemPale, smooth(-0.3, 0.6, n[1])),
          HERBS.stemCut,
          smooth(0.15, 0, u),
        ),
      ),
    );
  }

  // The string: two turns round the stems, and the ends of its knot.
  const band = surface(
    (u, a) => {
      const r = 0.034 + 0.006 * Math.abs(Math.sin(Math.PI * 3 * u)) ** 0.6;
      return [
        TIE[0] - 0.02 + 0.04 * u,
        TIE[1] - 0.006 + r * 0.74 * Math.cos(a),
        1.5 * r * Math.sin(a),
      ];
    },
    span(6),
    span(8, 0, Math.PI * 2).reverse(),
    { wrap: true },
  );
  parts.push(
    paint(band, (_p, n, [u]) =>
      mix(
        HERBS.stringShade,
        HERBS.string,
        smooth(-0.3, 0.6, n[1]) * (0.55 + 0.45 * Math.abs(Math.sin(Math.PI * 3 * u))),
      ),
    ),
  );
  const top: V3 = [TIE[0], TIE[1] + 0.024, 0.016];
  for (const [dx, dz] of [
    [-0.034, 0.045],
    [0.024, 0.052],
  ] as const) {
    parts.push(
      bothSides(
        ribbon(
          span(3).map((s) => ({
            p: [
              top[0] + dx * s,
              top[1] + 0.014 * Math.sin(Math.PI * s) - 0.016 * s,
              top[2] + dz * s,
            ] as V3,
            n: [0, 1, 0] as V3,
          })),
          () => 0.012,
          (s) => mix(HERBS.string, HERBS.stringShade, 0.5 * s),
          0.001,
        ),
        0.8,
      ),
    );
  }
  return place(merge(parts), { rotation: [0, 0.16, 0] });
}

/**
 * Chopped bits of leaf: each a small pointed shard folded along its middle, `size` long, at `p`, lying as `n` says
 * and turned by `turn`. Both sides are seen.
 */
export function herbBits(
  marks: readonly {
    p: V3;
    n: V3;
    size: number;
    turn: number;
    colour: Rgb;
    tip: Rgb;
    wide?: number;
  }[],
): BufferGeometry {
  const corners: { p: V3; n: V3; c: Rgb }[] = [];
  for (const m of marks) {
    const ref: V3 = Math.abs(m.n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const a0 = unit(cross(ref, m.n));
    const b0 = cross(m.n, a0);
    const a = add(mul(a0, Math.cos(m.turn)), mul(b0, Math.sin(m.turn)));
    const b = cross(m.n, a);
    const wide = m.size * (m.wide ?? 0.42);
    const foot = add(m.p, mul(a, -m.size * 0.5));
    const tip = add(m.p, mul(a, m.size * 0.5));
    // The two sides stand up a little from the fold, each its own way: the light catches one of them.
    const left = add(add(m.p, mul(a, -m.size * 0.08)), add(mul(b, wide), mul(m.n, wide * 0.45)));
    const right = add(add(m.p, mul(a, m.size * 0.1)), add(mul(b, -wide), mul(m.n, wide * 0.45)));
    const nl = unit(cross(sub(left, foot), sub(tip, foot)));
    const nr = unit(cross(sub(tip, foot), sub(right, foot)));
    const edge = mix(m.colour, m.tip, 0.55);
    corners.push(
      { p: foot, n: nl, c: m.colour },
      { p: left, n: nl, c: edge },
      { p: tip, n: nl, c: m.tip },
    );
    corners.push(
      { p: foot, n: nr, c: m.colour },
      { p: tip, n: nr, c: m.tip },
      { p: right, n: nr, c: edge },
    );
  }
  return bothSides(triangles(corners), 0.7);
}

/** The colours of a chopped bit by a number from 0 to 1. */
function bitColours(shade: number, c: ChoppedTones): { colour: Rgb; tip: Rgb } {
  if (shade < 0.28) return { colour: c.choppedShade, tip: c.choppedDeep };
  if (shade < 0.62) return { colour: c.choppedDeep, tip: c.chopped };
  if (shade < 0.88) return { colour: c.chopped, tip: c.choppedLight };
  return { colour: c.choppedLight, tip: c.choppedTip };
}

export interface TuftOptions {
  /** Changes where the bits lie. */
  readonly seed?: number;
  /** How many bits of leaf (14 for a tuft 0.1 wide). */
  readonly bits?: number;
  /** How high the tuft is, as a share of its width (0.32). */
  readonly high?: number;
  /** How long a bit is, as a share of the width (0.2). */
  readonly bit?: number;
  /** Its colours (those of a garnish on a dish). */
  readonly tones?: ChoppedTones;
}

/**
 * A tuft of chopped herbs round the origin on y 0, `wide` across: a low dark mound with bits of leaf all over it,
 * from dark to light green. Several make a heap; one is a garnish on a dish.
 */
export function herbTuft(wide: number, o: TuftOptions = {}): BufferGeometry {
  const seed = o.seed ?? 0;
  const count = o.bits ?? 14;
  const colours = o.tones ?? HERBS;
  const high = wide * (o.high ?? 0.32);
  const r = wide / 2;
  const moundFn = (e: number, turn: number): V3 => {
    const lump = 1 + 0.1 * Math.sin(3 * turn + seed) + 0.07 * Math.sin(5 * turn + 2 * e + seed * 2);
    const c = Math.cos(e) * lump * 0.86;
    return [r * c * Math.cos(turn), high * 0.86 * Math.sin(e), r * c * Math.sin(turn)];
  };
  const rows = wide > 0.2 ? 4 : 3;
  const around = wide > 0.2 ? 12 : 8;
  const mound = surface(moundFn, span(rows, 0, Math.PI / 2), span(around, 0, Math.PI * 2), {
    wrap: true,
  });
  paint(mound, (p) =>
    mix(colours.choppedShade, colours.choppedDeep, 0.5 * smooth(0.3, 0.8, noise(p, 24, seed))),
  );
  const marks = [];
  for (let k = 0; k < count; k += 1) {
    // Spread evenly over the dome (a sunflower's pattern), then shaken.
    const t = (k + 0.5) / count;
    const e = Math.asin(1 - t * 0.96);
    const turn = k * 2.39996 + seed + 0.5 * hash(k, 1, seed, 7);
    const at = moundFn(e, turn);
    const out = unit([at[0] / (r * r), at[1] / (high * high) + 0.3, at[2] / (r * r)]);
    // Each bit lies its own way on the heap, none flat against it.
    const n = unit(
      add(out, [1.3 * (hash(k, 2, seed, 7) - 0.5), 0.25, 1.3 * (hash(k, 3, seed, 7) - 0.5)]),
    );
    const size = wide * (o.bit ?? 0.2) * (0.7 + 0.6 * hash(k, 4, seed, 7));
    marks.push({
      p: add(at, mul(out, size * (0.1 + 0.25 * hash(k, 6, seed, 7)))),
      n,
      size,
      wide: 0.34 + 0.2 * hash(k, 9, seed, 7),
      turn: hash(k, 5, seed, 7) * 6.3,
      ...bitColours(hash(k, 8, seed, 7) * 0.75 + 0.3 * (1 - t), colours),
    });
  }
  return merge([mound, herbBits(marks)]);
}

/**
 * Chopped herbs: a fresh green heap, deep green between the bits, with two small tufts beside it, bits of leaf and a few cut ends of stem
 * lying round them.
 */
export function herbsChopped(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  parts.push(
    place(herbTuft(0.33, { seed: 1, bits: 84, high: 0.32, bit: 0.16, tones: HEAP }), {
      position: [-0.02, 0, -0.03],
    }),
  );
  parts.push(
    place(herbTuft(0.13, { seed: 5, bits: 14, high: 0.36, bit: 0.32, tones: HEAP }), {
      position: [0.165, 0, 0.105],
    }),
  );
  parts.push(
    place(herbTuft(0.11, { seed: 9, bits: 12, high: 0.36, bit: 0.34, tones: HEAP }), {
      position: [-0.17, 0, 0.125],
    }),
  );
  // Loose bits on the counter.
  const loose = [];
  for (let k = 0; k < 9; k += 1) {
    const a = k * 2.39996 + 0.7;
    const far = 0.185 + 0.03 * hash(k, 1, 21);
    loose.push({
      p: [-0.02 + far * Math.cos(a), 0.003, -0.01 + far * 0.92 * Math.sin(a)] as V3,
      n: unit([0.3 * (hash(k, 2, 21) - 0.5), 1, 0.3 * (hash(k, 3, 21) - 0.5)]),
      size: 0.036 + 0.016 * hash(k, 4, 21),
      turn: hash(k, 5, 21) * 6.3,
      ...bitColours(0.3 + 0.7 * hash(k, 6, 21), HEAP),
    });
  }
  parts.push(herbBits(loose));
  // Cut ends of stem.
  for (const [x, z, yaw] of [
    [0.02, 0.165, 0.5],
    [-0.1, -0.2, 2.1],
    [0.2, -0.06, 1.2],
    [-0.215, -0.02, -0.4],
  ] as const) {
    const bit = tube(
      (u) => [(u - 0.5) * 0.05, 0.0075, 0],
      (u) => (u <= 0 || u >= 1 ? 0 : 0.0075),
      [0, 0.02, 0.5, 0.98, 1],
      5,
    ).geometry;
    paint(bit, (_p, n, [u]) =>
      mix(
        mix(HERBS.stem, HERBS.stemPale, smooth(-0.2, 0.8, n[1])),
        HERBS.stemCut,
        smooth(0.1, 0, Math.min(u, 1 - u)),
      ),
    );
    parts.push(place(bit, { position: [x, 0, z], rotation: [0, yaw, 0] }));
  }
  return merge(parts);
}
