import type { BufferGeometry } from "three";
import {
  bothSides,
  hash,
  merge,
  mix,
  noise,
  paint,
  place,
  ramp,
  ribbon,
  smooth,
  span,
  surface,
  unit,
  type Rgb,
  type V3,
  tones,
} from "../../../paint";
import { PAINT_BEEF } from "../../../style/paint-proteins";
import { between, grounded } from "./forms";

/**
 * Beef is the deep red of the set: a wine red with fine white marbling and only a crescent of cream fat, where pork
 * is rose with broad bands of it. Its outlines are round (a steak, oval slices), pork's are straight.
 */
export const BEEF = tones(PAINT_BEEF);

const STEAK = { rx: 0.232, rz: 0.176, high: 0.112 } as const;

/** The outline of the steak at an angle (0 is +x, a quarter turn the front): a kidney with a dent in its front. */
function steakRim(a: number): number {
  const dent = Math.exp(-(((a - 1.25) / 0.42) ** 2));
  return 1 + 0.06 * Math.cos(2 * a + 0.5) + 0.045 * Math.sin(3 * a + 1) - 0.1 * dent;
}

/** How much of the fat cap there is at an angle: it lies along the back of the steak and round its left end. */
function cap(a: number): number {
  let d = a - 4.05;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.exp(-((d / 1.05) ** 4));
}

/** How far the fat reaches in from the edge at an angle, as a share of the radius. */
const fatWidth = (a: number): number => 0.09 + 0.17 * cap(a) * (1 + 0.2 * Math.sin(5 * a));

/** The top of the steak over a place: a low dome with the soft swell of the muscle. */
function steakTop(x: number, z: number): number {
  const a = Math.atan2(z / STEAK.rz, x / STEAK.rx);
  const f = Math.min(1, Math.hypot(x / STEAK.rx, z / STEAK.rz) / steakRim(a));
  return (
    STEAK.high * (1 + 0.07 * (1 - f * f)) +
    0.005 * Math.sin(x * 21 + 1) * Math.sin(z * 26 + 2) * (1 - f ** 4)
  );
}

function onSteak(x: number, z: number): { p: V3; n: V3 } {
  const e = 2e-3;
  const dx = (steakTop(x + e, z) - steakTop(x - e, z)) / (2 * e);
  const dz = (steakTop(x, z + e) - steakTop(x, z - e)) / (2 * e);
  return { p: [x, steakTop(x, z), z], n: unit([-dx, 1, -dz]) };
}

function meatColour(p: V3, seed: number): Rgb {
  const grain = noise([p[0] * 9, p[1] * 9, p[2] * 40], 1, seed);
  const blotch = noise(p, 11, seed + 3);
  return mix(
    mix(BEEF.meat, BEEF.deep, 0.8 * smooth(0.35, 0.75, grain)),
    BEEF.light,
    0.6 * smooth(0.5, 0.85, blotch),
  );
}

/**
 * Raw beef: a thick rib steak, deep red, a crescent of cream fat along its back, a seam of fat curving through the
 * meat and fine marbling.
 */
