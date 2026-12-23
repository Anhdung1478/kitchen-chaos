import { FOOD } from "../../style/palette";
import { pieces } from "../common";
import type { LookBuild } from "../common";
import { type PartSpec, linearRgb } from "../../geometry";
import type { BufferGeometry } from "three";
import { centred, placeGroup, recolorBody } from "./shared";

const C = FOOD.cucumber;
const RADIUS = 0.08;
const AXIS_Y = RADIUS;
const rad = (deg: number): number => (deg * Math.PI) / 180;

/** Whole cucumber: a long dark-green capsule along x with lighter stripes, six bumps and a stem nub. */
export function cucumberRaw(): LookBuild {
  const parts: PartSpec[] = [
    {
      shape: { kind: "capsule", radius: RADIUS, length: 0.3, capSegments: 4, radialSegments: 16 },
      color: C.raw,
      position: [0, AXIS_Y, 0],
      rotation: [0, 0, Math.PI / 2],
    },
  ];
  const bumps: readonly (readonly [number, number])[] = [
    [-0.15, 20],
    [-0.08, 135],
    [-0.02, 250],
    [0.05, 70],
    [0.11, 200],
    [0.17, 310],
  ];
  for (const [x, deg] of bumps) {
    parts.push({
      shape: { kind: "icosahedron", radius: 0.012, detail: 0 },
      color: C.bump,
      position: [x, AXIS_Y + RADIUS * Math.cos(rad(deg)), RADIUS * Math.sin(rad(deg))],
    });
  }
  parts.push({
    shape: {
      kind: "cylinder",
      radiusTop: 0.02,
      radiusBottom: 0.02,
      height: 0.02,
      radialSegments: 8,
    },
    color: C.stem,
    position: [0.3 / 2 + RADIUS + 0.004, AXIS_Y, 0],
    rotation: [0, 0, Math.PI / 2],
  });
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
}

/**
 * Lighter stripes on the body wherever cos(4 * angle around the axis) > 0, half of it: the light half shows on a dark
 * counter, the dark half on a pale one.
 */
export function stripeCucumber(baked: BufferGeometry): BufferGeometry {
  const stripe = linearRgb(C.stripe);
  return recolorBody(baked, C.raw, ([, y, z]) => {
    const angle = Math.atan2(z, y - AXIS_Y);
    return Math.cos(4 * angle) > 0 ? stripe : linearRgb(C.raw);
  });
}

const TILTS = [8, 16, 12, 20, 10, 14] as const;

/** Six leaning slices on fan6: dark rim, pale flesh faces, a ring of seeds. */
export function cucumberSlices(): LookBuild {
  const parts = pieces("fan6", (i) => {
    const tilt = rad(TILTS[i % TILTS.length] ?? 12);
    const slice: PartSpec[] = [
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.075,
          radiusBottom: 0.075,
          height: 0.03,
          radialSegments: 16,
        },
        color: C.raw,
        capColor: C.flesh,
        position: [0, 0.015, 0],
      },
      {
        shape: {
          kind: "torus",
          radius: 0.035,
          tube: 0.006,
          radialSegments: 4,
          tubularSegments: 14,
        },
        color: C.seeds,
        position: [0, 0.032, 0],
        rotation: [Math.PI / 2, 0, 0],
      },
    ];
    return placeGroup(slice, [tilt, 0, 0], [0, 0.075 * Math.sin(tilt) + i * 0.003, 0]);
  });
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 6 };
}
