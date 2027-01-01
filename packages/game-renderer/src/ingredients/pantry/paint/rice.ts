import type { BufferGeometry } from "three";
import {
  curve,
  dabs,
  hash,
  lerp,
  merge,
  mix,
  noise,
  onSurface,
  paint,
  place,
  ramp,
  smooth,
  span,
  surface,
  tube,
  type Rgb,
  type V3,
  tones,
} from "../../../paint";
import { PAINT_RICE } from "../../../style/paint-pantry";

/** Steamed rice is white; fried rice has taken the gold of egg and oil. */
export type RiceFinish = "steamed" | "fried";

export const RICE = tones(PAINT_RICE);

const TONES: Record<RiceFinish, { bright: Rgb; white: Rgb; shade: Rgb; deep: Rgb }> = {
  steamed: { bright: RICE.bright, white: RICE.white, shade: RICE.shade, deep: RICE.deep },
  fried: {
    bright: RICE.friedBright,
    white: RICE.fried,
    shade: RICE.friedShade,
    deep: RICE.friedDeep,
  },
};

export interface RiceMound {
  /** The radius of the heap where it is widest, and how high it stands above that. */
  readonly radius?: number;
  readonly height?: number;
  /** How deep the heap goes on under its widest place, narrowing, as it sits in a bowl (0 = it lies on a plate). */
  readonly foot?: number;
  readonly finish?: RiceFinish;
  /** How many grains are picked out on it. */
  readonly grains?: number;
  /** How many points go round it (18 if not given; fewer for a small heap). */
  readonly columns?: number;
  readonly seed?: number;
}

/**
 * A heap of cooked rice standing on y 0, its middle on the y axis: a soft lumpy dome, shaded between its clumps, with
 * single grains picked out in white all over it. Painted, not yet lit.
 */
export function riceMound(o: RiceMound = {}): BufferGeometry {
  const radius = o.radius ?? 0.148;
  const height = o.height ?? 0.12;
  const foot = o.foot ?? 0;
  const seed = o.seed ?? 1;
  const tone = TONES[o.finish ?? "steamed"];
  // Rows below 0 are the foot; from 0 to 1 the dome goes from its widest place to its top.
  const columns = o.columns ?? 18;
  const dome = columns < 16 ? [0, 0.2, 0.42, 0.66, 0.86, 1] : [0, 0.14, 0.3, 0.48, 0.66, 0.84, 1];
  const us = [...(foot > 0 ? [-1, -0.45] : [-0.3]), ...dome];
  const fn = (u: number, a: number): V3 => {
    if (u < 0) {
      // Under the widest place: in to about half the radius on the ground.
      const r = radius * lerp(1, foot > 0 ? 0.52 : 0.9, -u);
      return [r * Math.cos(a), foot * (1 + u), r * Math.sin(a)];
    }
    const t = (u * Math.PI) / 2;
    const at: V3 = [Math.cos(t) * Math.cos(a), Math.sin(t), Math.cos(t) * Math.sin(a)];
    // Scooped rice is never a clean dome: clumps stand out of it.
    const lump = 1 + 0.16 * (noise(at, 2.3, seed) - 0.5) + 0.07 * (noise(at, 5.1, seed + 3) - 0.5);
    const r = radius * Math.cos(t) ** 0.85 * lump;
    const low = foot > 0 ? foot : 0.012;
    return [
      r * Math.cos(a),
      low + height * Math.sin(t) ** 0.9 * (0.94 + 0.12 * noise(at, 3.1, seed + 7)),
      r * Math.sin(a),
    ];
  };
  const heap = surface(fn, us, span(columns, 0, Math.PI * 2), { wrap: true });
  const base = (p: V3, u: number): Rgb => {
    // Mostly white; blue-grey only in the hollows between the clumps and down at the foot.
    const hollow = smooth(0.52, 0.2, noise(p, 15, seed + 1));
    const c = mix(tone.white, tone.shade, 0.75 * hollow);
    return mix(c, tone.deep, 0.55 * smooth(0.1, -0.3, u));
  };
  paint(heap, (p, _n, [u]) => base(p, u));

  const count = o.grains ?? 120;
  const size = 0.03 * Math.sqrt(radius / 0.148);
  const marks = [];
  for (let k = 0; k < count; k += 1) {
    // Golden-angle steps spread the grains evenly without a pattern.
    const a = k * 2.39996 + 0.5 * hash(k, seed, 1);
    const u = 1 - 0.97 * Math.sqrt((k + 0.5) / count);
    const at = onSurface(fn, Math.max(0.02, u), a);
    const roll = hash(k, seed, 2);
    marks.push({
      ...at,
      size: size * (0.8 + 0.45 * hash(k, seed, 3)),
      aspect: 0.4 + 0.12 * hash(k, seed, 4),
      turn: hash(k, seed, 5) * Math.PI,
      // Most grains catch the light; a few lie in the shade between the others and draw them.
      colour: roll < 0.16 ? mix(tone.shade, tone.white, 0.25) : tone.bright,
    });
  }
  return merge([heap, dabs(marks, 0.0028)]);
}

