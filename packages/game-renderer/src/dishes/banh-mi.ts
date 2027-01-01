import type { BufferGeometry } from "three";
import { splitLoaf, type SplitLoaf } from "../ingredients/pantry/paint";
import { cucumberSlice, lettuceLeaf } from "../ingredients/produce/paint";
import { friedEgg, porkSlice } from "../ingredients/proteins/paint";
import { lerp, merge, place, type V3 } from "../paint";
import type { Has } from "./build";
import { carrotHeap } from "./carrot-heap";
import { into, moved, part, PLATE, serve, shade, type Part, type Slot } from "./serve";
import { PLATE_FLOOR } from "./shared";

/** The loaf on the plate: as long as the plate's floor and a little over its rim, turned a little. */
const SIZE = 1.24;
const YAW = 0.2;
/** Moves the sandwich to the middle of the plate. */
const SHIFT_Z = 0.055;

/** The split loaf, grilled: the lower half and the lid propped open behind the filling. */
const openLoaf = (): SplitLoaf =>
  splitLoaf({ size: SIZE, finish: "grilled", open: 0.52, gap: 0.042 });

interface PorkRow {
  /** Where the slices lie along the loaf, from left to right, each leaning on the one before it. */
  readonly xs: readonly number[];
  readonly size?: number;
  /** How much higher each slice lies than the one before. */
  readonly step?: number;
}

/** Thick slices of grilled belly leaning on one another and towards the player. */
function pork(slot: Slot, { xs, size = 0.57, step = 0.006 }: PorkRow): Part {
  const slices = xs.map((x, i) =>
    place(porkSlice({ seed: i * 1.9 + 2, bars: i % 2 === 1 ? [0.5] : [0.3, 0.72], size }), {
      position: [x, 0.044 + i * step, (i % 2) * 0.008],
      rotation: [0.42, i % 2 === 0 ? 0.1 : -0.08, 0.16],
    }),
  );
  return part("pork", "glazed", into(slot, merge(slices)));
}

/** A slice of cucumber: where it stands and how it is rolled about its own face. */
type Stand = readonly [x: number, y: number, z: number, roll: number];

/** Slices of cucumber standing against what is beside them. */
function cucumber(slot: Slot, places: readonly Stand[], radius = 0.066): Part {
  const slices = places.map(([x, y, z, roll], i) =>
    place(cucumberSlice(radius, { seed: i * 1.3, thick: 0.016 }), {
      position: [x, y, z],
      rotation: [0.86, 0, roll],
    }),
  );
  return part("cucumber", "dry", into(slot, merge(slices)));
}

/** A fried egg hanging over the front crust, its yolk towards the player. */
const egg = (slot: Slot): BufferGeometry => into(slot, friedEgg({ pepper: false }));

/** Leaves of lettuce side by side along the loaf, their frilled green rims following the front crust. */
function lettuce(slot: Slot, xs: readonly number[], size: number): Part {
  const leaves = xs.map((x, k) =>
    place(
      place(lettuceLeaf(size, { seed: k * 2.3 + 3, pale: 0.35, arch: 0.16 }), {
        rotation: [0, -Math.PI / 2 + 1.6 * x + 0.1 * Math.sin(k * 2.1 + 1), 0],
      }),
      { position: [x, 0.006 * (k % 2), -0.55 * x * x], rotation: [0.14, 0, 0] },
    ),
  );
  return shade("lettuce", "dry", into(slot, merge(leaves)));
}

/** `count` places evenly from one end of the loaf to the other. */
const along = (from: number, to: number, count: number): number[] =>
  Array.from({ length: count }, (_, i) => lerp(from, to, count === 1 ? 0.5 : i / (count - 1)));

/** A row of cucumber slices from left to right, by turns a little lower and further out. */
const row = (from: number, to: number, count: number): Stand[] =>
  along(from, to, count).map((x, i) => [
    x,
    0.04 + 0.005 * (i % 2),
    0.014 * (i % 2),
    0.13 * Math.sin(i * 2.4),
  ]);

/** The three slices between pork and carrot: one behind, two before it. */
const CLUSTER: readonly Stand[] = [
  [0.03, 0.04, -0.035, -0.06],
  [-0.03, 0.045, -0.002, 0.14],
  [0.035, 0.038, 0.022, -0.1],
];

/**
 * What lies in the loaf. Each filling has its own stretch of the open front, from left to right pork, egg, cucumber,
 * carrot, and one that is missing leaves its stretch to the others; lettuce lies under everything, all along it.
 */
