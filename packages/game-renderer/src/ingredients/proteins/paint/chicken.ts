import type { BufferGeometry } from "three";
import {
  add,
  curve,
  dabs,
  hash,
  latest,
  lerp,
  merge,
  mix,
  mul,
  noise,
  onSurface,
  paint,
  place,
  ribbon,
  smooth,
  span,
  sub,
  surface,
  trace,
  tube,
  unit,
  type Rgb,
  type V3,
  tones,
} from "../../../paint";
import { PAINT_CHICKEN } from "../../../style/paint-proteins";
import { grounded, sheen } from "./forms";

/**
 * Chicken is the cream-yellow of the set. Raw it is pale and matte: cream skin with a peach blush and peach flesh
 * where it is cut. Boiled it is glossy: a golden skin over ivory meat. The white bone with its knuckle is what tells
 * it from everything else on the counter.
 */
export const CHICKEN = tones(PAINT_CHICKEN);

export type ChickenFinish = "raw" | "boiled";

interface Tones {
  readonly skin: Rgb;
  readonly deep: Rgb;
  readonly light: Rgb;
  readonly blush: Rgb;
  readonly flesh: Rgb;
  readonly fleshDeep: Rgb;
  readonly fleshLight: Rgb;
  readonly cuff: Rgb;
  /** The strokes along the grain of cut meat. */
  readonly grain: Rgb;
}

/** The tones of a finish; `pale` (0 to 1) takes a boiled skin towards cream, for a piece that lies in a sauce or a broth. */
function finishTones(finish: ChickenFinish, pale = 0): Tones {
  if (finish === "raw") {
    return {
      skin: CHICKEN.skin,
      deep: CHICKEN.skinDeep,
      light: CHICKEN.skinLight,
      blush: CHICKEN.blush,
      flesh: CHICKEN.flesh,
      fleshDeep: CHICKEN.fleshDeep,
      fleshLight: CHICKEN.fleshLight,
      cuff: CHICKEN.cuff,
      grain: CHICKEN.grain,
    };
  }
  return {
    skin: mix(CHICKEN.gold, CHICKEN.skinLight, 0.6 * pale),
    deep: mix(CHICKEN.goldDeep, CHICKEN.skin, 0.6 * pale),
    light: mix(CHICKEN.goldLight, CHICKEN.skinLight, 0.6 * pale),
    blush: mix(CHICKEN.goldDeep, CHICKEN.gold, 0.5),
    flesh: CHICKEN.meat,
    fleshDeep: CHICKEN.meatDeep,
    fleshLight: CHICKEN.meatLight,
    cuff: CHICKEN.boiledCuff,
    grain: CHICKEN.boiledGrain,
  };
}

function skinColour(t: Tones, p: V3, n: V3, seed: number): Rgb {
  const blotch = noise(p, 11, seed);
  const base = mix(
    mix(t.skin, t.blush, 0.45 * smooth(0.5, 0.85, blotch)),
    t.deep,
    0.55 * smooth(0.15, -0.6, n[1]),
  );
  const top = mix(
    base,
    t.light,
    0.55 * smooth(0.45, 0.95, n[1]) * (0.6 + 0.4 * noise(p, 23, seed + 2)),
  );
  return sheen(top, n, mix(t.light, CHICKEN.shine, 0.7), 0.75, 0.55);
}

function fleshColour(t: Tones, p: V3, seed: number): Rgb {
  const grain = noise([p[0] * 30, p[1] * 8, p[2] * 8], 1, seed);
  return mix(
    mix(t.flesh, t.fleshDeep, 0.6 * smooth(0.45, 0.8, grain)),
    t.fleshLight,
    0.5 * smooth(0.5, 0.9, noise(p, 17, seed + 5)),
  );
}

/** The meat of a drumstick along its length (0 the fat end, 1 the ankle): how thick it is. */
const MEAT: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.035, 0.058],
  [0.13, 0.096],
  [0.3, 0.108],
  [0.52, 0.092],
  [0.72, 0.062],
  [0.88, 0.036],
  [1, 0.026],
];
const MEAT_LONG = 0.3;
const BONE_LONG = 0.135;

export interface DrumstickSpec {
  readonly finish?: ChickenFinish;
  readonly size?: number;
  /** Where the meat is cut through (0 to 1 along it): only what lies beyond is there, with a cut face. 0 is the whole leg. */
  readonly cut?: number;
  readonly pale?: number;
  readonly seed?: number;
  /** Fewer rows and sides, for the small leg in a dish. */
  readonly coarse?: boolean;
}

