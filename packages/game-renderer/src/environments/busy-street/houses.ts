import { createPrng, type PartSpec } from "../../geometry.js";
import type { LevelLayout } from "../../types.js";
import { walkerGates } from "../facing.js";
import { COLORS } from "./palette.js";
import { ALL_FACES, ball, bar, block, slab, tube, type Stand } from "./shapes.js";

/*
 * The narrow house fronts behind the kitchen. From the game's camera only the ground floor and the balconies above it
 * are seen; a tall window shows the rest. A house stands with its front on z 0, round x 0.
 */

/** Where the fronts stand, and how far the row goes on beside the kitchen. */
export const HOUSES = { z: -1.75, beside: 7, depth: 1.8, width: 2.05 } as const;

const WALLS = [
  COLORS.wallOchre,
  COLORS.wallMint,
  COLORS.wallCream,
  COLORS.wallRose,
  COLORS.wallBlue,
  COLORS.wallClay,
] as const;
const SHUTTERS = [COLORS.shutterGreen, COLORS.shutterBrown, COLORS.shutterBlue] as const;
const AWNINGS = [COLORS.awningRed, COLORS.awningTeal, COLORS.awningYellow] as const;
const SIGNS = [COLORS.signNavy, COLORS.signRed, COLORS.signGreen] as const;

/** The balconies: how far they stand out over the pavement. */
const BALCONY = { depth: 0.44 } as const;

const pick = <T>(list: readonly T[], i: number): T => list[i % list.length] as T;

/** Stretches of the row without houses: a street where cars drive out of the back, an alley behind a back gate. */
function gapsOf(layout: LevelLayout): (readonly [number, number])[] {
  const streets = (layout.lanes ?? [])
    .filter((lane) => lane.axis === "y")
    .map((lane) => [lane.at - 0.35, lane.at + 1.35] as const);
  const alleys = walkerGates(layout)
    .filter(([, y]) => y === 0)
    .map(([x]) => [x - 0.1, x + 1.1] as const);
  return [...streets, ...alleys].sort((a, b) => a[0] - b[0]);
}

/** The stretches of [from, to] outside `gaps` (sorted by their start), those of at least `least`. */
export function spansBetween(
  from: number,
  to: number,
  gaps: readonly (readonly [number, number])[],
  least: number,
): [number, number][] {
  const spans: [number, number][] = [];
  let at = from;
  for (const [start, end] of gaps) {
    if (start - at >= least) spans.push([at, start]);
    at = Math.max(at, end);
  }
  if (to - at >= least) spans.push([at, to]);
  return spans;
}

export interface House {
  readonly x: number;
  readonly width: number;
  readonly index: number;
}

/** The houses of the row, from left to right, side by side but for the gaps. */
export function housesOf(layout: LevelLayout): House[] {
  let index = 0;
  return spansBetween(-HOUSES.beside, layout.width + HOUSES.beside, gapsOf(layout), 1).flatMap(
    ([from, to]) => {
      const count = Math.max(1, Math.round((to - from) / HOUSES.width));
      const width = (to - from) / count;
      return Array.from({ length: count }, (_, i): House => {
        index += 1;
        return { x: from + (i + 0.5) * width, width, index };
      });
    },
  );
}

/** A striped awning over the shop: its back edge on the wall at `y`, sloping down to the street. */
function awning(width: number, y: number, color: number): PartSpec[] {
  const count = Math.round(width / 0.2);
  const stripe = width / count;
  const slope = 0.5;
  const length = 0.62;
  return Array.from({ length: count }, (_, i): PartSpec[] => {
    const x = -width / 2 + (i + 0.5) * stripe;
    const tint = i % 2 === 0 ? color : COLORS.awningWhite;
    const z = (length / 2) * Math.cos(slope);
    const drop = (length / 2) * Math.sin(slope);
    return [
      slab([stripe, 0.025, length], [x, y - drop, z], tint, [slope, 0, 0]),
      block(
        [x - stripe / 2, y - 2 * drop - 0.09, 2 * z - 0.012],
        [x + stripe / 2, y - 2 * drop + 0.01, 2 * z + 0.012],
        tint,
        ["pz", "nz", "ny"],
      ),
    ];
  }).flat();
}

