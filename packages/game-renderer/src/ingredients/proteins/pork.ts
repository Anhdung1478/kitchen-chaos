import type { PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { Vec3 } from "../../types";
import type { LookBuild } from "../common";
import { centred, placeGroup, sheet, spread } from "../helpers";

const C = FOOD.pork;

/** One stripe of belly pork: its share of the cut's depth, counted from the back edge, and its colour. */
interface Stripe {
  readonly to: number;
  readonly color: number;
}

/** A block of belly pork lying flat. */
interface Cut {
  readonly length: number;
  readonly depth: number;
  readonly height: number;
  /** How far the stripes swing to and fro, and over how many waves. */
  readonly sway: number;
  readonly waves: number;
  /** How far the block itself ripples up and down (a thin slice does, a slab does not). */
  readonly ripple: number;
  /** Rows of points along the length. */
  readonly steps: number;
}

/** The point of a cut at `t` (0 to 1) along it and `share` (0 to 1) from its back edge to its front one, `y` above its bottom. */
function onCut(cut: Cut, t: number, share: number, y: number): Vec3 {
  const { length, depth, sway, waves, ripple } = cut;
  const wave = t * waves * Math.PI * 2;
  // The ends are rounded: the outer stripes stop a little before the middle ones.
  const reach = 1 - 0.09 * (2 * share - 1) ** 4;
  return [
    (t - 0.5) * length * reach,
    y + ripple * (1 + Math.sin(wave + 0.9)),
    (share - 0.5) * depth + sway * Math.sin(wave),
  ];
}

/** A char bar slanting across the top of a cut at `t` along it, pressed into the meat. */
function charBar(cut: Cut, t: number): PartSpec {
  const rows = [-0.032, 0.032].map((side) =>
    spread(4, 0.95, 0.05).map((share) =>
      onCut(cut, t + side + 0.13 * (0.5 - share), share, cut.height + 0.002),
    ),
  );
  return { shape: { kind: "geometry", geometry: sheet(rows) }, color: C.grillMark };
}

/**
 * Belly pork cut across: stripes of meat and fat running along x. Every stripe is a piece of the top and the two outer
 * ones have the long sides, so the block is closed all round but for its bottom.
 */
function belly(cut: Cut, stripes: readonly Stripe[]): PartSpec[] {
  const { height, steps } = cut;
  const at = (t: number, share: number, y: number): Vec3 => onCut(cut, t, share, y);
  const along = spread(steps, 0, 1);
  const crown = height * 0.82;
  return stripes.flatMap(({ to, color }, i) => {
    const from = stripes[i - 1]?.to ?? 0;
    const first = i === 0;
    const last = i === stripes.length - 1;
    // From the front edge to the back one, the sheet's upward direction seen from above.
    const profile = (t: number): Vec3[] => [
      ...(last ? [at(t, to, 0), at(t, to, crown)] : []),
      at(t, last ? to - 0.03 : to, height),
      at(t, first ? from + 0.03 : from, height),
      ...(first ? [at(t, from, crown), at(t, from, 0)] : []),
    ];
    const end = (t: number, side: number): PartSpec => {
      const edge = [at(t, from, 0), at(t, to, 0)];
      const top = [at(t, from, height), at(t, to, height)];
      const rows = [edge, top].map((row) => (side > 0 ? row : [...row].reverse()));
      return {
        shape: {
          kind: "geometry",
          geometry: sheet([0, 1].map((k) => rows.map((row) => row[1 - k] as Vec3))),
        },
        color,
      };
    };
    return [
      { shape: { kind: "geometry", geometry: sheet(along.map(profile)) }, color },
      end(0, -1),
      end(1, 1),
    ] satisfies PartSpec[];
  });
}

/** Raw belly pork: a thick slab in stripes of pink meat and white fat, the rind to the front. */
export function porkRaw(): LookBuild {
  const slab = belly(
    { length: 0.46, depth: 0.32, height: 0.12, sway: 0.012, waves: 1.2, ripple: 0, steps: 10 },
    [
      { to: 0.33, color: C.raw },
      { to: 0.5, color: C.fat },
      { to: 0.8, color: C.raw },
      { to: 0.94, color: C.fat },
      { to: 1, color: C.rind },
    ],
  );
  return {
    parts: centred(placeGroup(slab, [0, 0.16, 0])),
    material: "matte",
    layer: "topping",
    pieces: 1,
  };
}

/** Where the slices lie: x, z, turn in radians and height. */
const SLICES = [
  [0.0, -0.1, -0.2, 0.014],
  [0.0, 0.015, 0.1, 0.007],
  [0.0, 0.12, 0.4, 0],
] as const;

/**
 * Three wavy slices of belly pork, each a stripe of white fat between two of meat. `cooked` grills them: a deeper pink
 * with dark char bars across, glossy.
 */
export function porkSlices(cooked: boolean): LookBuild {
  const [meat, fat] = cooked ? [C.served, C.servedFat] : [C.raw, C.fat];
  const cut: Cut = {
    length: 0.42,
    depth: 0.125,
    height: 0.026,
    sway: 0.01,
    waves: 2,
    ripple: 0.008,
    steps: 12,
  };
  const parts = SLICES.flatMap(([x, z, turn, y]) => {
    const slice = belly(cut, [
      { to: 0.36, color: meat },
      { to: 0.64, color: fat },
      { to: 1, color: meat },
    ]);
    const bars = cooked ? [0.2, 0.5, 0.8].map((t) => charBar(cut, t)) : [];
    return placeGroup([...slice, ...bars], [0, turn, 0], [x, y, z]);
  });
  return {
    parts: centred(parts),
    material: cooked ? "glossy" : "matte",
    layer: "topping",
    pieces: 3,
  };
}
