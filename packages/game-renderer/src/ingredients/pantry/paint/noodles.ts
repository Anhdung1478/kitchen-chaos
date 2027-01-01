import type { BufferGeometry } from "three";
import {
  add,
  cross,
  hash,
  latest,
  lerp,
  merge,
  mix,
  mul,
  noise,
  paint,
  place,
  smooth,
  span,
  sub,
  surface,
  tube,
  unit,
  type Rgb,
  type V3,
  tones,
} from "../../../paint";
import { PAINT_NOODLE, PAINT_NOODLE_BAND } from "../../../style/paint-pantry";

/** Rice noodles are white, flat and wide; wheat noodles are yellow, thin and wavy. */
export type NoodleKind = "rice" | "wheat";
/** Dry from the packet (chalky, matte colours), or cooked (lighter, wet). */
export type NoodleFinish = "dry" | "cooked";

export interface NoodleTones {
  readonly light: Rgb;
  readonly mid: Rgb;
  readonly shade: Rgb;
  readonly deep: Rgb;
}

export const NOODLE: Record<NoodleKind, Record<NoodleFinish, NoodleTones>> = tones(PAINT_NOODLE);

/** Half the width and half the thickness of one noodle of each kind. */
export const NOODLE_SIZE: Record<NoodleKind, { wide: number; thick: number }> = {
  rice: { wide: 0.0145, thick: 0.0055 },
  wheat: { wide: 0.0105, thick: 0.0085 },
};

/** Where a noodle lies in broth or sauce: below `level` it takes `colour`, over `depth`. */
export interface Soak {
  readonly level: number;
  readonly colour: Rgb;
  readonly depth?: number;
}
const soaked = (c: Rgb, y: number, soak?: Soak): Rgb =>
  soak ? mix(c, soak.colour, 0.85 * smooth(soak.level + (soak.depth ?? 0.012), soak.level, y)) : c;

export interface StrandLook {
  readonly kind: NoodleKind;
  readonly finish?: NoodleFinish;
  /** Half the width and half the thickness; the kind's own if not given. */
  readonly wide?: number;
  readonly thick?: number;
  /** Sides of the cross-section: 4 (a flat lens, the default) or 3 (a ridge, cheaper). */
  readonly sides?: number;
  /** A closed loop: the two ends meet instead of tapering to a point. */
  readonly closed?: boolean;
  readonly soak?: Soak;
}

/**
 * One noodle along a path (s from 0 to 1): pale on top, shaded on its sides, so that noodles lying side by side draw
 * a line between each other. `rows` is how many steps it has along its length, or the places of its rows.
 */
export function noodleStrand(
  path: (s: number) => V3,
  rows: number | readonly number[],
  look: StrandLook,
): BufferGeometry {
  const tones = NOODLE[look.kind][look.finish ?? "cooked"];
  const wide = look.wide ?? NOODLE_SIZE[look.kind].wide;
  const thick = look.thick ?? NOODLE_SIZE[look.kind].thick;
  const us =
    typeof rows === "number"
      ? look.closed
        ? span(rows)
        : [0, 0.012, ...span(rows - 2, 0.05, 0.95), 0.988, 1]
      : rows;
  const { geometry } = tube(
    path,
    (u, a) =>
      !look.closed && (u <= 0 || u >= 1)
        ? 0
        : 1 / Math.sqrt((Math.cos(a) / thick) ** 2 + (Math.sin(a) / wide) ** 2),
    us,
    look.sides ?? 4,
  );
  return paint(geometry, (p, n) => {
    const top = smooth(-0.2, 0.7, n[1]);
    const c = mix(
      mix(tones.deep, tones.shade, smooth(-0.9, -0.1, n[1])),
      mix(tones.mid, tones.light, smooth(0.45, 0.95, n[1])),
      top,
    );
    return soaked(c, p[1], look.soak);
  });
}

/**
 * What is laid on a heap so far, so that the next noodle lies on top of it instead of going through it.
 * `ground(x, z)` is the height of the heap itself (or of whatever the noodles are laid on).
 */
export class Pile {
  private readonly laid: { x: number; z: number; top: number; r: number }[] = [];
  constructor(readonly ground: (x: number, z: number) => number) {}

  /** The height of whatever is at a place, for something `reach` wide. */
  rest(x: number, z: number, reach: number): number {
    let y = this.ground(x, z);
    for (const q of this.laid) {
      const d = reach + q.r;
      if ((q.x - x) ** 2 + (q.z - z) ** 2 < d * d && q.top > y) y = q.top;
    }
    return y;
  }

  /** Notes that something now lies at a place, its top at `top`, `r` wide. */
  add(x: number, z: number, top: number, r: number): void {
    this.laid.push({ x, z, top, r });
  }

