import type { BufferGeometry } from "three";
import {
  add,
  dabs,
  hash,
  lerp,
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
  sub,
  surface,
  type Rgb,
  type V3,
  tones,
} from "../../../paint";
import { PAINT_BREAD } from "../../../style/paint-pantry";

/** How the loaf left the kitchen: out of the oven, or grilled after that (deeper crust, grill bars, a buttery sheen). */
export type BreadFinish = "baked" | "grilled";

export const BREAD = tones(PAINT_BREAD);

/** A short, fat loaf: it fills its square of counter from side to side and most of the way from front to back. */
export const LOAF = { length: 0.47, wide: 0.124, top: 0.122, bottom: 0.04 } as const;
/** Where the crust was slashed, along the loaf. */
export const SLASHES = [0.25, 0.5, 0.75] as const;
/** Where the grilled loaf lay on the bars: between the slashes and beyond them. */
export const GRILL_BARS = [0.125, 0.375, 0.625, 0.875] as const;

/** How full the loaf is along its length: blunt, slightly pointed ends. */
const fullness = (u: number): number => Math.max(0, 1 - Math.abs(2 * u - 1) ** 2.8) ** 0.5;

/**
 * The crust of a banh mi loaf at `u` along it and angle `a` round it (0 = the top, a quarter turn = the back, minus
 * a quarter turn = the front, half a turn = the bottom).
 */
export function loafSkin(u: number, a: number): V3 {
  const k = fullness(u);
  const c = Math.cos(a);
  const s = Math.sin(a);
  const high = c > 0 ? LOAF.top : LOAF.bottom;
  const r = 1 / Math.sqrt((c / high) ** 2 + (s / LOAF.wide) ** 2);
  // The crust swells between the slashes and is held in where it was cut.
  const swell =
    1 +
    (0.05 * (noise([u * 4.2, c, s], 1.6, 4) - 0.5) -
      0.045 * Math.cos(u * Math.PI * 8) * smooth(0.06, 0.2, Math.min(u, 1 - u))) *
      (c > 0 ? 1 : 0.3);
  const rr = r * k * swell;
  return [(u - 0.5) * LOAF.length, LOAF.bottom + rr * c, -rr * s + 0.014 * Math.sin(Math.PI * u)];
}

/** The colour of the crust there: floury underneath, straw on the sides, baked brown along the top and at the ends. */
export function crustColour(u: number, a: number, p: V3, finish: BreadFinish = "baked"): Rgb {
  const grilled = finish === "grilled";
  const up = Math.cos(a);
  const round = ramp(
    grilled
      ? [
          [-1, BREAD.toastUnder],
          [-0.25, BREAD.toastStraw],
          [0.3, BREAD.toastGold],
          [0.8, BREAD.toastCrust],
          [1, BREAD.toastCrust],
        ]
      : [
          [-1, BREAD.flour],
          [-0.25, BREAD.straw],
          [0.3, BREAD.gold],
          [0.8, BREAD.crust],
          [1, BREAD.crust],
        ],
    up,
  );
  const deep = grilled ? BREAD.toastBaked : BREAD.baked;
  const ends = smooth(0.72, 1, Math.abs(2 * u - 1));
  const toasted = mix(round, deep, 0.55 * ends * smooth(-0.6, 0.3, up));
  const patch = smooth(0.5, 0.85, noise(p, 13, 2));
  const mottled = mix(toasted, deep, (grilled ? 0.42 : 0.32) * patch * smooth(-0.2, 0.5, up));
  // A soft band of light along the shoulder that faces the player.
  const turn = Math.atan2(Math.sin(a + 0.62), Math.cos(a + 0.62));
  const glow = Math.exp(-((turn / 0.34) ** 2)) * smooth(0.04, 0.25, u) * smooth(0.96, 0.75, u);
  return mix(mottled, grilled ? BREAD.toastGlow : BREAD.glow, (grilled ? 0.5 : 0.42) * glow);
}