export function beefRaw(): BufferGeometry {
  // u: 0 on the ground, up the wall, over the rim, across the fat, then the meat in to the middle (1).
  // [u, share of the radius, share of the height]; past 0.5 the radius is a share of the meat's own edge.
  const wall: readonly (readonly number[])[] = [
    [0, 0.965, 0],
    [0.1, 1, 0.26],
    [0.22, 1, 0.74],
    [0.3, 0.975, 0.96],
    [0.36, 0.93, 1],
  ];
  const fn = (u: number, a: number): V3 => {
    const rim = steakRim(a);
    const inner = 1 - fatWidth(a);
    let f: number;
    let high = 1;
    if (u <= 0.36) {
      const [share, h] = between(wall, u) as [number, number];
      f = share;
      high = h;
    } else if (u <= 0.5) f = 0.93 + (inner + 0.012 - 0.93) * ((u - 0.36) / 0.14);
    else if (u <= 0.54) f = inner + 0.012 - 0.024 * ((u - 0.5) / 0.04);
    else f = (inner - 0.012) * (1 - (u - 0.54) / 0.46);
    const x = STEAK.rx * rim * f * Math.cos(a);
    const z = STEAK.rz * rim * f * Math.sin(a);
    return [x, high >= 1 ? steakTop(x, z) : high * steakTop(x, z), z];
  };
  const us = [0, 0.1, 0.22, 0.3, 0.36, 0.5, 0.54, 0.68, 0.84, 1];
  const steak = surface(fn, us, span(24, 0, Math.PI * 2), { wrap: true });
  paint(steak, (p, _n, [u, a]) => {
    const capped = smooth(0.25, 0.6, cap(a));
    const fat = mix(BEEF.fat, BEEF.fatWarm, 0.5 * smooth(0.35, 0.8, noise(p, 16, 5)));
    if (u < 0.33) {
      // The wall: deep red meat, cream where the cap comes down it.
      const red = mix(BEEF.wall, BEEF.meat, 0.5 * smooth(0, 0.3, u));
      return mix(red, mix(fat, BEEF.fatWarm, 0.5), capped);
    }
    // Round the rest of the edge there is only a thin trim, rosier than the cap.
    if (u < 0.52) return mix(mix(BEEF.trim, BEEF.light, 0.25), fat, capped);
    return meatColour(p, 2);
  });
  const parts = [steak];
  const line = (
    points: readonly (readonly [number, number])[],
    wide: number,
    colour: Rgb,
  ): void => {
    parts.push(
      ribbon(
        points.map(([x, z]) => onSteak(x, z)),
        (s) => wide * Math.sin(Math.PI * s) ** 0.55,
        () => colour,
      ),
    );
  };
  // The seam between the eye of the steak and its cap: one bold curve of fat.
  line(
    span(12).map((s) => {
      const t = -0.95 + 1.9 * s;
      return [0.165 * t - 0.01, 0.058 - 0.075 * (1 - t * t) + 0.012 * Math.sin(t * 5)] as const;
    }),
    0.017,
    BEEF.fat,
  );
  // Marbling: short wavy threads of fat along the grain.
  const threads: [number, number, number, number][] = [
    [-0.115, -0.05, 0.4, 0.085],
    [-0.02, -0.065, -0.25, 0.1],
    [0.085, -0.045, 0.5, 0.075],
    [0.03, -0.012, 0.15, 0.07],
    [-0.09, 0.075, -0.3, 0.07],
    [0.07, 0.085, 0.35, 0.075],
  ];
  threads.forEach(([x, z, turn, long], k) => {
    line(
      span(7).map((s) => {
        const along = (s - 0.5) * long;
        // Each thread is one soft bow, not a zigzag.
        const side =
          0.012 * Math.sin(Math.PI * s) * (k % 2 === 0 ? 1 : -1) + 0.003 * Math.sin(s * 9 + k);
        return [
          x + along * Math.cos(turn) - side * Math.sin(turn),
          z + along * Math.sin(turn) + side * Math.cos(turn),
        ] as const;
      }),
      0.0085,
      BEEF.marbling,
    );
  });
  return place(merge(parts), { rotation: [0, 0.16, 0] });
}

export interface BeefSliceSpec {
  readonly seed?: number;
  /** 1 is the slice of the ingredient: 0.3 long (x), 0.19 wide (z), 0.024 high. */
  readonly size?: number;
  /** 0 raw, 1 cooked grey-brown by a hot broth all round its edge with a rare middle (as it lies in pho). */
  readonly done?: number;
  /** How high the slice drapes over what is under it (its middle above its rim), at size 1. */
  readonly drape?: number;
  /** Both sides (a slice that stands or hangs); a slice that lies flat needs only its top. */
  readonly twoSided?: boolean;
}

/**
 * One thin slice of beef lying on y 0: a long oval with a ragged edge that ripples, a cap of fat at its far end
 * (+x), threads of marbling along it. The piece the dishes use: raw for a matte mesh, `done` for a glossy one in a
 * broth.
 */
