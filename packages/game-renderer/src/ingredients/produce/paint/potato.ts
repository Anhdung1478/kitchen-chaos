import type { BufferGeometry } from "three";
import {
  add,
  curve,
  dabs,
  hash,
  merge,
  mix,
  mul,
  noise,
  onSurface,
  paint,
  place,
  ramp,
  ribbon,
  smooth,
  span,
  surface,
  trace,
  tones,
  type Rgb,
  type V3,
  tubeFn,
} from "../../../paint";
import { between, spow } from "./shared";
import { POTATO_PAINT } from "../../../style/paint-produce";

export const POTATO = tones(POTATO_PAINT);

const LONG = 0.43;
/** Half the width of the potato, and how flat it lies (height by width). */
const HALF = 0.152;
const FLAT = 0.84;
const PROFILE = [
  [0, 0],
  [0.02, 0.27],
  [0.07, 0.53],
  [0.16, 0.79],
  [0.3, 0.95],
  [0.46, 1],
  [0.62, 0.97],
  [0.78, 0.85],
  [0.9, 0.61],
  [0.965, 0.36],
  [1, 0],
] as const;

const radiusAt = (u: number): number =>
  Math.max(0, curve(PROFILE, Math.min(1, Math.max(0, u)))) * HALF;
const centre = (u: number): V3 => [(u - 0.5) * LONG, HALF * FLAT, 0.02 * Math.sin(u * 3 + 0.5)];
/** The skin: an oval, wider than high, with the knobs and dents a potato has. */
function skinAt(u: number, a: number): number {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const oval = 1 / Math.sqrt((c / FLAT) ** 2 + s ** 2);
  const lump =
    1 +
    0.16 * (noise([c * 1.2, s * 1.2, u * 3.1], 1, 11) - 0.5) +
    0.035 * Math.sin(u * 7.5 + a * 2);
  return radiusAt(u) * oval * lump;
}

function skinColour(angle: number, p: V3): Rgb {
  const base = mix(POTATO.skin, POTATO.skinLight, smooth(0.35, 0.75, noise(p, 7, 1)));
  const mottled = mix(base, POTATO.skinDeep, 0.7 * smooth(0.5, 0.8, noise(p, 15, 5)));
  // A soft band of light along the shoulder that faces the player (angle 0 is the top, negative the front).
  const a = Math.atan2(Math.sin(angle + 0.5), Math.cos(angle + 0.5));
  return mix(mottled, POTATO.glow, 0.42 * Math.exp(-((a / 0.5) ** 2)));
}

/** The cut face from its middle (0) to the skin (1): cream, a faint ring under the skin, the skin as a thin line. */
function faceColour(f: number, p: V3): Rgb {
  const flesh = mix(POTATO.flesh, POTATO.fleshDeep, 0.5 * smooth(0.4, 0.8, noise(p, 16, 9)));
  return ramp(
    [
      [0, flesh],
      [0.7, flesh],
      [0.82, POTATO.fleshRing],
      [0.93, mix(POTATO.flesh, POTATO.fleshDeep, 0.5)],
      [1, POTATO.skin],
    ],
    f,
  );
}

const FACE_ROWS = [0, 0.45, 0.72, 0.82, 0.93, 1];