/**
 * A drumstick lying on y 0 along x, its fat end at -x and its bone with the knuckle at +x. Cut, it is the end of
 * the leg with a face of flesh. Unlit; raw for a matte mesh, boiled for a glossy one.
 */
export function drumstick(spec: DrumstickSpec = {}): BufferGeometry {
  const { finish = "raw", size = 1, cut = 0, pale = 0, seed = 1, coarse = false } = spec;
  const t = finishTones(finish, pale);
  const whole = MEAT_LONG + BONE_LONG;
  // The middle line of the leg slopes from the fat end down to the knuckle, which lies on the ground too.
  const axisY = (x: number): number =>
    0.104 - 0.066 * (x / whole) + 0.012 * Math.sin((Math.PI * x) / whole);
  const centre = (u: number): V3 => [
    u * MEAT_LONG,
    axisY(u * MEAT_LONG),
    0.018 * Math.sin(Math.PI * u * 0.9),
  ];
  const thick = (u: number, a: number): number => {
    const r = Math.max(0, curve(MEAT, u));
    // Not a body of revolution: the muscle swells to one side, and the leg sits a little flat on the ground.
    const swell = 1 + 0.07 * Math.sin(2 * a + 1 + 3 * u) + 0.05 * Math.sin(3 * a + 2 + seed);
    const sat = 1 - 0.13 * smooth(0.5, 1, -Math.cos(a)) * smooth(0.9, 0.3, u);
    return r * swell * sat;
  };
  const face = cut > 0;
  const radius = (u: number, a: number): number => {
    if (u >= 1) return 0.019;
    if (!face) return thick(u, a);
    return thick(Math.max(u, cut + 0.012), a) * smooth(cut, cut + 0.012, u) ** 0.5;
  };
  const us = face
    ? [
        cut,
        cut + 0.003,
        cut + 0.012,
        cut + 0.03,
        ...span(5, cut + 0.12, 0.9).slice(0, -1),
        0.9,
        0.955,
        0.975,
        1,
      ]
    : coarse
      ? [0, 0.035, 0.1, 0.2, 0.33, 0.5, 0.67, 0.83, 0.955, 0.975, 1]
      : [0, 0.035, 0.08, 0.14, 0.22, 0.31, 0.42, 0.53, 0.64, 0.74, 0.83, 0.9, 0.955, 0.975, 1];
  const { fn, geometry: meat } = tube(centre, radius, us, coarse ? 10 : 12);
  paint(meat, (p, n, [u]) => {
    if (face && u < cut + 0.02) return fleshColour(t, p, seed);
    // The skin ends in a cuff at the ankle, where the flesh shows.
    if (u > 0.965) return t.cuff;
    return mix(skinColour(t, p, n, seed), t.blush, 0.5 * smooth(0.6, 0.95, u));
  });
  // The bone: a shaft out of the ankle that swells into a knuckle of two knobs.
  const boneAt = (u: number): V3 => {
    const x = MEAT_LONG - 0.02 + u * (BONE_LONG + 0.02);
    return [x, axisY(x), 0.018 * Math.sin(Math.PI * 0.9) * (1 - 0.3 * u)];
  };
  const { geometry: bone } = tube(
    boneAt,
    (u, a) => {
      const knob = smooth(0.5, 0.82, u);
      const close = smooth(1, 0.93, u) ** 0.5;
      return (0.018 + 0.021 * knob * (1 - 0.42 * Math.cos(2 * a))) * (u <= 0 ? 0 : close);
    },
    coarse
      ? [0, 0.01, 0.4, 0.6, 0.78, 0.92, 0.98, 1]
      : [0, 0.01, 0.3, 0.52, 0.66, 0.78, 0.88, 0.95, 0.985, 1],
    coarse ? 8 : 10,
  );
  paint(bone, (p, n, [u]) => {
    // A boiled bone has gone a shade greyer.
    const ivory = mix(
      CHICKEN.boneShade,
      CHICKEN.bone,
      smooth(-0.3, 0.6, n[1]) * (finish === "boiled" ? 0.6 : 1),
    );
    return mix(
      ivory,
      CHICKEN.gristle,
      0.45 * smooth(0.6, 0.95, u) * smooth(0.35, 0.75, noise(p, 40, seed)),
    );
  });
  const parts = [meat, bone];
  if (face) {
    // The bone runs through the cut: a pale round with a dark rim in the middle of the face.
    const at = { p: centre(cut), n: unit(sub(centre(cut), centre(cut + 0.01))) };
    parts.push(
      dabs([{ ...at, size: 0.07, aspect: 0.9, colour: t.grain, rim: t.grain, sides: 8 }], 0.002),
      dabs(
        [{ ...at, size: 0.048, aspect: 0.9, colour: CHICKEN.bone, rim: CHICKEN.bone, sides: 8 }],
        0.0035,
      ),
    );
  } else {
    // The skin gathers towards the ankle: three soft creases run down the leg to the cuff.
    const creases: [number, number, number][] = [
      // the angle round the leg (0 is the top), where along it the crease starts, how far it swings
      [-0.75, 0.5, 0.5],
      [0.1, 0.42, -0.35],
      [0.85, 0.56, -0.5],
    ];
    for (const [a, from, swing] of creases) {
      parts.push(
        ribbon(
          trace(fn, [from, a], [0.95, a + swing * 0.4], 6, {
            bend: (s) => [0, swing * 0.25 * Math.sin(Math.PI * s)],
          }),
          (s) => 0.011 * Math.sin(Math.PI * s) ** 0.5,
          (s) => mix(mix(t.blush, t.cuff, 0.35), t.skin, 0.1 + 0.35 * (1 - s)),
        ),
      );
    }
  }
  const out = place(merge(parts), {
    position: [(-(face ? cut * MEAT_LONG + whole : whole) / 2) * size, 0, 0],
    scale: size,
  });
  return grounded(out);
}

