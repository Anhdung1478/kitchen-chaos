import type { PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { Vec3 } from "../../types";
import type { LookBuild } from "../common";
import { centred, placeGroup, sheet, spread } from "./shared";

const C = FOOD.lettuce;
const rad = (deg: number): number => (deg * Math.PI) / 180;

/** A leaf growing along +x from the origin. */
interface Leaf {
  readonly length: number;
  /** Half its width at the widest place, near the tip. */
  readonly half: number;
  /** How far the tip stands up. */
  readonly rise: number;
  /** How far the frilled edge waves up and down. */
  readonly frill: number;
  readonly color: number;
  /** Whether one sees its back as well. */
  readonly both?: boolean;
}

/** A ruffled lettuce leaf: a green blade with a wavy edge round a broad pale rib. */
function leaf({ length, half, rise, frill, color, both = false }: Leaf): PartSpec[] {
  const at = (u: number, v: number, lift = 0): Vec3 => {
    const wide = half * Math.sin(Math.PI * (0.16 + 0.68 * u ** 0.8)) ** 0.8;
    const wave = Math.sin(u * 13 + (v > 0 ? 0 : 1.6)) * Math.abs(v) ** 2 * frill;
    // The middle of the tip reaches furthest, with a notch or two in the edge.
    const reach = length * u * (1 - 0.16 * u * v ** 2) * (1 + 0.05 * u * Math.cos(v * 9));
    const cup = 0.35 * half * v ** 2 * (1 - 0.5 * u);
    return [reach, rise * u ** 2 + cup + wave + lift, wide * v * (1 + 0.1 * Math.sin(u * 13))];
  };
  const blade = spread(6, 0, 1).map((u) => spread(4, 1, -1).map((v) => at(u, v)));
  const rib = spread(3, 0, 0.8).map((u) =>
    [1, -1].map((v) => at(u, v * 0.3 * (1 - u * 0.95), 0.006)),
  );
  const parts: PartSpec[] = [
    { shape: { kind: "geometry", geometry: sheet(blade) }, color },
    { shape: { kind: "geometry", geometry: sheet(rib) }, color: C.rib },
  ];
  if (both) {
    parts.push({ shape: { kind: "geometry", geometry: sheet([...blade].reverse()) }, color });
  }
  return parts;
}

/** Three rings of leaves, from the outside in: how many, the first one's turn, height of the root and the leaf. */
const RINGS: readonly (readonly [number, number, number, Leaf])[] = [
  [6, 0, 0, { length: 0.236, half: 0.135, rise: 0.05, frill: 0.03, color: C.outer }],
  [5, 30, 0.035, { length: 0.17, half: 0.1, rise: 0.09, frill: 0.024, color: C.raw, both: true }],
  [3, 10, 0.07, { length: 0.09, half: 0.07, rise: 0.09, frill: 0.014, color: C.inner, both: true }],
];

/** Whole lettuce: an open head, ruffled leaves with pale ribs lying round a light heart, dark outside. */
export function lettuceRaw(): LookBuild {
  const parts = RINGS.flatMap(([count, first, root, shape]) =>
    Array.from({ length: count }, (_, k) =>
      placeGroup(leaf(shape), [0, rad(first + (360 * k) / count), 0], [0, root, 0]),
    ).flat(),
  );
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
}

/** The torn leaves of a chopped lettuce: x, z, turn in degrees, height, and whether it is a light one. */
const TORN = [
  [-0.15, -0.09, 215, 0, false],
  [0.14, -0.1, 320, 0, true],
  [0.15, 0.08, 25, 0, false],
  [-0.14, 0.09, 150, 0, true],
  [0.01, 0.15, 5, 0.012, false],
  [-0.01, -0.13, 100, 0.012, false],
  [0.0, 0.01, 40, 0.035, true],
] as const;

/** Chopped lettuce: a loose heap of seven torn leaves, light and dark, each with a pale rib. */
export function lettuceChopped(): LookBuild {
  const parts = TORN.flatMap(([x, z, turn, y, light]) => {
    const torn = leaf({
      length: 0.17,
      half: 0.07,
      rise: 0.02,
      frill: 0.022,
      color: light ? C.inner : C.raw,
    });
    const middle = placeGroup(torn, [0, 0, 0], [-0.08, 0, 0]);
    return placeGroup(middle, [rad(12), rad(turn), 0], [x, 0.02 + y, z]);
  });
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 7 };
}
