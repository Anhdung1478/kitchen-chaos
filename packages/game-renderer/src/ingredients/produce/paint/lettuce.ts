import type { BufferGeometry } from "three";
import {
  curve,
  hash,
  lerp,
  merge,
  mix,
  noise,
  onSurface,
  paint,
  place,
  ramp,
  ribbon,
  smooth,
  span,
  surface,
  tones,
  type Rgb,
  type V3,
} from "../../../paint";
import { between, fanned } from "./shared";
import { LETTUCE_PAINT } from "../../../style/paint-produce";

/** Lettuce is the light, yellow green of the set: herbs are the dark cool one, cucumber the striped one. */
export const LETTUCE = tones(LETTUCE_PAINT);

/**
 * The frill of a rim at `w` across it (-1 to 1), in a whole number of lobes: how far the rim runs out there (0 in
 * the notch between two lobes, about 1 on a lobe, each lobe its own size), and whether that lobe waves up or down
 * (-1 to 1, every other lobe the other way). A rim row with 4 points to a lobe shows it round.
 */
function frill(w: number, lobes: number, seed: number): { out: number; wave: number } {
  const t = (w * 0.5 + 0.5) * lobes;
  const k = Math.min(lobes - 1, Math.floor(t));
  const big = 0.7 + 0.6 * hash(k, lobes, seed, 41);
  return { out: Math.abs(Math.sin(Math.PI * t)) ** 0.7 * big, wave: Math.sin(Math.PI * t) * big };
}

interface Leaf {
  /** Where round the head the leaf grows, and how wide it is there (half its angle). */
  readonly turn: number;
  readonly wide: number;
  /** The height of its foot, and from there out to the rim (radius, rise above the foot). */
  readonly y0: number;
  readonly r1: number;
  readonly rise: number;
  /** How the leaf bows on its way out: below 1 it stands up first and then opens, above 1 it lies and then lifts. */
  readonly bow: number;
  /** How far the rim folds back in over the heart. */
  readonly curl: number;
  /** How many lobes the frilled rim has, how far they run out, and how far they wave up and down. */
  readonly lobes: number;
  readonly scallop: number;
  readonly ruffle: number;
  /** How much higher one side lies than the other, so that the leaves of a ring lap over each other. */
  readonly lap: number;
  /** 0 an outer leaf (green), 1 a young one of the heart (pale). */
  readonly age: number;
  readonly seed: number;
}

/** A leaf of the head: `s` from its foot (0) to its rim (1), `w` across it from -1 to 1. */
function leafFn(leaf: Leaf): (s: number, w: number) => V3 {
  return (s, w) => {
    const half =
      leaf.wide *
      curve(
        [
          [0, 0.34],
          [0.35, 0.84],
          [0.7, 1],
          [1, 0.98],
        ],
        s,
      );
    const edge = smooth(0.72, 1, s);
    const { out, wave } = frill(w, leaf.lobes, leaf.seed);
    // The corners of the leaf are rounded off a little, and its rim runs out in round lobes: the frill.
    const reach = s * (1 - 0.12 * w * w * s) * (1 + leaf.scallop * edge * (out - 0.6));
    const r = leaf.r1 * reach * (1 - leaf.curl * smooth(0.55, 1, s));
    const a = leaf.turn + w * half;
    const y =
      leaf.y0 +
      leaf.rise * reach ** leaf.bow +
      leaf.ruffle * edge * wave +
      0.35 * leaf.ruffle * smooth(0.3, 0.9, s) * Math.sin(w * 4.2 + leaf.seed) +
      leaf.lap * w * s +
      0.02 * smooth(0.5, 1, s) * w * w;
    return [r * Math.cos(a), y, r * Math.sin(a)];
  };
}

/**
 * The green of a leaf at (s, w). Painted as the light falls into an open head: deep and cool at the foot, where the
 * leaf comes out from under the ones inside it, fresh in the middle, and lightest along the frilled rim. So every
 * rim stands light against the foot of the leaf behind it, and the head gets paler towards its heart.
 */