  /** How far above the ground a line of places is held up by what is laid, rounded off along the line. */
  lift(places: readonly (readonly [number, number])[], reach: number, closed = false): number[] {
    const n = places.length - 1;
    let high = places.map(([x, z]) => Math.max(0, this.rest(x, z, reach) - this.ground(x, z)));
    const pick = (list: number[], i: number): number =>
      closed ? (list[((i % n) + n) % n] as number) : (list[Math.min(n, Math.max(0, i))] as number);
    // A noodle is stiff enough to bridge what it crosses: widen every rise, then round it off.
    high = high.map((_, i) => Math.max(pick(high, i - 1), pick(high, i), pick(high, i + 1)));
    for (let pass = 0; pass < 3; pass += 1) {
      const from = high;
      high = from.map((_, i) => (pick(from, i - 1) + 2 * pick(from, i) + pick(from, i + 1)) / 4);
    }
    if (closed) high[n] = high[0] as number;
    return high;
  }

  /**
   * Lays one noodle along `xz(s)`: returns its path, draped over what is under it. `sink(s)` lowers it (its ends
   * go down into the heap); `closed` is a loop.
   */
  lay(
    xz: (s: number) => readonly [number, number],
    o: {
      thick: number;
      wide: number;
      samples?: number;
      sink?: (s: number) => number;
      closed?: boolean;
    },
  ): (s: number) => V3 {
    const n = o.samples ?? 48;
    const at = span(n).map((s) => xz(s));
    const high = this.lift(at, o.wide * 0.8, o.closed);
    at.forEach(([x, z], i) =>
      this.add(x, z, this.ground(x, z) + (high[i] as number) + 2 * o.thick, o.wide),
    );
    return (s) => {
      const t = o.closed ? s - Math.floor(s) : Math.min(1, Math.max(0, s));
      const f = t * n;
      const i = Math.min(n - 1, Math.floor(f));
      const [x, z] = xz(o.closed ? t : s);
      const y = this.ground(x, z) + lerp(high[i] as number, high[i + 1] as number, f - i) + o.thick;
      return [x, Math.max(o.thick, y - (o.sink?.(t) ?? 0)), z];
    };
  }
}

export interface HankLook {
  readonly kind: NoodleKind;
  readonly finish?: NoodleFinish;
  /** How many noodles lie side by side in the hank. */
  readonly strands: number;
  /** From the middle of one noodle to the next, and how high a noodle stands over what it lies on. */
  readonly pitch?: number;
  readonly thick?: number;
  /** Steps along the hank. Kinked wheat noodles need about three for every wave. */
  readonly columns?: number;
  /** Wheat: how many waves the noodles make along the hank, and how far they swing. */
  readonly waves?: number;
  readonly swing?: number;
  /** How far apart the noodles lie along the hank (1 = side by side): they may fan apart towards an end. */
  readonly spread?: (s: number) => number;
  /** How far the two ends go down into what the hank lies on. */
  readonly dive?: number;
  readonly soak?: Soak;
  readonly seed?: number;
}

/** The defaults of a hank of each kind. */
export const HANK: Record<
  NoodleKind,
  { pitch: number; thick: number; swing: number; wave: number }
> = {
  rice: { pitch: 0.027, thick: 0.011, swing: 0, wave: 1 },
  // `wave` is the length of one kink.
  wheat: { pitch: 0.025, thick: 0.017, swing: 0.0085, wave: 0.07 },
};

/**
 * A hank of noodles lying side by side along `line(s)` (x and z, s from 0 to 1), draped over `pile` and added to it:
 * one ridged surface, each noodle a ridge (rice: a flat ribbon; wheat: a kinked round noodle), the gaps in shade,
 * both ends going down into what is under them. Painted, not yet lit.
 */
