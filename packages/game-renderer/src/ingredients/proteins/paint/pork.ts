import type { BufferGeometry } from "three";
import {
  hash,
  LIFT,
  merge,
  mix,
  noise,
  paint,
  place,
  ribbon,
  smooth,
  span,
  surface,
  trace,
  type Rgb,
  type V3,
  tones,
} from "../../../paint";
import { PAINT_PORK } from "../../../style/paint-proteins";
import { dull } from "./forms";

export const PORK = tones(PAINT_PORK);

type Kind = "meat" | "fat" | "rind" | "sear";
/** A stripe of the cut: where it ends (its share of the depth from the back edge) and what it is. */
export interface Stripe {
  readonly to: number;
  readonly kind: Kind;
}
export interface Cut {
  readonly length: number;
  readonly depth: number;
  readonly height: number;
  readonly stripes: readonly Stripe[];
  /** How far the stripes swing to and fro along the cut, and how far the piece ripples up and down. */
  readonly sway: number;
  readonly ripple: number;
  /** How far the two ends of the piece curl up off the ground. */
  readonly curl?: number;
  readonly columns: number;
  /** A stripe wider than this share of the depth gets a row of points down its middle, for the painting. */
  readonly middle: number;
  readonly cooked: boolean;
  readonly seed: number;
  /** 0 to 1: how far the two ends are rounded off, in outline and in section, instead of standing as walls. */
  readonly soft?: number;
}

/** The ends of the piece are walls: columns before 0 and after 1 go down them. */
const WALL = 0.1;

/** The surface of a cut of belly at `b` across it (0 the back edge, 1 the front) and `a` along it. */
export function cutFn(cut: Cut): (b: number, a: number) => V3 {
  return (b, a) => {
    const inside = Math.min(1, Math.max(0, a));
    const bb = Math.min(1, Math.max(0, b));
    // How far down an end wall or an edge the point is: 1 on top, 0 on the ground.
    const downA = a < 0 ? (a + WALL) / WALL : a > 1 ? (1 + WALL - a) / WALL : 1;
    const downB = b < 0 ? 0 : b > 1 ? 0 : 1;
    const rounded = Math.max(0, downA) ** 0.45 * downB;
    const round = cut.soft ?? 0;
    const soft =
      (0.8 + 0.2 * smooth(0, 0.07, Math.min(bb, 1 - bb))) *
      (1 - 0.2 * round * smooth(0.2, 0, Math.min(inside, 1 - inside)));
    const reach = 1 - (0.07 + 0.1 * round) * (2 * bb - 1) ** 4;
    const bulge =
      a < 0 || a > 1
        ? (0.006 + 0.32 * cut.height * round) * Math.sin(Math.PI * Math.max(0, downA))
        : 0;
    const x =
      ((inside - 0.5) * (cut.length - 0.014) +
        (a < 0 ? -0.007 - bulge : a > 1 ? 0.007 + bulge : 0)) *
      reach;
    const wave = inside * Math.PI * 2;
    const swing =
      cut.sway * Math.sin(wave * 1.3 + cut.seed + bb * 2.2) +
      cut.sway * 0.5 * Math.sin(wave * 2.9 + cut.seed * 3);
    const z = (bb - 0.5) * cut.depth + swing + (b < 0 ? -0.005 : b > 1 ? 0.005 : 0);
    const dome = 1 + 0.06 * Math.sin(Math.PI * inside) * Math.sin(Math.PI * bb);
    const lift =
      cut.ripple * (1 + Math.sin(wave * 1.6 + cut.seed * 2 + bb)) +
      (cut.curl ?? 0) * (2 * inside - 1) ** 4;
    const y = cut.height * rounded * soft * dome + lift;
    return [x, y, z];
  };
}

function kindAt(cut: Cut, b: number): Kind {
  for (const stripe of cut.stripes) if (b <= stripe.to + 1e-6) return stripe.kind;
  return (cut.stripes[cut.stripes.length - 1] as Stripe).kind;
}

