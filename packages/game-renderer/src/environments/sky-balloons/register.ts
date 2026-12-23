import type { ModelRegistry } from "../../registry.js";
import { createSkyBalloonsEnv } from "./env.js";
import { createTurningPlank } from "./plank.js";

/** "env:sky-balloons" (fresh for each layout) and "prop:turning-plank". */
export function registerSkyBalloons(registry: ModelRegistry): void {
  registry.register("env:sky-balloons", createSkyBalloonsEnv, { replace: true, mode: "fresh" });
  registry.register("prop:turning-plank", createTurningPlank, { replace: true, mode: "template" });
}