export function noodleHank(
  line: (s: number) => readonly [number, number],
  pile: Pile,
  look: HankLook,
): BufferGeometry {
  const wheat = look.kind === "wheat";
  const tones = NOODLE[look.kind][look.finish ?? "cooked"];
  const own = HANK[look.kind];
  const count = look.strands;
  const pitch = look.pitch ?? own.pitch;
  const thick = look.thick ?? own.thick;
  const seed = look.seed ?? 1;
  let length = 0;
  span(24).forEach((s, i, all) => {
    if (i === 0) return;
    const a = line(all[i - 1] as number);
    const b = line(s);
    length += Math.hypot(b[0] - a[0], b[1] - a[1]);
  });
  const waves = look.waves ?? (wheat ? Math.max(1, Math.round(length / own.wave)) : 0);
  const swing = look.swing ?? own.swing;
  const columns =
    look.columns ?? (wheat ? Math.max(6, waves * 3) : Math.max(5, Math.round(length / 0.034)));
  const dive = look.dive ?? thick * 2.2;

  // Rows across the hank, in noodles: [place, 1 on a noodle or 0 in a gap].
  const across: [number, number][] = [];
  for (let j = 0; j < count; j += 1) {
    // Wheat: a round noodle, a ridge between two gaps. Rice: a flat ribbon that lies on the next one like a
    // shingle, its near edge high and light, its far edge tucked under the next in shade.
    if (wheat) across.push([j, 0], [j + 0.5, 1]);
    else across.push([j + (j === 0 ? 0 : 0.1), j === 0 ? 0 : 0.45], [j + 0.2, 1]);
  }
  across.push([count, 0]);

  const fine = columns * 3;
  const high = pile.lift(
    span(fine).map((s) => line(s)),
    count * pitch * 0.3,
  );
  const liftAt = (s: number): number => {
    const f = Math.min(1, Math.max(0, s)) * fine;
    const i = Math.min(fine - 1, Math.floor(f));
    return lerp(high[i] as number, high[i + 1] as number, f - i);
  };
  const sink = (s: number): number => dive * (smooth(0.16, 0, s) + smooth(0.84, 1, s));
  const at = (t: number, s: number): { x: number; z: number; strand: number } => {
    const e = 0.004;
    const a = line(s - e);
    const b = line(s + e);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const side: readonly [number, number] = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    const c = line(s);
    const strand = Math.min(count - 1, Math.floor(t + 1e-6));
    const d =
      (t - count / 2) * pitch * (look.spread?.(s) ?? 1) +
      swing *
        Math.sin(Math.PI * 2 * waves * s + 0.45 * strand + seed) *
        smooth(0, 0.1, Math.min(s, 1 - s) + 0.04);
    return { x: c[0] + side[0] * d, z: c[1] + side[1] * d, strand };
  };
  const fn = (v: number, u: number): V3 => {
    const [t, tag] = across[Math.min(across.length - 1, Math.max(0, Math.round(v)))] as [
      number,
      number,
    ];
    const s = Math.min(columns, Math.max(0, Math.round(u))) / columns;
    const { x, z, strand } = at(t, s);
    const under = pile.ground(x, z) + liftAt(s);
    const edge = t <= 0 || t >= count;
    const bob =
      tag === 1 && wheat
        ? 0.3 * swing * Math.cos(Math.PI * 2 * waves * s + 0.45 * strand + seed)
        : 0;
    // At its two ends the hank thins out and lies down on what is under it.
    const tip = smooth(0.1, 0, Math.min(s, 1 - s));
    const y =
      under +
      (edge ? 0 : thick * (tag === 1 ? 1 : wheat ? 0.22 : tag)) * (1 - 0.85 * tip) +
      bob -
      sink(s);
    return [x, Math.max(0.0015, y), z];
  };
  const g = surface(
    fn,
    across.map((_, i) => i),
    span(columns, 0, columns),
  );
  for (let j = 0; j < count; j += 1) {
    for (const s of span(columns)) {
      const { x, z } = at(j + 0.5, s);
      pile.add(x, z, pile.ground(x, z) + liftAt(s) + thick - sink(s), pitch * 0.75);
    }
  }
  return paint(g, (p, _n, [v, u]) => {
    const [t, tag] = across[Math.round(v)] as [number, number];
    const s = Math.round(u) / columns;
    const strand = Math.min(count - 1, Math.floor(t + 1e-6));
    // The ends go down into the shade of the heap.
    const down = smooth(0.12, 0, Math.min(s, 1 - s));
    const vary = noise(p, 24, seed + strand);
    const c =
      tag === 1
        ? mix(
            mix(tones.mid, tones.light, 0.3 + 0.7 * hash(strand, seed, 3) * (0.6 + 0.4 * vary)),
            tones.shade,
            0.7 * down,
          )
        : tag > 0
          ? mix(tones.shade, tones.mid, 0.35 * vary)
          : mix(tones.deep, tones.shade, 0.15 + 0.3 * vary);
    return soaked(c, p[1], look.soak);
  });
}

// ---------------------------------------------------------------------------------------------------------------
// A nest of cooked noodles: real strands, laid in hanks over each other.

/** Some noodles lying side by side and laid on the nest together; lengths are shares of the radius of the nest. */
interface Lock {
  /** The middle line of the hank, s from 0 to 1. */
  readonly line: (s: number) => readonly [number, number];
  /** How many noodles, how far apart their middles lie (in noodle widths), and how that changes along the hank. */
  readonly strands: number;
  readonly pitch: number;
  readonly spread?: (s: number) => number;
  /** Steps along each noodle (at detail 1). */
  readonly steps: number;
  /** How far apart the noodles of the hank begin and end, in shares of its length. */
  readonly stagger?: number;
  /** How far the noodles stand off what they lie on, in nest heights (a loop that springs up). */
  readonly rise?: (s: number) => number;
  /** How far the two ends go down into the nest, in noodle thicknesses (0: the end lies on top, in sight). */
  readonly dive?: readonly [number, number];
  /** Waves along the hank, for wheat noodles. */
  readonly waves?: number;
  /** A noodle that may be seen from the side or from below: closed underneath (half as many triangles again). */
  readonly round?: boolean;
}

