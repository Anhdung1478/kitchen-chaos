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

/** Drops of fat on the soup: [x, z, radius]. Two large ones, the eyes, and a few small. */
const FAT_EYES = [
  [-0.09, -0.075, 0.04],
  [0.075, 0.095, 0.034],
  [-0.03, 0.14, 0.013],
  [-0.15, 0.03, 0.015],
  [0.0, -0.15, 0.014],
  [0.13, 0.0, 0.016],
] as const;

/** Drops of fat on a soup of radius 0.2 whose surface is at `y`: flat, the two eyes with a pale ring round each. */
function fatEyes(y: number): PartSpec[] {
  const drop = (x: number, z: number, radius: number, top: number, color: number): PartSpec => ({
    shape: {
      kind: "cylinder",
      radiusTop: radius,
      radiusBottom: radius,
      height: 0.004,
      radialSegments: radius < 0.02 ? 6 : 11,
    },
    color,
    position: [x, top, z],
  });
  return FAT_EYES.flatMap(([x, z, radius]) => [
    drop(x, z, radius, y, C.fat),
    ...(radius < 0.02 ? [] : [drop(x, z, radius * 0.72, y + 0.0012, C.eye)]),
  ]);
}

/** Cooked bones: the clear pale surface of a soup with its eyes of fat, drawn with the liquid material. */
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