function fillings({ bed }: SplitLoaf, has: Has): Part[] {
  const [p, e, l, c, k] = [
    has("pork"),
    has("fried-egg"),
    has("lettuce"),
    has("cucumber"),
    has("carrot"),
  ];
  const at = (x: number, back: number, up = 0): V3 => [x, bed.y + up, bed.front - back];
  /** On lettuce everything lies a little higher and further back, so that its green rim stays seen in front. */
  const [up, inwards] = l ? [0.022, 0.02] : [0, 0];
  const parts: Part[] = [];
  if (l) {
    parts.push(lettuce({ at: at(0, 0.012, 0.004) }, along(-0.195, 0.195, 4), 0.17));
  }
  if (p) {
    if (e)
      parts.push(pork({ at: at(-0.13, 0.06 + inwards, up) }, { xs: [-0.045, 0.045], size: 0.66 }));
    else if (c && k) parts.push(pork({ at: at(-0.13, 0.06) }, { xs: [-0.07, 0, 0.07] }));
    else if (c || k) parts.push(pork({ at: at(-0.095, 0.06) }, { xs: [-0.09, 0, 0.09] }));
    else {
      parts.push(
        pork(
          { at: at(0, 0.06 + inwards, up) },
          { xs: along(-0.16, 0.155, 4), size: 0.6, step: 0.008 },
        ),
      );
    }
  }
  if (e) {
    const eggs: readonly Slot[] =
      p || l || c
        ? [
            {
              at: at(p ? 0.115 : 0, 0.045 + 1.5 * inwards, 0.05 + up),
              yaw: 0.3,
              tip: 0.55,
              size: 0.74,
            },
          ]
        : [
            { at: at(-0.125, 0.045, 0.045), yaw: 0.3, tip: 0.5, size: 0.68 },
            { at: at(0.125, 0.045, 0.05), yaw: -0.5, tip: 0.55, size: 0.68 },
          ];
    parts.push(part("fried-egg", "glazed", ...eggs.map(egg)));
  }
  if (c) {
    if (p && k) parts.push(cucumber({ at: at(0.06, 0.055) }, CLUSTER));
    else if (p) parts.push(cucumber({ at: at(0.155, 0.05) }, row(-0.06, 0.06, 3)));
    else if (k) parts.push(cucumber({ at: at(-0.08, 0.05) }, row(-0.13, 0.11, 4)));
    else if (e) {
      parts.push(
        cucumber({ at: at(0, 0.055) }, [
          [-0.215, 0.036, 0, 0.1],
          [-0.16, 0.042, 0.012, -0.1],
          [0.16, 0.042, 0.012, 0.1],
          [0.215, 0.036, 0, -0.1],
        ]),
      );
    } else parts.push(cucumber({ at: at(0, 0.055 + inwards, up) }, row(-0.19, 0.19, 5)));
  }
  if (k) {
    const [x, wide, count] =
      p && c ? [0.178, 0.136, 45] : p || c ? [0.155, 0.16, 46] : [0, 0.38, 84];
    const { heap, shadow } = carrotHeap({ edge: at(x, 0), wide, count });
    parts.push(part("carrot", "dry", heap), shade("carrot", "dry", shadow));
  }
  return parts;
}

/**
 * The open sandwich along x: a grilled loaf split along its side, its lid propped open behind the filling. Any part of
 * a banh mi's fillings has a look, also those that are no dish yet.
 */
function openBanhMi(has: Has): Part[] {
  const loaf = openLoaf();
  return [
    part("bread", "glazed", loaf.lower, loaf.lid),
    shade("bread", "glazed", loaf.sole, loaf.lidUnder),
    ...fillings(loaf, has),
  ];
}

const LIGHT = { reach: 0.04, shade: 0.8 } as const;

/** Banh mi on its plate, turned a little. */
export const banhMiFood = (has: Has): BufferGeometry =>
  serve(
    moved(openBanhMi(has), { rotation: [0, YAW, 0], position: [0, PLATE_FLOOR, SHIFT_Z] }),
    {
      ...LIGHT,
      floor: PLATE_FLOOR,
    },
    {},
    PLATE,
  );

/** Banh mi without a plate: as long as the bread it was made from, on the ground. */
export const looseBanhMi = (has: Has): BufferGeometry =>
  serve(moved(openBanhMi(has), { scale: 1 / SIZE }), { ...LIGHT, floor: 0 });