const arc =
  (
    cx: number,
    cz: number,
    from: number,
    sweep: number,
    r: (s: number) => number,
  ): ((s: number) => readonly [number, number]) =>
  (s) => {
    const a = from + sweep * s;
    return [cx + r(s) * Math.cos(a), cz + r(s) * Math.sin(a)];
  };

/** A soft line through four points (a cubic curve): a hank that crosses the nest. */
const bow =
  (
    a: readonly [number, number],
    b: readonly [number, number],
    c: readonly [number, number],
    d: readonly [number, number],
  ): ((s: number) => readonly [number, number]) =>
  (s) => {
    const q = 1 - s;
    const k = [q * q * q, 3 * q * q * s, 3 * q * s * s, s * s * s] as const;
    return [
      k[0] * a[0] + k[1] * b[0] + k[2] * c[0] + k[3] * d[0],
      k[0] * a[1] + k[1] * b[1] + k[2] * c[1] + k[3] * d[1],
    ];
  };

/** Rice noodles: one wide loose ring whose ends are tucked in, a smaller loop laid off its middle, and a fold across. */
const RICE_LOCKS: readonly Lock[] = [
  {
    line: arc(
      0,
      0,
      0.9,
      7,
      (s) => 0.77 + 0.04 * Math.sin(9 * s) - 0.3 * smooth(0.16, 0, s) - 0.28 * smooth(0.84, 1, s),
    ),
    strands: 4,
    pitch: 1.12,
    spread: (s) => 0.95 + 0.2 * Math.sin(9 * s + 1),
    steps: 28,
    stagger: 0.03,
    rise: (s) => 0.35 * smooth(0.8, 0.95, s),
    dive: [1, 0],
  },
  {
    line: arc(-0.16, 0.12, 2.6, 5.6, (s) => 0.47 - 0.1 * s + 0.04 * Math.sin(8 * s)),
    strands: 3,
    pitch: 1.15,
    spread: (s) => 1 + 0.25 * Math.sin(7 * s),
    steps: 18,
    stagger: 0.06,
    dive: [2, 2],
  },
  {
    line: bow([0.66, 0.3], [0.85, -0.75], [-0.35, -0.6], [-0.38, 0.72]),
    strands: 4,
    pitch: 1.12,
    spread: (s) => 0.9 + 0.35 * (2 * s - 1) ** 2,
    steps: 14,
    stagger: 0.07,
    dive: [1, 1],
  },
];
const RICE_LOOSE: readonly Lock[] = [
  {
    line: bow([-0.1, -0.35], [0.5, -0.1], [0.3, 0.75], [1.1, 0.6]),
    strands: 1,
    pitch: 1,
    steps: 12,
    dive: [2, 0],
  },
  {
    line: bow([-0.55, -0.4], [-1.0, -0.15], [-0.6, 0.4], [-1.03, 0.66]),
    strands: 1,
    pitch: 1,
    steps: 11,
    dive: [2, 0],
  },
  {
    line: arc(0.12, -0.12, 3.4, 4.6, (s) => 0.3 + 0.2 * s),
    strands: 1,
    pitch: 1,
    steps: 16,
    dive: [2, 2],
  },
];

/** Wheat noodles: a wide wavy ring, a smaller one stacked on it, and a short hank folded over the top. */
const WHEAT_LOCKS: readonly Lock[] = [
  {
    line: arc(0, 0, 4.1, 6.7, (s) => 0.77 - 0.24 * smooth(0.12, 0, s) - 0.24 * smooth(0.88, 1, s)),
    strands: 3,
    pitch: 1.2,
    steps: 38,
    waves: 6,
    stagger: 0.03,
    rise: (s) => 0.12 * smooth(0.85, 0.97, s),
    dive: [1, 0],
  },
  {
    line: arc(
      -0.04,
      0.09,
      3.4,
      6.4,
      (s) => 0.49 - 0.16 * smooth(0.14, 0, s) - 0.16 * smooth(0.86, 1, s),
    ),
    strands: 3,
    pitch: 1.2,
    steps: 27,
    waves: 3.5,
    stagger: 0.04,
    dive: [1, 1],
  },
  {
    line: bow([0.45, -0.42], [-0.2, -0.45], [0.3, 0.35], [-0.42, 0.5]),
    strands: 3,
    pitch: 1.12,
    spread: (s) => 0.95 + 0.3 * (2 * s - 1) ** 2,
    steps: 18,
    waves: 2.5,
    stagger: 0.12,
    dive: [1, 1],
  },
];
const WHEAT_LOOSE: readonly Lock[] = [
  {
    line: bow([0.05, 0.05], [0.5, 0.35], [0.5, 0.6], [1.08, 0.5]),
    strands: 1,
    pitch: 1,
    steps: 12,
    waves: 2,
    dive: [2, 0],
    round: true,
  },
  {
    line: bow([-0.1, 0.15], [-0.5, 0.15], [-0.6, 0.75], [-1.02, 0.55]),
    strands: 1,
    pitch: 1,
    steps: 12,
    waves: 2,
    dive: [2, 0],
    round: true,
  },
  {
    line: arc(0.1, 0, 2.6, 4.4, (s) => 0.3 + 0.1 * s),
    strands: 1,
    pitch: 1,
    steps: 20,
    waves: 3,
    dive: [2, 2],
    round: true,
  },
];

