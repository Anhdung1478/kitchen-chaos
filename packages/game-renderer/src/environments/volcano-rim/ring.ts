import { createPrng } from "../../prng.js";
import type { LevelLayout } from "../../types.js";
import { TILES } from "./floor.js";

/** The four sides of the wall; the corners belong to the back and the front. */
export const SIDES = ["back", "front", "left", "right"] as const;
export type Side = (typeof SIDES)[number];

/** A cell of the wall round the kitchen: its middle, and the height of its rock. */
export interface RingCell {
  readonly x: number;
  readonly z: number;
  readonly top: number;
  readonly side: Side;
}

/** What stands on the wall round the kitchen: lamps, stones that hop, and boulders that never move. */
export interface RingPlan {
  readonly lamps: readonly RingCell[];
  readonly stones: readonly RingCell[];
  readonly boulders: readonly RingCell[];
}

/** Tiles between two lamps of one side of the wall, at the most. */
const LAMP_SPACING = 5;

/** Evenly spread places on 0 to `last`, both ends included, at most LAMP_SPACING apart. */
function spread(last: number): number[] {
  const steps = Math.max(1, Math.ceil(last / LAMP_SPACING));
  return Array.from({ length: steps + 1 }, (_, i) => Math.round((i * last) / steps));
}

/** Shares the outer wall cells of the grid out: a lamp every few tiles, then stones and boulders by chance. */
export function ringPlan(layout: LevelLayout): RingPlan {
  const { width, height, tiles } = layout;
  const lampX = spread(width - 1);
  const lampY = spread(height - 1);
  const next = createPrng(71);
  const plan = { lamps: [] as RingCell[], stones: [] as RingCell[], boulders: [] as RingCell[] };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const across = y === 0 || y === height - 1;
      if (!across && x !== 0 && x !== width - 1) continue;
      if (tiles[y * width + x] !== "wall") continue;
      const side = y === 0 ? "back" : y === height - 1 ? "front" : x === 0 ? "left" : "right";
      const top = across ? TILES.walls[side === "back" ? "back" : "front"] : TILES.walls.side;
      const cell: RingCell = { x: x + 0.5, z: y + 0.5, top, side };
      const roll = next();
      if (across ? lampX.includes(x) : lampY.includes(y)) plan.lamps.push(cell);
      else if (roll < 0.42) plan.stones.push(cell);
      else if (roll < 0.85) plan.boulders.push(cell);
    }
  }
  return plan;
}
