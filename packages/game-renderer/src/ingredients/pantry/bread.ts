import { BoxGeometry } from "three";
import type { GeometryCache, PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { LookBuild } from "../common";
import { centred, placeGroup, rotationTo } from "../helpers";

const C = FOOD.bread;
const rad = (deg: number): number => (deg * Math.PI) / 180;

const RADIUS = 0.07;
const STRAIGHT = 0.34;
/** The loaf is the capsule squashed to 0.8 of its height. */
const SQUASH = 0.8;
const SLASH_X = [-0.1, 0, 0.1] as const;
const GRILL_X = [-0.15, -0.05, 0.05, 0.15] as const;

/**
 * A baguette lying along x. The capsule's own y axis is the length, so it is turned 90 degrees about z; its local x
 * then points up, which is why the squash and the colour gradient are on x.
 */
export function baguette(cooked: boolean, geometries: GeometryCache): LookBuild {
  const k = cooked ? 1.02 : 1;
  const halfHeight = RADIUS * SQUASH * k;
  const parts: PartSpec[] = [
    {
      shape: {
        kind: "capsule",
        radius: RADIUS,
        length: STRAIGHT,
        capSegments: 5,
        radialSegments: 16,
      },
      color: cooked ? C.cooked : C.raw,
      gradient: {
        axis: "x",
        from: cooked ? C.cookedUnder : C.rawUnder,
        to: cooked ? C.cooked : C.raw,
      },
      position: [0, halfHeight, 0],
      rotation: [0, 0, Math.PI / 2],
      scale: [SQUASH * k, k, k],
    },
  ];
  // Three light slashes lying in the crust, 35 degrees off the loaf's axis.
  const direction = [Math.cos(rad(35)), 0, Math.sin(rad(35))] as const;
  for (const x of SLASH_X) {
    parts.push({
      shape: { kind: "capsule", radius: 0.012, length: 0.09, capSegments: 3, radialSegments: 6 },
      color: cooked ? C.raw : C.slash,
      position: [x * k, halfHeight * 2 - 0.01, 0],
      rotation: rotationTo(direction),
    });
  }
  if (cooked) {
    const stripeBox = geometries.get(
      "pantry:grill-stripe",
      () => new BoxGeometry(0.012, 0.004, 0.05),
    );
    // Grill stripes: three short segments per stripe that follow the round of the crust (a flat 0.16 plate would
    // overhang the 0.14 wide loaf), turned 15 degrees about the vertical.
    const halfWidth = RADIUS * k;
    const surface = (z: number): number =>
      halfHeight * Math.sqrt(Math.max(0, 1 - (z / halfWidth) ** 2));
    for (const x of GRILL_X) {
      const stripe: PartSpec[] = [-0.045, 0, 0.045].map((z) => {
        const slope = (surface(z + 0.01) - surface(z - 0.01)) / 0.02;
        return {
          shape: { kind: "geometry", geometry: stripeBox },
          color: C.grillMark,
          position: [0, halfHeight + surface(z) + 0.0005, z],
          rotation: [-Math.atan(slope), 0, 0],
        } satisfies PartSpec;
      });
      parts.push(...placeGroup(stripe, [0, rad(15), 0], [x * k, 0, 0]));
    }
  }
  return {
    parts: centred(parts),
    material: cooked ? "glossy" : "matte",
    layer: "topping",
    pieces: 1,
  };
}
