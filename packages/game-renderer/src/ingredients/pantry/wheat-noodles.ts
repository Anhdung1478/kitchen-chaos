import { type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { LookBuild } from "../common";
import { centred } from "../helpers";
import { noodleNest } from "./noodle-nest";

const C = FOOD["wheat-noodles"];

const LENGTH = 0.3;
const HEIGHT = 0.08;
const DEPTH = 0.24;

/** An instant-noodle brick with five wavy strands (eight waves each) along its top. */
export function noodleBrick(): LookBuild {
  const parts: PartSpec[] = [
    {
      shape: { kind: "roundedBox", size: [LENGTH, HEIGHT, DEPTH], radius: 0.03 },
      color: C.raw,
      position: [0, HEIGHT / 2, 0],
    },
  ];
  const segments = 26;
  for (let i = 0; i < 5; i += 1) {
    const z = (i - 2) * 0.04;
    parts.push({
      shape: {
        kind: "tube",
        points: Array.from({ length: segments + 1 }, (_, j) => {
          const t = j / segments;
          return [
            (t - 0.5) * 0.26,
            HEIGHT + 0.002,
            z + 0.01 * Math.sin(8 * t * Math.PI * 2),
          ] as const;
        }),
        radius: 0.014,
        tubularSegments: segments,
        radialSegments: 4,
      },
      color: C.wave,
    });
  }
  return { parts: centred(parts), material: "matte", layer: "topping", pieces: 1 };
}

/** Cooked wheat noodles: a wider, kinkier, yellow nest than the rice-noodle one. */
export function wheatNoodleNest(): LookBuild {
  const parts = noodleNest({
    color: C.cooked,
    radius: 0.19,
    tube: 0.021,
    waves: 9,
    seed: 42,
    rise: 0.7,
  });
  return { parts: centred(parts), material: "glossy", layer: "base", pieces: 1 };
}
