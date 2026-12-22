import type { LevelDef } from "../schema";
import { FIRST_GRILL } from "./first-grill";
import { FLOATING_RESTAURANT } from "./floating-restaurant";
import { FRYING_CORNER } from "./frying-corner";
import { NIGHT_MARKET } from "./night-market";
import { STARTER_KITCHEN } from "./starter-kitchen";
import { TEST_KITCHEN } from "./test-kitchen";

/** Display order: the stages in campaign order, then the test-only level. */
export const ALL_LEVELS: readonly LevelDef[] = [
  FIRST_GRILL,
  FRYING_CORNER,
  STARTER_KITCHEN,
  NIGHT_MARKET,
  FLOATING_RESTAURANT,
  TEST_KITCHEN,
];
