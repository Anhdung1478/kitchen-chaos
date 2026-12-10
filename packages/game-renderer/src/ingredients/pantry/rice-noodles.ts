import { Color } from "three";
import { type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { LookBuild } from "../common";
import { centred } from "../helpers";
import { noodleNest } from "./noodle-nest";

const C = FOOD["rice-noodles"];

/** Sticks per row of the oval cross-section (14 in all). */
const ROWS = [3, 4, 4, 3] as const;
const PITCH = 0.0165;
const ROW_PITCH = 0.018;

/** `hex` mixed 4% of the way towards white. */
function lighter(hex: number): number {
  return new Color(hex).lerp(new Color(1, 1, 1), 0.04).getHex();
}

/** A bundle of 14 dry sticks lying along x, alternately a shade lighter, held by a flattened red band. About 0.08 high. */
export function noodleBundle(): LookBuild {
  const parts: PartSpec[] = [];
  let n = 0;
  ROWS.forEach((count, row) => {
    for (let i = 0; i < count; i += 1) {
      parts.push({
        shape: {
          kind: "cylinder",
          radiusTop: 0.008,
          radiusBottom: 0.008,
          height: 0.4,
          radialSegments: 4,
        },
        color: n % 2 === 0 ? C.raw : lighter(C.raw),
        position: [0, (row - 1.5) * ROW_PITCH, (i - (count - 1) / 2) * PITCH],
        rotation: [0, 0, Math.PI / 2],
      });
      n += 1;
    }
  });
  parts.push({
    shape: { kind: "torus", radius: 0.036, tube: 0.007, radialSegments: 5, tubularSegments: 16 },
    color: C.band,
    rotation: [0, Math.PI / 2, 0],
    scale: [1.1, 1, 0.8],
  });
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
}

/** Cooked rice noodles: a low, glossy, pale nest. */
export function riceNoodleNest(): LookBuild {
  const parts = noodleNest({ color: C.cooked, radius: 0.15, tube: 0.012, waves: 5, seed: 41 });
  return { parts: centred(parts), material: "glossy", layer: "base", pieces: 1 };
}
