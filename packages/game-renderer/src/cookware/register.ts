import { CONTAINER_IDS } from "../keys.js";
import type { ModelRegistry } from "../registry.js";
import { createBowl, createPlate } from "./containers.js";
import { createDirtyStack } from "./dirty-stack.js";
import { createExtinguisher } from "./extinguisher.js";
import { createPan } from "./pan.js";
import { createPot } from "./pot.js";
import { createSteamer } from "./steamer.js";

/**
 * "cookware:<id>", "container:<id>", "container:<id>:dirty", "item:extinguisher" and "item:dirty-stack". Template
 * mode: clones share geometry and materials; each clone has its own liquid mesh and its own stack matrices.
 */
export function registerCookware(registry: ModelRegistry): void {
  const options = { replace: true, mode: "template" } as const;
  registry.register("cookware:pot", createPot, options);
  registry.register("cookware:pan", createPan, options);
  registry.register("cookware:steamer", createSteamer, options);
  for (const id of CONTAINER_IDS) {
    const make = id === "plate" ? createPlate : createBowl;
    registry.register(`container:${id}`, (ctx) => make(ctx, false), options);
    registry.register(`container:${id}:dirty`, (ctx) => make(ctx, true), options);
  }
  registry.register("item:extinguisher", createExtinguisher, options);
  registry.register("item:dirty-stack", createDirtyStack, options);
}
