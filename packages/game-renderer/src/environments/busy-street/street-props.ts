import type { PartSpec } from "../../geometry.js";
import { createPrng } from "../../prng.js";
import type { LevelLayout, Vec3 } from "../../types.js";
import { walkerGates } from "../facing.js";
import { spansBetween } from "./houses.js";
import { COLORS } from "./palette.js";
import { ball, bar, block, slab, tube, wire, type Stand } from "./shapes.js";

/*
 * What stands on the pavement round the kitchen, all of it outside the grid: poles with their cables, parked bicycles,
 * a tea table, sign boards, pots. And the flowers on the planters of the wall rows.
 */

/** A bicycle along x, leaning on its stand. */
export function bicycleParts(color: number, basket: boolean): PartSpec[] {
  const r = 0.2;
  const wheel = (x: number): PartSpec[] => [
    {
      shape: { kind: "torus", radius: r, tube: 0.02, radialSegments: 4, tubularSegments: 16 },
      color: COLORS.tyre,
      position: [x, r + 0.02, 0],
    },
    ...[0, 1, 2].map((i) =>
      slab([2 * r, 0.008, 0.008], [x, r + 0.02, 0], COLORS.spoke, [0, 0, (i * Math.PI) / 3]),
    ),
  ];
  const tubeOf = (a: Vec3, b: Vec3, radius = 0.018): PartSpec => bar(a, b, radius, color, 5);
  const hub = r + 0.02;
  return [
    ...wheel(-0.32),
    ...wheel(0.32),
    tubeOf([-0.32, hub, 0], [-0.04, hub - 0.02, 0]),
    tubeOf([-0.04, hub - 0.02, 0], [-0.13, 0.5, 0]),
    tubeOf([-0.32, hub, 0], [-0.12, 0.46, 0]),
    tubeOf([-0.04, hub - 0.02, 0], [0.23, 0.48, 0]),
    tubeOf([-0.12, 0.46, 0], [0.23, 0.48, 0]),
    tubeOf([0.32, hub, 0], [0.21, 0.6, 0]),
    ball(0.075, [-0.14, 0.53, 0], COLORS.leather, [1.35, 0.4, 0.8], [8, 5]),
    bar([0.2, 0.61, -0.14], [0.2, 0.61, 0.14], 0.014, COLORS.spoke, 5),
    slab([0.07, 0.03, 0.035], [0.185, 0.615, 0.14], COLORS.leather),
    slab([0.07, 0.03, 0.035], [0.185, 0.615, -0.14], COLORS.leather),
    bar([-0.06, hub, 0.02], [-0.1, 0, 0.12], 0.01, COLORS.iron, 4),
    ...(basket
      ? [
          slab([0.17, 0.13, 0.22], [0.34, 0.54, 0], COLORS.wood),
          ball(0.08, [0.34, 0.62, 0], COLORS.leafLight, [1, 0.6, 1.2], [7, 5]),
          ball(0.035, [0.32, 0.67, 0.05], COLORS.blossomPink, 1, [5, 4]),
        ]
      : []),
  ];
}

/** A low plastic stool. */
function stool(x: number, z: number, color: number): PartSpec[] {
  return [
    tube([0.115, 0.125], 0.035, [x, 0.235, z], color, [0, 0, 0], 10),
    ...[0, 1, 2, 3].map((i) => {
      const a = (i / 4) * 2 * Math.PI + Math.PI / 4;
      return bar(
        [x + 0.08 * Math.cos(a), 0.22, z + 0.08 * Math.sin(a)],
        [x + 0.12 * Math.cos(a), 0, z + 0.12 * Math.sin(a)],
        0.017,
        color,
        4,
      );
    }),
  ];
}

/** A low table with a teapot and cups between stools. */
function teaTable(): PartSpec[] {
  return [
    tube(0.27, 0.035, [0, 0.33, 0], COLORS.wood, [0, 0, 0], 14),
    ...[0, 1, 2].map((i) => {
      const a = (i / 3) * 2 * Math.PI + 0.5;
      return bar(
        [0.1 * Math.cos(a), 0.32, 0.1 * Math.sin(a)],
        [0.21 * Math.cos(a), 0, 0.21 * Math.sin(a)],
        0.02,
        COLORS.woodDark,
        4,
      );
    }),
    ball(0.075, [0.02, 0.4, -0.05], COLORS.awningTeal, [1, 0.85, 1], [9, 6]),
    bar([0.08, 0.4, -0.05], [0.14, 0.445, -0.05], 0.015, COLORS.awningTeal, 4),
    ball(0.02, [0.02, 0.47, -0.05], COLORS.signCream, 1, [5, 4]),
    tube([0.035, 0.028], 0.05, [-0.12, 0.372, 0.07], COLORS.signCream, [0, 0, 0], 8),
    tube([0.035, 0.028], 0.05, [0.13, 0.372, 0.11], COLORS.signCream, [0, 0, 0], 8),
    ...stool(-0.43, 0.12, COLORS.stoolBlue),
    ...stool(0.42, 0.2, COLORS.stoolRed),
    ...stool(0.02, -0.45, COLORS.stoolBlue),
  ];
}

