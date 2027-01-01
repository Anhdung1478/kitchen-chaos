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
  revolve,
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
import { between } from "./shared";
import { CUCUMBER_PAINT } from "../../../style/paint-produce";

/** The cucumber's colours, of the whole one and of its slices. */
export const CUCUMBER = tones(CUCUMBER_PAINT);

const LENGTH = 0.46;
/** The radius of the whole cucumber, and so of its slices. */
export const CUCUMBER_RADIUS = 0.082;
/** The radius along it as a share of that: the cut end at 0, the blossom end at 1. */
const PROFILE = [
  [0, 0.93],
  [0.12, 0.99],
  [0.45, 1.03],
  [0.75, 0.99],
  [0.88, 0.87],
  [0.955, 0.62],
  [0.99, 0.3],
  [1, 0],
] as const;

const radiusAt = (u: number): number =>
  Math.max(0, curve(PROFILE, Math.min(1, Math.max(0, u)))) * CUCUMBER_RADIUS;
/** The middle line: it lies along x, bent a little, as cucumbers are. */
const centre = (u: number): V3 => [
  (u - 0.5) * LENGTH,
  CUCUMBER_RADIUS * 1.02,
  0.022 * Math.sin(u * 2.9 + 0.2) - 0.012,
];
const skinAt = (u: number, a: number): number =>
  radiusAt(u) * (1 + 0.05 * (noise([Math.cos(a) * 1.4, Math.sin(a) * 1.4, u * 6], 1, 3) - 0.5));

/** The skin: deep green with a paler belly stripe pattern, lighter and yellower towards the blossom end. */
function skinColour(u: number, angle: number, p: V3): Rgb {
  const along = ramp(
    [
      [0, CUCUMBER.skin],
      [0.5, CUCUMBER.deep],
      [0.82, CUCUMBER.skin],
      [0.96, CUCUMBER.skinLight],
      [1, CUCUMBER.bloom],
    ],
    u,
  );
  const mottled = mix(along, CUCUMBER.skinLight, 0.45 * smooth(0.5, 0.85, noise(p, 19, 5)));
  // A soft band of light along the shoulder that faces the player (angle 0 is the top, negative the front).
  const a = Math.atan2(Math.sin(angle + 0.6), Math.cos(angle + 0.6));
  const band = Math.exp(-((a / 0.4) ** 2)) * smooth(0, 0.12, u) * smooth(1, 0.8, u);
  return mix(mottled, CUCUMBER.shine, 0.5 * band);
}

/** The cut face at `f` from its middle (0) to the skin (1): a wet seed bed, pale flesh, a green ring under the skin. */
function faceColour(f: number, angle: number, seed: number): Rgb {
  const lobe = 0.5 + 0.5 * Math.cos(angle * 3 + seed);
  return ramp(
    [
      [0, mix(CUCUMBER.flesh, CUCUMBER.seedBed, 0.35)],
      [0.3, mix(CUCUMBER.seedBed, CUCUMBER.ring, 0.3 * lobe)],
      [0.52, mix(CUCUMBER.flesh, CUCUMBER.seedBed, 0.35)],
      [0.8, CUCUMBER.flesh],
      [0.93, CUCUMBER.ring],
      [1, CUCUMBER.skin],
    ],
    f,
  );
}

const FACE_ROWS = [0, 0.3, 0.52, 0.8, 0.93, 1];
/** Where round the cucumber its pale stripes run (0 is the top, negative the front). */
const STRIPES = [-1.95, -1.3, -0.62, 0.05, 0.75];

/** Seeds round the middle of a cut face: small pale drops, pointing outwards. */
function seeds(
  at: (f: number, a: number) => { p: V3; n: V3 },
  r: number,
  seed: number,
  count = 6,
  sides = 6,
): BufferGeometry {
  return dabs(
    span(count)
      .slice(1)
      .map((_, k) => {
        const a = (k / count) * Math.PI * 2 + seed;
        const spot = at(0.34 + 0.05 * (k % 2), a);
        return {
          ...spot,
          size: r * 0.3,
          aspect: 0.5,
          turn: -a,
          colour: CUCUMBER.seed,
          rim: mix(CUCUMBER.seed, CUCUMBER.seedBed, 0.55),
          sides,
        };
      }),
  );
}

