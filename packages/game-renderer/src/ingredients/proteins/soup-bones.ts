import { createPrng, type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { Vec3 } from "../../types";
import type { LookBuild } from "../common";
import { centred, placeGroup, rotationTo } from "../produce/shared";

const C = FOOD["soup-bones"];
const ALONG_X = rotationTo([1, 0, 0]);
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
        position: [end * 0.16, 0, z],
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
      position: [end * 0.19, 0, 0],
      rotation: ALONG_X,
    });
  }
  return parts;
}

/** Raw bones: two bones crossed at 35 degrees, the upper one resting on the lower one. */
export function bonesRaw(): LookBuild {
  const lower = placeGroup(bone(), [0, rad(-17.5), 0], [0, 0.05, 0]);
  const upper = placeGroup(bone(), [0, rad(17.5), rad(6)], [0, 0.1, 0]);
  return { parts: centred([...lower, ...upper]), material: "matte", layer: "topping", pieces: 1 };
}

/** Cooked bones: an amber broth puddle with six flattened fat dots, drawn with the liquid material. */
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
  ];
  for (let i = 0; i < 6; i += 1) {
    const angle = ((i + next() * 0.5) / 6) * Math.PI * 2;
    const r = 0.04 + next() * 0.1;
    const position: Vec3 = [r * Math.cos(angle), 0.05, r * Math.sin(angle)];
    parts.push({
      shape: { kind: "sphere", radius: 0.015, widthSegments: 8, heightSegments: 6 },
      color: C.fat,
      position,
      scale: [1, 0.3, 1],
    });
  }
  return { parts: centred(parts), material: "liquid", layer: "liquid", pieces: 1 };
}
