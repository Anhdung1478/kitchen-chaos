import type { PartSpec } from "../../geometry.js";
import { PALETTE, THEMES } from "../../style/palette.js";

/** The striped canopies: heights, slope and the scalloped front edge. */
export const AWNING = {
  /** Lowest point of the scallops, a hair above the grid guard's 1.4. */
  bottom: 1.402,
  reach: 0.45,
  stripe: 0.25,
  scallopsPerTile: 5,
  dip: 0.08,
  thickness: 0.03,
  /** Slope length along the panel and its drop per unit of length. */
  length: 0.52,
  drop: 0.62,
  /** Stripes per accent colour block: 4 tiles. */
  groupStripes: 16,
  /** Samples along a stripe's scalloped edge. */
  samples: 10,
} as const;

/** Samples per scallop: a scallop is 0.2 wide and a sample 0.025 apart. */
const SCALLOP_SAMPLES = 1 / (AWNING.scallopsPerTile * (AWNING.stripe / AWNING.samples));

/** Height of the panel's top edge (the y of the upper rim at the wall side). */
export function awningTop(): number {
  const b = Math.sqrt(1 - AWNING.drop ** 2);
  return AWNING.bottom + AWNING.length * AWNING.drop + AWNING.thickness * b;
}

/**
 * `count` stripes of 0.25 starting at x0, hanging from the plane z = `plane` and reaching 0.45 past it. Stripes alternate
 * the block's accent and white; the accent is accentA, then accentB every 16 stripes (4 tiles), counted from
 * `offset`. Each stripe is an extruded outline whose lower edge is a run of scallops (5 per tile).
 */
export function awningParts(x0: number, count: number, plane: number, offset = 0): PartSpec[] {
  const theme = THEMES["night-market"];
  const { length, drop, thickness, stripe, samples, dip } = AWNING;
  const b = Math.sqrt(1 - drop ** 2);
  const y0 = awningTop();
  const z0 = plane + AWNING.reach - length * b;
  const parts: PartSpec[] = [];
  for (let j = 0; j < count; j += 1) {
    const block = Math.floor((j + offset) / AWNING.groupStripes);
    const accent = block % 2 === 0 ? theme.accentA : theme.accentB;
    const outline: [number, number][] = [
      [0, 0],
      [stripe, 0],
    ];
    for (let k = samples; k >= 0; k -= 1) {
      const n = j * samples + k;
      const u = (n % SCALLOP_SAMPLES) / SCALLOP_SAMPLES;
      const rise = Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2));
      outline.push([(k * stripe) / samples, length - dip * (1 - rise)]);
    }
    parts.push({
      shape: { kind: "extrude", outline, depth: thickness },
      color: (j + offset) % 2 === 0 ? accent : PALETTE.white,
      position: [x0 + j * stripe, y0, z0],
      rotation: [Math.atan2(b, -drop), 0, 0],
    });
  }
  return parts;
}