/** How far `b` is from the middle of its stripe: 0 in the middle, 1 at either edge. */
function edgeOfStripe(cut: Cut, b: number): number {
  let from = 0;
  for (const stripe of cut.stripes) {
    if (b <= stripe.to + 1e-6) return Math.abs((2 * (b - from)) / (stripe.to - from) - 1);
    from = stripe.to;
  }
  return 1;
}

function cutColour(cut: Cut, b: number, a: number, p: V3): Rgb {
  const bb = Math.min(1, Math.max(0, b));
  const kind = kindAt(cut, bb);
  const edge = edgeOfStripe(cut, bb);
  const grain = noise([p[0] * 7, p[1] * 7, p[2] * 55], 1, cut.seed);
  const blotch = noise(p, 14, cut.seed + 3);
  const wall = a < 0 || a > 1 || b < 0 || b > 1;
  if (!cut.cooked) {
    if (kind === "meat") {
      const c = mix(
        mix(PORK.meat, PORK.meatDeep, 0.75 * smooth(0.4, 0.8, grain)),
        PORK.meatLight,
        0.5 * smooth(0.55, 0.9, blotch) + 0.25 * (1 - edge),
      );
      return wall ? mix(c, PORK.meatDeep, 0.4) : c;
    }
    if (kind === "fat")
      return mix(
        PORK.fat,
        PORK.fatWarm,
        (wall ? 0.5 : 0) + 0.45 * smooth(0.35, 0.8, blotch) + 0.45 * edge,
      );
    return mix(PORK.rind, PORK.rindDeep, (wall ? 0.35 : 0) + 0.5 * smooth(0.4, 0.8, blotch));
  }
  // Grilled: a glaze that is lightest down the middle of each stripe and caramel-dark where stripes meet, and
  // everything darkens towards the two ends of a slice, where it curled into the heat.
  const ends = smooth(0.74, 1, Math.abs(2 * Math.min(1, Math.max(0, a)) - 1));
  if (kind === "sear") return mix(PORK.sear, PORK.roastDeep, 0.5 * blotch);
  // The rind: grilled to a golden crust, darker down the side of the slice.
  if (kind === "rind")
    return mix(
      mix(PORK.crust, PORK.roast, 0.45 * blotch),
      PORK.sear,
      (wall ? 0.45 : 0) + 0.5 * ends,
    );
  if (kind === "fat") {
    const fat = mix(
      PORK.crackle,
      PORK.crackleDeep,
      0.35 * smooth(0.35, 0.8, blotch) + 0.55 * edge ** 3,
    );
    return mix(fat, PORK.sear, (wall ? 0.4 : 0) + 0.25 * ends);
  }
  const glaze = mix(PORK.roastLight, PORK.roast, smooth(0, 0.7, edge));
  const roast = mix(
    mix(glaze, PORK.roastDeep, 0.6 * smooth(0.4, 0.85, grain) + 0.35 * edge ** 3),
    PORK.roastLight,
    0.4 * smooth(0.55, 0.9, blotch),
  );
  return mix(roast, PORK.sear, (wall ? 0.5 : 0) + 0.6 * ends);
}

/** A piece of belly pork lying on y 0: the stripes run along x, each its own band of the mesh, so their edges are crisp. */
export function cutOfPork(cut: Cut): {
  fn: (b: number, a: number) => V3;
  geometry: BufferGeometry;
} {
  const fn = cutFn(cut);
  const gap = 0.012;
  const bs: number[] = [-0.04, 0];
  let from = 0;
  cut.stripes.forEach((stripe, i) => {
    const last = i === cut.stripes.length - 1;
    const start = i === 0 ? 0.04 : from + gap / 2;
    const end = last ? 0.96 : stripe.to - gap / 2;
    if (i > 0 || end - start > gap * 3) bs.push(start);
    if (end - start > cut.middle) bs.push((start + end) / 2);
    if (!last) bs.push(end);
    from = stripe.to;
  });
  bs.push(0.96, 1, 1.04);
  const as = [
    -WALL,
    -WALL * 0.45,
    0,
    ...span(cut.columns).slice(1, -1),
    1,
    1 + WALL * 0.45,
    1 + WALL,
  ];
  const geometry = surface(fn, bs, as);
  paint(geometry, (p, _n, [b, a]) => cutColour(cut, b, a, p));
  return { fn, geometry };
}