/** A folding board on the pavement with a picture of a bowl. */
function boardSign(color: number): PartSpec[] {
  const lean = 0.2;
  const on = (y: number, z: number): Vec3 => [
    0,
    y * Math.cos(lean) + 0.03,
    0.13 - y * Math.sin(lean) + z,
  ];
  return [
    slab([0.42, 0.62, 0.03], on(0.31, 0), COLORS.wood, [-lean, 0, 0]),
    slab([0.35, 0.5, 0.03], on(0.33, 0.012), color, [-lean, 0, 0]),
    slab([0.42, 0.62, 0.03], [0, 0.32, -0.08], COLORS.woodDark, [lean, 0, 0]),
    ball(0.11, on(0.36, 0.03), COLORS.signCream, [1, 0.62, 0.2], [10, 6]),
    slab([0.27, 0.025, 0.02], on(0.4, 0.034), COLORS.signCream, [-lean, 0, 0]),
    slab([0.2, 0.025, 0.02], on(0.2, 0.034), COLORS.signCream, [-lean, 0, 0]),
  ];
}

/** A big clay pot with a small tree or a bush. */
function pottedPlant(tall: boolean, blossom: number): PartSpec[] {
  const top = tall ? 0.72 : 0.42;
  return [
    tube([0.19, 0.13], 0.28, [0, 0.14, 0], COLORS.planter, [0, 0, 0], 12),
    tube(0.205, 0.05, [0, 0.27, 0], COLORS.planterRim, [0, 0, 0], 12),
    ...(tall ? [bar([0, 0.28, 0], [0.01, 0.66, 0], 0.025, COLORS.woodDark)] : []),
    ball(0.2, [-0.06, top, 0.03], COLORS.leaf, [1, 0.9, 1], [8, 6]),
    ball(0.17, [0.1, top + 0.08, -0.03], COLORS.leafLight, 1, [8, 6]),
    ball(0.15, [0.03, top + 0.02, 0.12], COLORS.leafDark, 1, [7, 5]),
    ball(0.04, [-0.12, top + 0.13, 0.12], blossom, 1, [5, 4]),
    ball(0.04, [0.12, top + 0.17, 0.1], blossom, 1, [5, 4]),
    ball(0.035, [0.02, top + 0.06, 0.25], blossom, 1, [5, 4]),
  ];
}

/** Two wooden crates of empty bottles and a folded sack. */
function crates(): PartSpec[] {
  const crate = (y: number, x: number, yaw: number): PartSpec[] => [
    slab([0.42, 0.2, 0.3], [x, y + 0.1, 0], COLORS.wood, [0, yaw, 0]),
    slab([0.35, 0.02, 0.23], [x, y + 0.2, 0], COLORS.woodDark, [0, yaw, 0]),
    ...[-0.1, 0, 0.1].flatMap((dx) =>
      [-0.055, 0.055].map((dz) =>
        tube([0.02, 0.032], 0.11, [x + dx, y + 0.24, dz], COLORS.awningTeal, [0, 0, 0], 6),
      ),
    ),
  ];
  return [...crate(0, 0, 0.08), ...crate(0, 0.52, -0.12)];
}

const POLE = { height: 3.7, outset: 1.25, z: -0.75, wires: 5 } as const;

/** A concrete power pole with cross arms, a transformer and a coil of spare cable. */
function poleParts(mirror: 1 | -1): PartSpec[] {
  const h = POLE.height;
  return [
    tube([0.065, 0.1], h, [0, h / 2, 0], COLORS.concrete, [0, 0, 0], 10),
    ...[h - 0.22, h - 0.62].map((y) => slab([0.09, 0.07, 0.7], [0, y, 0], COLORS.woodDark)),
    ...[-0.28, -0.1, 0.1, 0.28].map((z) =>
      tube([0.025, 0.035], 0.09, [0, h - 0.145, z], COLORS.signCream, [0, 0, 0], 7),
    ),
    tube(0.15, 0.42, [mirror * 0.2, 2.55, 0], COLORS.transformer, [0, 0, 0], 12),
    tube(0.165, 0.04, [mirror * 0.2, 2.77, 0], COLORS.iron, [0, 0, 0], 12),
    ...[0, 0.05].map((d): PartSpec => ({
      shape: {
        kind: "torus",
        radius: 0.15 - d,
        tube: 0.018,
        radialSegments: 5,
        tubularSegments: 14,
      },
      color: COLORS.cable,
      position: [-mirror * 0.02, 1.85 - d, 0.1 + d * 0.4],
      rotation: [0.15, 0.2, 0],
    })),
    block([-0.11, 0.9, 0.06], [0.11, 1.2, 0.12], COLORS.blossomYellow),
    slab([0.05, 0.13, 0.01], [0.012, 1.08, 0.126], COLORS.dark, [0, 0, -0.45]),
    slab([0.05, 0.13, 0.01], [-0.012, 1.0, 0.126], COLORS.dark, [0, 0, -0.45]),
  ];
}

