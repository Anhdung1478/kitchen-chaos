import type { BufferGeometry } from "three";
import {
  dabs,
  hash,
  lerp,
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
  type Rgb,
  type V3,
  tones,
} from "../../../paint";
import { PAINT_CURRY } from "../../../style/paint-pantry";

export const CURRY = tones(PAINT_CURRY);

const TABLET = { long: 0.345, deep: 0.214, high: 0.09, across: 4, down: 2 } as const;
/** Where the points of one square are, from score to score: the score, its shoulder, the flat top. */
const CELL = [0, 0.1, 0.25, 0.75, 0.9] as const;

/** The tablet is bare from here on along x; before that it is in its foil. */
const BARE_FROM = -0.015;

/** The end wall inside the foil, which is not made: the tablet starts at its first score. */
const WALL_IN_FOIL = 2;

type RowKind = "foot" | "belly" | "score" | "shoulder" | "top";
/** The places of the rows over `cells` squares: the two rows of the wall first and last. */
function rowsOver(cells: number): { at: number; kind: RowKind }[] {
  const out: { at: number; kind: RowKind }[] = [
    { at: 0, kind: "foot" },
    { at: 0, kind: "belly" },
  ];
  for (let c = 0; c < cells; c += 1) {
    CELL.forEach((t, i) =>
      out.push({
        at: (c + t) / cells,
        kind: i === 0 ? "score" : i === 1 || i === 4 ? "shoulder" : "top",
      }),
    );
  }
  out.push({ at: 1, kind: "score" }, { at: 1, kind: "belly" }, { at: 1, kind: "foot" });
  return out;
}

/** A tablet of curry roux lying on y 0 along x: thick, scored into eight soft squares. One surface. */
function tablet(): BufferGeometry {
  const zs = rowsOver(TABLET.down);
  const xs = rowsOver(TABLET.across);
  const depth = { foot: 0, belly: 0, score: 0.026, shoulder: 0.006, top: 0 } as const;
  const fn = (v: number, u: number): V3 => {
    const row = zs[Math.min(zs.length - 1, Math.max(0, Math.round(v)))] as (typeof zs)[number];
    const col = xs[Math.min(xs.length - 1, Math.max(0, Math.round(u)))] as (typeof xs)[number];
    let x = (col.at - 0.5) * TABLET.long;
    let z = (row.at - 0.5) * TABLET.deep;
    const wall =
      row.kind === "foot" || col.kind === "foot"
        ? 2
        : row.kind === "belly" || col.kind === "belly"
          ? 1
          : 0;
    // The sides bulge a little and stand in at the foot; the corners are rounded off.
    if (col.kind === "belly") x += Math.sign(x) * 0.005;
    if (col.kind === "foot") x -= Math.sign(x) * 0.004;
    if (row.kind === "belly") z += Math.sign(z) * 0.005;
    if (row.kind === "foot") z -= Math.sign(z) * 0.004;
    const corner =
      1 - 0.075 * Math.abs(x / (TABLET.long / 2)) ** 5 * Math.abs(z / (TABLET.deep / 2)) ** 5;
    if (wall === 2) return [x * corner, 0, z * corner];
    if (wall === 1) return [x * corner, TABLET.high * 0.45, z * corner];
    const deep = Math.max(depth[row.kind], depth[col.kind]);
    // Every square is a little pillow, and no two are quite the same height.
    const square =
      Math.floor(Math.min(0.999, row.at) * TABLET.down) * TABLET.across +
      Math.floor(Math.min(0.999, col.at) * TABLET.across);
    const own = 0.007 * (hash(square, 4, 2) - 0.5);
    return [
      x * corner,
      TABLET.high - deep + (deep === 0 ? own : 0.4 * own) + 0.003 * noise([x, 0, z], 14, 3),
      z * corner,
    ];
  };
  const g = surface(
    fn,
    zs.map((_, i) => i),
    xs.map((_, i) => i).filter((i) => i >= WALL_IN_FOIL),
  );
  paint(g, (p, _n, [v, u]) => {
    const row = zs[Math.round(v)] as (typeof zs)[number];
    const col = xs[Math.round(u)] as (typeof xs)[number];
    if (row.kind === "foot" || col.kind === "foot") return CURRY.rouxFoot;
    if (row.kind === "belly" || col.kind === "belly")
      return mix(CURRY.rouxDeep, CURRY.rouxShade, 0.3 + 0.3 * noise(p, 20, 2));
    const mottle = smooth(0.35, 0.8, noise(p, 16, 7));
    if (row.kind === "score" || col.kind === "score")
      return mix(CURRY.rouxDeep, CURRY.rouxFoot, 0.8);
    if (row.kind === "shoulder" || col.kind === "shoulder")
      return mix(CURRY.rouxShade, CURRY.roux, 0.45 + 0.4 * mottle);
    return mix(
      mix(CURRY.roux, CURRY.rouxLight, 0.35 + 0.6 * mottle),
      CURRY.rouxShade,
      0.2 * smooth(0.55, 0.9, noise(p, 33, 9)),
    );
  });

  // On every square a soft waxy light, and the spices that are in the roux.
  const marks = [];
  for (let sq = 0; sq < TABLET.across * TABLET.down; sq += 1) {
    const cx = ((sq % TABLET.across) + 0.5) / TABLET.across;
    const cz = (Math.floor(sq / TABLET.across) + 0.5) / TABLET.down;
    const x = (cx - 0.5) * TABLET.long - 0.01;
    const z = (cz - 0.5) * TABLET.deep - 0.014;
    // Nothing on what is still under the foil.
    if (x < BARE_FROM) continue;
    marks.push({
      p: [x, TABLET.high + 0.005, z] as V3,
      n: [0, 1, 0] as V3,
      size: 0.05,
      aspect: 0.55,
      turn: 0.5,
      colour: mix(CURRY.rouxLight, CURRY.rouxShine, 0.55),
      rim: mix(CURRY.roux, CURRY.rouxLight, 0.7),
      sides: 8,
    });
    for (let k = 0; k < 3; k += 1) {
      const sx = (cx - 0.5) * TABLET.long + 0.055 * (hash(sq, k, 31) - 0.5);
      const sz = (cz - 0.5) * TABLET.deep + 0.07 * (hash(sq, k, 32) - 0.5);
      if (sx < BARE_FROM) continue;
      marks.push({
        p: [sx, TABLET.high + 0.0055, sz] as V3,
        n: [0, 1, 0] as V3,
        size: 0.005 + 0.005 * hash(sq, k, 33),
        aspect: 0.7,
        turn: hash(sq, k, 34) * 3,
        colour:
          hash(sq, k, 35) < 0.3
            ? mix(CURRY.roux, CURRY.chilli, 0.75)
            : mix(CURRY.roux, CURRY.speck, 0.7),
      });
    }
  }
  return merge([g, dabs(marks, 0.001)]);
}

