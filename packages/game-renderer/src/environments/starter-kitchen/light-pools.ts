import type { LightPool } from "../../overlays/light-pool.js";
import { LAMPS } from "../../style/palette.js";
import type { LevelLayout } from "../../types.js";
import { poolOf } from "../lamps.js";
import { wallPlan } from "./wall-parts.js";

/** The sun that falls in through the back wall, on the floor in front of it. */
export function starterPools(layout: LevelLayout): LightPool[] {
  const [x] = wallPlan(layout.width).panes;
  return [poolOf(LAMPS["starter-kitchen"].sun, x, 2.5)];
}