/**
 * A slash in the crust, the mark of the loaf that still reads from across the kitchen: it opened wide as the loaf
 * rose, showing pale crumb between two dark baked lips. On the grilled loaf the crumb has toasted to gold.
 */
export function slash(
  at: number,
  finish: BreadFinish = "baked",
  from = 0.78,
  to = -0.9,
  reach = 0.085,
): BufferGeometry {
  const grilled = finish === "grilled";
  const fn = (s: number, w: number): V3 => {
    const u = at + lerp(-reach, reach, s);
    const a = lerp(from, to, s);
    const open = Math.sin(Math.PI * s) ** 0.55;
    const half = 0.05 * open;
    const { p, n } = onSurface(loafSkin, u + w * half, a);
    const lift = 0.0015 + 0.009 * open * (1 - w * w);
    return add(p, mul(n, lift));
  };
  const g = surface(fn, span(7), [-1, -0.8, -0.5, 0, 0.5, 0.8, 1]);
  const ear = grilled ? BREAD.toastEar : BREAD.ear;
  return paint(g, (p, _n, [s, w]) => {
    const u = at + lerp(-reach, reach, s);
    const a = lerp(from, to, s);
    const base = crustColour(u, a, p, finish);
    const open = Math.sin(Math.PI * s) ** 0.5;
    const across = ramp(
      [
        [0, grilled ? BREAD.toastCrumbLight : BREAD.crumbLight],
        [0.5, grilled ? BREAD.toastCrumb : BREAD.crumb],
        [0.8, ear],
        [1, mix(base, ear, 0.45)],
      ],
      Math.abs(w),
    );
    return mix(base, across, smooth(0, 0.3, open));
  });
}

/**
 * A bar the grill burnt into the crust, lying the way the slashes do: a near-black line with a scorched brown halo.
 */
export function grillBar(at: number, from = 0.86, to = -0.98, reach = 0.092): BufferGeometry {
  const points = span(7).map((s) =>
    onSurface(loafSkin, at + lerp(-reach, reach, s), lerp(from, to, s)),
  );
  // Shorter towards the ends of the loaf, where it is narrow.
  const long = 0.55 + 0.45 * smooth(0.05, 0.3, Math.min(at, 1 - at));
  const taper = (s: number): number =>
    smooth(0.5 * long, 0.5 * long - 0.16, Math.abs(s - 0.5)) ** 0.6;
  const halo = ribbon(
    points,
    (s) => 0.034 * taper(s),
    (s, p) => mix(crustColour(at, lerp(from, to, s), p, "grilled"), BREAD.scorch, 0.75),
    0.0012,
  );
  const bar = ribbon(
    points,
    (s) => 0.017 * taper(s) * (0.85 + 0.3 * noise([at * 9, s * 5, 0], 1, 7)),
    (s) => mix(BREAD.bar, BREAD.scorch, 0.25 * smooth(0.25, 0, Math.min(s, 1 - s))),
    0.0026,
  );
  return merge([halo, bar]);
}

/** Specks on the crust: flour dust and small dark blisters. */
export function crustSpecks(
  count: number,
  seed: number,
  angles: readonly [number, number] = [-1.3, 1.1],
  finish: BreadFinish = "baked",
): BufferGeometry {
  const marks = [];
  for (let k = 0; k < count; k += 1) {
    const u = 0.1 + 0.8 * hash(k, seed, 1);
    const a = lerp(angles[0], angles[1], hash(k, seed, 2));
    const at = onSurface(loafSkin, u, a);
    // A grilled loaf has lost most of its flour: its specks are blisters and a few glints of butter.
    const dusty = hash(k, seed, 3) < (finish === "grilled" ? 0.3 : 0.55);
    const crust = crustColour(u, a, at.p, finish);
    const pale = finish === "grilled" ? BREAD.toastGlow : BREAD.dust;
    const dark = finish === "grilled" ? BREAD.toastBaked : BREAD.blister;
    marks.push({
      ...at,
      size: 0.006 + 0.006 * hash(k, seed, 4),
      aspect: 0.45 + 0.3 * hash(k, seed, 5),
      turn: hash(k, seed, 6) * 3,
      colour: dusty ? mix(crust, pale, 0.55) : mix(crust, dark, 0.6),
    });
  }
  return dabs(marks);
}

