import type { LightingPreset } from "../../scene/lighting.js";
import { LIGHT } from "./palette.js";

/**
 * The lighting rig of the Volcano Rim (scene/lighting.ts): dusk. The key light is nearly white, so that food keeps its
 * colours; the red comes from the ground light, which only sides and undersides catch.
 */
export const LIGHTING: LightingPreset = {
  keyColor: LIGHT.key,
  keyIntensity: 2.1,
  keyDirection: [-0.4, 1, 0.5],
  skyColor: LIGHT.sky,
  groundColor: LIGHT.ground,
  fillIntensity: 1.35,
  fog: null,
};
