import type { LightingPreset } from "../../scene/lighting.js";
import { LIGHT } from "./palette.js";

/** The lighting rig of the Volcano Rim (scene/lighting.ts). */
export const LIGHTING: LightingPreset = {
  keyColor: LIGHT.key,
  keyIntensity: 2.3,
  keyDirection: [-0.35, 1, 0.55],
  skyColor: LIGHT.sky,
  groundColor: LIGHT.ground,
  fillIntensity: 1.4,
  fog: null,
};
