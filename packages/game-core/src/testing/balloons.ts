// Two baskets in the sky with two turning planks of three tiles between them, and a few stations, for
// the tests of the turning planks. Never imported by non-test source.
import type { LevelDef } from "@kc/game-content";
import { LEVEL_WATER, withLevel } from "./fixtures";

/**
 * Plank A, pivot (4,1), joins to the east over (4..6,1). Plank B, pivot (6,3), joins to the west over
 * (6..4,3). North of both pivots is no plank tile, so their second direction is open sky: both planks
 * leave and come back in the same ticks. With restSeconds 5 (300 ticks) and a turn of 48 ticks, from
 * startsAtTick 181 the planks start to turn at 481 and rest again (in the sky) at 529; the next turn
 * is from 829 to 877, after which they join once more.
 * Stations in row-major order: X 1 (extinguisher), U 2 (stove, holds the pot), P 3 (plate stack),
 * k 4 (crate).
 */
export const LEVEL_BALLOONS: LevelDef = withLevel(LEVEL_WATER, {
  id: "fx-balloons",
  nameKey: "level.fx-balloons",
  grid: [
    "~XU~~~~~Pk~", // y 0
    "~1..+++..2~", // y 1
    "~...~~~...~", // y 2
    "~3..+++..4~", // y 3
    "~~~~~~~~~~~", // y 4
  ],
  environment: [
    {
      id: "turning-planks",
      restSeconds: 5,
      planks: [
        { pivot: { x: 4, y: 1 }, length: 3, directions: ["E", "N"] },
        { pivot: { x: 6, y: 3 }, length: 3, directions: ["W", "N"] },
      ],
    },
  ],
});