// ---------------------------------------------------------------------------------------------------------------
// Raw rice: an open sack.

/** The cloth of the sack from the ground up: [height, radius]. Plump at the foot, tied in under the mouth. */
const SACK: readonly (readonly [number, number])[] = [
  [0, 0.122],
  [0.014, 0.16],
  [0.06, 0.186],
  [0.125, 0.19],
  [0.185, 0.168],
  [0.222, 0.142],
  [0.25, 0.158],
];
const NECK = 0.222;
const MOUTH = 0.25;
const FOLDS = 7;

/** The fold of the cloth at a height and an angle: -1 in a crease, 1 on a ridge. */
const fold = (y: number, a: number): number =>
  Math.sin(FOLDS * a + 5 * y + 0.9 * Math.sin(2 * a + 1));

/** How far the cloth stands out at a height and an angle: soft folds run up it, deepest where it is tied. */
function sackRadius(y: number, a: number, folds = 1): number {
  const tied = Math.exp(-(((y - NECK) / 0.03) ** 2));
  const depth = (0.04 + 0.06 * tied) * smooth(0, 0.06, y) * folds;
  // The sack slumps a little to one side, and its foot spreads where the rice weighs on it.
  const slump = 1 + 0.04 * Math.cos(a - 0.7) * smooth(0.03, 0.14, y) * smooth(0.26, 0.16, y);
  const sag = 1 + 0.035 * Math.sin(3 * a + 0.5) * smooth(0.14, 0.02, y);
  return curve(SACK, y) * (1 + depth * fold(y, a)) * slump * sag;
}

/**
 * The rows of the cloth: up the sack to its mouth, then over the rolled-down collar and back in under it:
 * [height, how far out of the sack's own line, paint (0 cloth, 1 on the roll, 2 under it)].
 */
const CLOTH: readonly (readonly [number, number, number])[] = [
  [0, 0, 0],
  [0.014, 0, 0],
  [0.06, 0, 0],
  [0.125, 0, 0],
  [0.185, 0, 0],
  [NECK, 0, 0],
  [MOUTH - 0.014, 0.004, 2],
  [MOUTH - 0.01, 0.03, 2],
  [MOUTH + 0.012, 0.04, 1],
  [MOUTH + 0.03, 0.024, 1],
  [MOUTH + 0.026, 0.002, 1],
  [MOUTH + 0.008, -0.01, 3],
];

const sackSkin = (y: number, a: number): V3 => {
  const r = sackRadius(y, a);
  return [r * Math.cos(a), y, r * Math.sin(a)];
};

