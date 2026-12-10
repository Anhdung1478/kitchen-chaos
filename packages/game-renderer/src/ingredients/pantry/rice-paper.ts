import type { PartSpec } from "../../geometry";
import { FOOD } from "../../style/palette";
import type { LookBuild } from "../common";
import { centred } from "../helpers";

const C = FOOD["rice-paper"];
const rad = (deg: number): number => (deg * Math.PI) / 180;

const RADIUS = 0.2;
const THICKNESS = 0.01;
const SPACING = 0.011;
/** Offset (x, z) and yaw (degrees) of the four sheets, bottom to top: they step out at the edge like a pile of paper. */
const SHEETS = [
  { x: -0.022, z: 0.012, yaw: 0 },
  { x: 0.02, z: -0.014, yaw: 8 },
  { x: -0.012, z: -0.018, yaw: 16 },
  { x: 0.004, z: 0.006, yaw: 24 },
] as const;
const RIDGE_LENGTH = 0.4;
const RIDGE_OFFSETS = [-0.075, 0, 0.075] as const;

/**
 * Four round sheets stacked and shifted, so the edge steps; they alternate between the sheet colour and the ridge
 * colour. The top sheet carries a diamond cross-hatch of six raised ridges (three each way, at plus and minus 45 degrees)
 * in the ridge colour, each running out to the rim. The widest, flattest item.
 */
export function riceSheets(): LookBuild {
  const parts: PartSpec[] = SHEETS.map((sheet, i) => ({
    shape: {
      kind: "cylinder",
      radiusTop: RADIUS,
      radiusBottom: RADIUS,
      height: THICKNESS,
      radialSegments: 24,
    },
    color: i % 2 === 0 ? C.ridge : C.raw,
    position: [sheet.x, THICKNESS / 2 + i * SPACING, sheet.z],
    rotation: [0, rad(sheet.yaw), 0],
  }));
  const top = SHEETS[SHEETS.length - 1] ?? SHEETS[0];
  const topY = THICKNESS + (SHEETS.length - 1) * SPACING;
  for (const angle of [45, -45]) {
    const a = rad(angle);
    for (const offset of RIDGE_OFFSETS) {
      const chord = 2 * Math.sqrt(RADIUS ** 2 - offset ** 2) - 0.006;
      parts.push({
        shape: { kind: "roundedBox", size: [RIDGE_LENGTH, 0.003, 0.007], radius: 0.0012 },
        color: C.ridge,
        position: [top.x - offset * Math.sin(a), topY + 0.0013, top.z + offset * Math.cos(a)],
        rotation: [0, -a, 0],
        scale: [chord / RIDGE_LENGTH, 1, 1],
      });
    }
  }
  return { parts: centred(parts), material: "glossy", layer: "base", pieces: 1 };
}
