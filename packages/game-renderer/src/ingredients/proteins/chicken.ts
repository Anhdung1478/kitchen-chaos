import type { PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import { pieces, type LookBuild } from "../common";
import { centred } from "../produce/shared";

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

/** Six irregular nuggets on pile6, each with a streak plate on one side. `cooked` makes them 0.92 smaller, golden, glossy. */
export function chickenNuggets(cooked: boolean): LookBuild {
  const scale = cooked ? 0.92 : 1;
  const parts = pieces("pile6", () => {
    const nugget: PartSpec[] = [
      {
        shape: { kind: "icosahedron", radius: 0.055, detail: 1 },
        color: cooked ? C.cooked : C.raw,
        position: [0, 0.044 * scale, 0],
        scale: [1.2 * scale, 0.8 * scale, 1.0 * scale],
      },
    ];
    if (!cooked) {
      nugget.push({
        shape: { kind: "roundedBox", size: [0.006, 0.05, 0.06], radius: 0.002 },
        color: C.streak,
        position: [0.064, 0.05, 0],
      });
    }
    return nugget;
  });
  return {
    parts: centred(parts),
    material: cooked ? "glossy" : "matte",
    layer: "topping",
    pieces: 6,
  };
}
