import type { LevelDef } from "../schema";
import { ABOVE_THE_CLOUDS } from "./above-the-clouds";
import { ASH_RAIN } from "./ash-rain";
import { BOILING_DECK } from "./boiling-deck";
import { BUSY_STALLS } from "./busy-stalls";
import { CRATER_KITCHEN } from "./crater-kitchen";
import { CROWDED_PAVEMENT } from "./crowded-pavement";
import { DINNER_RUSH } from "./dinner-rush";
import { FIRST_FLIGHT } from "./first-flight";
import { FIRST_GRILL } from "./first-grill";
import { FLOATING_RESTAURANT } from "./floating-restaurant";
import { FRYING_CORNER } from "./frying-corner";
import { HOT_STONES } from "./hot-stones";
import { LAVA_RIVER } from "./lava-river";
import { MOVING_PLANK } from "./moving-plank";
import { NARROW_ALLEY } from "./narrow-alley";
import { NIGHT_MARKET } from "./night-market";
import { PAPER_WINDMILL } from "./paper-windmill";
import { PHO_STALL } from "./pho-stall";
import { RUSH_HOUR } from "./rush-hour";
import { SLOW_SIMMER } from "./slow-simmer";
import { STARTER_KITCHEN } from "./starter-kitchen";
import { STEAM_CORNER } from "./steam-corner";
import { STREET_CORNER } from "./street-corner";
import { TEST_KITCHEN } from "./test-kitchen";
import { THREE_BASKETS } from "./three-baskets";
import { TWIN_DECKS } from "./twin-decks";
import { TWO_PLANKS } from "./two-planks";
import { TWO_WAY_STREET } from "./two-way-street";
import { WARM_GROUND } from "./warm-ground";
import { WIDE_WATER } from "./wide-water";
import { ZEBRA_CROSSING } from "./zebra-crossing";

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
  TEST_KITCHEN,
];
