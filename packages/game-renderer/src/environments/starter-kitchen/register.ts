import type { ModelRegistry } from "../../registry.js";
import { createStarterEnv } from "./env.js";

/** "env:starter-kitchen", built fresh for each layout. */
export function registerStarterEnv(registry: ModelRegistry): void {
  registry.register("env:starter-kitchen", createStarterEnv, { replace: true, mode: "fresh" });
}