/** The eyes of a potato and its specks, on the side the player sees of the skin `fn` between `from` and `to`. */
function marks(
  fn: (u: number, a: number) => V3,
  from: number,
  to: number,
  seed: number,
): BufferGeometry[] {
  const halos = [];
  const pits = [];
  // Four large ones on the side the player sees: they are what says potato from far off.
  const eyes: [number, number][] = [
    [0.2, -0.75],
    [0.36, 0.2],
    [0.5, -1.25],
    [0.62, -0.3],
    [0.8, -0.95],
    [0.84, 0.35],
  ];
  for (const [k, [u, a]] of eyes.entries()) {
    if (u < from + 0.04 || u > to - 0.04) continue;
    const at = onSurface(fn, u, a);
    const turn = 0.5 + 1.1 * hash(k, 1, seed);
    halos.push({
      ...at,
      size: 0.066,
      aspect: 0.62,
      turn,
      colour: POTATO.eyeRim,
      rim: skinColour(a, at.p),
      sides: 8,
    });
    pits.push({
      ...at,
      size: 0.036,
      aspect: 0.5,
      turn,
      colour: POTATO.eye,
      rim: mix(POTATO.eye, POTATO.eyeRim, 0.5),
      sides: 6,
    });
  }
  const specks = [];
  for (let k = 0; k < 18; k += 1) {
    const u = 0.06 + 0.88 * hash(k, 2, seed);
    const a = -2.3 + 3.5 * hash(k, 3, seed);
    if (u < from + 0.03 || u > to - 0.02) continue;
    specks.push({
      ...onSurface(fn, u, a),
      size: 0.0065,
      aspect: 0.8,
      turn: k,
      colour: POTATO.speck,
    });
  }
  return [dabs(halos), dabs(pits, 0.0026), dabs(specks, 0.0026)];
}

/**
 * A length of the potato from `from` to `to`, lying along x. A cut start is slanted by `slant`, so that the face
 * looks up and towards the player.
 */
function body(from: number, to: number, rows: number, around: number, slant = 0): BufferGeometry[] {
  const whole = tubeFn(centre, skinAt);
  const lean = (u: number, a: number): number =>
    from === 0 ? u : u + slant * (1 + Math.cos(a + 0.75)) * smooth(from + 0.35, from, u);
  const fn = (u: number, a: number): V3 => whole(lean(u, a), a);
  const us = span(rows).map((t) =>
    from === 0
      ? 0.5 - 0.5 * Math.cos(Math.PI * t)
      : from + (to - from) * Math.sin((Math.PI / 2) * t),
  );
  const skin = surface(fn, us, span(around, 0, Math.PI * 2), { wrap: true });
  paint(skin, (p, _n, [, a]) => skinColour(a, p));
  const parts: BufferGeometry[] = [skin, ...marks(fn, from, to, 3)];
  if (from > 0) {
    const ring = span(around, 0, Math.PI * 2).map((a) => fn(from, a));
    const middle = mul(
      ring.slice(0, -1).reduce<V3>((sum, q) => add(sum, q), [0, 0, 0]),
      1 / around,
    );
    const face = surface(
      (f, a) => between(middle, fn(from, a), f),
      FACE_ROWS,
      span(around, 0, Math.PI * 2),
      { wrap: true },
    );
    parts.push(paint(face, (p, _n, [f]) => faceColour(f, p)));
  }
  return parts;
}

/** A whole potato: a fat brown tuber lying across its square, knobbly, with its eyes and specks. */
export function potatoRaw(): BufferGeometry {
  return place(merge(body(0, 1, 13, 14)), { rotation: [0, 0.22, 0] });
}

export interface ChunkOptions {
  /** "raw": cream, a crisp block. "boiled": pale butter yellow, rounder, floury where it breaks. */
  readonly finish?: "raw" | "boiled";
  /** Changes its lumps and its lean. */
  readonly seed?: number;
  /** Leaves the skin on its -x side: a brown patch when raw, no more than a thin pale edge when boiled. */
  readonly skin?: boolean;
}

/**
 * A chunk of potato standing on y 0 round the origin: a rounded block `size` wide (or [wide x, high y, deep z]),
 * never quite square. The chunks of this family are about 0.13 to 0.17 wide; in a curry 0.07 to 0.1 reads well.
 */
