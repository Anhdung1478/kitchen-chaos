import type { BufferGeometry } from "three";
import { linearRgb, type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { LookBuild } from "../common";
import { centred, recolorBody } from "../helpers";

const C = FOOD["curry-block"];

const FOIL_HEIGHT = 0.006;
const BASE_HEIGHT = 0.05;
const BASE_Y = 0.004;
const SEGMENT_HEIGHT = 0.035;

/** A chocolate-bar-like block: a base under a 2 x 3 grid of raised segments, with gold foil peeking from one corner. */
export function curryBlock(): LookBuild {
  const parts: PartSpec[] = [
    {
      shape: { kind: "roundedBox", size: [0.3, BASE_HEIGHT, 0.2], radius: 0.012 },
      color: C.base,
      position: [0, BASE_Y + BASE_HEIGHT / 2, 0],
    },
    {
      shape: { kind: "roundedBox", size: [0.1, FOIL_HEIGHT, 0.08], radius: 0.002 },
      color: C.foil,
      position: [0.12, FOIL_HEIGHT / 2, 0.075],
    },
  ];
  for (let col = 0; col < 3; col += 1) {
    for (let row = 0; row < 2; row += 1) {
      parts.push({
        shape: { kind: "roundedBox", size: [0.09, SEGMENT_HEIGHT, 0.085], radius: 0.015 },
        color: C.raw,
        position: [
          (col - 1) * 0.095,
          BASE_Y + BASE_HEIGHT + SEGMENT_HEIGHT / 2 - 0.0005,
          (row - 0.5) * 0.09,
        ],
      });
    }
  }
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
}

const PUDDLE = [
  [0, 0],
  [0.2, 0],
  [0.2, 0.03],
  [0.17, 0.048],
  [0.14, 0.05],
  [0.11, 0.05],
  [0.08, 0.05],
  [0.05, 0.05],
  [0.02, 0.05],
  [0, 0.05],
] as const;

/** Cooked curry: a puddle of sauce on the liquid layer. */
export function currySauce(): LookBuild {
  return {
    parts: centred([{ shape: { kind: "lathe", points: PUDDLE, segments: 40 }, color: C.sauce }]),
    material: "liquid",
    layer: "liquid",
    pieces: 1,
  };
}

/** Darker swirls where sin(6 * angle + 18 * radius) > 0.4. */
export function swirlSauce(baked: BufferGeometry): BufferGeometry {
  return recolorBody(baked, C.sauce, ([x, , z]) =>
    Math.sin(6 * Math.atan2(z, x) + 18 * Math.hypot(x, z)) > 0.4
      ? linearRgb(C.swirl)
      : linearRgb(C.sauce),
  );
}