function leafColour(leaf: Leaf, s: number, w: number, p: V3): Rgb {
  const edge = Math.max(s, Math.abs(w) * (0.3 + 0.7 * s));
  const outer = ramp(
    [
      [0, LETTUCE.frill],
      [0.5, LETTUCE.deep],
      [0.8, LETTUCE.green],
      [0.94, LETTUCE.fresh],
      [1, LETTUCE.rim],
    ],
    edge,
  );
  const young = ramp(
    [
      [0, LETTUCE.green],
      [0.4, LETTUCE.fresh],
      [0.72, LETTUCE.pale],
      [1, LETTUCE.heart],
    ],
    edge,
  );
  const blade = mix(outer, young, leaf.age);
  const mottled = mix(
    blade,
    LETTUCE.fresh,
    0.3 * smooth(0.5, 0.9, noise(p, 17, leaf.seed)) * smooth(1, 0.8, edge),
  );
  const rib = Math.exp(-((w / 0.22) ** 2)) * smooth(0.9, 0.25, s);
  return mix(mottled, LETTUCE.pale, rib * 0.45);
}

/**
 * The white rib up the middle of a leaf, from `from` to `to`: wide at the foot, a point at its end. It follows the
 * rows of the leaf's own mesh (`rows`), so that it lies on it everywhere.
 */
function ribOf(
  fn: (s: number, w: number) => V3,
  rows: readonly number[],
  from: number,
  to: number,
  width: number,
  colourAt: (s: number, p: V3) => Rgb,
  flip: boolean,
): BufferGeometry {
  const onMesh = (s: number): V3 => {
    let i = 1;
    while (i < rows.length - 1 && (rows[i] as number) < s) i += 1;
    const a = rows[i - 1] as number;
    const b = rows[i] as number;
    return between(fn(a, 0), fn(b, 0), (s - a) / (b - a));
  };
  const stops = [from, ...rows.filter((s) => s > from + 0.03 && s < to - 0.03), to];
  const points = stops.flatMap((s, i) => {
    const here = { p: onMesh(s), n: onSurface(fn, s, 0, flip).n, s };
    const next = stops[i + 1];
    if (next === undefined) return [here];
    const mid = (s + next) / 2;
    return [here, { p: onMesh(mid), n: onSurface(fn, mid, 0, flip).n, s: mid }];
  });
  return ribbon(
    points,
    (t) => width * (1 - 0.9 * t) ** 0.8,
    (t, p) => mix(LETTUCE.rib, colourAt(lerp(from, to, t), p), smooth(0.5, 1, t)),
    0.002,
  );
}

/**
 * A leaf that lies open: painted on its upper side only, and under it a plain dark copy of few triangles, which is
 * what throws its shadow on the counter and on the leaves below.
 */
function openLeaf(leaf: Leaf, rib: number): BufferGeometry[] {
  const fn = leafFn(leaf);
  const rows = [0.12, 0.5, 0.8, 1];
  const rim = leaf.lobes * 4 + 1;
  // Rows run outwards and columns with the turn, which would look down: the inside of the leaf looks up.
  const top = fanned(fn, rows, [3, 5, leaf.lobes * 2 + 1, rim], true);
  paint(top, (p, _n, [s, w]) => leafColour(leaf, s, w, p));
  const under = fanned(
    (s, w) => {
      const p = fn(s, w);
      return [p[0], p[1] - 0.004, p[2]];
    },
    [0.12, 0.6, 1],
    [3, 5, leaf.lobes * 2 + 1],
  );
  paint(under, () => LETTUCE.under);
  const parts = [top, under];
  if (rib > 0)
    parts.push(ribOf(fn, rows, 0.36, 0.86, rib, (s, p) => leafColour(leaf, s, 0, p), true));
  return parts;
}

/** The middle of the heart, and the heart itself at an elevation and a turn: a small dome of leaves folded shut. */
const HEART: V3 = [0, 0.092, 0];
function heart(e: number, turn: number): V3 {
  const lump =
    1 +
    (0.05 * Math.sin(3 * turn + 2 * e) + 0.04 * Math.sin(2 * turn - 3 * e + 1)) *
      Math.min(1, Math.cos(e) * 3);
  const r = 0.064 * lump;
  return [
    HEART[0] + r * Math.cos(e) * Math.cos(turn),
    HEART[1] + r * 1.18 * Math.sin(e),
    HEART[2] + r * Math.cos(e) * Math.sin(turn),
  ];
}

/**
 * A head of lettuce, open like a rose: a small pale heart folded shut, young leaves half open round it, and two wide
 * collars of green leaves lying open. Every rim is frilled: it runs out in round lobes that wave up and down, and a
 * white rib runs up every green leaf.
 */
