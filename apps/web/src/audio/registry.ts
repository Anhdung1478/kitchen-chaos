import { handlingSynths } from "./synth/handling";
import type { OneShotName, OneShotSynth } from "./types";

/**
 * The real synths, by sound name. Each sound file adds one import and one spread here; names with no
 * entry keep the engine's placeholders (or none).
 */
export const registeredOneShots = {
  ...handlingSynths,
} satisfies Partial<Record<OneShotName, OneShotSynth>>;
