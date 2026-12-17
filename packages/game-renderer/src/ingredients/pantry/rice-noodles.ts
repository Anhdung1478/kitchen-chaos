import { Color } from "three";
import type { PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { LookBuild } from "../common";
import { centred } from "../helpers";
import { noodleNest, noodleNestPoints, type NoodleNestOptions } from "./noodle-nest";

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

/**
 * The cooked nest: four thick strands (0.017, up from 0.014 so the pale nest reads at game scale) piled loosely into a ring with a hole in the middle, standing taller than
 * a plain mound. The brief's six thin strands at 0.012 were a scribble at game size.
 */
export const RICE_NEST: NoodleNestOptions = {
  color: C.cooked,
  radius: 0.112,
  tube: 0.017,
  waves: 5,
  seed: 41,
  strands: 4,
  inner: 0.8,
  rise: 2,
};

/** Cooked rice noodles: a pale ring nest with two green herb flecks on the top strand. */
export function riceNoodleNest(): LookBuild {
  const parts: PartSpec[] = noodleNest(RICE_NEST);
  const top = noodleNestPoints(RICE_NEST).at(-1) ?? [];
  // The flecks sit on the highest points of the top strand.
  const highest = [...top].sort((a, b) => b[1] - a[1]);
  const first = highest[0];
  const second = highest.find(
    (p) => first !== undefined && Math.hypot(p[0] - first[0], p[2] - first[2]) > 0.1,
  );
  for (const point of [first, second]) {
    if (point === undefined) continue;
    parts.push({
      shape: { kind: "icosahedron", radius: 0.013, detail: 0 },
      color: FOOD.herbs.fleck,
      position: [point[0], point[1] + 0.012, point[2]],
      scale: [1, 0.6, 1],
    });
  }
  return { parts: centred(parts), material: "glossy", layer: "base", pieces: 1 };
}