/** A cable from a to b that hangs `sag` below the straight line in its middle. */
function cable(a: Vec3, b: Vec3, sag: number): PartSpec {
  const points = Array.from({ length: 9 }, (_, i): Vec3 => {
    const t = i / 8;
    return [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t - 4 * sag * t * (1 - t),
      a[2] + (b[2] - a[2]) * t,
    ];
  });
  return wire(points, 0.013, COLORS.cable, 24, 4);
}

/** The two poles behind the kitchen's corners and the cables along the street between and beyond them. */
export function poleStands(layout: LevelLayout): Stand[] {
  const left = -POLE.outset;
  const right = layout.width + POLE.outset;
  const y = POLE.height - 0.1;
  const wires: PartSpec[] = [];
  for (let i = 0; i < POLE.wires; i += 1) {
    const z = POLE.z - 0.28 + (i % 4) * 0.19;
    const top = i < 4 ? y : y - 0.42;
    wires.push(
      cable([left, top, z], [right, top, z], 0.32 + 0.13 * ((i * 2) % 5)),
      cable([left - 8, top, z], [left, top, z], 0.25 + 0.05 * i),
      cable([right, top, z], [right + 8, top, z], 0.25 + 0.05 * i),
    );
  }
  return [
    { parts: poleParts(1), at: [left, 0, POLE.z] },
    { parts: poleParts(-1), at: [right, 0, POLE.z] },
    { parts: wires, at: [0, 0, 0] },
  ];
}

interface Prop {
  readonly parts: () => PartSpec[];
  /** Half the room it takes along the side it stands on, and its turn there. */
  readonly half: number;
  readonly yaw?: number;
}

/** Puts the props one after the other on the free stretches, as many as fit, spread over each. */
function lineUp(
  spans: readonly (readonly [number, number])[],
  props: readonly Prop[],
  at: (along: number, i: number) => Vec3,
): Stand[] {
  const stands: Stand[] = [];
  let used = 0;
  for (const [from, to] of spans) {
    const here: Prop[] = [];
    let room = to - from;
    for (let prop = props[used]; prop !== undefined && room >= 2 * prop.half + 0.35;) {
      here.push(prop);
      room -= 2 * prop.half + 0.35;
      used += 1;
      prop = props[used];
    }
    const gap = room / (here.length + 1) + 0.35 / 2;
    let along = from;
    here.forEach((prop, i) => {
      along += gap + prop.half;
      stands.push({
        parts: prop.parts(),
        at: at(along, stands.length + i),
        ...(prop.yaw === undefined ? {} : { yaw: prop.yaw }),
      });
      along += prop.half + 0.35 / 2;
    });
  }
  return stands;
}

/** What a prop must keep clear of along a side: the road through it and the gate walkers use. */
function openings(layout: LevelLayout, axis: "x" | "y", border: number): [number, number][] {
  const roads = (layout.lanes ?? [])
    .filter((lane) => lane.axis === axis)
    .map((lane): [number, number] => [lane.at - 0.25, lane.at + 1.25]);
  const gates = walkerGates(layout)
    .filter(([x, y]) => (axis === "x" ? x : y) === border)
    .map(([x, y]): [number, number] => [
      (axis === "x" ? y : x) - 0.1,
      (axis === "x" ? y : x) + 1.1,
    ]);
  return [...roads, ...gates].sort((a, b) => a[0] - b[0]);
}