/**
 * A length of the cucumber from `from` to `to` along it, lying along x. A cut start is slanted by `slant` (how far
 * the knife leant), so that the face looks up and towards the player.
 */
function body(
  from: number,
  to: number,
  rows: number,
  around: number,
  slant: number,
): BufferGeometry[] {
  const base = tubeFn(centre, skinAt);
  // The rows near the cut lean with the knife: furthest back at the top front of the ring.
  const lean = (u: number, a: number): number =>
    u + slant * (1 + Math.cos(a + 0.75)) * smooth(from + 0.3, from, u);
  const fn = (u: number, a: number): V3 => base(lean(u, a), a);
  const us = span(rows).map((t) => {
    // Close together at the blossom end, where the outline turns quickly.
    return from + (to - from) * (to === 1 ? 1 - (1 - t) ** 1.7 : t);
  });
  const skin = surface(fn, us, span(around, 0, Math.PI * 2), { wrap: true });
  paint(skin, (p, _n, [u, a]) => skinColour(lean(u, a), a, p));
  const parts: BufferGeometry[] = [skin];

  // The cut face.
  const ring = span(around, 0, Math.PI * 2).map((a) => fn(from, a));
  const middle = mul(
    ring.slice(0, -1).reduce<V3>((sum, q) => add(sum, q), [0, 0, 0]),
    1 / around,
  );
  const faceAt = (f: number, a: number): V3 => between(middle, fn(from, a), f);
  const face = surface(faceAt, FACE_ROWS, span(around, 0, Math.PI * 2), { wrap: true });
  parts.push(paint(face, (_p, _n, [f, a]) => faceColour(f, a, 1)));
  parts.push(seeds((f, a) => onSurface(faceAt, f, a), CUCUMBER_RADIUS, 0.4, 7));

  // Pale stripes along it, on the half the player sees: they fade out before either end.
  // They start a little way from a cut: close to it the skin leans with the knife, and a stripe would sink into it.
  const start = from + 0.13;
  const end = Math.min(0.93, to - 0.02);
  for (const [k, a] of STRIPES.entries()) {
    const wander = 0.05 * Math.sin(k * 2.1);
    parts.push(
      ribbon(
        trace(fn, [start + 0.02 * (k % 2), a], [end - 0.03 * ((k + 1) % 2), a + wander], 7),
        (s) => 0.017 * Math.sin(Math.PI * s) ** 0.5,
        (s, p) =>
          mix(CUCUMBER.stripe, skinColour(0.5, a, p), 0.12 + 0.7 * Math.abs(2 * s - 1) ** 2.5),
        0.0024,
      ),
    );
  }
  // The small warts of the skin.
  const warts = [];
  for (let k = 0; k < (from > 0 ? 7 : 20); k += 1) {
    const u = from + (Math.min(0.94, to) - from) * (0.1 + 0.85 * hash(k, 1, 4));
    const a = -2.1 + 3.1 * hash(k, 2, 4);
    // None on a stripe.
    if (STRIPES.some((stripe) => Math.abs(stripe - a) < 0.17)) continue;
    warts.push({
      ...onSurface(fn, u, a),
      size: 0.0085,
      colour: CUCUMBER.wart,
      rim: skinColour(u, a, fn(u, a)),
      sides: 5,
    });
  }
  parts.push(dabs(warts));
  if (to === 1) {
    // The dry scar of the blossom.
    parts.push(
      dabs([
        {
          ...onSurface(fn, 0.992, -0.6),
          size: 0.02,
          colour: CUCUMBER.scar,
          rim: CUCUMBER.bloom,
          sides: 6,
        },
      ]),
    );
  }
  return parts;
}

