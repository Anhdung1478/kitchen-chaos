import { CHEF_IDS } from "../keys";
import type { ModelRegistry } from "../registry";
import { buildChefModel } from "./chef-model";

/** "chef:<id>" → buildChefModel(kit, id).root, built fresh for every create (each chef has its own bones). */
export function registerChefs(registry: ModelRegistry): void {
  for (const id of CHEF_IDS) {
    registry.register(`chef:${id}`, (ctx) => buildChefModel(ctx.kit, id).root, {
      replace: true,
      mode: "fresh",
    });
  }
}
