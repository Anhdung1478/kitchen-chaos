import type { LevelDef } from "../schema";
import { BUSY_STALLS } from "./busy-stalls";
import { FIRST_GRILL } from "./first-grill";
import { FLOATING_RESTAURANT } from "./floating-restaurant";
import { FRYING_CORNER } from "./frying-corner";
import { NARROW_ALLEY } from "./narrow-alley";
import { NIGHT_MARKET } from "./night-market";
import { PHO_STALL } from "./pho-stall";
import { STARTER_KITCHEN } from "./starter-kitchen";
import { STEAM_CORNER } from "./steam-corner";
import { TEST_KITCHEN } from "./test-kitchen";

/** Display order: the stages in campaign order, then the test-only level. */
export const ALL_LEVELS: readonly LevelDef[] = [
  FIRST_GRILL,
  FRYING_CORNER,
  STARTER_KITCHEN,
  PHO_STALL,
  STEAM_CORNER,
  NARROW_ALLEY,
  BUSY_STALLS,
  NIGHT_MARKET,
  FLOATING_RESTAURANT,
  TEST_KITCHEN,
];
