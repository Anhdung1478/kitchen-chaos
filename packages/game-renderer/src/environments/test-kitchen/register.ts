import type { ModelRegistry } from "../../registry.js";
import { createTestEnv } from "./env.js";

/** "env:test-kitchen", built fresh for each layout. */
export function registerTestEnv(registry: ModelRegistry): void {
  registry.register("env:test-kitchen", createTestEnv, { replace: true, mode: "fresh" });
}
