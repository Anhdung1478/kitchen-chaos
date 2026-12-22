import type { PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { LookBuild } from "../common";
import { centred } from "../helpers";

const C = FOOD["rice-paper"];

const RADIUS = 0.215;
const THICKNESS = 0.01;
/** From one sheet to the next. */
const STEP = 0.013;
/** Offset (x, z) of the three sheets, bottom to top: a little out of line, so that the pile stays a disc. */
const SHEETS = [
  { x: 0.017, z: -0.015 },
  { x: 0, z: 0 },
  { x: -0.017, z: 0.015 },
] as const;
const RIDGE_OFFSETS = [-0.14, -0.07, 0, 0.07, 0.14] as const;

/**
 * Three round sheets in a pile, each pale and cool like frosted glass with a bright thin rim, and the lattice of the
 * bamboo they dried on across the top one. The widest, flattest item.
 */
export function riceSheets(): LookBuild {
  const disc = (radius: number, height: number, color: number): PartSpec => ({
    shape: {
      kind: "cylinder",
      radiusTop: radius,
      radiusBottom: radius,
      height,
      radialSegments: 26,
    },
    color,
  });
  const parts: PartSpec[] = SHEETS.flatMap(({ x, z }, i) => [
    { ...disc(RADIUS, THICKNESS, C.rim), position: [x, i * STEP + THICKNESS / 2, z] },
    {
      ...disc(RADIUS - 0.011, THICKNESS, C.raw),
      position: [x, i * STEP + THICKNESS / 2 + 0.002, z],
    },
  ]);
  const top = SHEETS[SHEETS.length - 1] ?? SHEETS[0];
  const topY = (SHEETS.length - 1) * STEP + THICKNESS + 0.002;
  for (const a of [Math.PI / 4, -Math.PI / 4]) {
    for (const offset of RIDGE_OFFSETS) {
      const half = Math.sqrt((RADIUS - 0.012) ** 2 - offset ** 2);
      parts.push({
        shape: {
          kind: "extrude",
          outline: [
            [-half, -0.006],
            [half, -0.006],
            [half, 0.006],
            [-half, 0.006],
          ],
          depth: 0.002,
        },
        color: C.ridge,
        position: [top.x - offset * Math.sin(a), topY, top.z + offset * Math.cos(a)],
        rotation: [-Math.PI / 2, 0, -a],
      });
    }
  }
  return { parts: centred(parts), material: "glossy", layer: "base", pieces: 1 };
}