export function lettuceRaw(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  // What is between the feet of the leaves: the stalk end of the head, in shadow.
  const floor = fanned(
    (s, w) => [
      0.11 * s * Math.cos(w * Math.PI),
      0.02 + 0.015 * (1 - s),
      0.11 * s * Math.sin(w * Math.PI),
    ],
    [0, 1],
    [1, 11],
    true,
  );
  parts.push(paint(floor, () => LETTUCE.under));
  // The outer leaves: six, lying wide open, each a little over its neighbour, no two the same.
  for (let k = 0; k < 6; k += 1) {
    parts.push(
      ...openLeaf(
        {
          turn: (k / 6) * Math.PI * 2 + 0.25 + 0.1 * Math.sin(k * 2.7),
          wide: 0.74 + 0.06 * Math.sin(k * 3.3 + 1),
          y0: 0.012,
          r1: 0.214 + 0.012 * Math.sin(k * 1.9),
          rise: 0.058 + 0.02 * (k % 2) + 0.008 * Math.sin(k * 1.3),
          bow: 1.5,
          curl: 0,
          lobes: 5,
          scallop: 0.12,
          ruffle: 0.02,
          lap: 0.016,
          age: 0,
          seed: k * 1.7 + 1,
        },
        0.026,
      ),
    );
  }
  // The leaves between: five, half open.
  for (let k = 0; k < 5; k += 1) {
    parts.push(
      ...openLeaf(
        {
          turn: (k / 5) * Math.PI * 2 + 0.85 + 0.12 * Math.sin(k * 1.9),
          wide: 0.86,
          y0: 0.03,
          r1: 0.16 + 0.01 * Math.sin(k * 2.3),
          rise: 0.092 + 0.014 * (k % 2),
          bow: 1.15,
          curl: 0,
          lobes: 4,
          scallop: 0.13,
          ruffle: 0.017,
          lap: 0.014,
          age: 0.5,
          seed: k * 2.3 + 11,
        },
        0.02,
      ),
    );
  }
  // The young leaves: four, just come open round the heart.
  for (let k = 0; k < 4; k += 1) {
    parts.push(
      ...openLeaf(
        {
          turn: (k / 4) * Math.PI * 2 + 0.3 + 0.1 * Math.sin(k * 2.9),
          wide: 1.0,
          y0: 0.05,
          r1: 0.112,
          rise: 0.1 + 0.012 * (k % 2),
          bow: 1,
          curl: 0,
          lobes: 3,
          scallop: 0.14,
          ruffle: 0.013,
          lap: 0.012,
          age: 1,
          seed: k * 3.1 + 23,
        },
        0,
      ),
    );
  }
  // The heart: pale on top, with the edges of the leaves folded over it painted on.
  const dome = surface(heart, span(5, 0.1, Math.PI / 2), span(10, 0, Math.PI * 2), { wrap: true });
  parts.push(
    paint(dome, (p) =>
      mix(
        ramp(
          [
            [0.1, LETTUCE.fresh],
            [0.135, LETTUCE.pale],
            [0.165, LETTUCE.heart],
          ],
          p[1],
        ),
        LETTUCE.pale,
        0.3 * smooth(0.45, 0.9, noise(p, 22, 4)),
      ),
    ),
  );
  for (const [e, from, to] of [
    [0.55, 0.2, 2.4],
    [0.95, 2.6, 4.6],
    [0.7, 4.4, 6.5],
  ] as const) {
    parts.push(
      ribbon(
        span(6).map((t) => onSurface(heart, e + 0.22 * t, lerp(from, to, t))),
        (t) => 0.0075 * Math.sin(Math.PI * t) ** 0.5,
        () => mix(LETTUCE.fresh, LETTUCE.green, 0.55),
        0.003,
      ),
    );
  }
  return merge(parts);
}

export interface TornOptions {
  /** Changes the outline and the waves of the piece. */
  readonly seed?: number;
  /** 0 a piece of a green outer leaf, 1 a pale piece of the heart (0.7). */
  readonly pale?: number;
  /**
   * How far the piece bends, as a share of its size (0.14): above 0 it arches up in its middle, below 0 it is a
   * cup with its rim up.
   */
  readonly arch?: number;
}

/**
 * A torn piece of lettuce leaf round the origin on y 0, about `size` long (x) and 0.9 of that wide: a frilled green
 * rim along its +x side, a piece of white rib running in from the torn side, plain and dark underneath. For a heap, a
 * sandwich, a roll.
 */