function sackBody(): BufferGeometry {
  const fn = (u: number, a: number): V3 => {
    const [y, out, tag] = CLOTH[
      Math.min(CLOTH.length - 1, Math.max(0, Math.round(u)))
    ] as readonly [number, number, number];
    // The collar is a thick soft roll: the folds of the sack only just show in it.
    const r =
      tag > 0
        ? sackRadius(MOUTH, a, 0.45) + out * (1 + 0.12 * Math.sin(3 * a + 1))
        : sackRadius(y, a);
    const wave = tag > 0 ? 0.004 * Math.sin(FOLDS * a + 2.2) + 0.004 * Math.sin(2 * a + 0.5) : 0;
    return [r * Math.cos(a), y + wave, r * Math.sin(a)];
  };
  const g = surface(
    fn,
    CLOTH.map((_, i) => i),
    span(28, 0, Math.PI * 2),
    { wrap: true },
  );
  return paint(g, (p, _n, [u, a]) => {
    const [y, out, tag] = CLOTH[Math.round(u)] as readonly [number, number, number];
    const crease = fold(Math.min(y, MOUTH), a);
    const tied = Math.exp(-(((y - NECK) / 0.045) ** 2));
    if (tag === 3) return mix(RICE.clothDark, RICE.clothDeep, 0.3);
    if (tag === 2) return mix(RICE.clothDark, RICE.clothDeep, out > 0.01 ? 0.1 : 0.7);
    if (tag === 1)
      return mix(
        mix(RICE.clothLight, RICE.thread, 0.35),
        RICE.cloth,
        0.35 * smooth(0.2, -0.8, crease),
      );
    const up = ramp(
      [
        [0, RICE.clothDark],
        [0.05, RICE.cloth],
        [0.2, mix(RICE.cloth, RICE.clothLight, 0.3)],
        [0.25, mix(RICE.cloth, RICE.clothLight, 0.5)],
      ],
      y,
    );
    // Dark down the creases, light on the ridges of the folds, clouded like rough cloth.
    const creased = mix(up, RICE.clothDeep, (0.3 + 0.4 * tied) * smooth(0.15, -0.9, crease));
    const ridged = mix(creased, RICE.clothLight, 0.35 * smooth(0.25, 1, crease));
    return mix(ridged, RICE.clothDark, 0.2 * smooth(0.45, 0.8, noise(p, 24, 5)));
  });
}

/** The threads of the weave that catch the eye: short pale and dark strokes across and up the cloth. */
function weave(): BufferGeometry {
  const marks = [];
  for (let k = 0; k < 28; k += 1) {
    const y = 0.03 + 0.15 * hash(k, 1, 21);
    const a = hash(k, 2, 21) * Math.PI * 2;
    const at = onSurface(sackSkin, y, a);
    const pale = hash(k, 3, 21) < 0.6;
    marks.push({
      ...at,
      size: 0.02 + 0.016 * hash(k, 4, 21),
      aspect: 0.15,
      // Across the cloth or up it.
      turn: hash(k, 5, 21) < 0.5 ? 0 : Math.PI / 2,
      colour: pale ? mix(RICE.cloth, RICE.thread, 0.6) : mix(RICE.cloth, RICE.clothDeep, 0.5),
    });
  }
  return dabs(marks);
}

/** The mark printed on the front of the sack: a faded red disc with a pale grain of rice on it. */
function stamp(): BufferGeometry {
  // On the ridge of the fold that faces the player most.
  let best = Math.PI / 2;
  for (const a of span(40, Math.PI / 2 - 0.5, Math.PI / 2 + 0.5))
    if (fold(0.125, a) > fold(0.125, best)) best = a;
  const at = onSurface(sackSkin, 0.128, best);
  const cloth = mix(RICE.cloth, RICE.clothLight, 0.3);
  return merge([
    dabs(
      [
        {
          ...at,
          size: 0.1,
          aspect: 0.86,
          colour: mix(cloth, RICE.print, 0.82),
          rim: mix(cloth, RICE.print, 0.7),
          sides: 12,
        },
      ],
      0.004,
    ),
    dabs(
      [
        {
          ...at,
          size: 0.058,
          aspect: 0.42,
          turn: 0.7,
          colour: RICE.thread,
          rim: mix(RICE.thread, RICE.print, 0.25),
          sides: 8,
        },
      ],
      0.0052,
    ),
  ]);
}

