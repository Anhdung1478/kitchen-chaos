import type { BufferGeometry } from "three";
import {
  hash,
  lerp,
  merge,
  mix,
  noise,
  paint,
  ribbon,
  smooth,
  span,
  surface,
  unit,
  type Rgb,
  type V3,
  tones,
} from "../../../paint";
import { PAINT_RICE_PAPER } from "../../../style/paint-pantry";

export const RICE_PAPER = tones(PAINT_RICE_PAPER);

const RADIUS = 0.222;
/** The sheets under the top one, and how far each is from the next. */
const UNDER = 4;
const STEP = 0.0135;
const THICK = 0.0075;
/** How far the top sheet has curled up at the back left as it dried. */
const CURL = 0.05;

/** Where the middle of each sheet lies: a little out of line with the one under it. */
const sheetMiddle = (k: number): readonly [number, number] => [
  0.014 * Math.sin(k * 2.1 + 0.4),
  0.012 * Math.cos(k * 1.7 + 1.1),
];

/** The edge of a sheet at an angle: none of them is quite round, and they are not all one size. */
function sheetEdge(k: number, a: number): readonly [number, number] {
  const [dx, dz] = sheetMiddle(k);
  const r =
    RADIUS *
    (1 - 0.018 * (k % 2)) *
    (1 + 0.014 * Math.sin(3 * a + k * 1.9) + 0.008 * Math.sin(5 * a + k));
  return [dx + r * Math.cos(a), dz + r * Math.sin(a)];
}

const TOP_Y = UNDER * STEP + THICK;

/** Where the rows of the top sheet are, as shares of its radius: its rim, and in to its middle. */
const TOP_ROWS = [0.955, 0.7, 0.4, 0] as const;

/** How far up the curl a place of the top sheet is: nothing in the middle, all of it at the rim, straight between the rows. */
function curled(f: number): number {
  const knots: [number, number][] = [
    [0, 0],
    [0.4, 0.02],
    [0.7, 0.28],
    [0.955, 0.86],
    [1.01, 1],
  ];
  for (let i = 1; i < knots.length; i += 1) {
    const [f0, c0] = knots[i - 1] as [number, number];
    const [f1, c1] = knots[i] as [number, number];
    if (f <= f1) return lerp(c0, c1, Math.max(0, (f - f0) / (f1 - f0)));
  }
  return 1;
}

/** How high the top sheet stands at a place: it bows a little and curls up towards the back left. */
function topHigh(x: number, z: number): number {
  const [mx, mz] = sheetMiddle(UNDER);
  const a = Math.atan2(z - mz, x - mx);
  const [ex, ez] = sheetEdge(UNDER, a);
  const f = Math.hypot(x - mx, z - mz) / Math.hypot(ex - mx, ez - mz);
  const towards = Math.max(0, Math.cos(a - Math.atan2(-0.8, -0.6)));
  return TOP_Y + curled(f) * (CURL * towards ** 1.5 + 0.007 * Math.sin(2 * a + 1));
}

/** The imprint of the woven bamboo tray a sheet dried on: two sets of lines across each other. */
function weave(): BufferGeometry {
  const lines: BufferGeometry[] = [];
  const pitch = 0.066;
  const reach = RADIUS * 0.93;
  const middle = sheetMiddle(UNDER);
  for (const turn of [Math.PI / 4, -Math.PI / 4]) {
    const along: readonly [number, number] = [Math.cos(turn), Math.sin(turn)];
    const side: readonly [number, number] = [-along[1], along[0]];
    for (let k = -3; k <= 3; k += 1) {
      const off = (k + (turn > 0 ? 0.18 : -0.18)) * pitch;
      if (Math.abs(off) > reach - 0.02) continue;
      const half = Math.sqrt(reach * reach - off * off);
      const steps = Math.max(3, Math.round((half * 2) / 0.05));
      const points = span(steps).map((s) => {
        const d = lerp(-half, half, s);
        const x = side[0] * off + along[0] * d + middle[0];
        const z = side[1] * off + along[1] * d + middle[1];
        const e = 0.004;
        const n = unit([
          -(topHigh(x + e, z) - topHigh(x - e, z)) / (2 * e),
          1,
          -(topHigh(x, z + e) - topHigh(x, z - e)) / (2 * e),
        ]);
        return { p: [x, topHigh(x, z), z] as V3, n };
      });
      lines.push(
        ribbon(
          points,
          (s) => 0.0125 * (0.55 + 0.45 * smooth(0, 0.1, Math.min(s, 1 - s))),
          // Woven: a line goes over and under the lines it crosses, lighter and darker by turns.
          (s) => {
            const d = lerp(-half, half, s);
            const over =
              0.5 +
              0.5 *
                Math.sin(
                  (d / pitch) * Math.PI + (k % 2 === 0 ? 0 : Math.PI) + (turn > 0 ? 0 : Math.PI),
                );
            // It fades out towards the rim of the sheet.
            return mix(
              RICE_PAPER.sheet,
              mix(RICE_PAPER.weaveDeep, RICE_PAPER.weaveLight, 0.15 + 0.6 * over),
              0.25 + 0.75 * smooth(0, 0.14, Math.min(s, 1 - s)),
            );
          },
          0.002,
        ),
      );
    }
  }
  return merge(lines);
}

/**
 * Rice paper: a pile of thin round sheets, frosted and a little green-grey, each with a bright rim, the woven imprint
 * of the bamboo tray across the top one, which has curled up at the back as it dried. One surface and its lines.
 */
