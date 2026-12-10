import { type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { LookBuild } from "../common";
import { pieces, softCoin } from "../common";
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

/** Raw coins lean 10-16 deg: the height cap 0.08 allows 2*r*sin(theta) + h*cos(theta), which is 0.078 at 16 deg. */
const TILTS = [10, 16, 12, 15, 11] as const;
/** Cooked coins lie almost flat. */
const COOKED_TILTS = [0, 3, 1, 4, 2] as const;
const RADIUS = 0.07;
const HEIGHT = 0.04;

/** Five leaning carrot coins on fan5. `cooked` makes them darker, flatter (y 0.7), wider and almost flat and glossy. */
export function carrotCoins(cooked: boolean): LookBuild {
  const side = cooked ? C.cooked : C.raw;
  const cap = cooked ? C.cookedFlesh : C.flesh;
  const core = cooked ? C.cooked : C.core;
  const squash = cooked ? 0.7 : 1;
  const k = cooked ? 1.06 : 1;
  const top = HEIGHT * squash;
  const parts = pieces("fan5", (i) => {
    const tilt = rad((cooked ? COOKED_TILTS : TILTS)[i % 5] ?? 0);
    const coin: PartSpec[] = [
      { shape: softCoin(RADIUS * k, HEIGHT), color: side, scale: [1, squash, 1] },
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.061,
          radiusBottom: 0.061,
          height: 0.004,
          radialSegments: 12,
        },
        color: cap,
        position: [0, top, 0],
      },
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.03,
          radiusBottom: 0.03,
          height: 0.004,
          radialSegments: 12,
        },
        color: core,
        position: [0, top + 0.003, 0],
      },
    ];
    return placeGroup(coin, [tilt, 0, 0], [0, 0.6 * RADIUS * Math.sin(tilt) + i * 0.002, 0]);
  });
  return {
    parts: centred(parts),
    material: cooked ? "glossy" : "matte",
    layer: "topping",
    pieces: 5,
  };
}