/**
 * Crumpled foil at a place: every facet of it turned its own way, so one is bright and the next grey. Cool, like
 * metal. `facet` (0 to 1) is how the facet at this point happens to lie.
 */
function foilColour(p: V3, n: V3, seed: number, facet = noise(p, 38, seed)): Rgb {
  return ramp(
    [
      [0, CURRY.foilDeep],
      [0.22, CURRY.foilShade],
      [0.5, CURRY.foil],
      [0.78, CURRY.foilLight],
    ],
    0.05 + 0.95 * facet ** 0.8 + 0.15 * (n[1] - 0.5),
  );
}

/** Where the foil was torn off across the tablet: a ragged line, at `w` of the way from the front to the back. */
const tornAt = (w: number): number =>
  -0.052 + 0.02 * Math.sin(w * 9 + 0.6) + 0.012 * Math.sin(w * 23 + 2);

/**
 * The foil still on one end of the tablet: a crumpled silver sleeve over its left third, folded shut at the end,
 * torn off raggedly across the top.
 */
function sleeve(): BufferGeometry {
  const halfX = TABLET.long / 2;
  const zf = TABLET.deep / 2 + 0.007;
  const top = TABLET.high + 0.006;
  // Across the sleeve from the counter in front, over the top, to the counter behind: [z, y].
  const section: [number, number][] = [
    [zf + 0.003, 0],
    [zf + 0.004, top * 0.5],
    [zf - 0.004, top - 0.006],
    [zf * 0.62, top + 0.001],
    [zf * 0.2, top + 0.002],
    [-zf * 0.2, top + 0.002],
    [-zf * 0.62, top + 0.001],
    [-zf + 0.004, top - 0.006],
    [-zf - 0.004, top * 0.5],
    [-zf - 0.003, 0],
  ];
  // Along it from the folded end to the tear: [share of the way, how far the section is closed towards its middle].
  const along: [number, number][] = [
    [-0.09, 0.62],
    [-0.05, 0.1],
    [0, 0],
    [0.2, 0],
    [0.4, 0],
    [0.6, 0],
    [0.8, 0],
    [0.92, 0],
    [1, 0],
  ];
  const fn = (u: number, v: number): V3 => {
    const [t, shut] = along[Math.min(along.length - 1, Math.max(0, Math.round(u)))] as [
      number,
      number,
    ];
    const k = Math.min(section.length - 1, Math.max(0, Math.round(v)));
    const [z, y] = section[k] as [number, number];
    const w = k / (section.length - 1);
    const left = -halfX - 0.006;
    const x = lerp(left, tornAt(w), Math.max(0, t)) + (t < 0 ? t * 0.16 : 0);
    const crumple = y > 0 && shut === 0 ? 0.011 * (noise([x * 1.7, y, z * 1.7], 38, 2) - 0.5) : 0;
    // The end is folded shut: the section drawn in towards a line across its middle.
    const yy = lerp(y, top * 0.5, shut * (y > 0 ? 1 : 0));
    const zz = z * (1 - 0.25 * shut);
    // At the tear the foil has come away from the roux a little.
    const loose = t >= 1 && y > top * 0.6 ? 0.007 + 0.006 * Math.sin(w * 31) : 0;
    return [x, Math.max(0, yy + crumple + loose), zz + crumple];
  };
  const g = surface(
    fn,
    along.map((_, i) => i),
    section.map((_, i) => i),
  );
  return paint(g, (p, n, [u, v]) => {
    const [t] = along[Math.round(u)] as [number, number];
    const grounded = Math.round(v) === 0 || Math.round(v) === section.length - 1;
    const c = foilColour(p, n, 3, hash(Math.round(u), Math.round(v), 5));
    if (grounded) return mix(c, CURRY.foilDeep, 0.6);
    // The torn edge catches the light.
    return t >= 1 ? mix(c, CURRY.foilLight, 0.8) : c;
  });
}