/** The red cord that ties the sack under its mouth, lying in and out of the folds. */
function cord(): BufferGeometry {
  const path = (s: number): V3 => {
    const a = s * Math.PI * 2;
    const r = sackRadius(NECK, a) + 0.007;
    return [r * Math.cos(a), NECK + 0.003 * Math.sin(3 * a + 1), r * Math.sin(a)];
  };
  const { geometry } = tube(path, () => 0.0135, span(21), 3);
  return paint(geometry, (p, n) =>
    mix(
      mix(RICE.cordDark, RICE.cord, smooth(-0.5, 0.4, n[1])),
      RICE.cordLight,
      0.5 * smooth(0.5, 1, n[1]) * (0.6 + 0.4 * noise(p, 40, 2)),
    ),
  );
}

/** A wooden scoop stuck into the rice, its handle leaning out over the rim towards the back right. */
function scoop(): BufferGeometry {
  const from: V3 = [0.02, 0.29, 0.012];
  const to: V3 = [0.172, 0.368, -0.086];
  const handle = tube(
    (s) => [
      lerp(from[0], to[0], s),
      lerp(from[1], to[1], s) + 0.012 * Math.sin(Math.PI * s),
      lerp(from[2], to[2], s),
    ],
    // A knob at its end, rounded off.
    (u) =>
      u >= 1
        ? 0
        : (0.012 + 0.0065 * smooth(0.72, 0.92, u)) *
          Math.sqrt(Math.max(0, 1 - Math.max(0, (u - 0.92) / 0.08) ** 2)),
    [0, 0.25, 0.5, 0.72, 0.86, 0.93, 0.975, 1],
    6,
  ).geometry;
  // The bowl of the scoop, half buried.
  const bowl = surface(
    (u, a) => {
      const t = (u * Math.PI) / 2;
      return [
        0.052 * Math.cos(t) * Math.cos(a),
        0.03 * Math.sin(t),
        0.038 * Math.cos(t) * Math.sin(a),
      ];
    },
    [0, 0.45, 1],
    span(9, 0, Math.PI * 2),
    { wrap: true },
  );
  const wood = (p: V3, n: V3): Rgb =>
    mix(
      mix(RICE.woodDark, RICE.wood, smooth(-0.6, 0.2, n[1])),
      RICE.woodLight,
      0.75 * smooth(0.3, 0.95, n[1]) * (0.7 + 0.3 * noise(p, 30, 4)),
    );
  paint(handle, wood);
  paint(bowl, wood);
  return merge([
    handle,
    place(bowl, { position: [-0.012, 0.284, 0.03], rotation: [0.2, 0.5, 0.5] }),
  ]);
}

/**
 * Raw rice: an open sack of rough cloth with a printed mark, tied with a red cord under its rolled-down mouth,
 * heaped with white grains, a wooden scoop stuck in them.
 */
export function riceSack(): BufferGeometry {
  const heap = place(riceMound({ radius: 0.16, height: 0.07, grains: 52, columns: 12, seed: 4 }), {
    position: [0, MOUTH - 0.006, 0],
  });
  return merge([sackBody(), weave(), stamp(), cord(), heap, scoop()]);
}

/** Cooked rice as it stands in the game's rice bowl: a generous heap whose foot goes down into the bowl. */
export const riceCooked = (): BufferGeometry =>
  riceMound({ radius: 0.147, height: 0.124, foot: 0.1, grains: 140, seed: 2 });
