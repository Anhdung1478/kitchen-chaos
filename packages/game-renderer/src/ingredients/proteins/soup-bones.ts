import type { PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { Vec3 } from "../../types";
import { placeGroup, rotationTo } from "../helpers";

/** The bone that stands out of a pot of broth. */

const C = FOOD["soup-bones"];
const ALONG_X = rotationTo([1, 0, 0]);
const KNOB = 0.05;
/** Knob centre distance from the bone middle. */
const END = 0.16;

/** A whole bone lying in the soup, half out of it: lighter than the raw one, its shaft along x turned by `yaw`. */
export function sunkBone(scale: number, position: Vec3, yaw: number): PartSpec[] {
  const parts: PartSpec[] = [
    {
      shape: { kind: "capsule", radius: 0.032, length: 0.26, capSegments: 1, radialSegments: 7 },
      color: C.raw,
      rotation: ALONG_X,
    },
    ...[-1, 1].flatMap((end) =>
      [-0.04, 0.04].map((z): PartSpec => ({
        shape: { kind: "sphere", radius: KNOB, widthSegments: 7, heightSegments: 5 },
        color: C.raw,
        position: [end * (END - 0.015), 0.012, z],
      })),
    ),
  ];
  return placeGroup(
    parts.map((part) => {
      const [x, y, z] = part.position ?? [0, 0, 0];
      return { ...part, position: [x * scale, y * scale, z * scale], scale };
    }),
    [0, yaw, 0],
    position,
  );
}
