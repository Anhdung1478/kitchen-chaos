import type { PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { Vec3 } from "../../types";
import type { LookBuild } from "../common";
import { ellipse } from "./edge";
import { centred, placeGroup } from "../helpers";

const C = FOOD.beef;
const FLAT: Vec3 = [-Math.PI / 2, 0, 0];
const BEVEL = 0.015;

/** The kidney outline: 24 points (the brief names 12; doubled so the curve is not a polygon) of r(theta) = 0.15 + 0.03 cos 2theta - 0.02 sin theta, x scaled by 1.2. */
function kidney(): [number, number][] {
  return Array.from({ length: 24 }, (_, i) => {
    const t = (i / 24) * Math.PI * 2;
    const r = 0.15 + 0.03 * Math.cos(2 * t) - 0.02 * Math.sin(t);
    return [1.2 * r * Math.cos(t), r * Math.sin(t)];
  });
}

/** A short wavy line on the steak's top, as tube points (x, z are the steak plane). */
function wave(cx: number, cz: number, turn: number): Vec3[] {
  return Array.from({ length: 5 }, (_, i) => {
    const along = (i - 2) * 0.025;
    const side = 0.012 * Math.sin(i * 1.6);
    return [
      cx + along * Math.cos(turn) - side * Math.sin(turn),
      0.1135,
      cz + along * Math.sin(turn) + side * Math.cos(turn),
    ];
  });
}

/** The kidney outline shrunk about its middle, for the inset top plate that leaves a pale rim ring. */
function inset(scale: number): [number, number][] {
  return kidney().map(([x, y]) => [x * scale, y * scale]);
}

/** Raw steak: a pale-rimmed kidney slab with a deep red inset top plate and four marbling lines. */
export function beefRaw(): LookBuild {
  const parts: PartSpec[] = [
    {
      shape: { kind: "extrude", outline: kidney(), depth: 0.08, bevel: BEVEL },
      color: C.rim,
      position: [0, BEVEL, 0],
      rotation: FLAT,
    },
    {
      shape: { kind: "extrude", outline: inset(0.86), depth: 0.006 },
      color: C.raw,
      position: [0, 0.108, 0],
      rotation: FLAT,
    },
  ];
  for (const [x, z, turn] of [
    [-0.07, -0.03, 0.3],
    [0.05, -0.05, -0.4],
    [-0.02, 0.05, 0.1],
    [0.1, 0.03, 0.7],
  ] as const) {
    parts.push({
      shape: {
        kind: "tube",
        points: wave(x, z, turn),
        radius: 0.006,
        tubularSegments: 8,
        radialSegments: 4,
      },
      color: C.marbling,
    });
  }
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
}

/** Five thin slices fanned like shingles, deep red with a thin rim of fat, white veins on the top one: darker than any pork. */
export function beefSlices(): LookBuild {
  const parts: PartSpec[] = [];
  for (let i = 0; i < 5; i += 1) {
    const x = (i - 2) * 0.056;
    const y = i * 0.01;
    const z = i % 2 === 0 ? -0.012 : 0.012;
    const yaw = (i % 2 === 0 ? 1 : -1) * 0.12;
    const tilt = 0.06;
    const own: PartSpec[] = [
      {
        shape: { kind: "extrude", outline: ellipse(0.105, 0.084), depth: 0.013 },
        color: C.sliceEdge,
        rotation: FLAT,
      },
      {
        shape: { kind: "extrude", outline: ellipse(0.094, 0.073), depth: 0.004 },
        color: C.slice,
        position: [0, 0.0125, 0],
        rotation: FLAT,
      },
      ...(i === 4 ? [-0.03, 0.025] : []).map((vein, k): PartSpec => ({
        shape: {
          kind: "tube",
          points: [
            [vein, 0.0165, -0.042],
            [vein + 0.014, 0.0165, -0.012],
            [vein - 0.004, 0.0165, 0.016],
            [vein + 0.01, 0.0165, 0.042 - k * 0.02],
          ],
          radius: 0.0048,
          tubularSegments: 5,
          radialSegments: 4,
        },
        color: C.marbling,
      })),
    ];
    parts.push(...placeGroup(own, [0, yaw, tilt], [x, y + 0.004, z]));
  }
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 5 };
}