const SLAB: Cut = {
  length: 0.45,
  depth: 0.31,
  height: 0.132,
  stripes: [
    { to: 0.27, kind: "meat" },
    { to: 0.335, kind: "fat" },
    { to: 0.58, kind: "meat" },
    { to: 0.66, kind: "fat" },
    { to: 0.76, kind: "meat" },
    { to: 0.925, kind: "fat" },
    { to: 1, kind: "rind" },
  ],
  sway: 0.011,
  ripple: 0,
  columns: 11,
  middle: 0.16,
  cooked: false,
  seed: 2,
};

/** Raw belly pork: a thick slab lying on its cut face, rose meat between layers of cream fat, the rind to the front. */
export function porkRaw(): BufferGeometry {
  const { fn, geometry } = cutOfPork(SLAB);
  const parts = [geometry];
  // Marbling: thin seams of fat in the meat.
  const seams: [number, number, number][] = [
    [0.1, 0.12, 0.16],
    [0.19, 0.5, 0.2],
    [0.13, 0.74, 0.14],
    [0.42, 0.08, 0.2],
    [0.5, 0.42, 0.24],
    [0.44, 0.72, 0.16],
    [0.71, 0.3, 0.2],
  ];
  seams.forEach(([b, a, long], k) => {
    parts.push(
      ribbon(
        trace(fn, [b, a], [b + 0.03 * (hash(k, 1, 4) - 0.5), a + long], 5, {
          bend: (s) => [0.012 * Math.sin(s * 5 + k), 0],
        }),
        (s) => 0.0075 * Math.sin(Math.PI * s) ** 0.6,
        () => mix(PORK.fat, PORK.meatLight, 0.25),
      ),
    );
  });
  return place(merge(parts), { rotation: [0, 0.14, 0] });
}

/**
 * A thick-cut slice of belly, `size` times the one that lies on the counter: from its back edge to the front, meat,
 * a seam of fat, meat again, one clear pale band of fat and the rind. Grilled it has a seared back edge too.
 */
export const SLICE = (seed: number, size = 1, cooked = true): Cut => ({
  length: 0.32 * size,
  depth: 0.155 * size,
  height: 0.056 * size,
  stripes: cooked
    ? [
        { to: 0.07, kind: "sear" },
        { to: 0.4, kind: "meat" },
        { to: 0.46, kind: "fat" },
        { to: 0.66, kind: "meat" },
        { to: 0.88, kind: "fat" },
        { to: 1, kind: "rind" },
      ]
    : [
        { to: 0.4, kind: "meat" },
        { to: 0.46, kind: "fat" },
        { to: 0.66, kind: "meat" },
        { to: 0.88, kind: "fat" },
        { to: 1, kind: "rind" },
      ],
  sway: 0.0035 * size,
  ripple: (cooked ? 0.003 : 0.0015) * size,
  curl: (cooked ? 0.004 : 0.001) * size,
  columns: size < 0.8 ? 5 : 6,
  middle: 0.18,
  cooked,
  seed,
  soft: 1,
});

export interface PorkSliceSpec {
  readonly seed?: number;
  /** 1 is the slice of the ingredient: 0.37 long (x), 0.175 deep (z), 0.067 high. */
  readonly size?: number;
  /** Raw (rose and cream, for a matte mesh) or grilled (glazed, barred, for a glossy one). */
  readonly finish?: "raw" | "grilled";
  /** Where along the slice (0 to 1) the bars of the grill cross it; none for a raw slice. */
  readonly bars?: readonly number[];
}