export function potatoChunk(size: number | V3, o: ChunkOptions = {}): BufferGeometry {
  const [sx, sy, sz] = typeof size === "number" ? [size, size * 0.75, size * 0.9] : size;
  const boiled = o.finish === "boiled";
  const seed = o.seed ?? 0;
  const e = boiled ? 0.66 : 0.46;
  // Where a boiled chunk has crumbled: one upper corner on the side the player sees.
  const broken = Math.PI * (hash(seed, 4, 2) < 0.5 ? 0.25 : 0.75);
  const crumbled = (lat: number, turn: number): number =>
    boiled
      ? Math.exp(
          -(((lat - 0.55) / 0.45) ** 2) -
            (Math.atan2(Math.sin(turn - broken), Math.cos(turn - broken)) / 0.5) ** 2,
        )
      : 0;
  const skew = 0.14 * (hash(seed, 1, 2) - 0.5);
  const fn = (lat: number, turn: number): V3 => {
    const c = spow(Math.cos(lat), e);
    const s = spow(Math.sin(lat), e);
    const q: V3 = [c * spow(Math.cos(turn), e), s, c * spow(Math.sin(turn), e)];
    const lump =
      1 +
      (boiled ? 0.18 : 0.07) * (noise([q[0] + seed, q[1], q[2] - seed], 1.2, 17) - 0.5) -
      0.24 * crumbled(lat, turn);
    const y = (sy / 2) * (1 + q[1] * lump);
    // Narrower at the top, and leaning a little.
    const taper = 1 - (boiled ? 0.16 : 0.1) * (y / sy);
    return [
      (sx / 2) * q[0] * lump * taper + skew * y,
      y,
      (sz / 2) * q[2] * lump * taper - skew * 0.6 * y,
    ];
  };
  const lats = [-Math.PI / 2, -1, -0.3, 0.3, 0.8, 1.18, Math.PI / 2];
  const g = surface(fn, lats, span(12, 0, Math.PI * 2), { wrap: true });
  paint(g, (p, _n, [lat, turn]) => {
    const grain = noise(p, 20, seed + 3);
    if (boiled) {
      // Yellow in the flat of a side, floury pale along the worn edges and where it crumbles.
      const corner = Math.abs(Math.sin(2 * turn)) ** 2;
      const rim = smooth(0.35, 0.8, lat) * smooth(1.3, 0.85, lat);
      const worn = Math.max(
        0.6 * rim,
        0.5 * corner * smooth(1.2, 0.8, Math.abs(lat)),
        1.2 * crumbled(lat, turn),
      );
      return mix(
        mix(POTATO.boiled, POTATO.boiledDeep, 0.38 + 0.4 * smooth(0.4, 0.8, grain)),
        POTATO.boiledLight,
        Math.min(1, worn),
      );
    }
    return mix(POTATO.flesh, POTATO.fleshDeep, 0.6 * smooth(0.4, 0.8, grain));
  });
  if (boiled) {
    const parts = [g];
    // It is cooked through and splits: a crack with pale floury lips runs in from the crumbled corner over the top.
    const line = trace(fn, [0.1, broken - 0.12], [1.42, broken + 0.3], 6, {
      bend: (t) => [0, 0.1 * Math.sin(t * 7 + seed)],
    });
    parts.push(
      ribbon(
        line,
        (t) => 0.2 * sx * (1 - t * t) * smooth(-0.15, 0.2, t),
        () => POTATO.boiledLight,
        0.002,
      ),
    );
    parts.push(
      ribbon(
        line,
        (t) => 0.06 * sx * (1 - t * t) * smooth(-0.05, 0.25, t),
        () => POTATO.boiledCrack,
        0.0034,
      ),
    );
    if (o.skin) {
      const edge = trace(fn, [-0.55, Math.PI], [1.0, Math.PI + 0.25], 7, {
        bend: (t) => [0, 0.12 * Math.sin(t * 5 + seed)],
      });
      parts.push(
        ribbon(
          edge,
          (t) => 0.1 * sx * Math.sin(Math.PI * (0.1 + 0.8 * t)) ** 0.5,
          (t) => mix(POTATO.boiledSkin, POTATO.skinLight, 0.25 + 0.2 * Math.sin(t * 9)),
          0.003,
        ),
      );
    }
    return merge(parts);
  }
  if (!o.skin) return g;
  // The skin: a patch of its own on the -x side, a hair above the flesh, so that its edge is a clean line.
  const patch = surface(
    (a, b) => {
      const at = onSurface(fn, a, Math.PI + b * (1 + 0.16 * Math.sin(a * 2.6 + seed)));
      return add(at.p, mul(at.n, 0.004));
    },
    span(5, -1.02, 0.98),
    span(5, -0.7, 0.7),
  );
  paint(patch, (p) =>
    mix(
      mix(POTATO.skin, POTATO.skinLight, smooth(0.35, 0.75, noise(p, 9, 1))),
      POTATO.skinDeep,
      0.6 * smooth(0.5, 0.8, noise(p, 17, 5)),
    ),
  );
  return merge([g, patch]);
}

