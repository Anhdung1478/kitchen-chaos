import type { BufferGeometry } from "three";
import {
  dabs,
  hash,
  merge,
  mix,
  noise,
  paint,
  place,
  ramp,
  relight,
  smooth,
  span,
  surface,
  tube,
  type Rgb,
  type V3,
  tones,
} from "../../../paint";
import { PAINT_BONES } from "../../../style/paint-proteins";
import { between, grounded, sheen } from "./forms";

/**
 * Soup bones are the ivory of the set: warm ivory bone, rosy where the gristle of a knuckle was, a disc of pink
 * marrow where a bone was sawn through, a scrap of red meat left on it. Their broth is a clear pale gold.
 */
export const BONES = tones(PAINT_BONES);

export interface BoneSpec {
  /** The length of the bone (x), the radius of its shaft and how far its knuckles swell beyond that. */
  readonly long: number;
  readonly shaft: number;
  readonly knob: number;
  readonly seed?: number;
  /** The +x end is sawn through and shows the marrow, instead of a knuckle. */
  readonly cut?: boolean;
  readonly boiled?: boolean;
  /** Scraps of red meat left on the shaft. */
  readonly scraps?: boolean;
  /** Fewer rows and sides, for a small bone. */
  readonly coarse?: boolean;
}

/** One bone lying on y 0 along x: a shaft between two knuckles of two knobs each, or sawn through at +x. Unlit. */
export function bone(spec: BoneSpec): BufferGeometry {
  const {
    long,
    shaft,
    knob,
    seed = 1,
    cut = false,
    boiled = false,
    scraps = true,
    coarse = false,
  } = spec;
  const centre = (u: number): V3 => [
    (u - 0.5) * long,
    0,
    0.03 * long * Math.sin(Math.PI * u + seed),
  ];
  const bell = (u: number, at: number, wide: number): number => Math.exp(-(((u - at) / wide) ** 2));
  const swell = (u: number): number => bell(u, 0.11, 0.1) + (cut ? 0 : bell(u, 0.89, 0.1));
  // A round end: the share of the radius `d` away from it (a share of the length).
  const round = (d: number): number =>
    d >= 0.085 ? 1 : Math.sqrt(Math.max(0, 1 - (1 - d / 0.085) ** 2));
  // The sawn end: the wall of the bone, then the marrow, to the middle.
  const sawn: readonly (readonly number[])[] = [
    [0.985, 1],
    [0.99, 0.64],
    [0.992, 0.57],
    [1, 0],
  ];
  const radius = (u: number, a: number): number => {
    const uu = Math.min(1, Math.max(0, u));
    const body = shaft * (1 + 0.3 * (2 * uu - 1) ** 2 + (cut ? 0.14 * smooth(0.7, 1, uu) : 0));
    // The two knobs of a knuckle lie side by side, with a hollow between them above and below, deepest at the end.
    const hollow = 0.42 + 0.25 * (bell(uu, 0, 0.07) + (cut ? 0 : bell(uu, 1, 0.07)));
    const knuckle =
      knob * swell(uu) * (1 - hollow * Math.cos(2 * a) + 0.12 * Math.sin(a + seed * 2));
    const close = cut ? (uu > 0.985 ? (between(sawn, uu)[0] as number) : 1) : round(1 - uu);
    return (body + knuckle) * round(uu) * close;
  };
  const head = coarse
    ? [0, 0.02, 0.06, 0.11, 0.18, 0.27]
    : [0, 0.012, 0.035, 0.065, 0.1, 0.14, 0.19, 0.26];
  const us = cut
    ? [...head, ...(coarse ? [0.6] : [0.4, 0.6, 0.8]), 0.93, 0.985, 0.99, 0.992, 1]
    : [...head, ...(coarse ? [0.5] : [0.38, 0.5, 0.62]), ...head.map((u) => 1 - u).reverse()];
  const { geometry } = tube(centre, radius, us, coarse ? 8 : 12);
  const ivory = boiled ? BONES.boiled : BONES.bone;
  const shade = boiled ? BONES.boiledShade : BONES.boneShade;
  const boneAt = (p: V3, n: V3, u: number): Rgb => {
    const base = mix(shade, ivory, smooth(-0.5, 0.45, n[1]));
    const lit = sheen(
      mix(base, BONES.boneLight, 0.5 * smooth(0.55, 0.95, n[1])),
      n,
      BONES.boneLight,
      0.6,
      0.4,
    );
    // The knuckles: paler gristle, flushed rose where the joint was.
    const k = Math.min(1, swell(u));
    const rosy = smooth(0.35, 0.7, noise(p, 24, seed)) * (boiled ? 0.25 : 0.9);
    const knuckled = mix(mix(lit, BONES.gristle, 0.5 * k), BONES.blush, 0.8 * k * rosy);
    if (!scraps || boiled) return knuckled;
    // What the butcher left: red meat clinging to the necks of the bone, where the shaft meets a knuckle.
    const neck = bell(u, 0.27, 0.09) + (cut ? 0.8 * bell(u, 0.7, 0.1) : bell(u, 0.73, 0.09));
    const meat = smooth(0.36, 0.52, noise(p, 19, seed + 7)) * smooth(0.25, 0.7, neck);
    return mix(knuckled, mix(BONES.scrap, BONES.scrapDeep, 0.5 * noise(p, 50, seed)), 0.85 * meat);
  };
  paint(geometry, (p, n, [u]) => {
    if (cut && u > 0.991) {
      const marrow = boiled ? BONES.boiledMarrow : BONES.marrow;
      return u >= 1 ? mix(marrow, BONES.marrowDeep, boiled ? 0.3 : 0.6) : marrow;
    }
    return boneAt(p, n, u);
  });
  return grounded(geometry);
}

