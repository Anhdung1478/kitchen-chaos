import type { LightingPreset } from "../../scene/lighting.js";
import { LIGHT } from "./palette.js";

/** The lighting rig of the Busy Street (scene/lighting.ts): late afternoon, a low warm sun from the left. */
export const LIGHTING: LightingPreset = {
  keyColor: LIGHT.key,
  keyIntensity: 2.7,
  keyDirection: [-0.75, 0.75, 0.5],
  skyColor: LIGHT.sky,
  groundColor: LIGHT.ground,
  fillIntensity: 1.25,
  fog: null,
};