/** The rest of the foil, opened out flat under the bare end of the tablet, its edge ragged and a little lifted. */
function underlay(): BufferGeometry {
  const halfX = TABLET.long / 2;
  const halfZ = TABLET.deep / 2;
  const fn = (f: number, a: number): V3 => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    // A rounded rectangle about the tablet.
    const box = 1 / (Math.abs(c / halfX) ** 6 + Math.abs(s / halfZ) ** 6) ** (1 / 6);
    if (f < 0.5) return [0.6 * box * c, 0.003, 0.6 * box * s];
    const torn = 0.5 + 0.5 * Math.sin(a * 11 + 1.5 * Math.sin(a * 4));
    // Wide round the bare end (x > 0), nothing under the sleeve.
    const bare = smooth(-0.45, 0.15, c);
    const out = box + (f < 1.5 ? 0.008 : 0.012 + (0.02 + 0.016 * torn) * bare);
    const y = f < 1.5 ? 0.004 : 0.004 + (0.006 + 0.012 * noise([c * 3, 0, s * 3], 2.2, 8)) * bare;
    return [out * c, y, out * s];
  };
  const g = surface(fn, [2, 1, 0], span(24, 0, Math.PI * 2), { wrap: true });
  paint(g, (p, n, [f, a]) => {
    const facet = hash(Math.round(f), Math.round((a / (Math.PI * 2)) * 24) % 24, 8);
    return f < 0.5
      ? CURRY.foilShade
      : f < 1.5
        ? mix(foilColour(p, n, 6, facet), CURRY.foilDeep, 0.45)
        : foilColour(p, n, 6, facet);
  });
  // Its underside lies on the counter: a plain round that casts its shadow.
  const back = surface(fn, [0, 2], span(12, 0, Math.PI * 2), { wrap: true });
  return merge([g, paint(back, () => CURRY.foilShade)]);
}

/**
 * Raw curry: a thick tablet of mustard-gold roux scored into squares, one end still in its crumpled foil, the rest
 * of the foil opened out under it.
 */