/**
 * A cut potato: half of it at the back, its cream face towards the player, and four chunks in front of it, two of
 * them with skin on one side.
 */
export function potatoChopped(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const half = merge(body(0.46, 1, 8, 14, 0.07));
  half.translate(-0.23 * LONG, 0, 0);
  parts.push(place(half, { position: [-0.07, 0, -0.11], rotation: [0, 0.62, 0] }));
  const chunks: [V3, V3, number, boolean][] = [
    [[0.13, 0.1, 0.12], [-0.155, 0, 0.12], 0.3, true],
    [[0.125, 0.105, 0.115], [0.0, 0, 0.16], -0.25, false],
    [[0.13, 0.1, 0.12], [0.16, 0, 0.09], 0.5, false],
    [[0.12, 0.095, 0.11], [0.165, 0, -0.1], 2.6, true],
  ];
  chunks.forEach(([size, at, yaw, skin], k) => {
    parts.push(
      place(potatoChunk(size, { seed: k * 2.1 + 1, skin }), {
        position: at,
        rotation: [0, yaw, 0],
      }),
    );
  });
  return merge(parts);
}

/** A soft floury crumb of boiled potato round the origin, `r` its radius. */
function potatoCrumb(r: number, seed: number): BufferGeometry {
  const g = surface(
    (lat, turn) => {
      const d: V3 = [
        Math.cos(lat) * Math.cos(turn),
        0.75 * Math.sin(lat),
        Math.cos(lat) * Math.sin(turn),
      ];
      return mul(d, r * (0.8 + 0.5 * noise(d, 1.6, seed)));
    },
    [-Math.PI / 2, -0.5, 0.5, Math.PI / 2],
    span(7, 0, Math.PI * 2),
    { wrap: true },
  );
  return paint(g, () => POTATO.boiledLight);
}

/** Boiled potato: six soft butter yellow chunks in a heap, four below and two on top, a thin edge of skin on one of them. */
export function potatoCooked(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const chunks: [V3, V3, V3, boolean][] = [
    [[0.19, 0.135, 0.17], [-0.115, 0, 0.1], [0, 0.9, 0], true],
    [[0.18, 0.13, 0.165], [0.095, 0, 0.12], [0, -0.35, 0], false],
    [[0.19, 0.135, 0.165], [-0.085, 0, -0.1], [0, 2.7, 0], false],
    [[0.175, 0.13, 0.155], [0.125, 0, -0.075], [0, 0.6, 0], false],
    [[0.155, 0.115, 0.14], [-0.04, 0.122, 0.005], [0.1, 1.9, 0.14], false],
    [[0.13, 0.1, 0.12], [0.105, 0.126, 0.0], [-0.14, -0.4, -0.16], false],
  ];
  chunks.forEach(([size, at, rotation, skin], k) => {
    parts.push(
      place(potatoChunk(size, { finish: "boiled", seed: k * 1.7 + 4, skin }), {
        position: at,
        rotation,
      }),
    );
  });
  // Two crumbs that fell off.
  for (const [x, z, r] of [
    [-0.012, 0.2, 0.021],
    [-0.215, -0.01, 0.017],
  ] as const) {
    parts.push(place(potatoCrumb(r, x * 9), { position: [x, r * 0.7, z] }));
  }
  return merge(parts);
}