export function lettuceLeaf(size: number, o: TornOptions = {}): BufferGeometry {
  const seed = o.seed ?? 0;
  const pale = o.pale ?? 0.75;
  const arch = o.arch ?? 0.14;
  const lobes = 4;
  const fn = (s: number, w: number): V3 => {
    const edge = smooth(0.66, 1, s);
    const { out, wave } = frill(w, lobes, seed);
    // Torn along its foot and its sides (a slow, uneven line), frilled along its rim.
    const torn = 0.08 * Math.sin(w * 3.3 + seed * 1.3) * (1 - s);
    const x = (s * (1 - 0.14 * w * w) * (1 + 0.14 * edge * (out - 0.6)) - 0.5 + torn) * size;
    const z =
      w *
      size *
      (0.38 + 0.12 * Math.sin(Math.PI * (0.15 + 0.75 * s)) + 0.03 * Math.sin(s * 5 + seed + w));
    const dome = Math.sin(Math.PI * (0.1 + 0.8 * s)) * (1 - 0.5 * w * w);
    const bend = arch >= 0 ? arch * dome : -arch * (1 - dome);
    const y =
      size *
      (bend + 0.05 * edge * wave + 0.05 * Math.sin(w * 3.4 + seed) * smooth(0.1, 0.8, s) + 0.02);
    return [x, Math.max(0.002, y), z];
  };
  const colourAt = (s: number, w: number, p: V3): Rgb => {
    const green = ramp(
      [
        [0, LETTUCE.pale],
        [0.4, LETTUCE.fresh],
        [0.7, LETTUCE.green],
        [0.93, LETTUCE.deep],
        [1, LETTUCE.green],
      ],
      s,
    );
    const young = ramp(
      [
        [0, LETTUCE.heart],
        [0.5, LETTUCE.pale],
        [0.72, LETTUCE.fresh],
        [0.9, LETTUCE.green],
        [1, LETTUCE.deep],
      ],
      s,
    );
    const blade = mix(green, young, pale);
    const mottled = mix(
      blade,
      LETTUCE.fresh,
      0.25 * smooth(0.5, 0.9, noise(p, 20, seed)) * smooth(1, 0.8, s),
    );
    const rib = Math.exp(-((w / 0.3) ** 2)) * smooth(0.7, 0.1, s);
    return mix(mottled, LETTUCE.rib, rib * 0.5);
  };
  // Columns run against z, so that the upper side looks up.
  const up = (s: number, w: number): V3 => fn(s, -w);
  const rows = [0, 0.4, 0.76, 0.92, 1];
  const g = fanned(up, rows, [5, 7, 9, lobes * 4 + 1, lobes * 4 + 1]);
  paint(g, (p, _n, [s, w]) => colourAt(s, -w, p));
  const rib = ribOf(up, rows, 0.02, 0.7, size * 0.11, (s, p) => colourAt(s, 0, p), false);
  // Its underside is hardly seen: a plain dark copy of few triangles that casts its shadow.
  const under = fanned(up, [0, 0.55, 1], [3, 5, lobes * 2 + 1], true);
  return merge([g, paint(under, () => LETTUCE.under), rib]);
}

/**
 * Torn lettuce: seven pale pieces of leaf strewn loosely, five round about with the counter showing between them and
 * two across their middle, some arched and some cupped, their frilled green rims outwards, white ribs showing.
 */
export function lettuceChopped(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const round = 5;
  for (let k = 0; k < round; k += 1) {
    const a = (k / round) * Math.PI * 2 + 0.55 + 0.14 * Math.sin(k * 2.1);
    const far = 0.15 + 0.012 * Math.sin(k * 2.7);
    parts.push(
      place(
        lettuceLeaf(0.152 + 0.014 * Math.sin(k * 1.7), {
          seed: k * 1.9 + 2,
          pale: 0.6 + 0.2 * (k % 2),
          arch: k % 2 === 0 ? 0.2 : -0.16,
        }),
        {
          position: [far * Math.cos(a), 0, far * Math.sin(a)],
          rotation: [0, -a + 0.35 * Math.sin(k * 1.3), 0],
        },
      ),
    );
  }
  const top: [number, number, number, number, number, number][] = [
    [-0.025, 0.0, 0.02, 2.5, 0.85, -0.16],
    [0.03, 0.045, -0.01, -0.6, 1, 0.22],
  ];
  top.forEach(([x, y, z, yaw, pale, arch], k) => {
    parts.push(
      place(lettuceLeaf(0.15, { seed: k * 2.9 + 40, pale, arch }), {
        position: [x, y, z],
        rotation: [0.1 * Math.sin(k * 2.1 + 1), yaw, 0.1 * Math.cos(k * 1.7)],
      }),
    );
  });
  return merge(parts);
}