export function beefSlice(spec: BeefSliceSpec = {}): BufferGeometry {
  const { seed = 1, size = 1, done = 0, drape = 0.007, twoSided = false } = spec;
  const long = 0.15;
  const wide = 0.095;
  const flat = (f: number, a: number): readonly [number, number] => {
    const c = Math.cos(a);
    const sn = Math.sin(a);
    // Between an oval and a strip, with a ragged edge.
    const box = 1 / (Math.abs(c) ** 2.6 + Math.abs(sn) ** 2.6) ** (1 / 2.6);
    const ragged = 1 + 0.05 * Math.sin(3 * a + seed) + 0.035 * Math.sin(5 * a + seed * 2.3);
    const r = Math.min(f, 1) * box * ragged;
    return [long * r * c, wide * r * sn];
  };
  // A thin sheet: it drapes, and a soft fold runs across it.
  const high = (x: number, z: number, f: number): number =>
    0.005 +
    drape * (1 - f * f) +
    0.007 * Math.sin(x * 30 + seed * 1.7) * (0.3 + 0.7 * f) +
    // The edge of a thin slice never lies flat: it ruffles.
    0.006 * f ** 3 * Math.sin(Math.atan2(z, x) * 5 + seed * 2.1);
  const fn = (f: number, a: number): V3 => {
    const [x, z] = flat(f, a);
    return [x, f > 1 ? 0 : high(x, z, Math.min(1, f)), z];
  };
  const g = surface(fn, [1.02, 1, 0.9, 0.86, 0.6, 0.3, 0], span(16, 0, Math.PI * 2), {
    wrap: true,
  });
  // The cap of fat lies round the far end.
  const fatAt = (a: number): number => smooth(0.62, 0.86, Math.cos(a - 0.25 * Math.sin(seed)));
  paint(g, (p, _n, [f, a]) => {
    const fold = 0.5 + 0.5 * Math.sin(p[0] * 30 + seed * 1.7);
    const rare = mix(meatColour(p, seed), BEEF.deep, 0.35 * (1 - fold));
    const fat = mix(BEEF.fat, BEEF.fatWarm, 0.3 + 0.3 * noise(p, 30, seed));
    const rim = f >= 0.88;
    const raw = rim ? mix(mix(rare, BEEF.deep, f > 1 ? 0.6 : 0.3), fat, fatAt(a)) : rare;
    if (done <= 0) return raw;
    const cooked = ramp(
      [
        [0, rare],
        [0.32, rare],
        [0.62, mix(rare, BEEF.turning, 0.55)],
        [0.86, BEEF.done],
        [1, mix(BEEF.done, BEEF.edge, 0.5)],
        [1.02, BEEF.edge],
      ],
      f,
    );
    return mix(raw, rim ? mix(cooked, mix(fat, BEEF.done, 0.35), fatAt(a)) : cooked, done);
  });
  const parts = [twoSided ? bothSides(g) : g];
  // Marbling: a long seam of fat down each half of the slice, and fine threads that run with it.
  const threads: [number, number, number, number][] = [
    // x and z of its start (shares of the half length and width), how far it runs, how wide it is
    [-0.68, -0.5, 1.25, 0.013],
    [-0.5, 0.4, 1.0, 0.011],
    [-0.3, -0.16, 0.7, 0.0065],
    [-0.45, 0.74, 0.7, 0.0065],
  ];
  threads.forEach(([x0, z0, run, thick], k) => {
    const path = span(5).map((s) => {
      const x = long * (x0 + run * s);
      const z = wide * (z0 + 0.1 * Math.sin(s * 3.4 + k * 2 + seed) + 0.07 * Math.sin(Math.PI * s));
      const f = Math.min(0.85, Math.hypot(x / long, z / wide));
      return { p: [x, high(x, z, f), z] as V3, n: [0, 1, 0] as V3 };
    });
    parts.push(
      ribbon(
        path,
        (s) => thick * Math.sin(Math.PI * s) ** 0.6,
        () => (done > 0 ? mix(BEEF.marbling, BEEF.turning, 0.3 * done) : BEEF.marbling),
        0.0022,
      ),
    );
  });
  return grounded(place(merge(parts), { scale: size }));
}

/**
 * Chopped beef: four thin slices in a row, each lying on the one before it, deep red with seams of marbling and a
 * pale cap of fat at the far end of each.
 */
export function beefChopped(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < 4; i += 1) {
    const tilt = i === 0 ? 0.14 : 0.36;
    const slice = place(beefSlice({ seed: i * 1.9 + 1, size: 1 + 0.05 * (hash(i, 5, 3) - 0.5) }), {
      rotation: [tilt, 0, 0],
      position: [0, 0.095 * Math.sin(tilt) + i * 0.003, 0],
    });
    parts.push(
      place(slice, {
        rotation: [0, Math.PI / 2 + 0.16 * (hash(i, 2, 3) - 0.5), 0],
        position: [(i - 1.5) * 0.088, 0, 0.03 * (hash(i, 7, 3) - 0.5)],
      }),
    );
  }
  return place(merge(parts), { rotation: [0, 0.2, 0] });
}