/** The places of the rows of a noodle: a short blunt tip at either end, even steps between. */
const noodleRows = (steps: number): number[] => [
  0,
  0.18 / steps,
  ...span(Math.max(2, steps - 2), 0.8 / steps, 1 - 0.8 / steps),
  1 - 0.18 / steps,
  1,
];

export interface NoodleNest {
  readonly kind: NoodleKind;
  readonly finish?: NoodleFinish;
  /** The radius and the height of the nest; the kind's own if not given. */
  readonly radius?: number;
  readonly height?: number;
  readonly seed?: number;
  /** How many loose noodles lie over the nest and trail off it, 0 to 3 (2 if not given). */
  readonly loose?: number;
  /**
   * How finely it is made (1 if not given, about 1,250 triangles). A small nest in a dish wants fewer and so wider
   * noodles: 0.6 gives about 520 (rice) or 560 (wheat) triangles.
   */
  readonly detail?: number;
  readonly soak?: Soak;
}

/**
 * A nest of noodles standing on y 0, its middle on the y axis: hanks of separate noodles laid over each other and
 * over a low dark core, with a few loose ones. Rice: flat white noodles in long soft curves, a low loose nest.
 * Wheat: round yellow noodles that wave together, in a taller heap. Painted, not yet lit.
 */
