import { VEHICLE_IDS, WALKER_LOOKS } from "../../keys.js";
import type { ModelRegistry } from "../../registry.js";
import { createCarSign } from "./car-sign.js";
import { createBusyStreetEnv } from "./env.js";
import { createVehicle } from "./vehicles.js";
import { createWalker } from "./walkers.js";

/** "env:busy-street" (fresh for each layout), "walker:*", "vehicle:*" and "prop:car-sign". */
export function registerBusyStreet(registry: ModelRegistry): void {
  registry.register("env:busy-street", createBusyStreetEnv, { replace: true, mode: "fresh" });
  const options = { replace: true, mode: "template" } as const;
  for (const look of WALKER_LOOKS) {
    registry.register(`walker:${look}`, (ctx) => createWalker(ctx, look), options);
  }
  for (const id of VEHICLE_IDS) {
    registry.register(`vehicle:${id}`, (ctx) => createVehicle(ctx, id), options);
  }
  registry.register("prop:car-sign", createCarSign, options);
}
