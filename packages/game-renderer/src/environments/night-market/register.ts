import type { ModelRegistry } from "../../registry.js";
import { createNightMarketEnv } from "./env.js";

/** "env:night-market", built fresh for each layout. */
export function registerNightMarketEnv(registry: ModelRegistry): void {
  registry.register("env:night-market", createNightMarketEnv, { replace: true, mode: "fresh" });
}