const LEFT: readonly Prop[] = [
  { parts: () => bicycleParts(COLORS.bikeGreen, true), half: 0.35, yaw: 0.5 },
  { parts: () => bicycleParts(COLORS.bikeRed, false), half: 0.35, yaw: 0.42 },
  { parts: () => pottedPlant(true, COLORS.blossomPink), half: 0.25 },
  { parts: teaTable, half: 0.55 },
  { parts: () => boardSign(COLORS.signGreen), half: 0.25, yaw: 0.15 },
  { parts: crates, half: 0.25 },
  { parts: () => pottedPlant(false, COLORS.blossomYellow), half: 0.25 },
];
const RIGHT: readonly Prop[] = [
  { parts: () => boardSign(COLORS.signRed), half: 0.25, yaw: -0.15 },
  { parts: teaTable, half: 0.6, yaw: 1.2 },
  { parts: () => pottedPlant(true, COLORS.blossomYellow), half: 0.25 },
  { parts: () => bicycleParts(COLORS.bikeBlue, true), half: 0.35, yaw: Math.PI - 0.45 },
  { parts: crates, half: 0.25, yaw: 0.3 },
  { parts: () => pottedPlant(false, COLORS.blossomPink), half: 0.25 },
];

/** The pavement left (-1) or right (1) of the kitchen. */
export function sideStands(layout: LevelLayout, side: 1 | -1): Stand[] {
  const border = side === -1 ? 0 : layout.width - 1;
  const spans = spansBetween(0.5, layout.height, openings(layout, "x", border), 0.8);
  const edge = side === -1 ? 0 : layout.width;
  return lineUp(spans, side === -1 ? LEFT : RIGHT, (z, i) => [
    edge + side * (1.05 + 0.35 * (i % 2)),
    -0.05,
    z,
  ]);
}

const FRONT: readonly Prop[] = [
  { parts: () => pottedPlant(false, COLORS.blossomWhite), half: 0.3 },
  {
    parts: () => [...stool(-0.2, 0, COLORS.stoolRed), ...stool(0.2, 0.06, COLORS.stoolBlue)],
    half: 0.4,
  },
  { parts: () => pottedPlant(false, COLORS.blossomPink), half: 0.3 },
];

/** The pavement in front of the kitchen: only low things, well clear of the stations behind the front row. */
export function frontStands(layout: LevelLayout): Stand[] {
  const spans = spansBetween(1, layout.width - 1, openings(layout, "y", layout.height - 1), 2);
  // One after the other, a stretch for each.
  return spans.flatMap((span, i) =>
    lineUp([span], FRONT.slice(i % 2, (i % 2) + 2), (x) => [x, -0.05, layout.height + 0.75]),
  );
}

/** Between the back row and the houses: bicycles and pots at the walls. */
export function backStands(layout: LevelLayout): Stand[] {
  const spans = spansBetween(-0.4, layout.width + 0.4, openings(layout, "y", 0), 2);
  const props: readonly Prop[] = [
    { parts: () => pottedPlant(false, COLORS.blossomWhite), half: 0.3 },
    { parts: () => bicycleParts(COLORS.bikeRed, true), half: 0.55 },
    { parts: () => boardSign(COLORS.signNavy), half: 0.25 },
    { parts: () => bicycleParts(COLORS.bikeBlue, false), half: 0.55 },
    { parts: () => pottedPlant(false, COLORS.blossomYellow), half: 0.3 },
    {
      parts: () => [...stool(-0.2, 0, COLORS.stoolBlue), ...stool(0.2, 0.05, COLORS.stoolRed)],
      half: 0.4,
    },
  ];
  return spans.flatMap((span, i) =>
    lineUp([span], i % 2 === 0 ? props.slice(0, 3) : props.slice(3), (x) => [x, -0.05, -1.2]),
  );
}

/** The runs of wall cells in a row of the grid: [first column, one past the last]. */
export function wallRuns(layout: LevelLayout, y: number): [number, number][] {
  const runs: [number, number][] = [];
  for (let x = 0; x < layout.width; x += 1) {
    if (layout.tiles[y * layout.width + x] !== "wall") continue;
    const last = runs[runs.length - 1];
    if (last !== undefined && last[1] === x) last[1] = x + 1;
    else runs.push([x, x + 1]);
  }
  return runs;
}

/** Flowers on the planters over the wall cells [from, to) of row `y`, whose leaves reach `top`. */
export function blossomParts(
  [from, to]: readonly [number, number],
  y: number,
  top: number,
): PartSpec[] {
  const next = createPrng(77 + from * 13 + y * 101);
  const colors = [COLORS.blossomPink, COLORS.blossomWhite, COLORS.blossomYellow];
  const parts: PartSpec[] = [];
  for (let x = from; x < to; x += 1) {
    const color = colors[Math.floor(next() * 3)] ?? COLORS.blossomPink;
    const count = 2 + Math.floor(next() * 3);
    for (let i = 0; i < count; i += 1) {
      parts.push(
        ball(
          0.045 + 0.02 * next(),
          [x + 0.15 + 0.7 * next(), top - 0.05, y + 0.28 + 0.44 * next()],
          color,
          [1, 0.8, 1],
          [6, 4],
        ),
      );
    }
  }
  return parts;
}
