import type { LightingPreset } from "../../scene/lighting.js";
import { LIGHT } from "./palette.js";

/** The lighting rig of the Busy Street (scene/lighting.ts). */
export const LIGHTING: LightingPreset = {
  keyColor: LIGHT.key,
  keyIntensity: 2.4,
  keyDirection: [-0.7, 0.8, 0.45],
  skyColor: LIGHT.sky,
  groundColor: LIGHT.ground,
  fillIntensity: 1.1,
  fog: null,
};
