import type { ModelRegistry } from "../../registry.js";
import { createFloatingEnv } from "./env.js";

/** "env:floating-restaurant", built fresh for each layout. */
export function registerFloatingEnv(registry: ModelRegistry): void {
  registry.register("env:floating-restaurant", createFloatingEnv, { replace: true, mode: "fresh" });
}