/** Pictures on the sign boards, our own: a bowl, a cup, a fish and a flower. They lie on the board's front, z 0. */
function icon(kind: number, x: number, y: number, color: number): PartSpec[] {
  const disc = (dx: number, dy: number, rx: number, ry: number, tint = color): PartSpec =>
    ball(1, [x + dx, y + dy, 0], tint, [rx, ry, 0.018], [10, 6]);
  switch (kind % 4) {
    case 0:
      return [
        {
          shape: {
            kind: "sphere",
            radius: 0.12,
            widthSegments: 12,
            heightSegments: 4,
            thetaStart: Math.PI / 2,
            thetaLength: Math.PI / 2,
          },
          color,
          position: [x, y + 0.02, 0],
          scale: [1, 0.8, 0.16],
        },
        slab([0.27, 0.022, 0.03], [x, y + 0.03, 0], color),
        slab([0.018, 0.075, 0.02], [x - 0.04, y + 0.09, 0], color, [0, 0, 0.25]),
        slab([0.018, 0.075, 0.02], [x + 0.04, y + 0.09, 0], color, [0, 0, 0.25]),
      ];
    case 1:
      return [
        slab([0.15, 0.13, 0.03], [x - 0.02, y, 0], color),
        slab([0.05, 0.02, 0.03], [x + 0.08, y + 0.03, 0], color),
        slab([0.05, 0.02, 0.03], [x + 0.08, y - 0.03, 0], color),
        slab([0.02, 0.08, 0.03], [x + 0.1, y, 0], color),
        slab([0.24, 0.02, 0.03], [x, y - 0.09, 0], color),
      ];
    case 2:
      return [
        disc(-0.02, 0, 0.12, 0.065),
        slab([0.075, 0.075, 0.02], [x + 0.12, y, 0], color, [0, 0, Math.PI / 4]),
      ];
    default:
      return [
        ...[0, 1, 2, 3, 4].map((i) => {
          const a = (i / 5) * 2 * Math.PI + Math.PI / 2;
          return disc(0.065 * Math.cos(a), 0.065 * Math.sin(a), 0.045, 0.045);
        }),
        disc(0, 0, 0.03, 0.03, COLORS.signNavy),
      ];
  }
}

const onFront = (parts: readonly PartSpec[], z: number): PartSpec[] =>
  parts.map((part) => {
    const [x, y, z0] = part.position ?? [0, 0, 0];
    return { ...part, position: [x, y, z0 + z] };
  });

/** A pair of louvred shutters beside a window `width` wide, `height` tall round `y`. */
function shutters(width: number, height: number, y: number, color: number): PartSpec[] {
  return [-1, 1].flatMap((side) => {
    const x = side * (width / 2 + 0.14);
    return [
      block([x - 0.13, y - height / 2, 0], [x + 0.13, y + height / 2, 0.045], color, [
        "px",
        "nx",
        "py",
        "ny",
        "pz",
      ]),
      ...[-0.32, -0.12, 0.08, 0.28].map((share) =>
        block(
          [x - 0.09, y + share * height, 0.045],
          [x + 0.09, y + share * height + height * 0.09, 0.06],
          color,
          ["py", "ny", "pz"],
        ),
      ),
    ];
  });
}

