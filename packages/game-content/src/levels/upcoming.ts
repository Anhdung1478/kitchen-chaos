import { deepFreeze } from "../freeze";
import type { ChapterDef, LevelDef } from "../schema";
import { ABOVE_THE_CLOUDS } from "./above-the-clouds";
import { ASH_RAIN } from "./ash-rain";
import { CRATER_KITCHEN } from "./crater-kitchen";
import { CROWDED_PAVEMENT } from "./crowded-pavement";
import { FIRST_FLIGHT } from "./first-flight";
import { HOT_STONES } from "./hot-stones";
import { LAVA_RIVER } from "./lava-river";
import { PAPER_WINDMILL } from "./paper-windmill";
import { RUSH_HOUR } from "./rush-hour";
import { STREET_CORNER } from "./street-corner";
import { THREE_BASKETS } from "./three-baskets";
import { TWO_PLANKS } from "./two-planks";
import { TWO_WAY_STREET } from "./two-way-street";
import { WARM_GROUND } from "./warm-ground";
import { ZEBRA_CROSSING } from "./zebra-crossing";

/**
 * The stages and chapters that are built but not open yet: the checks run over them, the campaign does
 * not know them. They move to `ALL_LEVELS` and `CHAPTERS` when their chapters open.
 */
export const UPCOMING_LEVELS: readonly LevelDef[] = [
  STREET_CORNER,
  CROWDED_PAVEMENT,
  ZEBRA_CROSSING,
  TWO_WAY_STREET,
  RUSH_HOUR,
  FIRST_FLIGHT,
  TWO_PLANKS,
  THREE_BASKETS,
  PAPER_WINDMILL,
  ABOVE_THE_CLOUDS,
  WARM_GROUND,
  ASH_RAIN,
  HOT_STONES,
  LAVA_RIVER,
  CRATER_KITCHEN,
];
export const UPCOMING_CHAPTERS: readonly ChapterDef[] = deepFreeze([
  {
    id: "busy-street",
    nameKey: "chapter.busy-street",
    stages: ["street-corner", "crowded-pavement", "zebra-crossing", "two-way-street", "rush-hour"],
  },
  {
    id: "sky-balloons",
    nameKey: "chapter.sky-balloons",
    stages: ["first-flight", "two-planks", "three-baskets", "paper-windmill", "above-the-clouds"],
  },
  {
    id: "volcano-rim",
    nameKey: "chapter.volcano-rim",
    stages: ["warm-ground", "ash-rain", "hot-stones", "lava-river", "crater-kitchen"],
  },
]);