export function noodleNest(o: NoodleNest): BufferGeometry {
  const wheat = o.kind === "wheat";
  const tones = NOODLE[o.kind][o.finish ?? "cooked"];
  const full = wheat ? 0.2 : 0.215;
  const radius = o.radius ?? full;
  const scale = radius / full;
  const height = o.height ?? (wheat ? 0.165 : 0.068) * scale;
  const seed = o.seed ?? 1;
  const detail = o.detail ?? 1;
  // Fewer noodles are wider ones, so that they still cover the nest.
  const stout = scale * Math.min(1.5, detail ** -0.55);
  const wide = (wheat ? 0.0145 : 0.0165) * stout;
  const thick = (wheat ? 0.0115 : 0.0054) * Math.min(stout, 1.25 * scale);
  const swing = wheat ? 0.0152 * scale : 0;
  const turn = 2.1 * (seed - 1);
  const ct = Math.cos(turn);
  const st = Math.sin(turn);

  // The core: a low dome in the shade of the noodles, only there to close the gaps between them.
  const coreR = radius * (wheat ? 0.8 : 0.76);
  const coreH = height * (wheat ? 0.62 : 0.79);
  const ground = (x: number, z: number): number => {
    const r = Math.hypot(x, z) / coreR;
    return r >= 1 ? 0 : coreH * (1 - r ** 2.4) ** 1.1;
  };
  const core = surface(
    (r, a) => [
      -coreR * r * Math.cos(a),
      Math.max(0, ground(coreR * r, 0) - thick * 0.25),
      coreR * r * Math.sin(a),
    ],
    [0, 0.4, 0.75, 1],
    span(detail < 0.8 ? 9 : 11, 0, Math.PI * 2),
    { wrap: true },
  );
  paint(core, (p) =>
    soaked(
      mix(
        mul(tones.deep, wheat ? 0.55 : 0.4),
        mul(tones.deep, wheat ? 0.85 : 0.65),
        noise(p, 30, seed),
      ),
      p[1],
      o.soak,
    ),
  );

  const pile = new Pile(ground);
  const laid: { x: number; y: number; z: number; own: number }[] = [];
  const ribbons: { g: BufferGeometry; own: number }[] = [];
  let own = 0;
  const few = (n: number): number => (n === 1 ? 1 : Math.max(2, Math.round(n * detail)));
  const loose = (wheat ? WHEAT_LOOSE : RICE_LOOSE).slice(0, o.loose ?? 2);
  for (const lock of [...(wheat ? WHEAT_LOCKS : RICE_LOCKS), ...loose]) {
    const strands = few(lock.strands);
    const steps = Math.max(
      7,
      Math.round(lock.steps * (detail < 1 ? detail ** (wheat ? 1 : 0.9) : detail)),
    );
    const samples = 60;
    // With fewer steps the waves are longer, so that they stay soft; with fewer noodles the hank is looser.
    const waves = (lock.waves ?? 0) * Math.min(1, detail) ** 0.6;
    const pitch = lock.pitch * Math.min(1.2, Math.max(1, lock.strands / strands / 1.5));
    const offset = own;
    const paths = span(strands - 1 || 1)
      .slice(0, strands)
      .map((_, j) => {
        const stagger = lock.stagger ?? 0;
        const s0 = stagger * hash(j, offset, 1, seed);
        const s1 = 1 - stagger * hash(j, offset, 2, seed);
        const phase = 0.3 * j + 1.7 * offset;
        const xz = (t: number): readonly [number, number] => {
          const s = lerp(s0, s1, t);
          const e = 0.004;
          const a = lock.line(s - e);
          const b = lock.line(s + e);
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          const c = lock.line(s);
          const d =
            (j - (strands - 1) / 2) * pitch * 2 * wide * (lock.spread?.(s) ?? 1) +
            swing * Math.sin(Math.PI * 2 * waves * s + phase) +
            // No two noodles run quite side by side.
            0.3 * wide * Math.sin(5 * s + 2.4 * j + offset + seed);
          const x = c[0] * radius - ((b[1] - a[1]) / l) * d;
          const z = c[1] * radius + ((b[0] - a[0]) / l) * d;
          return [x * ct - z * st, x * st + z * ct];
        };
        const places = span(samples).map(xz);
        // A noodle bridges what it crosses in one soft bow.
        let high = pile.lift(places, wide * 0.75);
        for (let pass = 0; pass < 12; pass += 1) {
          const was = high;
          high = was.map((h, i) => ((was[i - 1] ?? h) + 2 * h + (was[i + 1] ?? h)) / 4);
        }
        return { j, xz, places, high, phase, s0, s1 };
      });
    for (const q of paths) {
      const [from, to] = lock.dive ?? [0, 0];
      const centre = (t: number): V3 => {
        const s = Math.min(1, Math.max(0, t));
        const f = s * samples;
        const i = Math.min(samples - 1, Math.floor(f));
        const [x, z] = q.xz(t);
        const bob = wheat
          ? 0.35 * swing * Math.cos(Math.PI * 2 * waves * lerp(q.s0, q.s1, s) + q.phase)
          : 0;
        const sink = thick * 2 * (from * smooth(0.16, 0, s) + to * smooth(0.84, 1, s));
        const y =
          ground(x, z) +
          lerp(q.high[i] as number, q.high[i + 1] as number, f - i) +
          (lock.rise?.(s) ?? 0) * height +
          bob -
          sink;
        return [x, Math.max(0, y), z];
      };
      const me = own;
      own += 1;
      // Across a noodle: its two edges low, its crown between them; `round` closes it underneath.
      const side = lock.round && detail >= 0.8 ? [-1, 0, 1, -1] : [-1, 0, 1];
      /** The middle line at t, and the two directions across the noodle there. */
      const frame = latest((t) => {
        const e = 0.006;
        const c = centre(t);
        const along = unit(sub(centre(Math.min(1, t + e)), centre(Math.max(0, t - e))));
        // It leans with the slope it lies on.
        const gx = (ground(c[0] + 0.01, c[2]) - ground(c[0] - 0.01, c[2])) / 0.02;
        const gz = (ground(c[0], c[2] + 0.01) - ground(c[0], c[2] - 0.01)) / 0.02;
        const out = unit([-0.7 * gx, 1, -0.7 * gz]);
        const across = unit(cross(out, along));
        return { c, across, up: cross(along, across) };
      });
      const fn = (t: number, k: number): V3 => {
        const { c, across, up } = frame(t);
        const tip = t <= 0 || t >= 1 ? 0.45 : 1;
        const v = side[Math.round(k)] as number;
        return add(
          c,
          add(mul(across, v * wide * tip), mul(up, v === 0 ? 2 * thick * tip : 0.1 * thick)),
        );
      };
      const g = surface(
        fn,
        noodleRows(steps),
        side.map((_, k) => k),
      );
      ribbons.push({ g, own: me });
      for (const t of span(samples)) {
        const c = centre(t);
        laid.push({ x: c[0], y: c[1], z: c[2], own: me });
      }
    }
    // The next hank lies on this one.
    for (const q of laid.filter((l) => l.own >= offset))
      pile.add(q.x, q.z, q.y + 1.5 * thick, wide * 0.9);
  }

  // Where the noodles lie, sorted into squares as wide as the shade of one reaches: only the squares round a place
  // can shade it.
  const reach = 2.4 * wide;
  const squareOf = (x: number, z: number): number =>
    Math.floor(x / reach) * 4096 + Math.floor(z / reach);
  const squares = new Map<number, typeof laid>();
  for (const q of laid) {
    for (const dx of [-reach, 0, reach]) {
      for (const dz of [-reach, 0, reach]) {
        const square = squareOf(q.x + dx, q.z + dz);
        const list = squares.get(square);
        if (list === undefined) squares.set(square, [q]);
        else list.push(q);
      }
    }
  }

  const parts = ribbons.map(({ g, own: me }) => {
    const pale = hash(me, seed, 3);
    return paint(g, (p, _n, [, k]) => {
      // Where another noodle lies over this one, it is in that one's shade.
      let over = 0;
      for (const q of squares.get(squareOf(p[0], p[2])) ?? []) {
        if (q.own === me || q.y < p[1] + 0.2 * thick) continue;
        const [dx, dz] = [q.x - p[0], q.z - p[2]];
        if (dx > reach || dx < -reach || dz > reach || dz < -reach) continue;
        const d = Math.hypot(dx, dz);
        if (d < reach) over = Math.max(over, smooth(reach, 0.9 * wide, d));
      }
      const crown = Math.round(k) === 1;
      const c = crown
        ? mix(
            mix(
              tones.mid,
              tones.light,
              (wheat ? 0.7 : 0.55) +
                (wheat ? 0.3 : 0.45) * pale * (0.5 + 0.5 * noise(p, 20, seed + me)),
            ),
            tones.shade,
            0.75 * over,
          )
        : mix(mix(tones.shade, tones.mid, wheat ? 0.6 : 0), tones.deep, over);
      return soaked(c, p[1], o.soak);
    });
  });
  return merge([core, ...parts]);
}

