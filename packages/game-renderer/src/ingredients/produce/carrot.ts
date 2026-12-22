import { type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { LookBuild } from "../common";
import { centred, placeGroup, rotationTo } from "./shared";

const C = FOOD.carrot;

/** The brief's lathe profile: thick end at y 0, tip at y 0.38. */
const PROFILE = [
  [0, 0],
  [0.07, 0.02],
  [0.095, 0.08],
  [0.085, 0.2],
  [0.06, 0.3],
  [0.025, 0.37],
  [0, 0.38],
] as const;
const LENGTH = 0.38;
/** Height of the carrot's axis above the ground (its widest radius). */
const AXIS_Y = 0.095;

function radiusAt(y: number): number {
  for (let i = 1; i < PROFILE.length; i += 1) {
    const [y0, r0] = [PROFILE[i - 1]?.[1] ?? 0, PROFILE[i - 1]?.[0] ?? 0];
    const [y1, r1] = [PROFILE[i]?.[1] ?? 0, PROFILE[i]?.[0] ?? 0];
    if (y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return 0;
}

const rad = (deg: number): number => (deg * Math.PI) / 180;

/** Whole carrot: orange cone along x (thick end at -x), three grooves, three leaves fanned out of the thick end. */
export function carrotRaw(): LookBuild {
  const parts: PartSpec[] = [
    {
      shape: { kind: "lathe", points: PROFILE, segments: 14 },
      color: C.raw,
      gradient: { axis: "y", from: C.raw, to: C.tip },
      position: [0, AXIS_Y, 0],
      rotation: [0, 0, -Math.PI / 2],
    },
  ];
  for (const fraction of [0.3, 0.5, 0.7]) {
    const along = LENGTH * fraction;
    parts.push({
      shape: {
        kind: "torus",
        radius: radiusAt(along) + 0.002,
        tube: 0.006,
        radialSegments: 4,
        tubularSegments: 14,
      },
      color: C.groove,
      position: [along, AXIS_Y, 0],
      rotation: [0, Math.PI / 2, 0],
    });
  }
  const up = rad(20);
  for (const yaw of [-25, 0, 25]) {
    const a = rad(yaw);
    const direction = [
      -Math.cos(up) * Math.cos(a),
      Math.sin(up),
      Math.cos(up) * Math.sin(a),
    ] as const;
    const start = [0.05, AXIS_Y, 0] as const;
    const half = 0.077;
    parts.push({
      shape: { kind: "capsule", radius: 0.022, length: 0.11, capSegments: 2, radialSegments: 6 },
      color: C.leaf,
      position: [
        start[0] + direction[0] * half,
        start[1] + direction[1] * half,
        start[2] + direction[2] * half,
      ],
      rotation: rotationTo(direction),
    });
  }
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
}

/** The colours of a carrot that is cut up. */
export interface CarrotFinish {
  readonly side: number;
  readonly flesh: number;
  readonly core: number;
}

/** A cut face on the plane y 0, bright flesh round a pale core, that looks up or down. */
function cutFace(radius: number, { flesh, core }: CarrotFinish, up: boolean): PartSpec[] {
  const face = (share: number, lift: number): PartSpec["shape"] => {
    const [rim, middle] = [
      [radius * share, up ? lift : -lift],
      [0, up ? lift : -lift],
    ] as const;
    return { kind: "lathe", points: up ? [rim, middle] : [middle, rim], segments: 14 };
  };
  return [
    { shape: face(0.86, 0.002), color: flesh },
    { shape: face(0.46, 0.005), color: core },
  ];
}

/** A thick round of carrot standing on y 0. */
export function carrotCoin(radius: number, finish: CarrotFinish): PartSpec[] {
  const [height, soft] = [0.045, 0.01];
  return [
    {
      shape: {
        kind: "lathe",
        points: [
          [radius - soft, 0],
          [radius, soft],
          [radius, height - soft],
          [radius - soft, height],
          [0, height],
        ],
        segments: 16,
      },
      color: finish.side,
    },
    ...placeGroup(cutFace(radius, finish, true), [0, 0, 0], [0, height, 0]),
  ];
}

/** Lean, turn and length of the leaves of the tuft: lean and turn in degrees. */
const LEAVES = [
  [0, 0, 0.12],
  [-34, 60, 0.1],
  [34, 60, 0.1],
  [30, -30, 0.09],
] as const;

/** The leafy end of the carrot standing on its cut face at y 0: a stub and a green tuft. */
function leafyEnd(finish: CarrotFinish): PartSpec[] {
  const [r, h] = [0.085, 0.13];
  return [
    {
      shape: {
        kind: "lathe",
        points: [
          [0, 0],
          [r, 0],
          [r * 1.06, h * 0.55],
          [r * 0.92, h * 0.86],
          [r * 0.5, h],
          [0, h],
        ],
        segments: 14,
      },
      color: finish.side,
    },
    ...cutFace(r, finish, false),
    ...LEAVES.flatMap(([lean, turn, length]) =>
      placeGroup(
        [
          {
            shape: { kind: "capsule", radius: 0.024, length, capSegments: 2, radialSegments: 6 },
            color: C.leaf,
            position: [0, length / 2, 0],
          },
        ],
        [0, rad(turn), rad(lean)],
        [0, h - 0.01, 0],
      ),
    ),
  ];
}

/** The coins in front of the leafy end: x, z and radius of each, and how far it leans back in degrees. */
const COINS = [
  [-0.145, 0.075, 0.088, 16],
  [0.015, 0.125, 0.092, 12],
  [0.155, 0.045, 0.084, 20],
  [0.075, -0.055, 0.076, 26],
] as const;

/**
 * A carrot cut up: its leafy end at the back and four thick coins in front, each with a pale core. Cooked it is the
 * same carrot, deeper in colour and glossy.
 */
export function carrotCoins(cooked: boolean): LookBuild {
  const finish = cooked
    ? { side: C.cooked, flesh: C.cookedFlesh, core: C.cookedCore }
    : { side: C.raw, flesh: C.flesh, core: C.core };
  const parts = [
    // The cut face looks to the right and a little towards the camera, the tuft to the back left.
    ...placeGroup(leafyEnd(finish), [0, rad(-20), rad(74)], [-0.01, 0.09, -0.08]),
    ...COINS.flatMap(([x, z, radius, lean]) =>
      placeGroup(
        carrotCoin(radius, finish),
        [rad(lean), 0, 0],
        [x, radius * Math.sin(rad(lean)), z],
      ),
    ),
  ];
  return {
    parts: centred(parts),
    material: cooked ? "glossy" : "matte",
    layer: "topping",
    pieces: 5,
  };
}
