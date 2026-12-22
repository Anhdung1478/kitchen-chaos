import type { PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { Vec3 } from "../../types";
import type { LookBuild } from "../common";
import { centred, placeGroup, rotationTo } from "../helpers";

const C = FOOD["soup-bones"];
const ALONG_X = rotationTo([1, 0, 0]);
const KNOB = 0.05;
/** Where along the upper bone (from its low knob centre) it crosses the lower bone. */
const CROSS = 0.22;
/** Knob centre distance from the bone middle. */
const END = 0.16;
const rad = (deg: number): number => (deg * Math.PI) / 180;

/** One bone along x at height `y`: a shaft, four knobs and a marrow disc at each end. */
function bone(): PartSpec[] {
  const parts: PartSpec[] = [
    {
      shape: { kind: "capsule", radius: 0.03, length: 0.28, capSegments: 3, radialSegments: 10 },
      color: C.raw,
      rotation: ALONG_X,
    },
  ];
  for (const end of [-1, 1]) {
    for (const z of [-0.035, 0.035]) {
      parts.push({
        shape: { kind: "sphere", radius: 0.05, widthSegments: 8, heightSegments: 6 },
        color: C.raw,
        position: [end * END, 0, z],
      });
    }
    parts.push({
      shape: {
        kind: "cylinder",
        radiusTop: 0.026,
        radiusBottom: 0.026,
        height: 0.006,
        radialSegments: 10,
      },
      color: C.marrow,
      position: [end * 0.205, 0, 0],
      rotation: ALONG_X,
    });
  }
  return parts;
}

/** Raw bones: two bones crossed at 35 degrees; the upper rests on the table at one end and on the lower shaft. */
export function bonesRaw(): LookBuild {
  const lower = placeGroup(bone(), [0, rad(-17.5), 0], [0, KNOB, 0]);
  // The upper bone's low knob sits on the table; it climbs to cross the lower shaft (a hair sunk into it) at CROSS.
  const pitch = Math.asin(0.05 / CROSS);
  const yaw = rad(17.5);
  const run = CROSS * Math.cos(pitch);
  const start: Vec3 = [-run * Math.cos(yaw), KNOB, run * Math.sin(yaw)];
  const upper = placeGroup(placeGroup(bone(), [0, 0, 0], [END, 0, 0]), [0, yaw, pitch], start);
  return { parts: centred([...lower, ...upper]), material: "matte", layer: "topping", pieces: 1 };
}

/** The marrow end of a bone standing out of the soup, leaning to the back: its knobs, its marrow and a piece of the shaft. */
export function boneEnd(scale: number, position: Vec3): PartSpec[] {
  const parts: PartSpec[] = [
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.034,
        radiusBottom: 0.04,
        height: 0.2,
        radialSegments: 10,
      },
      color: C.raw,
      position: [0, 0.09, 0],
    },
    ...[-0.044, 0.044].map((x): PartSpec => ({
      shape: { kind: "sphere", radius: 0.056, widthSegments: 8, heightSegments: 6 },
      color: C.raw,
      position: [x, 0.2, 0],
    })),
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.026,
        radiusBottom: 0.026,
        height: 0.012,
        radialSegments: 10,
      },
      color: C.marrow,
      position: [0, 0.235, 0],
    },
  ];
  return placeGroup(
    parts.map((part) => {
      const [x, y, z] = part.position ?? [0, 0, 0];
      return { ...part, position: [x * scale, y * scale, z * scale], scale };
    }),
    [rad(-12), 0, rad(-52)],
    position,
  );
}

/** Drops of fat on the soup: [x, z, radius]. Two large ones, the eyes, and a few small. */
const FAT_EYES = [
  [-0.075, 0.045, 0.042],
  [0.03, 0.105, 0.03],
  [-0.03, 0.13, 0.013],
  [-0.13, -0.03, 0.015],
  [0.115, 0.05, 0.014],
  [-0.04, -0.1, 0.018],
] as const;

/** Drops of fat on a soup of radius 0.2 whose surface is at `y`: flat, the two eyes with a pale ring round each. */
function fatEyes(y: number): PartSpec[] {
  const drop = (x: number, z: number, radius: number, top: number, color: number): PartSpec => ({
    shape: {
      kind: "cylinder",
      radiusTop: radius,
      radiusBottom: radius,
      height: 0.004,
      radialSegments: radius < 0.02 ? 6 : 12,
    },
    color,
    position: [x, top, z],
  });
  return FAT_EYES.flatMap(([x, z, radius]) => [
    drop(x, z, radius, y, C.fat),
    ...(radius < 0.02 ? [] : [drop(x, z, radius * 0.72, y + 0.0012, C.eye)]),
  ]);
}

/** Cooked bones: the clear amber surface of a soup with its eyes of fat, drawn with the liquid material. */
export function broth(): LookBuild {
  const parts: PartSpec[] = [
    {
      shape: {
        kind: "lathe",
        points: [
          [0, 0],
          [0.2, 0],
          [0.2, 0.03],
          [0.17, 0.048],
          [0, 0.05],
        ],
        segments: 24,
      },
      color: C.broth,
    },
    ...fatEyes(0.05),
  ];
  return { parts, material: "liquid", layer: "liquid", pieces: 1 };
}