/**
 * Raw soup bones: a big knuckle bone lying across the board, and over it a marrow bone sawn through, its cut end
 * up towards the player.
 */
export function bonesRaw(): BufferGeometry {
  const lower = place(bone({ long: 0.46, shaft: 0.036, knob: 0.03, seed: 1 }), {
    rotation: [0, 0.4, 0],
  });
  const pitch = 0.42;
  const upper = place(
    place(bone({ long: 0.29, shaft: 0.046, knob: 0.022, seed: 4, cut: true }), {
      rotation: [0, 0, pitch],
      position: [0, 0.145 * Math.sin(pitch) + 0.012, 0],
    }),
    { rotation: [0, -0.8, 0], position: [-0.03, 0, -0.04] },
  );
  return merge([lower, upper]);
}

export interface BrothTones {
  /** The middle of the surface, the colour between, and the deeper colour at the wall. */
  readonly light: Rgb;
  readonly mid: Rgb;
  readonly deep: Rgb;
  /** A drop of fat: its pale ring and its inside. */
  readonly fat: Rgb;
  readonly eye: Rgb;
}

/** The clear pale gold of boiled bones. */
export const CLEAR_BROTH: BrothTones = {
  light: BONES.brothLight,
  mid: BONES.broth,
  deep: BONES.brothDeep,
  fat: BONES.fat,
  eye: BONES.eye,
};

export interface BrothSpec {
  /** How far the surface reaches, and how high it stands. */
  readonly radius: number;
  readonly y?: number;
  /** How far down the liquid has a side of its own (0: only the surface, for a bowl whose wall hides its edge). */
  readonly skirt?: number;
  readonly tones?: BrothTones;
  /** How many drops of fat float on it (the first two are the large eyes), and the seed that strews them. */
  readonly eyes?: number;
  readonly seed?: number;
  /** How many sides the round has (24). */
  readonly sides?: number;
  /** Places [x, z, radius] where something stands in the broth: no drop of fat floats there. */
  readonly clear?: readonly (readonly [number, number, number])[];
}

/**
 * The surface of a broth round the origin: lighter in the middle, deeper towards the wall, with drops of fat on it,
 * each a pale ring round a clear eye. The piece the dishes use; unlit, for the liquid material.
 */
