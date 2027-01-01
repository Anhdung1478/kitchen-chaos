import type { BufferGeometry } from "three";
import {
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
  revolve,
  smooth,
  span,
  surface,
  type V3,
  tones,
} from "../../../paint";
import { PAINT_EGG } from "../../../style/paint-proteins";
import { strip } from "../../produce/paint/shared";
import { grounded } from "./forms";

export const EGG = tones(PAINT_EGG);

/** The outline of the fried white at an angle: a loose blob. */
const blob = (a: number): number =>
  0.185 *
  (1 + 0.1 * Math.sin(2 * a + 0.6) + 0.075 * Math.sin(3 * a + 2.1) + 0.045 * Math.sin(5 * a + 1));
const YOLK: V3 = [0.018, 0, -0.012];

export interface FriedEggSpec {
  /** 1 is 0.41 wide (x), 0.37 deep (z) and 0.065 high; the egg of the counter is 1.12. */
  readonly size?: number;
  /** A grind of pepper with a few flakes of chilli over the white. */
  readonly pepper?: boolean;
}

/**
 * A fried egg lying on y 0: a glossy orange yolk on a soft white whose edge has fried to a lacy brown crisp. The
 * piece the dishes use; for a glossy mesh.
 */
export function friedEgg(spec: FriedEggSpec = {}): BufferGeometry {
  const { size = 1, pepper = true } = spec;
  // From the ground at the edge, over the crisp rim, in to the middle: [share of the radius, height, paint].
  const rows: [number, number, number][] = [
    [1.0, 0, 0],
    [1.0, 0.007, 0.5],
    [0.96, 0.012, 1],
    [0.9, 0.011, 2],
    [0.78, 0.014, 3],
    [0.52, 0.02, 4],
    [0.3, 0.024, 5],
    [0, 0.025, 5],
  ];
  const whiteFn = (u: number, a: number): V3 => {
    const row = rows[Math.min(rows.length - 1, Math.max(0, Math.round(u)))] as [
      number,
      number,
      number,
    ];
    const lace = row[0] > 0.9 ? 1 + 0.03 * Math.sin(9 * a + 1.3) + 0.02 * Math.sin(14 * a) : 1;
    const r = blob(a) * row[0] * lace;
    const bump = row[0] < 0.9 && row[0] > 0.1 ? 0.003 * Math.sin(a * 4 + row[0] * 9) : 0;
    return [r * Math.cos(a), row[1] + bump, r * Math.sin(a)];
  };
  // The lace of the rim needs many points, the smooth white inside it few.
  const around = [32, 32, 32, 32, 16, 16, 8, 0];
  const white = strip(
    around.map((n, u) =>
      (n === 0 ? [0] : span(n, 0, Math.PI * 2)).map((v) => ({ p: whiteFn(u, v), u, v })),
    ),
  );
  paint(white, (p, _n, [u, a]) => {
    const tag = (rows[Math.round(u)] as [number, number, number])[2];
    // Some stretches of the edge fried darker than others.
    const fried = smooth(0.5, 0.82, noise([Math.cos(a), Math.sin(a), 0], 2.6, 8));
    const edge = mix(EGG.crisp, EGG.brown, fried);
    return ramp(
      [
        [0, mix(EGG.brown, EGG.burnt, fried)],
        [0.5, edge],
        [1, mix(EGG.crisp, edge, 0.5)],
        [2, mix(EGG.cream, EGG.crisp, 0.25 * fried)],
        [3, EGG.whiteWarm],
        [4, EGG.white],
        [5, mix(EGG.white, EGG.whiteWarm, 0.5 + 0.5 * noise(p, 14, 2))],
      ],
      tag,
    );
  });
  // The yolk: a dome, deep orange at its foot, lighter on top.
  const yolkRows = span(4);
  const { fn: yolkFn, geometry: yolk } = revolve(
    (u) => {
      const t = (u * Math.PI) / 2;
      return [0.064 * Math.cos(t) ** 0.8, 0.02 + 0.043 * Math.sin(t)];
    },
    yolkRows,
    14,
  );
  paint(yolk, (_p, _n, [u]) =>
    ramp(
      [
        [0, EGG.yolkRim],
        [0.45, EGG.yolk],
        [1, EGG.yolkTop],
      ],
      u,
    ),
  );
  const shine = onSurface(yolkFn, 0.66, 2.95);
  const glint = onSurface(yolkFn, 0.76, 3.1);
  const yolkMarks = dabs([
    {
      ...shine,
      size: 0.046,
      aspect: 0.5,
      turn: 0.9,
      colour: EGG.yolkShine,
      rim: EGG.yolkTop,
      sides: 8,
    },
    { ...glint, size: 0.011, aspect: 0.7, turn: 0.9, colour: EGG.glint },
  ]);
  // A grind of pepper with a few flakes of chilli.
  const parts: BufferGeometry[] = [white, place(merge([yolk, yolkMarks]), { position: YOLK })];
  const specks = [];
  for (let k = 0; k < 14; k += 1) {
    const a = hash(k, 1, 9) * Math.PI * 2;
    const f = lerp(0.42, 0.8, hash(k, 2, 9));
    const r = blob(a) * f;
    specks.push({
      p: [r * Math.cos(a), lerp(0.021, 0.015, smooth(0.5, 0.8, f)) + 0.003, r * Math.sin(a)] as V3,
      n: [0, 1, 0] as V3,
      size: 0.006 + 0.006 * hash(k, 3, 9),
      aspect: 0.7,
      turn: hash(k, 4, 9) * 3,
      colour: k % 4 === 0 ? EGG.chilli : EGG.pepper,
    });
  }
  if (pepper) parts.push(dabs(specks));
  return place(merge(parts), { scale: size });
}