/** A whole cucumber lying across its square, its near end cut off on the slant: the pale face towards the player. */
export function cucumberRaw(): BufferGeometry {
  return place(merge(body(0, 1, 13, 14, 0.13)), { rotation: [0, 0.27, 0] });
}

export interface SliceOptions {
  /** Turns the seeds and the pattern of the skin. */
  readonly seed?: number;
  /** How thick the slice is (0.3 of its radius if not given). */
  readonly thick?: number;
  /** Points round it (12). */
  readonly around?: number;
}

/**
 * A slice of cucumber lying on y 0 round the origin, radius `r`, its face up: dark skin, a green ring, pale flesh and
 * wet seeds in the middle. The whole cucumber of this family is `CUCUMBER_RADIUS` thick.
 */
export function cucumberSlice(r: number, o: SliceOptions = {}): BufferGeometry {
  const seed = o.seed ?? 0;
  const h = o.thick ?? r * 0.3;
  // [radius, height, where on the face: 0 the middle, 1 the skin's edge, 2 the foot of the skin]
  const rows: [number, number, number][] = [
    [1, 0, 2],
    [1, h - 0.002, 1.4],
    [0.93, h + 0.0005, 0.95],
    [0.84, h + 0.0005, 0.8],
    [0.32, h, 0.3],
    [0, h, 0],
  ];
  const { geometry, fn } = revolve(
    (u) => {
      const i = Math.min(rows.length - 1, Math.max(0, Math.floor(u)));
      const a = rows[i] as [number, number, number];
      const b = rows[Math.min(rows.length - 1, i + 1)] as [number, number, number];
      const t = u - i;
      return [(a[0] + (b[0] - a[0]) * t) * r, a[1] + (b[1] - a[1]) * t];
    },
    rows.map((_, i) => i),
    o.around ?? 12,
    (_u, a) => 1 + 0.03 * Math.sin(3 * a + seed * 1.7),
  );
  paint(geometry, (_p, _n, [u, a]) => {
    const f = (rows[Math.round(u)] as [number, number, number])[2];
    if (f > 1.2) return mix(CUCUMBER.skin, CUCUMBER.deep, 0.5 + 0.5 * Math.sin(a * 5 + seed));
    return faceColour(f, a, seed);
  });
  // Row 4 is the seed bed: the seeds lie just outside it.
  const at = (f: number, a: number): { p: V3; n: V3 } => ({
    p: add(fn(3 + (0.8 - f) / 0.5, a), [0, 0.0004, 0]),
    n: [0, 1, 0],
  });
  return merge([geometry, seeds(at, r, seed, 5, 5)]);
}

/**
 * A cut cucumber: the blossom end at the back, and in front of it six slices fallen over one another in a shallow
 * bow, their faces up and towards the player.
 */
export function cucumberChopped(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const butt = merge(body(0.66, 1, 7, 12, 0.03));
  butt.translate(-0.33 * LENGTH, 0, 0);
  parts.push(place(butt, { position: [0.06, 0, -0.115], rotation: [0, 0.5, 0] }));
  const count = 6;
  const spacing = 0.06;
  const r = CUCUMBER_RADIUS * 0.97;
  for (let i = 0; i < count; i += 1) {
    const lean = i === count - 1 ? 0.13 : 0.42;
    const x = (i - (count - 1) / 2) * spacing;
    const z = 0.1 - 0.5 * x * x - 0.016 * Math.abs(Math.sin(i * 2.4));
    parts.push(
      place(cucumberSlice(r, { seed: i * 1.9, thick: 0.023, around: 13 }), {
        position: [x, r * Math.sin(lean) * 0.98 + r * Math.sin(0.18), z],
        rotation: [0.18, 0.3 * (i - 2.5) * 0.2, lean],
      }),
    );
  }
  return merge(parts);
}
