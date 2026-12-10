import type { BufferGeometry } from "three";
import { buildShape, createPrng, deform, type PartSpec } from "../../geometry";
import type { Vec3 } from "../../types";
import { FOOD } from "../../style/palette";
import { pieces, type LookBuild } from "../common";
import { centred } from "../helpers";

const C = FOOD.chicken;
const PROFILE = [
  [0, 0],
  [0.11, 0.04],
  [0.12, 0.12],
  [0.07, 0.22],
  [0.035, 0.26],
] as const;
const AXIS_Y = 0.12;

/** Raw drumstick laid along x: a fat meat bulb tapering to a pale bone with two knobs. */
export function chickenRaw(): LookBuild {
  const turn = -Math.PI / 2;
  const parts: PartSpec[] = [
    {
      shape: { kind: "lathe", points: PROFILE, segments: 16 },
      color: C.raw,
      gradient: { axis: "y", from: C.raw, to: C.streak },
      position: [0, AXIS_Y, 0],
      rotation: [0, 0, turn],
    },
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.036,
        radiusBottom: 0.036,
        height: 0.004,
        radialSegments: 12,
      },
      color: C.streak,
      position: [0.26, AXIS_Y, 0],
      rotation: [0, 0, turn],
    },
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.022,
        radiusBottom: 0.022,
        height: 0.2,
        radialSegments: 8,
      },
      color: C.bone,
      position: [0.3, AXIS_Y, 0],
      rotation: [0, 0, turn],
    },
  ];
  for (const z of [-0.02, 0.02]) {
    parts.push({
      shape: { kind: "sphere", radius: 0.035, widthSegments: 10, heightSegments: 8 },
      color: C.bone,
      position: [0.4, AXIS_Y, z],
    });
  }
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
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
    buildShape({ kind: "icosahedron", radius: 0.055, detail: 1 }),
    ([x, y, z]): Vec3 => {
      const length = Math.hypot(x, y, z) || 1;
      let bump = 1;
      for (const lobe of lobes) {
        bump +=
          0.16 *
          Math.sin(
            (14 * (x * lobe.axis[0] + y * lobe.axis[1] + z * lobe.axis[2])) / length + lobe.phase,
          );
      }
      return [x * bump * squash[0], y * bump * squash[1], z * bump * squash[2]];
    },
  );
}

/** Six irregular chunks on pile6, paler on one side. `cooked` makes them 0.92 smaller, golden, glossy. */
export function chickenNuggets(cooked: boolean): LookBuild {
  const scale = cooked ? 0.92 : 1;
  const parts = pieces("pile6", (i) => [
    {
      shape: { kind: "geometry", geometry: chunk(40 + i) },
      color: cooked ? C.cooked : C.raw,
      gradient: cooked ? undefined : ({ axis: "x", from: C.raw, to: C.streak } as const),
      position: [0, 0.044 * scale, 0],
      scale,
    } satisfies PartSpec,
  ]);
  return {
    parts: centred(parts),
    material: cooked ? "glossy" : "matte",
    layer: "topping",
    pieces: 6,
  };
}
