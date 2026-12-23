import type { ModelRegistry } from "../../registry.js";
import { createVolcanoRimEnv } from "./env.js";
import { createHazard } from "./hazards.js";

/** "env:volcano-rim" (fresh for each layout) and "hazard:*". */
export function registerVolcanoRim(registry: ModelRegistry): void {
  registry.register("env:volcano-rim", createVolcanoRimEnv, { replace: true, mode: "fresh" });
  for (const id of ["ember", "shadow", "floor-fire"] as const) {
    registry.register(`hazard:${id}`, (ctx) => createHazard(ctx, id), {
      replace: true,
      mode: "template",
    });
  }
}