export function brothSurface(spec: BrothSpec): BufferGeometry {
  const { radius, y = 0, skirt = 0, tones = CLEAR_BROTH, eyes = 9, seed = 7, clear = [] } = spec;
  const rows: [number, number][] = [
    [1, y],
    [0.86, y],
    [0.6, y],
    [0.3, y],
    [0, y],
  ];
  if (skirt > 0) {
    // A liquid that stands free has a rounded shoulder and a wall down to what holds it.
    rows[0] = [0.92, y - 0.002];
    rows.unshift([1, y - skirt], [1, y - 0.3 * skirt], [0.975, y - 0.008]);
  }
  const disc = surface(
    (u, a) => {
      const [f, h] = rows[Math.round(u)] as [number, number];
      return [radius * f * Math.cos(a), h, radius * f * Math.sin(a)];
    },
    rows.map((_, i) => i),
    span(spec.sides ?? 24, 0, Math.PI * 2),
    { wrap: true },
  );
  const brothAt = (p: V3): Rgb => {
    const f = Math.hypot(p[0], p[2]) / radius;
    const base = ramp(
      [
        [0, tones.light],
        [0.55, tones.mid],
        [1, tones.deep],
      ],
      f,
    );
    return mix(base, tones.light, 0.3 * smooth(0.5, 0.9, noise(p, 9 * (0.2 / radius), seed)));
  };
  paint(disc, (p) => (p[1] < y - 0.004 ? mix(brothAt(p), tones.deep, 0.5) : brothAt(p)));
  const rings = [];
  const insides = [];
  const drops: (readonly [number, number, number])[] = [];
  let k = 0;
  let tries = 0;
  while (drops.length < eyes && tries < 200) {
    tries += 1;
    const a = hash(tries, 1, seed) * Math.PI * 2;
    const f = 0.15 + 0.75 * hash(tries, 2, seed);
    const big = k < 2;
    const r =
      radius * (big ? 0.17 + 0.04 * hash(tries, 3, seed) : 0.05 + 0.05 * hash(tries, 3, seed));
    const x = radius * f * Math.cos(a);
    const z = radius * f * Math.sin(a);
    if (Math.hypot(x, z) + r > radius * 0.93) continue;
    if (clear.some(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) < cr + r)) continue;
    if (drops.some((d) => Math.hypot(x - d[0], z - d[1]) < (d[2] + r) * 1.15)) continue;
    drops.push([x, z, r] as const);
    k += 1;
    const p: V3 = [x, y, z];
    const under = brothAt(p);
    // A drop of fat: a pale disc, and on it a smaller one that is the broth seen through it, so a ring is left.
    rings.push({
      p,
      n: [0, 1, 0] as V3,
      size: 2 * r,
      aspect: 0.92,
      turn: a,
      colour: tones.fat,
      rim: tones.fat,
      sides: big ? 14 : 8,
    });
    insides.push({
      p,
      n: [0, 1, 0] as V3,
      size: 2 * r * (big ? 0.74 : 0.6),
      aspect: 0.92,
      turn: a,
      colour: mix(under, tones.eye, 0.6),
      rim: mix(tones.eye, tones.fat, 0.35),
      sides: big ? 14 : 8,
    });
  }
  return merge([disc, dabs(rings, 0.001), dabs(insides, 0.002)]);
}

/** The broth of the counter: it stands in the game's small pot, 0.2 wide at a height of 0.05, as the game's does. */
export function brothInPot(): BufferGeometry {
  return brothSurface({
    radius: 0.2,
    y: 0.05,
    skirt: 0.05,
    eyes: 8,
    seed: 7,
    sides: 20,
    // The bone that lies in it, along its length, and the one that stands beside it.
    clear: [
      ...[-0.11, -0.055, 0, 0.055, 0.11].map(
        (t) => [-0.025 + t * Math.cos(0.5), 0.005 - t * Math.sin(0.5), 0.04] as const,
      ),
      [0.085, -0.075, 0.05],
    ],
  });
}

/**
 * What stands in the pot of broth: a boiled knuckle bone lying half out of it, and the sawn end of a marrow bone
 * beside it. Lit here, because it joins the pot, which is not painted.
 */
export function bonesInPot(): BufferGeometry {
  const lying = place(
    place(bone({ long: 0.25, shaft: 0.022, knob: 0.02, seed: 2, boiled: true, coarse: true }), {
      rotation: [0, 0, 0.18],
    }),
    { rotation: [0, 0.5, 0], position: [-0.025, 0.024, 0.005] },
  );
  // The marrow bone stands on the floor of the pot, its sawn end up and towards the player.
  const leaning = grounded(
    place(
      bone({
        long: 0.13,
        shaft: 0.028,
        knob: 0.012,
        seed: 5,
        cut: true,
        boiled: true,
        coarse: true,
      }),
      { rotation: [0, 0, 0.95] },
    ),
  );
  const standing = place(leaning, { rotation: [0, -1.0, 0], position: [0.078, 0.014, -0.072] });
  return relight(merge([lying, standing]), { floor: 0.045, reach: 0.03 });
}