/**
 * One slice of belly pork lying on y 0, its rind to the front (+z): the piece the dishes use. Grilled it has the dark
 * bars of the grill across it, near black whatever light falls on them.
 */
export function porkSlice(spec: PorkSliceSpec = {}): BufferGeometry {
  const { seed = 1, size = 1, finish = "grilled" } = spec;
  const cooked = finish === "grilled";
  const { fn, geometry } = cutOfPork(SLICE(seed, size, cooked));
  const parts = [geometry];
  if (cooked) {
    (spec.bars ?? [0.24, 0.52, 0.8]).forEach((at, k) => {
      const slant = 0.07 + 0.03 * hash(k, seed, 6);
      parts.push(
        dull(
          ribbon(
            trace(fn, [0.07, at + slant], [0.93, at - slant], 6),
            (s) => 0.025 * size * (0.45 + 0.55 * Math.sin(Math.PI * s) ** 0.7),
            (s) => mix(PORK.char, PORK.sear, 0.55 * Math.abs(2 * s - 1) ** 2.5),
            LIFT * 1.2,
          ),
        ),
      );
    });
  } else {
    // A raw slice has its marbling instead: two thin seams of fat in the meat.
    const seams: [number, number, number][] = [
      [0.2, 0.14, 0.3],
      [0.56, 0.5, 0.32],
    ];
    seams.forEach(([b, a, long], k) => {
      parts.push(
        ribbon(
          trace(fn, [b, a], [b + 0.05 * (hash(k, seed, 4) - 0.5), a + long], 4, {
            bend: (s) => [0.02 * Math.sin(s * 5 + k + seed), 0],
          }),
          (s) => 0.0075 * size * Math.sin(Math.PI * s) ** 0.6,
          () => mix(PORK.fat, PORK.meatLight, 0.25),
        ),
      );
    });
  }
  return merge(parts);
}

/** Three slices fallen against one another towards the player: x, z, yaw, how far each leans back on the one behind it. */
function fallen(
  slices: readonly (readonly [number, number, number, number])[],
  slice: (i: number) => BufferGeometry,
): BufferGeometry {
  const depth = SLICE(0).depth;
  return merge(
    slices.map(([x, z, yaw, lean], i) =>
      place(
        place(slice(i), { rotation: [lean, 0, 0], position: [0, (depth / 2) * Math.sin(lean), 0] }),
        {
          position: [x, 0, z],
          rotation: [0, yaw, 0],
        },
      ),
    ),
  );
}

/** Chopped pork: three thick raw slices of the belly, rose meat and cream fat, lying over one another like shingles. */
export function porkChopped(): BufferGeometry {
  return fallen(
    [
      [0.02, -0.128, -0.13, 0.06],
      [-0.022, -0.004, 0.09, 0.3],
      [0.016, 0.122, 0.17, 0.3],
    ],
    (i) => porkSlice({ seed: i * 2.1 + 1, finish: "raw" }),
  );
}

/**
 * Grilled pork: the same three slices, a caramelised glaze, a pale band of fat, a golden rind, each barred by the
 * grill.
 */
export function porkCooked(): BufferGeometry {
  const bars: readonly (readonly number[])[] = [
    [0.22, 0.5, 0.78],
    [0.3, 0.68],
    [0.2, 0.47, 0.75],
  ];
  return fallen(
    [
      [0.014, -0.122, -0.16, 0.1],
      [-0.016, -0.004, 0.07, 0.4],
      [0.012, 0.116, 0.2, 0.42],
    ],
    (i) => porkSlice({ seed: i * 2.1 + 1, finish: "grilled", bars: bars[i] as readonly number[] }),
  );
}
