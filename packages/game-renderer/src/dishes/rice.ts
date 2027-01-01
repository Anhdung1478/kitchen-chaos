import type { BufferGeometry } from "three";
import { bakeParts } from "../geometry";
import { carrotRound, cucumberSlice } from "../ingredients/produce/paint";
import { laid } from "../ingredients/produce/paint/shared";
import { friedEgg, porkSlice } from "../ingredients/proteins/paint";
import { place, unit, type V3 } from "../paint";
import { FOOD } from "../style/palette";
import type { Has } from "./build";
import { riceHeap, type Ground } from "./grains";
import { drape, into, part, PLATE, rad, serve, type Part, type Slot } from "./serve";
import { PLATE_FLOOR } from "./shared";

/** A place on a heap of rice, and the way it slopes there. */
interface Spot {
  readonly p: V3;
  readonly n: V3;
}

/** A place on the heap from a polar one: degrees from +x (right) over +z (front), and the distance from its middle. */
type Polar = readonly [degrees: number, distance: number];
const spots = (ground: Ground, places: readonly Polar[]): Spot[] =>
  places.map(([degrees, r]) => {
    const { p, n } = ground.at(r * Math.cos(rad(degrees)), r * Math.sin(rad(degrees)));
    return { p: [p[0], p[1] + PLATE_FLOOR, p[2]], n };
  });

/** Where the egg of fried rice lies: on the crown of the heap, at the back left. */
const CROWN: Slot = { at: [-0.055, 0, -0.055], yaw: 0.5, size: 0.8 };
/** Two sets of places strewn over the side of the heap the player sees, one for each kind of vegetable. */
const BITS: readonly Polar[] = [
  [-42, 0.19],
  [-8, 0.2],
  [8, 0.115],
  [34, 0.19],
  [66, 0.13],
  [78, 0.235],
  [108, 0.2],
  [138, 0.215],
  [172, 0.21],
];
const ARCS: readonly Polar[] = [
  [-24, 0.15],
  [14, 0.17],
  [38, 0.125],
  [56, 0.215],
  [86, 0.185],
  [126, 0.15],
  [128, 0.236],
  [158, 0.19],
];

/** Rounds of carrot half sunk in the rice. */
const carrot = (at: readonly Spot[]): Part =>
  part(
    "carrot",
    "dry",
    ...at.map(({ p, n }, k) =>
      laid(
        carrotRound(0.037 + 0.004 * Math.sin(k * 2.1), { seed: k, around: 9, thick: 0.02 }),
        [p[0], p[1] - 0.006, p[2]],
        unit([n[0] + 0.25 * Math.sin(k * 2.7), n[1], n[2] + 0.25 * Math.cos(k * 1.9)]),
      ),
    ),
  );

/** One half ring of red onion, as on the counter: purple outside, pale inside. Lying on y 0. */
function onionArc(radius: number): BufferGeometry {
  const tube = 0.0125;
  const half = (from: number, to: number): [number, number][] =>
    [0, 1, 2].map((k) => {
      const a = rad(from + ((to - from) * k) / 2);
      return [radius + tube * Math.cos(a), tube * 1.15 * Math.sin(a)];
    });
  return bakeParts(
    (
      [
        [-90, 90, FOOD.onion.raw],
        [90, 270, FOOD.onion.flesh],
      ] as const
    ).map(([from, to, color]) => ({
      shape: { kind: "lathe", points: half(from, to), segments: 7, phiLength: Math.PI },
      color,
      position: [0, 0, 0],
    })),
  );
}

/** Half rings of red onion lying on the rice. */
const onion = (at: readonly Spot[]): Part =>
  part(
    "onion",
    "dry",
    ...at.map(({ p, n }, k) =>
      laid(
        onionArc(0.036 + 0.006 * Math.sin(k * 1.7)),
        [p[0], p[1] + 0.006, p[2]],
        n,
        k * 2.3 + 0.4,
      ),
    ),
  );

/**
 * Fried rice: a golden heap as wide as the floor of the plate, a fried egg lying over its crown, rounds of carrot and
 * half rings of red onion over the side the player sees. One kind alone takes half the places of the other too.
 */
