import type { LightingPreset } from "../../scene/lighting.js";
import { LIGHT } from "./palette.js";

/** The lighting rig of the Sky Balloons (scene/lighting.ts): a clear morning, the sun high on the right. */
export const LIGHTING: LightingPreset = {
  keyColor: LIGHT.key,
  keyIntensity: 2.6,
  keyDirection: [0.5, 1, 0.45],
  skyColor: LIGHT.sky,
  groundColor: LIGHT.ground,
  fillIntensity: 1.25,
  fog: null,
};