/** A balcony with an iron railing and pots of green, its floor at `y`. */
function balcony(width: number, y: number, plants: number): PartSpec[] {
  const { depth } = BALCONY;
  const half = width / 2;
  const top = y + 0.4;
  const rail = (a: readonly [number, number, number], b: readonly [number, number, number]) =>
    bar(a, b, 0.016, COLORS.iron, 4);
  const count = Math.round(width / 0.17);
  const pots = [-0.36, 0.02, 0.34].slice(0, plants).map((share, i): PartSpec[] => {
    const x = share * width;
    return [
      tube([0.075, 0.055], 0.12, [x, y + 0.12, depth - 0.1], COLORS.roofTile, [0, 0, 0], 8),
      ball(
        0.15,
        [x, y + 0.27, depth - 0.1],
        i % 2 === 0 ? COLORS.leaf : COLORS.leafLight,
        [1.15, 0.85, 0.9],
        [7, 5],
      ),
      ball(0.1, [x + 0.12, y + 0.12, depth + 0.02], COLORS.leafDark, [1, 1.5, 0.6], [6, 5]),
      ball(
        0.04,
        [x - 0.05, y + 0.36, depth - 0.04],
        pick([COLORS.blossomPink, COLORS.blossomYellow, COLORS.blossomWhite], i + plants),
        1,
        [5, 4],
      ),
    ];
  });
  return [
    block([-half, y - 0.07, 0], [half, y + 0.05, depth], COLORS.trim, [
      "px",
      "nx",
      "py",
      "ny",
      "pz",
    ]),
    rail([-half + 0.03, top, depth - 0.03], [half - 0.03, top, depth - 0.03]),
    ...[-1, 1].map((s) =>
      rail([s * (half - 0.03), top, 0], [s * (half - 0.03), top, depth - 0.03]),
    ),
    ...Array.from({ length: count + 1 }, (_, i) => {
      const x = -half + 0.03 + (i / count) * (width - 0.06);
      return block([x - 0.01, y + 0.05, depth - 0.04], [x + 0.01, top, depth - 0.02], COLORS.iron, [
        "px",
        "nx",
        "pz",
      ]);
    }),
    ...pots.flat(),
  ];
}

/** A shop's sign, hung on the front of the balcony: two pictures, and two bars where a name would stand. */
function signBoard(width: number, index: number): PartSpec[] {
  const y = 1.98;
  const front = BALCONY.depth + 0.05;
  return [
    block(
      [-width / 2, y - 0.17, BALCONY.depth - 0.02],
      [width / 2, y + 0.17, front],
      pick(SIGNS, index + 1),
      ALL_FACES,
    ),
    ...onFront(icon(index, -width * 0.33, y, COLORS.signCream), front),
    ...onFront(icon(index + 1, width * 0.33, y, COLORS.signCream), front),
    slab([width * 0.3, 0.05, 0.02], [0, y + 0.045, front], COLORS.signCream),
    slab([width * 0.2, 0.04, 0.02], [0, y - 0.06, front], COLORS.signCream),
  ];
}

/** The ground floor: an open shop, a rolled-down shutter beside a door, or folding wooden doors. */
function groundFloor(width: number, index: number): PartSpec[] {
  const inner = width - 0.4;
  const awningColor = pick(AWNINGS, Math.floor(index / 3) + index);
  switch (index % 3) {
    case 0:
      // The counter stands out from under the awning, with jars and baskets on it.
      return [
        block([-inner / 2, 0, 0], [inner / 2, 0.45, 0.46], COLORS.wood),
        block([-inner / 2 - 0.03, 0.45, 0], [inner / 2 + 0.03, 0.49, 0.49], COLORS.trim),
        block([-inner / 2 + 0.06, 0.08, 0.46], [inner / 2 - 0.06, 0.38, 0.475], COLORS.woodDark, [
          "py",
          "pz",
        ]),
        ...[-0.38, -0.2, 0.36].map((share, i) =>
          tube(0.065, 0.15, [share * inner, 0.565, 0.34], pick(AWNINGS, i + index), [0, 0, 0], 8),
        ),
        ...[0.02, 0.2].flatMap((share, i) => [
          tube([0.13, 0.1], 0.08, [share * inner, 0.53, 0.32], COLORS.straw, [0, 0, 0], 9),
          ball(
            0.11,
            [share * inner, 0.565, 0.32],
            i === 0 ? COLORS.leafLight : COLORS.wallRose,
            [1, 0.5, 1],
            [8, 5],
          ),
        ]),
        ...awning(width - 0.1, 1.5, awningColor),
        ...signBoard(width - 0.5, index),
      ];
    case 1: {
      const slats = 8;
      const top = 1.25;
      return [
        ...Array.from({ length: slats }, (_, i) =>
          block(
            [-inner / 2, (i / slats) * top, 0],
            [inner * 0.18, ((i + 0.8) / slats) * top, 0.05],
            COLORS.shutterBlue,
            ["py", "ny", "pz", "px", "nx"],
          ),
        ),
        block([inner * 0.18 + 0.05, 0, 0], [inner / 2, top, 0.04], COLORS.door),
        ball(0.025, [inner * 0.18 + 0.12, 0.6, 0.05], COLORS.blossomYellow, 1, [6, 4]),
        block([-inner / 2 - 0.05, top, 0], [inner / 2 + 0.05, top + 0.09, 0.1], COLORS.trim),
        ...signBoard(width - 0.6, index),
      ];
    }
    default: {
      const leaves = 4;
      const w = inner / leaves;
      return [
        ...Array.from({ length: leaves }, (_, i): PartSpec[] => {
          const x = -inner / 2 + (i + 0.5) * w;
          return [
            block([x - w * 0.47, 0, 0], [x + w * 0.47, 1.2, 0.04], COLORS.shutterGreen),
            block([x - w * 0.3, 0.12, 0.04], [x + w * 0.3, 0.48, 0.055], COLORS.leafDark),
          ];
        }).flat(),
        ...awning(width - 0.1, 1.55, awningColor),
      ];
    }
  }
}

