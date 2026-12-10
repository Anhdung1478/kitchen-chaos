import { fanfareSynths } from "./synth/fanfare";
import { feedbackSynths } from "./synth/feedback";
import { handlingSynths } from "./synth/handling";
import { kitchenSynths } from "./synth/kitchen";
import { cookingLoops } from "./synth/loops";
import type { LoopName, LoopSynth, OneShotName, OneShotSynth } from "./types";

/**
 * The real synths, by sound name. Each sound file adds one import and one spread here; names with no
 * entry keep the engine's placeholders (or none).
 */
export const registeredOneShots = {
  ...handlingSynths,
  ...kitchenSynths,
  ...feedbackSynths,
  ...fanfareSynths,
} satisfies Partial<Record<OneShotName, OneShotSynth>>;

/** The real loop synths, by loop name. Each loop file adds one import and one spread here. */
export const registeredLoops = {
  ...cookingLoops,
} satisfies Partial<Record<LoopName, LoopSynth>>;