/** Raw chicken: a plump drumstick lying askew, cream skin with a peach blush, its white bone up to the right. */
export function chickenRaw(): BufferGeometry {
  return place(drumstick({ finish: "raw", size: 1.14 }), { rotation: [0, 0.52, 0] });
}

export interface ChickenPieceSpec {
  readonly seed?: number;
  /** 1 is about 0.2 long (x), 0.125 deep (z) and 0.105 high; the pieces of the ingredient are 1 to 1.25. */
  readonly size?: number;
  readonly finish?: ChickenFinish;
  /** 0 to 1: a boiled skin taken towards cream, so that the piece stands off a broth, a curry or noodles. */
  readonly pale?: number;
}

/** The plan of a cut piece: five straight cuts with soft corners, no two pieces alike. 1 is the middle of a side. */
function cutPlan(seed: number): (v: number) => number {
  const sides = span(4).map((s, k) => ({
    a: s * 4 * ((Math.PI * 2) / 5) + 0.35 + 0.55 * (hash(k, 1, 3, seed) - 0.5),
    d: 0.8 + 0.26 * hash(k, 2, 5, seed),
  }));
  return latest(
    (v) =>
      sides.reduce((sum, { a, d }) => sum + Math.max(0, Math.cos(v - a) / d) ** 7, 0) ** (-1 / 7),
  );
}

/**
 * One cut piece of chicken lying on y 0: a chunk with straight cuts and soft corners. Its top slopes to the front
 * and is cut meat, with bold strokes along the grain; the skin is a coat of its own on the back (-z, a little -x)
 * that folds over the top edge and ends there in a lip. The piece the dishes use: raw for a matte mesh, boiled for
 * a glossy one.
 */
