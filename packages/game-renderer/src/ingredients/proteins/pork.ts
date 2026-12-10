import type { PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import { pieces, type LookBuild } from "../common";
import { centred, placeGroup, rotationTo } from "../produce/shared";

const C = FOOD.pork;
const ALONG_X = rotationTo([1, 0, 0]);

/** Raw slab: pink rounded box, a white fat cap along the back long edge and two marbling lines on top. */
export function porkRaw(): LookBuild {
  const parts: PartSpec[] = [
    {
      shape: { kind: "roundedBox", size: [0.36, 0.09, 0.26], radius: 0.035 },
      color: C.raw,
      position: [0, 0.045, 0],
    },
    {
      shape: { kind: "capsule", radius: 0.035, length: 0.3, capSegments: 3, radialSegments: 10 },
      color: C.fat,
      position: [0, 0.047, -0.118],
      rotation: ALONG_X,
    },
  ];
  for (const [x, z, yaw] of [
    [-0.03, 0.02, 0.12],
    [0.06, -0.04, -0.18],
  ] as const) {
    parts.push({
      shape: { kind: "capsule", radius: 0.006, length: 0.1, capSegments: 2, radialSegments: 6 },
      color: C.marbling,
      position: [x, 0.089, z],
      rotation: [0, yaw, Math.PI / 2],
    });
  }
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
}

/** Four overlapping slices on fan4, each with a fat edge. `cooked` browns them, adds two grill bars each, glossy. */
export function porkSlices(cooked: boolean): LookBuild {
  const body = cooked ? C.cooked : C.raw;
  const edge = cooked ? C.cookedFat : C.fat;
  const parts = pieces("fan4", (i) => {
    const lift = i * 0.01;
    const slice: PartSpec[] = [
      {
        shape: { kind: "roundedBox", size: [0.2, 0.03, 0.12], radius: 0.012 },
        color: body,
        position: [0, 0.015 + lift, 0],
      },
      {
        shape: { kind: "capsule", radius: 0.015, length: 0.17, capSegments: 2, radialSegments: 8 },
        color: edge,
        position: [0, 0.015 + lift, -0.06],
        rotation: ALONG_X,
      },
    ];
    if (cooked) {
      for (const x of [-0.04, 0.04]) {
        slice.push(
          ...placeGroup(
            [
              {
                shape: {
                  kind: "extrude",
                  outline: [
                    [-0.006, -0.06],
                    [0.006, -0.06],
                    [0.006, 0.06],
                    [-0.006, 0.06],
                  ],
                  depth: 0.004,
                },
                color: C.grillMark,
                rotation: [-Math.PI / 2, 0, 0],
              },
            ],
            [0, 0.45, 0],
            [x, 0.028 + lift, 0],
          ),
        );
      }
    }
    return slice;
  });
  return {
    parts: centred(parts),
    material: cooked ? "glossy" : "matte",
    layer: "topping",
    pieces: 4,
  };
}
