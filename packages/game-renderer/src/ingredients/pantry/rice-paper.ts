import { type PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { LookBuild } from "../common";
import { centred } from "../helpers";

const C = FOOD["rice-paper"];
const rad = (deg: number): number => (deg * Math.PI) / 180;

const RADIUS = 0.2;
const THICKNESS = 0.012;
const SPACING = 0.013;
/** Offset (x, z) and yaw (degrees) of the three discs, bottom to top. */
const DISCS = [
  { x: -0.015, z: 0.008, yaw: 0 },
  { x: 0.015, z: -0.008, yaw: 10 },
  { x: 0, z: 0.004, yaw: 20 },
] as const;
const RIDGE_LENGTH = 0.36;
const RIDGE_OFFSETS = [-0.07, 0, 0.07] as const;

/**
 * Three round sheets stacked and slightly shifted, the top one with a diamond cross-hatch of six raised ridges (three
 * each way, at plus and minus 45 degrees), each cut to the chord of the disc at its offset. The widest, flattest item.
 */
export function riceSheets(): LookBuild {
  const parts: PartSpec[] = DISCS.map((disc, i) => ({
    shape: {
      kind: "cylinder",
      radiusTop: RADIUS,
      radiusBottom: RADIUS,
      height: THICKNESS,
      radialSegments: 24,
    },
    color: C.raw,
    position: [disc.x, THICKNESS / 2 + i * SPACING, disc.z],
    rotation: [0, rad(disc.yaw), 0],
  }));
  const top = DISCS[DISCS.length - 1] ?? DISCS[0];
  const topY = THICKNESS + (DISCS.length - 1) * SPACING;
  for (const angle of [45, -45]) {
    const a = rad(angle);
    for (const offset of RIDGE_OFFSETS) {
      const chord = 2 * Math.sqrt(RADIUS ** 2 - offset ** 2) - 0.02;
      parts.push({
        shape: { kind: "roundedBox", size: [RIDGE_LENGTH, 0.003, 0.006], radius: 0.0012 },
        color: C.ridge,
        position: [top.x - offset * Math.sin(a), topY + 0.0013, top.z + offset * Math.cos(a)],
        rotation: [0, -a, 0],
        scale: [chord / RIDGE_LENGTH, 1, 1],
      });
    }
  }
  return { parts: centred(parts), material: "glossy", layer: "base", pieces: 1 };
}
