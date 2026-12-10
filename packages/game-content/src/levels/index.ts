import type { LevelDef } from "../schema";
import { FLOATING_RESTAURANT } from "./floating-restaurant";
import { NIGHT_MARKET } from "./night-market";
import { STARTER_KITCHEN } from "./starter-kitchen";
import { TEST_KITCHEN } from "./test-kitchen";

/** Display order: the three real levels, then the test-only level. */
export const ALL_LEVELS: readonly LevelDef[] = [
  STARTER_KITCHEN,
  NIGHT_MARKET,
  FLOATING_RESTAURANT,
  TEST_KITCHEN,
];
