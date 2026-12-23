import type { PartSpec } from "../../geometry.js";
import type { GlowSource } from "../../overlays/glow.js";
import type { LightPool } from "../../overlays/light-pool.js";
import type { LevelLayout } from "../../types.js";
import { poolOf, servingPools } from "../lamps.js";
import { COLORS, LAMP } from "./palette.js";
import { ringPlan, type RingCell } from "./ring.js";

/**
 * Cream lanterns on the wall round the kitchen. They stand on a post at the back and the sides and right on the rock
 * in front, where a post would hide the counters behind it.
 */
const LANTERN = {
  radius: 0.13,
  height: 0.24,
  /** From the top of the rock to the middle of the lantern. */
  post: { back: 0.5, front: 0.18, left: 0.75, right: 0.75 },
} as const;

const middleOf = (cell: RingCell): number => cell.top + LANTERN.post[cell.side];

/** The posts and caps. */
export function lampParts(lamps: readonly RingCell[]): PartSpec[] {
  return lamps.flatMap((cell): PartSpec[] => {
    const { x, z, top } = cell;
    const y = middleOf(cell);
    const half = LANTERN.height / 2;
    // The post starts in the rock, whose top is not level.
    const foot = top - 0.17;
    const cap = (at: number, radiusTop: number, radiusBottom: number): PartSpec => ({
      shape: { kind: "cylinder", radiusTop, radiusBottom, height: 0.05, radialSegments: 6 },
      color: COLORS.lampCap,
      position: [x, at, z],
    });
    return [
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.04,
          radiusBottom: 0.06,
          height: y - half - foot,
          radialSegments: 6,
        },
        color: COLORS.lampPost,
        position: [x, (foot + y - half) / 2, z],
      },
      cap(y - half, 0.13, 0.1),
      cap(y + half + 0.02, 0.05, 0.17),
    ];
  });
}

/** The lit glass. */
export function lampGlassParts(lamps: readonly RingCell[]): PartSpec[] {
  return lamps.map((cell) => ({
    shape: {
      kind: "cylinder",
      radiusTop: LANTERN.radius,
      radiusBottom: LANTERN.radius * 0.8,
      height: LANTERN.height,
      radialSegments: 6,
    },
    color: COLORS.lampGlass,
    position: [cell.x, middleOf(cell), cell.z],
  }));
}

/** A halo for each lantern. */
export const lampGlows = (lamps: readonly RingCell[]): GlowSource[] =>
  lamps.map((cell) => ({
    at: [cell.x, middleOf(cell), cell.z],
    radius: LANTERN.radius,
    color: LAMP.lantern.color,
  }));

/** Tiles between two lights over the middle of the kitchen, at the least. */
const MIDDLE_SPACING = 4;

/**
 * The light of this kitchen, at every quality: it is the darkest of all, and the light is what keeps food, stations and
 * chefs readable. Round every lamp on the wall, along the middle of the floor and over the serving window.
 */
export function volcanoRimPools(layout: LevelLayout): LightPool[] {
  const { width, height } = layout;
  const count = Math.max(1, Math.floor((width - 2) / MIDDLE_SPACING));
  return [
    ...ringPlan(layout).lamps.map(({ x, z }) => poolOf(LAMP.lantern, x, z)),
    ...Array.from({ length: count }, (_, i) =>
      poolOf(LAMP.middle, 1 + ((i + 0.5) * (width - 2)) / count, height / 2),
    ),
    ...servingPools(layout, LAMP.serving),
  ];
}
