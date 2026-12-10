import { deepFreeze } from "./freeze";
import { TuningSchema, parseEntry, type Tuning } from "./schema";

const RAW_TUNING = {
  chefRadius: 0.35,
  walkSpeed: 4.2,
  acceleration: 40,
  dashSpeed: 11,
  dashSeconds: 0.15,
  dashCooldownSeconds: 0.6,
  chefPushFraction: 0.5,
  targetRange: 1.1,
  targetHalfAngleDeg: 60,
  dropReach: 0.75,
  extinguisherRange: 2.0,
  throwSpeed: 8,
  throwRange: 5,
  catchRadius: 0.5,
  burnWarnSeconds: 4,
  burnSeconds: 8,
  igniteSeconds: 6,
  fireSpreadSeconds: 10,
  extinguishSeconds: 1.5,
  dirtyReturnSeconds: 7,
  washSeconds: 2.5,
  equipmentRespawnSeconds: 3,
  countdownSeconds: 3,
  secondOrderDelaySeconds: 3,
  repeatRecipeWeightFactor: 0.35,
  disconnectDropSeconds: 3,
  tipHigh: 12,
  tipMid: 8,
  tipLow: 4,
  maxCombo: 4,
  expiryPenalty: 10,
};

export const TUNING: Readonly<Tuning> = deepFreeze(parseEntry(TuningSchema, RAW_TUNING, "tuning"));