/** The fried egg of the counter. */
export const eggFried = (): BufferGeometry => friedEgg({ size: 1.12 });

/** Half the length, half the width and the depth of half a boiled egg at size 1. */
const HALF = { long: 0.138, wide: 0.108, deep: 0.1 } as const;
const BOILED_YOLK = { at: [-0.02, 0] as const, r: 0.064 } as const;

export interface BoiledEggSpec {
  /** 1 is 0.28 long (x), 0.22 wide (z) and 0.115 high. */
  readonly size?: number;
  readonly seed?: number;
  /** How far the cut face is tipped towards the front (+z), in radians. */
  readonly tip?: number;
}

/**
 * Half a boiled egg lying on its back on y 0, cut face up, its blunt end at -x: a white bowl, a pure white face and
 * a round yolk, chalky at its rim and soft in the middle. The piece the dishes use; for a glossy mesh.
 */
export function boiledEggHalf(spec: BoiledEggSpec = {}): BufferGeometry {
  const { size = 1, seed = 1, tip = 0 } = spec;
  // The outline of the cut face: an egg, narrower towards +x.
  const rim = (a: number): readonly [number, number] => [
    HALF.long * Math.cos(a) + 0.012 * Math.cos(a) ** 2,
    HALF.wide * Math.sin(a) * (1 - 0.17 * Math.cos(a)),
  ];
  const yolkR = (a: number): number =>
    BOILED_YOLK.r * (1 + 0.04 * Math.sin(2 * a + seed) + 0.03 * Math.sin(3 * a + seed * 2));
  // u: 0 the keel of the bowl, 1 the rim, 2 the edge of the yolk, 3 its middle.
  const fn = (u: number, a: number): V3 => {
    if (u <= 1) {
      const s = ((1 - u) * Math.PI) / 2;
      const [x, z] = rim(a);
      const out = Math.cos(s) ** 0.85;
      return [x * out, -HALF.deep * Math.sin(s) ** 1.1, z * out];
    }
    const [rx, rz] = rim(a);
    const r = yolkR(a);
    const yx = BOILED_YOLK.at[0] + r * Math.cos(a);
    const yz = BOILED_YOLK.at[1] + r * Math.sin(a);
    if (u <= 2) {
      const t = u - 1;
      // The white is cut clean: flat, a hair hollow towards the yolk.
      return [lerp(rx, yx, t), -0.002 * Math.sin(Math.PI * t), lerp(rz, yz, t)];
    }
    const f = 3 - u;
    return [
      BOILED_YOLK.at[0] + r * f * Math.cos(a),
      0.013 * (1 - f * f) ** 0.8,
      BOILED_YOLK.at[1] + r * f * Math.sin(a),
    ];
  };
  const us = [0, 0.4, 0.75, 0.94, 1, 1.07, 1.55, 1.95, 2.05, 2.4, 2.72, 3];
  const half = surface(fn, us, span(18, 0, Math.PI * 2), { wrap: true });
  paint(half, (p, _n, [u]) => {
    if (u < 1.001) {
      // The outside of the white: a shade greyer than the face, deeper underneath.
      return mix(EGG.boiledShade, EGG.boiledSkin, smooth(0.1, 0.9, u));
    }
    if (u < 2)
      return mix(
        EGG.boiledFace,
        EGG.boiledSkin,
        0.5 * smooth(1.3, 1.02, u) + 0.12 * noise(p, 30, seed),
      );
    const soft = smooth(0.5, 0.9, noise([p[0], 0, p[2]], 26, seed + 2));
    return ramp(
      [
        [2, EGG.yolkChalk],
        [2.25, mix(EGG.yolkChalk, EGG.yolkSet, 0.7)],
        [2.55, mix(EGG.yolkSet, EGG.yolkSoft, 0.55 + 0.3 * soft)],
        [3, mix(EGG.yolkSoft, EGG.yolkSet, 0.25 * soft)],
      ],
      u,
    );
  });
  // The soft middle of the yolk is wet: one painted light on it.
  const shine = onSurface(fn, 2.62, 3.6);
  const glint = onSurface(fn, 2.5, 3.75);
  const marks = dabs([
    {
      ...shine,
      size: 0.032,
      aspect: 0.45,
      turn: 0.7,
      colour: EGG.yolkShine,
      rim: mix(EGG.yolkSet, EGG.yolkSoft, 0.6),
      sides: 8,
    },
    { ...glint, size: 0.008, aspect: 0.7, turn: 0.7, colour: EGG.glint },
  ]);
  return grounded(place(merge([half, marks]), { rotation: [tip, 0, 0], scale: size }));
}

/**
 * A boiled egg cut in two: one half lies on its back, its face tipped towards the player, the other leans on it on
 * its edge, so that the round back of the white shows as well as the yolk.
 */
export function eggBoiled(): BufferGeometry {
  const lying = place(boiledEggHalf({ seed: 1, tip: 0.3 }), {
    position: [-0.1, 0, 0.045],
    rotation: [0, 0.38, 0],
  });
  const leaning = place(boiledEggHalf({ seed: 4, tip: 1.02 }), {
    position: [0.095, 0, -0.03],
    rotation: [0, -0.3, 0],
  });
  return merge([lying, leaning]);
}
