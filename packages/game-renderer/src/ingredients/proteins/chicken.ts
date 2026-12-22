import type { BufferGeometry } from "three";
import { buildShape, createPrng, deform, type PartSpec } from "../../geometry";
import type { Vec3 } from "../../types";
import { FOOD } from "../../style/palette";
import type { LookBuild } from "../common";
import { centred, placeGroup } from "../helpers";

const C = FOOD.chicken;
const rad = (deg: number): number => (deg * Math.PI) / 180;

/** The meat of a drumstick: distance from the axis and along it, the fat end at 0. */
const PROFILE = [
  [0, 0],
  [0.075, 0.012],
  [0.12, 0.06],
  [0.125, 0.12],
  [0.085, 0.215],
  [0.045, 0.275],
  [0.03, 0.29],
] as const;

/**
 * A drumstick standing on its fat end on the y axis: skin paler towards the thin end, and a thick white bone with two
 * knobs. `scale` is its size, `bone` how far the bone reaches out of the meat.
 */
export function drumstick(scale: number, bone: number, skin: number, pale: number): PartSpec[] {
  const end = 0.28 + bone;
  const parts: PartSpec[] = [
    {
      shape: { kind: "lathe", points: PROFILE, segments: 16 },
      color: skin,
      gradient: { axis: "y", from: skin, to: pale },
    },
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.026,
        radiusBottom: 0.026,
        height: bone + 0.04,
        radialSegments: 8,
      },
      color: C.bone,
      position: [0, end - (bone + 0.04) / 2, 0],
    },
    ...[-0.034, 0.034].map((x): PartSpec => ({
      shape: { kind: "sphere", radius: 0.045, widthSegments: 10, heightSegments: 8 },
      color: C.bone,
      position: [x, end + 0.01, 0],
    })),
  ];
  return parts.map((part) => {
    const [x, y, z] = part.position ?? [0, 0, 0];
    return { ...part, position: [x * scale, y * scale, z * scale], scale };
  });
}

/** Raw drumstick lying askew: a fat bulb of creamy yellow skin tapering to a white bone with two knobs. */
export function chickenRaw(): LookBuild {
  const parts = placeGroup(
    drumstick(1, 0.11, C.raw, C.streak),
    [0, rad(20), rad(-84)],
    [0, 0.125, 0],
  );
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
}

/** A lump of meat lying at a place, turned by `turn` degrees: skin on its far lower side, `pale` meat above. */
export function meatLump(
  seed: number,
  [x, y, z]: Vec3,
  turn: number,
  skin: number,
  pale: number,
): PartSpec {
  return {
    shape: { kind: "geometry", geometry: chunk(seed) },
    color: pale,
    gradient: { axis: "y", from: skin, to: pale },
    position: [x, y, z],
    rotation: [rad(24), rad(turn), 0],
  };
}

/** One lumpy chunk: an icosahedron pushed in and out by three seeded sine lobes, then scaled. */
function chunk(seed: number): BufferGeometry {
  const next = createPrng(seed);
  const lobes = Array.from({ length: 3 }, () => ({
    axis: [next() - 0.5, next() - 0.5, next() - 0.5] as Vec3,
    phase: next() * Math.PI * 2,
  }));
  const squash: Vec3 = [1.2 * (0.9 + next() * 0.2), 0.8 * (0.9 + next() * 0.2), 0.9 + next() * 0.2];
  return deform(
    buildShape({ kind: "icosahedron", radius: 0.065, detail: 1 }),
    ([x, y, z]): Vec3 => {
      const length = Math.hypot(x, y, z) || 1;
      let bump = 1;
      for (const lobe of lobes) {
        bump +=
          0.1 *
          Math.sin(
            (14 * (x * lobe.axis[0] + y * lobe.axis[1] + z * lobe.axis[2])) / length + lobe.phase,
          );
      }
      return [x * bump * squash[0], y * bump * squash[1], z * bump * squash[2]];
    },
  );
}

/** The chunks under the drumstick: x, z and turn in degrees. */
const CHUNKS = [
  [-0.15, 0.03, 0],
  [-0.075, 0.13, 70],
  [0.06, 0.135, 150],
  [0.16, 0.05, 220],
  [0.02, 0.03, 40],
] as const;

/**
 * Chicken cut up: five lumps of pale meat, skin on the far side of each, and on top of them the end of the drumstick
 * with its white bone. Cooked the skin is golden and glossy.
 */
export function chickenPieces(cooked: boolean): LookBuild {
  const [skin, pale] = cooked ? [C.cookedSkin, C.cooked] : [C.raw, C.streak];
  const parts = [
    ...CHUNKS.map(([x, z, turn], i) => meatLump(40 + i, [x, 0.055, z], turn, skin, pale)),
    ...placeGroup(
      drumstick(0.82, 0.09, skin, cooked ? C.cooked : C.streak),
      [0, rad(28), rad(-68)],
      [-0.13, 0.1, -0.03],
    ),
  ];
  return {
    parts: centred(parts),
    material: cooked ? "glossy" : "matte",
    layer: "topping",
    pieces: 6,
  };
}
