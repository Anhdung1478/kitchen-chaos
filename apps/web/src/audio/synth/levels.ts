import type { OneShotName } from "../types";

/**
 * Peak level of each one-shot before the SFX bus, the "Level" column of the plan's "Sound design"
 * table (the serve ding is the 1.00 reference, about -6 dBFS). Sound files read their level from here
 * in their tests; mix factors that keep a sound under the summed-peak limit stay in the synth files.
 */
export const SOUND_LEVELS = {
  footstep: 0.3,
  dash: 0.45,
  chop: 0.55,
  chopDone: 0.5,
  cookDone: 0.6,
  washDone: 0.4,
  pickup: 0.4,
  place: 0.35,
  throw: 0.35,
  catch: 0.4,
  trash: 0.4,
  orderNew: 0.3,
  serve: 1,
  success: 0.7,
  expired: 0.55,
  reject: 0.4,
  burnWarning: 0.55,
  burnt: 0.45,
  fireStart: 0.55,
  fireOut: 0.4,
  countdownTick: 0.55,
  countdownGo: 0.8,
  fanfare1: 0.75,
  fanfare2: 0.8,
  fanfare3: 0.85,
  uiClick: 0.3,
  uiHover: 0.1,
  playerLeft: 0.3,
  playerBack: 0.3,
  // Milestone 12: chapters 4 to 6.
  carHorn: 0.35,
  carPass: 0.35,
  knockout: 0.55,
  chefBack: 0.4,
  walkerStep: 0.12,
  plankCreak: 0.3,
  plankLock: 0.4,
  rumble: 0.7,
  emberLand: 0.45,
  // 30 seconds left: it has to be heard over the music.
  hurry: 0.8,
} satisfies Record<OneShotName, number>;