export function ricePaperStack(): BufferGeometry {
  // Rows from the ground up the side of the pile, then over the top sheet in to its middle:
  // [sheet, share of its radius, height above the sheet's foot, paint].
  const rows: [number, number, number, number][] = [];
  for (let k = 0; k <= UNDER; k += 1) {
    rows.push([k, 1, 0, 0]);
    rows.push([k, 1.006, THICK, 1]);
  }
  TOP_ROWS.forEach((f, i) => rows.push([UNDER, f, THICK, i === 0 ? 2 : 3]));
  const fn = (u: number, a: number): V3 => {
    const [k, f, up] = rows[Math.min(rows.length - 1, Math.max(0, Math.round(u)))] as [
      number,
      number,
      number,
      number,
    ];
    const [ex, ez] = sheetEdge(k, a);
    const mid = sheetMiddle(k);
    const x = lerp(mid[0], ex, f);
    const z = lerp(mid[1], ez, f);
    if (k < UNDER) return [x, k * STEP + up, z];
    const high = topHigh(x, z);
    return [x, high - (THICK - up), z];
  };
  const g = surface(
    fn,
    rows.map((_, i) => i),
    span(22, 0, Math.PI * 2),
    { wrap: true },
  );
  paint(g, (p, _n, [u, a]) => {
    const [k, f, , tag] = rows[Math.round(u)] as [number, number, number, number];
    const lifted = smooth(TOP_Y + 0.004, TOP_Y + CURL, p[1]);
    if (tag === 0)
      return k === 0
        ? RICE_PAPER.deep
        : mix(
            RICE_PAPER.gap,
            RICE_PAPER.deep,
            k === UNDER ? 0.5 * lifted : 0.2 * hash(k, Math.round(a * 4), 1),
          );
    if (tag === 1) return mix(RICE_PAPER.rim, RICE_PAPER.sheetLight, 0.5 * hash(k, 2, 2));
    if (tag === 2) return mix(RICE_PAPER.sheetLight, RICE_PAPER.rim, 0.3 + 0.6 * lifted);
    // The sheet itself: frosted, clouded here and there, clearer where it has lifted off the pile.
    const cloud = smooth(0.3, 0.8, noise(p, 9, 4));
    const c: Rgb = mix(
      mix(RICE_PAPER.sheetShade, RICE_PAPER.sheet, 0.35 + 0.65 * cloud),
      RICE_PAPER.sheetLight,
      0.5 * smooth(0.5, 0, f),
    );
    return mix(c, RICE_PAPER.rim, 0.55 * lifted);
  });
  return merge([g, weave()]);
}

export interface Wrapper {
  /** How long the roll is and how thick, and how far its ends are rounded in. */
  readonly length?: number;
  readonly radius?: number;
  /** What shows through the skin along the roll: a colour for a place (s from 0 to 1 along it, the point). */
  readonly through?: (s: number, p: V3) => Rgb | undefined;
  readonly seed?: number;
}

/**
 * A sheet of rice paper rolled round a filling (a fresh spring roll): a soft fat roll along x, lying on y 0, its
 * skin frosted white where it is double, clearer in between, so that `through` (the filling) shows through it.
 * Painted, not yet lit.
 */
export function ricePaperRoll(o: Wrapper = {}): BufferGeometry {
  const length = o.length ?? 0.3;
  const radius = o.radius ?? 0.052;
  const seed = o.seed ?? 1;
  const us = [0, 0.03, 0.09, 0.2, 0.35, 0.5, 0.65, 0.8, 0.91, 0.97, 1];
  const fn = (u: number, a: number): V3 => {
    // Full along its length, the ends tucked in and rounded off; a little flat where it lies.
    const full = Math.max(0, 1 - Math.abs(2 * u - 1) ** 4.5) ** 0.42;
    const lumpy = 1 + 0.07 * (noise([u * 5, Math.cos(a), Math.sin(a)], 1.7, seed) - 0.5);
    const c = Math.cos(a);
    const r = radius * full * lumpy * (c < 0 ? 1 + 0.25 * c : 1);
    return [(u - 0.5) * length, radius * 0.8 + r * c * (c < 0 ? 0.8 : 1), -r * Math.sin(a)];
  };
  const g = surface(fn, us, span(12, 0, Math.PI * 2), { wrap: true });
  return paint(g, (p, n, [u, a]) => {
    const cloud = smooth(0.35, 0.8, noise(p, 22, seed + 2));
    // The seam of the sheet runs along the roll; the skin is double and whiter at the tucked-in ends.
    const seam = Math.exp(-((Math.atan2(Math.sin(a - 0.9), Math.cos(a - 0.9)) / 0.16) ** 2));
    const ends = smooth(0.72, 0.98, Math.abs(2 * u - 1));
    const skin = mix(
      mix(RICE_PAPER.sheetShade, RICE_PAPER.sheet, 0.3 + 0.7 * cloud),
      RICE_PAPER.rim,
      Math.max(0.75 * seam, ends),
    );
    const inside = o.through?.(u, p);
    const shown =
      inside === undefined
        ? skin
        : mix(inside, skin, Math.max(0.38 + 0.2 * cloud, 0.85 * seam, ends));
    return mix(shown, RICE_PAPER.rim, 0.25 * smooth(0.6, 1, n[1]));
  });
}
