import { createPrng, type PartSpec } from "../../geometry";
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

/** Cooked bones: an amber broth puddle with a pale fat rim and six flat fat dots, drawn with the liquid material. */
export function broth(): LookBuild {
  const next = createPrng(31);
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
    {
      shape: { kind: "torus", radius: 0.185, tube: 0.008, radialSegments: 4, tubularSegments: 24 },
      color: C.fat,
      position: [0, 0.04, 0],
      rotation: [Math.PI / 2, 0, 0],
    },
  ];
  for (let i = 0; i < 6; i += 1) {
    const angle = ((i + next() * 0.5) / 6) * Math.PI * 2;
    const r = 0.04 + next() * 0.09;
    const position: Vec3 = [r * Math.cos(angle), 0.052, r * Math.sin(angle)];
    parts.push({
      shape: { kind: "sphere", radius: 0.02, widthSegments: 8, heightSegments: 6 },
      color: C.fat,
      position,
      scale: [1, 0.3, 1],
    });
  }
  return { parts: centred(parts), material: "liquid", layer: "liquid", pieces: 1 };
}