export const riceNoodlesCooked = (): BufferGeometry => noodleNest({ kind: "rice", seed: 1 });
export const wheatNoodlesCooked = (): BufferGeometry => noodleNest({ kind: "wheat", seed: 1 });

// ---------------------------------------------------------------------------------------------------------------
// Dry rice noodles: a skein.

const SKEIN = { long: 0.218, wide: 0.158, turns: 6, eye: 0.075 } as const;
const BAND = tones(PAINT_NOODLE_BAND);

/** The outline of a turn of the skein: a loop at either end, gathered to a waist in the middle. */
const waist = (a: number): number => Math.sin(a) * (0.6 + 1.15 * Math.cos(a) ** 2);

/**
 * Dry rice noodles: flat white sticks wound into a skein, a loop at either end, held at the waist by a blue paper
 * band with a pale stripe. One ridged surface for the noodles (each turn a flat ribbon, the gaps in shade) and the
 * band.
 */
export function riceSkein(): BufferGeometry {
  const tones = NOODLE.rice.dry;
  const pitch = 1 / (SKEIN.turns + 0.25);
  const rows: [number, number][] = [[-0.03, -1]];
  for (let k = 0; k < SKEIN.turns; k += 1) {
    rows.push([(k + 0.1) * pitch, 1]);
    rows.push([(k + 0.8) * pitch, 1]);
    rows.push([(k + 0.96) * pitch, 0]);
  }
  rows.push([1, 1]);
  const step = 0.0142;
  const fn = (u: number, a: number): V3 => {
    const [f, tag] = rows[Math.min(rows.length - 1, Math.max(0, Math.round(u)))] as [
      number,
      number,
    ];
    const turn = Math.min(SKEIN.turns - 1, Math.floor(Math.max(0, f) / pitch + 0.06));
    // Every turn is a little longer or shorter than an even winding would have it.
    const slack = 1 + 0.035 * Math.sin(turn * 2.4 + 1) * (1 - f);
    const long = lerp(SKEIN.long, SKEIN.eye, Math.max(0, f)) * slack + (tag < 0 ? 0.004 : 0);
    const wide = SKEIN.wide * (1 - f) + (tag < 0 ? 0.004 : 0);
    const x = long * Math.cos(a) + 0.005 * Math.sin(3 * a + turn);
    const z = wide * waist(a);
    // The turns lie on each other: the inner ones highest; the loops sag a little towards their ends.
    const top =
      0.04 +
      step * (turn + (f >= 1 ? 1 : 0)) -
      0.012 * Math.cos(a) ** 4 +
      0.003 * Math.sin(5 * a + turn * 1.7);
    const y = tag < 0 ? 0 : tag === 0 ? top - 0.02 : top + (f >= 1 ? 0 : 0.0);
    return [x, y, z];
  };
  const g = surface(
    fn,
    rows.map((_, i) => i),
    span(22, 0, Math.PI * 2),
    { wrap: true },
  );
  paint(g, (p, _n, [u]) => {
    const [f, tag] = rows[Math.round(u)] as [number, number];
    if (tag < 0) return tones.deep;
    if (tag === 0) return mix(tones.deep, tones.shade, 0.2 * noise(p, 30, 3));
    const turn = Math.floor(f / pitch + 0.06);
    // Dry noodles are chalky: each turn a slightly different white.
    return mix(
      mix(tones.mid, tones.light, 0.35 + 0.65 * hash(turn, 3, 1)),
      tones.shade,
      0.22 * smooth(0.5, 0.85, noise(p, 19, 6)),
    );
  });

  // The band: over the waist from the counter on one side to the counter on the other.
  const half = SKEIN.wide * 0.6 + 0.011;
  const high = 0.04 + step * SKEIN.turns + 0.007;
  const xs = [-0.04, -0.036, -0.0125, -0.011, 0.011, 0.0125, 0.036, 0.04];
  const band = surface(
    (x, v) => {
      const lip = Math.abs(x) > 0.038 ? 0.004 : 0;
      const c = Math.cos(v);
      const s = Math.sin(v);
      return [
        x,
        (high - lip) * Math.abs(c) ** 0.5,
        -(half - lip) * Math.sign(s) * Math.abs(s) ** 0.5,
      ];
    },
    xs,
    span(10, -Math.PI / 2, Math.PI / 2),
  );
  paint(band, (p, n, [x]) => {
    const blue = mix(
      mix(BAND.blueDeep, BAND.blue, smooth(-0.2, 0.5, n[1])),
      BAND.blueLight,
      0.6 * smooth(0.6, 1, n[1]),
    );
    if (Math.abs(x) < 0.0118) return mix(BAND.paper, BAND.blueLight, 0.12 * noise(p, 40, 2));
    return blue;
  });
  return merge([g, band]);
}