const LOAF_US = span(20).map((t) => 0.5 - 0.5 * Math.cos(Math.PI * t));

/**
 * A banh mi loaf lying along x on y 0: short and fat, three wide open slashes, floury underneath. Grilled, it is the
 * same loaf a good deal deeper in colour, its slashes toasted, with four near-black bars between and beyond them.
 */
export function loaf(finish: BreadFinish = "baked", size = 1): BufferGeometry {
  const g = surface(loafSkin, LOAF_US, span(16, 0, Math.PI * 2), { wrap: true });
  paint(g, (p, _n, [u, a]) => crustColour(u, a, p, finish));
  const parts = [
    g,
    ...SLASHES.map((at) => slash(at, finish)),
    crustSpecks(26, 3, [-1.3, 1.1], finish),
  ];
  if (finish === "grilled") parts.push(...GRILL_BARS.map((at) => grillBar(at)));
  const out = merge(parts);
  return size === 1 ? out : place(out, { scale: size });
}

export const breadRaw = (): BufferGeometry => loaf("baked");
export const breadCooked = (): BufferGeometry => loaf("grilled");

// ---------------------------------------------------------------------------------------------------------------
// The loaf split open for filling (banh mi).

/** The angle round the loaf at which it is cut open: the lid is above it, the lower half below. */
export const CUT_AT = 1.3;
const SPLIT_US = span(18).map((t) => 0.5 - 0.5 * Math.cos(Math.PI * t));

/** The cut face of the crumb at `w` across it (0 and 1 its two edges). */
export function crumbColour(w: number, p: V3, finish: BreadFinish = "baked"): Rgb {
  const edge = Math.abs(2 * w - 1);
  const grilled = finish === "grilled";
  const base = ramp(
    [
      [0, grilled ? BREAD.toastCrumbLight : BREAD.crumbLight],
      [0.7, grilled ? BREAD.toastCrumb : BREAD.crumb],
      [1, BREAD.crumbEdge],
    ],
    edge,
  );
  return mix(base, BREAD.hole, 0.35 * smooth(0.5, 0.85, noise(p, 30, 6)));
}

/** The crust of the lower half: the loaf's own, standing `rise` times taller so that it shows under a filling. */
export const lowerSkin =
  (rise: number) =>
  (u: number, a: number): V3 => {
    const [x, y, z] = loafSkin(u, a);
    return [x, y * rise, z];
  };

/** Where round the lower half its sides turn under it: what is beyond lies on the ground or a plate. */
const SOLE_AT = 1.76;
/** Every other row along the loaf, for the undersides nobody sees: they are there for the shadow, which is drawn from them. */
const UNDER_US = SPLIT_US.filter((_, i) => i % 2 === 0);

/** The lower half of a split loaf, in the loaf's own place: its crust, and the cut face of crumb a filling lies on. */
export function loafLower(finish: BreadFinish = "baked", rise = 1.3): BufferGeometry {
  const lower = lowerSkin(rise);
  // Each side goes on a strip under the loaf, where the sole is, so that it is shaded round the turn.
  const side = (from: number, to: number): BufferGeometry =>
    paint(surface(lower, SPLIT_US, span(2, from, to)), (p, _n, [u, a]) =>
      crustColour(u, a, p, finish),
    );
  // From the front edge to the back one, sagging a little in the middle.
  const face = (u: number, w: number): V3 => {
    const front = lower(u, -CUT_AT);
    const back = lower(u, CUT_AT);
    const at = add(front, mul(sub(back, front), w));
    return [at[0], at[1] - 0.008 * Math.sin(Math.PI * w), at[2]];
  };
  const crumb = surface(face, SPLIT_US, [0, 0.2, 0.55, 1]);
  paint(crumb, (p, _n, [, w]) => crumbColour(w, p, finish));
  return merge([side(CUT_AT, 2.22), side(2 * Math.PI - 2.22, 2 * Math.PI - CUT_AT), crumb]);
}