export function curryBlock(): BufferGeometry {
  return place(
    merge([
      underlay(),
      place(tablet(), { position: [0, 0.004, 0] }),
      place(sleeve(), { position: [0, 0.004, 0] }),
    ]),
    {
      rotation: [0, -0.2, 0],
    },
  );
}

/** One square of roux, half melted into the sauce at `at`: a soft gold lump with a lighter ring of melt round it. */
function meltingSquare(at: V3, size: number, turn: number, seed: number): BufferGeometry {
  const rows: [number, number, number][] = [
    [1.25, 0.0005, 0],
    [1.0, 0.004, 1],
    [0.86, 0.7, 2],
    [0.55, 1, 3],
    [0, 1.04, 3],
  ];
  const fn = (u: number, a: number): V3 => {
    const [f, up] = rows[Math.min(rows.length - 1, Math.max(0, Math.round(u)))] as [
      number,
      number,
      number,
    ];
    const c = Math.cos(a);
    const s = Math.sin(a);
    const box = 1 / (Math.abs(c) ** 4 + Math.abs(s) ** 4) ** 0.25;
    const r = size * f * (f > 1 ? 1 + 0.1 * Math.sin(3 * a + seed) : box);
    return [r * c, up > 0.1 ? size * 0.42 * up : up, r * s];
  };
  const g = surface(
    fn,
    rows.map((_, i) => i),
    span(10, 0, Math.PI * 2),
    { wrap: true },
  );
  paint(g, (_p, _n, [u]) => {
    const tag = (rows[Math.round(u)] as [number, number, number])[2];
    return ramp(
      [
        [0, CURRY.sauceLight],
        [1, CURRY.sauceGold],
        [2, CURRY.roux],
        [3, CURRY.rouxLight],
      ],
      tag,
    );
  });
  return place(g, { position: at, rotation: [0.1 * Math.sin(seed), turn, 0.12 * Math.cos(seed)] });
}

export interface CurrySauce {
  /** The radius of the pool and how high it stands. */
  readonly radius?: number;
  readonly height?: number;
  /** How far its edge runs out in soft lobes, as a ladle of sauce does on a plate (0 = round, as in a pot). */
  readonly lobes?: number;
  /** Turns of the swirl of coconut cream stirred into it (0 = none). */
  readonly cream?: number;
  /** Squares of roux still melting in it (0 to 3). */
  readonly lumps?: number;
  readonly seed?: number;
}

/**
 * Curry sauce standing on y 0, its middle on the y axis: a thick glossy pool, brown-orange, stirred lighter in
 * streaks, cooked darker at its edge, with eyes of golden fat, a swirl of cream and, if wanted, squares of roux
 * still melting. Painted, not yet lit. For the `liquid` material.
 */
