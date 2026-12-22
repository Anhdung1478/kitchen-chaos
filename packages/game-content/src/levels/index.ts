import type { LevelDef } from "../schema";
import { BOILING_DECK } from "./boiling-deck";
import { BUSY_STALLS } from "./busy-stalls";
import { DINNER_RUSH } from "./dinner-rush";
import { FIRST_GRILL } from "./first-grill";
import { FLOATING_RESTAURANT } from "./floating-restaurant";
import { FRYING_CORNER } from "./frying-corner";
import { MOVING_PLANK } from "./moving-plank";
import { NARROW_ALLEY } from "./narrow-alley";
import { NIGHT_MARKET } from "./night-market";
import { PHO_STALL } from "./pho-stall";
import { SLOW_SIMMER } from "./slow-simmer";
import { STARTER_KITCHEN } from "./starter-kitchen";
import { STEAM_CORNER } from "./steam-corner";
import { TEST_KITCHEN } from "./test-kitchen";
import { TWIN_DECKS } from "./twin-decks";
import { WIDE_WATER } from "./wide-water";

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
  TWIN_DECKS,
  MOVING_PLANK,
  BOILING_DECK,
  SLOW_SIMMER,
  WIDE_WATER,
  DINNER_RUSH,
  FLOATING_RESTAURANT,
  TEST_KITCHEN,
];