/** The underside of the lower half. */
function loafSole(finish: BreadFinish, rise: number): BufferGeometry {
  const round = [SOLE_AT, 2.22, Math.PI, 2 * Math.PI - 2.22, 2 * Math.PI - SOLE_AT];
  const sole = surface(lowerSkin(rise), UNDER_US, round);
  return paint(sole, (p, _n, [u, a]) => crustColour(u, a, p, finish));
}

/** The lid of a split loaf, in the loaf's own place: the top crust with its slashes (and bars). */
export function loafLid(finish: BreadFinish = "baked"): BufferGeometry {
  const crust = surface(loafSkin, SPLIT_US, span(9, -CUT_AT, CUT_AT));
  paint(crust, (p, _n, [u, a]) => crustColour(u, a, p, finish));
  const parts = [
    crust,
    ...SLASHES.map((at) => slash(at, finish)),
    crustSpecks(20, 5, [-0.9, 1.0], finish),
  ];
  if (finish === "grilled") parts.push(...GRILL_BARS.map((at) => grillBar(at, 0.8, -0.9)));
  return merge(parts);
}

/** The crumb under the lid. */
function lidCrumb(finish: BreadFinish): BufferGeometry {
  const under = (u: number, w: number): V3 => {
    const front = loafSkin(u, -CUT_AT);
    const back = loafSkin(u, CUT_AT);
    const at = add(back, mul(sub(front, back), w));
    return [at[0], at[1] + 0.012 * Math.sin(Math.PI * w), at[2]];
  };
  const crumb = surface(under, UNDER_US, [0, 1]);
  return paint(crumb, (p, _n, [, w]) => crumbColour(w, p, finish));
}

export interface SplitLoaf {
  /** The lower half, standing on y 0 along x. */
  readonly lower: BufferGeometry;
  /** The lid, hinged at the back and propped open. */
  readonly lid: BufferGeometry;
  /** What the camera never sees but casts their shadow: the underside of the lower half, and the crumb under the lid. */
  readonly sole: BufferGeometry;
  readonly lidUnder: BufferGeometry;
  /** The height of the cut face a filling lies on, and the z of its front and back edges, at the middle of the loaf. */
  readonly bed: {
    readonly y: number;
    readonly front: number;
    readonly back: number;
    readonly length: number;
  };
}

/**
 * A loaf split along its side and propped open for a filling: the lower half and the lid as two painted geometries
 * (not yet lit), `size` times the loaf of the counter. `open` is how far the lid is lifted, in radians; `rise` how
 * much taller the lower half stands than in the whole loaf; `gap` how far the lid is raised over the filling.
 */
export function splitLoaf(
  o: { size?: number; finish?: BreadFinish; open?: number; rise?: number; gap?: number } = {},
): SplitLoaf {
  const size = o.size ?? 1;
  const finish = o.finish ?? "baked";
  const rise = o.rise ?? 1.3;
  const gap = o.gap ?? 0.02;
  const lower = lowerSkin(rise);
  const cutY = lower(0.5, CUT_AT)[1];
  const hinge: V3 = [0, loafSkin(0.5, CUT_AT)[1], loafSkin(0.5, CUT_AT)[2]];
  const propped = (part: BufferGeometry): BufferGeometry =>
    place(
      place(place(part, { position: mul(hinge, -1) }), {
        rotation: [-(o.open ?? 0.5), 0, 0],
        position: [hinge[0], cutY + gap, hinge[2] - 0.02],
      }),
      { scale: size },
    );
  return {
    lower: place(loafLower(finish, rise), { scale: size }),
    lid: propped(loafLid(finish)),
    sole: place(loafSole(finish, rise), { scale: size }),
    lidUnder: propped(lidCrumb(finish)),
    bed: {
      y: cutY * size,
      front: lower(0.5, -CUT_AT)[2] * size,
      back: lower(0.5, CUT_AT)[2] * size,
      length: LOAF.length * size,
    },
  };
}