export function chickenPiece(spec: ChickenPieceSpec = {}): BufferGeometry {
  const { seed = 1, size = 1, finish = "boiled", pale = 0 } = spec;
  const t = finishTones(finish, pale);
  const plan = cutPlan(seed);
  const [rx, rz, high] = [
    0.092 + 0.008 * Math.sin(seed * 3),
    0.066 + 0.006 * Math.cos(seed * 2),
    0.085,
  ];
  const soft = (x: number): number => Math.sign(x) * Math.abs(x) ** 0.5;
  // u is the latitude (-pi/2 the underside, pi/2 the middle of the top), v the angle round it (a quarter turn = +z).
  const fn = (u: number, v: number): V3 => {
    const c = soft(Math.max(0, Math.cos(u))) * plan(v);
    const s = soft(Math.sin(u));
    const q: V3 = [c * Math.cos(v), s, c * Math.sin(v)];
    const top =
      high *
      (1 - 0.26 * q[2] + 0.1 * q[0] * Math.sin(seed * 5) + 0.16 * (noise(q, 1.7, seed) - 0.5));
    const y = s < 0 ? high * 0.36 * (1 + s) : lerp(high * 0.36, top, s);
    // Wider at the foot, and never quite upright.
    const lean = 1.06 - 0.2 * (y / high);
    return [rx * q[0] * lean, y, rz * q[2] * lean];
  };
  const body = surface(
    fn,
    [-Math.PI / 2, -0.9, 0.02, 0.5, 0.92, 1.28, Math.PI / 2],
    span(14, 0, Math.PI * 2),
    { wrap: true },
  );
  paint(body, (p, n) => {
    const meat = mix(fleshColour(t, p, seed), t.fleshLight, 0.6 * smooth(0.5, 0.95, n[1]));
    return mix(meat, t.fleshDeep, 0.4 * smooth(0.5, -0.1, n[1]));
  });

  // The skin: everything further back than `reach`, seen from above, a wandering line.
  const back = -Math.PI / 2 - 0.42;
  const behind = (p: V3): number => (p[0] / rx) * Math.cos(back) + (p[2] / rz) * Math.sin(back);
  const edgeAt = (v: number): number => {
    const reach = 0.13 + 0.06 * Math.sin(v * 2.6 + seed * 2);
    let [lo, hi] = [0, Math.PI / 2];
    for (let k = 0; k < 14; k += 1) {
      const m = (lo + hi) / 2;
      if (behind(fn(m, v)) > reach) lo = m;
      else hi = m;
    }
    return lo;
  };
  const skin = surface(
    (w, a) => {
      const v = back + a;
      const at = onSurface(fn, lerp(-0.5, edgeAt(v), Math.min(1, w)), v);
      // The coat is thick, and turns down to the meat at its edge.
      const side = smooth(1.32, 1.1, Math.abs(a));
      return add(at.p, mul(at.n, w > 1 ? -0.002 : 0.005 + 0.004 * side));
    },
    [0, 0.5, 0.8, 1, 1.01],
    span(10, -1.32, 1.32),
  );
  paint(skin, (p, n, [w]) =>
    mix(skinColour(t, p, n, seed), t.deep, w > 1 ? 0.9 : 0.25 * smooth(0.8, 0.3, w)),
  );

  // The grain: a few bold strokes on the cut, side by side, and where they run over the front edge.
  const onTop = (x: number, z: number): { p: V3; n: V3 } => {
    let v = Math.atan2(z / rz, x / rx);
    let u = 1;
    for (let round = 0; round < 3; round += 1) {
      let [lo, hi] = [0.1, Math.PI / 2];
      const far = Math.hypot(x / rx, z / rz);
      for (let k = 0; k < 14; k += 1) {
        u = (lo + hi) / 2;
        const p = fn(u, v);
        if (Math.hypot(p[0] / rx, p[2] / rz) > far) lo = u;
        else hi = u;
      }
      v = Math.atan2(z / rz, x / rx);
    }
    return onSurface(fn, u, v);
  };
  const strokes: [number, number, number, number][] = [
    // from x and z to x and z, as shares of the piece
    [-0.5, 0.24, 0.1, 0.06],
    [-0.08, 0.34, 0.62, 0.14],
    [-0.42, 0.56, 0.22, 0.6],
  ];
  const grain = strokes.map(([x0, z0, x1, z1], k) =>
    ribbon(
      span(4).map((s) =>
        onTop(rx * lerp(x0, x1, s), rz * (lerp(z0, z1, s) + 0.07 * Math.sin(Math.PI * s + k))),
      ),
      (s) => 0.0125 * Math.sin(Math.PI * (0.06 + 0.88 * s)) ** 0.7,
      () => t.grain,
      0.0028,
    ),
  );
  return grounded(place(merge([body, skin, ...grain]), { scale: size }));
}

/** The cut-up chicken of the counter: the end of the leg with its bone at the back, three uneven pieces in front of it. */
function cutUp(finish: ChickenFinish): BufferGeometry {
  const pieces: [number, number, number, number, number][] = [
    // x, z, yaw, size, seed
    [-0.12, 0.07, 0.3, 1.25, 1],
    [0.065, 0.135, -0.2, 1.08, 2.3],
    [0.17, 0.0, 0.6, 0.98, 3.7],
  ];
  return merge([
    place(drumstick({ finish, cut: 0.44, size: 0.95, seed: 3 }), {
      position: [-0.01, 0, -0.145],
      rotation: [0, 0.34, 0],
    }),
    ...pieces.map(([x, z, yaw, size, seed]) =>
      place(chickenPiece({ seed, size, finish }), { position: [x, 0, z], rotation: [0, yaw, 0] }),
    ),
  ]);
}

/** Chopped chicken: raw pieces, cream skin over peach flesh. */
export const chickenChopped = (): BufferGeometry => cutUp("raw");
/** Boiled chicken: the same pieces, a glossy golden skin over white meat. */
export const chickenCooked = (): BufferGeometry => cutUp("boiled");