function friedRice(has: Has): Part[] {
  const heap = riceHeap({
    radius: 0.25,
    height: 0.135,
    finish: "fried",
    grains: 290,
    columns: 20,
    seed: 3,
    covered: (x, z) => Math.hypot(x - CROWN.at[0], z - CROWN.at[2]) < 0.1,
  });
  const { ground } = heap;
  const parts = [
    part("rice", "glazed", place(heap.geometry, { position: [0, PLATE_FLOOR, 0] })),
    part(
      "fried-egg",
      "glazed",
      drape(
        into(CROWN, friedEgg({ pepper: false })),
        (x, z) => PLATE_FLOOR + ground.high(x, z) + 0.004,
      ),
    ),
  ];
  const both = has("carrot") && has("onion");
  const half = (places: readonly Polar[]): readonly Polar[] =>
    both ? [] : places.filter((_, i) => i % 2 === 1);
  if (has("carrot")) parts.push(carrot(spots(ground, [...BITS, ...half(ARCS)])));
  if (has("onion")) parts.push(onion(spots(ground, [...ARCS, ...half(BITS)])));
  return parts;
}

/** Where the grill barred each slice: never in line with the one before, or the slices look like one block. */
const BARS: readonly (readonly number[])[] = [
  [0.3, 0.75],
  [0.14, 0.55],
  [0.4, 0.84],
];

/** Slices of grilled belly one before the other, each leaning on the one behind it, their rinds towards the player. */
function pork(places: readonly Slot[]): Part {
  return part(
    "pork",
    "glazed",
    ...places.map((slot, i) =>
      into(slot, porkSlice({ seed: i * 1.9 + 2, bars: BARS[i % 3] ?? [] })),
    ),
  );
}

/** Slices of cucumber leaning on one another. */
function cucumber(places: readonly Slot[]): Part {
  return part(
    "cucumber",
    "dry",
    ...places.map((slot, i) => into(slot, cucumberSlice(0.066, { seed: i * 1.3, thick: 0.016 }))),
  );
}

/**
 * Steamed rice: a white dome at the back left and what goes with it beside it: slices of pork at the right, slices of
 * cucumber round the front left, a fried egg at the front.
 */
function steamedRice(has: Has): Part[] {
  const [p, e, c] = [has("pork"), has("fried-egg"), has("cucumber")];
  // Pork and rice alone share the plate between them; with something before them both move back.
  const forward = p && !e && !c ? 0.035 : 0;
  const [x, z] = p ? [-0.105, -0.05 + forward] : [-0.08, -0.05];
  const radius = p ? 0.15 + 0.5 * forward : 0.185;
  const { geometry } = riceHeap({ radius, height: 0.15, finish: "steamed", grains: 220, seed: 2 });
  const parts = [part("rice", "glazed", place(geometry, { position: [x, PLATE_FLOOR, z] }))];
  if (p) {
    const slices: readonly (readonly [number, number, number])[] = e
      ? [
          [0.1, -0.135, -0.12],
          [0.12, -0.035, 0.05],
        ]
      : [
          [0.1, -0.12, -0.14],
          [0.125, -0.01, 0.06],
          [0.09, 0.1, 0.24],
        ];
    parts.push(
      pork(
        slices.map(([px, pz, yaw], i) => ({
          at: [px, PLATE_FLOOR + 0.03 + 0.006 * i, pz + forward],
          yaw,
          tip: 0.42,
          size: 0.72,
        })),
      ),
    );
  }
  if (c) {
    parts.push(
      cucumber(
        (e ? [98, 124, 150] : [72, 96, 120, 144]).map((degrees, i) => ({
          at: [
            x + 0.15 * Math.cos(rad(degrees)),
            PLATE_FLOOR + 0.042 + 0.004 * i,
            z + 0.15 * Math.sin(rad(degrees)),
          ],
          yaw: rad(90 - degrees),
          tip: 0.6,
        })),
      ),
    );
  }
  if (e) {
    const slot: Slot = p
      ? { at: [0.055, PLATE_FLOOR + 0.05, 0.125], yaw: 0.4, tip: 0.3, size: 0.72 }
      : { at: [0.07, PLATE_FLOOR + 0.06, 0.075], yaw: 0.5, tip: 0.3, size: 0.98 };
    parts.push(part("fried-egg", "glazed", into(slot, friedEgg({ pepper: false }))));
  }
  return parts;
}

/** Fried with chopped vegetables, steamed without. */
export const riceFood = (has: Has): BufferGeometry =>
  serve(
    has("carrot") || has("onion") ? friedRice(has) : steamedRice(has),
    { floor: PLATE_FLOOR, reach: 0.04, shade: 0.8 },
    {},
    PLATE,
  );