/** Window with its frame, `y` its middle. */
function pane(width: number, height: number, y: number): PartSpec[] {
  return [
    block(
      [-width / 2 - 0.05, y - height / 2 - 0.05, 0],
      [width / 2 + 0.05, y + height / 2 + 0.05, 0.03],
      COLORS.trim,
      ["px", "nx", "py", "ny", "pz"],
    ),
    block([-width / 2, y - height / 2, 0.03], [width / 2, y + height / 2, 0.035], COLORS.dark, [
      "pz",
    ]),
    block([-0.02, y - height / 2, 0.035], [0.02, y + height / 2, 0.05], COLORS.trim, [
      "px",
      "nx",
      "pz",
    ]),
  ];
}

export function houseParts({ width, index }: House): PartSpec[] {
  const next = createPrng(900 + index);
  const height = 4.5 + next() * 0.9;
  const half = width / 2 - 0.012;
  const shutter = pick(SHUTTERS, index);
  const upper = 3.95;
  const parts: PartSpec[] = [
    block([-half, 0, -HOUSES.depth], [half, height, 0], pick(WALLS, index * 5 + 1)),
    block([-half, height - 0.14, 0], [half, height, 0.12], COLORS.trim, [
      "px",
      "nx",
      "py",
      "ny",
      "pz",
    ]),
    block([-half, 0, 0], [half, 0.12, 0.03], COLORS.concrete, ["py", "pz"]),
    // The first floor: a tall window between shutters behind the balcony.
    ...pane(0.62, 1.05, 2.72),
    ...shutters(0.72, 1.05, 2.72, shutter),
    ...balcony(width - 0.3, 2.08, 1 + (index % 3)),
    ...pane(0.6, 0.75, upper),
    ...shutters(0.7, 0.75, upper, shutter),
    ...groundFloor(width, index),
  ];
  // A tiled roof on some, a parapet with a water tank on others.
  if (index % 2 === 0) {
    parts.push(
      slab([2 * half + 0.1, 0.09, 1.1], [0, height + 0.24, -0.42], COLORS.roofTile, [0.5, 0, 0]),
    );
  } else {
    parts.push(
      tube(0.26, 0.5, [half * 0.4, height + 0.25, -0.8], COLORS.transformer, [0, 0, 0], 12),
    );
  }
  return parts;
}

export const houseStands = (layout: LevelLayout): Stand[] =>
  housesOf(layout).map((house) => ({ parts: houseParts(house), at: [house.x, 0, HOUSES.z] }));