export function currySauce(o: CurrySauce = {}): BufferGeometry {
  const radius = o.radius ?? 0.197;
  const height = o.height ?? 0.055;
  const lobes = o.lobes ?? 0;
  const seed = o.seed ?? 1;
  // From the ground under the edge, over it, in to the middle: [share of the radius, share of the height].
  const rows: [number, number][] = [
    [0.84, 0],
    [1, 0.5],
    [0.965, 0.86],
    [0.86, 1],
    [0.62, 1],
    [0.34, 1],
    [0, 1],
  ];
  const edge = (a: number): number =>
    radius *
    (1 - lobes * (0.5 + 0.5 * Math.sin(5 * a + seed) + 0.35 * Math.sin(3 * a + 2 * seed)) * 0.5);
  const fn = (u: number, a: number): V3 => {
    const [f, up] = rows[Math.min(rows.length - 1, Math.max(0, Math.round(u)))] as [number, number];
    const r = edge(a) * f;
    const x = r * Math.cos(a);
    const z = r * Math.sin(a);
    // A thick sauce does not lie flat: it holds the marks of the spoon.
    const stirred = up >= 1 ? 0.0035 * Math.sin(f * 9 - 2 * a + seed) * f + 0.004 * (1 - f * f) : 0;
    return [x, height * up + stirred, z];
  };
  const pool = surface(
    fn,
    rows.map((_, i) => i),
    span(24, 0, Math.PI * 2),
    { wrap: true },
  );
  const sauceAt = (p: V3): Rgb => {
    const f = Math.hypot(p[0], p[2]) / radius;
    const a = Math.atan2(p[2], p[0]);
    const base = ramp(
      [
        [0, CURRY.sauceLight],
        [0.55, CURRY.sauce],
        [0.9, CURRY.sauceDeep],
        [1, CURRY.sauceEdge],
      ],
      f,
    );
    // Streaks the spoon left, going round.
    const streak = smooth(
      0.35,
      0.8,
      0.5 + 0.5 * Math.sin(f * 11 - 2 * a + seed + 2 * noise(p, 7, seed)),
    );
    return mix(base, CURRY.sauceGold, 0.3 * streak * smooth(1, 0.7, f));
  };
  paint(pool, (p, _n, [u]) => (u < 0.5 ? CURRY.sauceEdge : sauceAt(p)));
  const parts: BufferGeometry[] = [pool];
  const top = (x: number, z: number): V3 => {
    const f = Math.hypot(x, z) / radius;
    const a = Math.atan2(z, x);
    return [x, height + 0.0035 * Math.sin(f * 9 - 2 * a + seed) * f + 0.004 * (1 - f * f), z];
  };

  // Eyes of golden fat, and the spices.
  const marks = [];
  for (let k = 0; k < 12; k += 1) {
    const a = hash(k, 1, seed + 40) * Math.PI * 2;
    const f = 0.3 + 0.55 * hash(k, 2, seed + 40);
    const p = top(radius * f * Math.cos(a) * 0.95, radius * f * Math.sin(a) * 0.95);
    marks.push({
      p,
      n: [0, 1, 0] as V3,
      size: radius * (0.07 + 0.09 * hash(k, 3, seed + 40)),
      aspect: 0.8,
      turn: a,
      colour: mix(CURRY.sauceGold, CURRY.rouxShine, 0.35),
      rim: mix(sauceAt(p), CURRY.sauceGold, 0.35),
      sides: 6,
    });
  }
  for (let k = 0; k < 14; k += 1) {
    const a = hash(k, 4, seed + 41) * Math.PI * 2;
    const f = 0.15 + 0.7 * hash(k, 5, seed + 41);
    marks.push({
      p: top(radius * f * Math.cos(a), radius * f * Math.sin(a)),
      n: [0, 1, 0] as V3,
      size: radius * (0.03 + 0.03 * hash(k, 6, seed + 41)),
      aspect: 0.7,
      turn: hash(k, 7, seed + 41) * 3,
      colour: hash(k, 8, seed + 41) < 0.35 ? CURRY.chilli : CURRY.sauceEdge,
    });
  }
  parts.push(dabs(marks, 0.0012));

  // Coconut cream stirred in: a spiral that thins out towards its end, soft at its edges.
  const turns = o.cream ?? 1.35;
  if (turns > 0) {
    const steps = Math.round(20 * turns);
    const spiral = span(steps).map((s) => {
      const a = -0.6 + seed + s * turns * Math.PI * 2;
      const r = radius * (0.1 + 0.5 * s);
      return { p: top(r * Math.cos(a), r * Math.sin(a)), n: [0, 1, 0] as V3 };
    });
    const thin = (s: number): number => smooth(0, 0.08, s) * lerp(1, 0.25, s) ** 1.2;
    parts.push(
      ribbon(
        spiral,
        (s) => radius * 0.19 * thin(s),
        (s, p) => mix(sauceAt(p), CURRY.cream, 0.5 * lerp(1, 0.5, s)),
        0.0018,
      ),
      ribbon(
        spiral,
        (s) => radius * 0.1 * thin(s),
        (s) => mix(CURRY.cream, CURRY.sauceGold, 0.35 * s),
        0.0026,
      ),
    );
  }

  const lumps: [number, number, number][] = [
    [-0.55, 0.28, 0.4],
    [0.5, -0.42, -0.35],
    [0.42, 0.5, 0.9],
  ];
  lumps.slice(0, o.lumps ?? 0).forEach(([x, z, turn], k) => {
    const at = top(radius * x, radius * z);
    parts.push(meltingSquare([at[0], at[1] - 0.001, at[2]], radius * 0.21, turn, seed + k));
  });
  return merge(parts);
}

/** Cooked curry as it stands in the game's small pot: the sauce, a swirl of cream, three squares still melting. */
export const curryCooked = (): BufferGeometry => currySauce({ lumps: 3 });