// ---------------------------------------------------------------------------------------------------------------
// Dry wheat noodles: a brick.

const BRICK = { long: 0.4, deep: 0.31, high: 0.098, noodles: 7, waves: 5 } as const;

/**
 * Dry wheat noodles: a brick of kinked yellow noodles as it comes out of the packet, the waves of one noodle lying
 * in the waves of the next. One surface: each noodle a wavy ridge, the gaps in shade.
 */
export function wheatBrick(): BufferGeometry {
  const tones = NOODLE.wheat.dry;
  const across = 2 * BRICK.noodles;
  const along = BRICK.waves * 4;
  // Rows across the brick and columns along it: -2 and -1 are the wall (foot, belly) before the top, and so after it.
  const vs = span(across + 4, -2, across + 2);
  const us = span(along + 4, -2, along + 2);
  const fn = (vv: number, uu: number): V3 => {
    const v = Math.round(vv);
    const u = Math.round(uu);
    const j = Math.min(across, Math.max(0, v));
    const i = Math.min(along, Math.max(0, u));
    const wallV = v < 0 ? -v : v > across ? v - across : 0;
    const wallU = u < 0 ? -u : u > along ? u - along : 0;
    const wall = Math.max(wallV, wallU);
    const t = i / along;
    const ridge = j % 2 === 1;
    let x = (t - 0.5) * BRICK.long;
    let z = (j / across - 0.5) * BRICK.deep;
    // The kink of the noodles: every one swings the same way, a little later than its neighbour.
    z +=
      0.0115 *
      Math.sin(Math.PI * 2 * BRICK.waves * t + 0.35 * Math.floor(j / 2)) *
      smooth(0, 0.08, Math.min(t, 1 - t) + 0.03);
    // The ends of the noodles stand out of the short sides, the gaps between them are held in.
    if (wallU > 0) x += Math.sign(x) * ((wallU === 1 ? 0.01 : 0.002) + (ridge ? 0.004 : -0.003));
    if (wallV > 0) z += Math.sign(z) * (wallV === 1 ? 0.009 : 0.001);
    // Rounded corners.
    const corner =
      1 - 0.1 * Math.abs(x / (BRICK.long / 2)) ** 4 * Math.abs(z / (BRICK.deep / 2)) ** 4;
    const top =
      BRICK.high -
      (ridge ? 0 : 0.019) +
      0.005 * noise([x, 0, z], 9, 3) -
      0.008 * (Math.abs(2 * t - 1) ** 6 + Math.abs((2 * j) / across - 1) ** 6);
    const y = wall === 0 ? top : wall === 1 ? BRICK.high * 0.5 : 0;
    return [x * corner, y, z * corner];
  };
  const g = surface(fn, vs, us);
  return paint(g, (p, _n, [vv, uu]) => {
    const v = Math.round(vv);
    const u = Math.round(uu);
    const j = Math.min(across, Math.max(0, v));
    const wall = Math.max(
      v < 0 ? -v : v > across ? v - across : 0,
      u < 0 ? -u : u > along ? u - along : 0,
    );
    const ridge = j % 2 === 1;
    const fried = smooth(0.45, 0.8, noise(p, 11, 5));
    if (wall >= 2) return tones.deep;
    if (wall >= 1) return mix(tones.shade, tones.deep, ridge ? 0.1 : 0.6);
    if (!ridge) return mix(tones.deep, tones.shade, 0.35 + 0.3 * fried);
    return mix(mix(tones.light, tones.mid, 0.2 + 0.5 * noise(p, 26, 1)), tones.shade, 0.45 * fried);
  });
}

/** The brick as it lies on the counter: a little askew. */
export const wheatNoodlesRaw = (): BufferGeometry =>
  place(wheatBrick(), { rotation: [0, 0.16, 0] });
/** The skein as it lies on the counter: a little askew. */
export const riceNoodlesRaw = (): BufferGeometry => place(riceSkein(), { rotation: [0, 0.3, 0] });
