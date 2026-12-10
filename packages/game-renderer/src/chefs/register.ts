import { createChef } from "../animation/chef-rig";
import { CHEF_IDS } from "../keys";
import type { ModelRegistry } from "../registry";

/** "chef:<id>" → createChef(kit, id).root, built fresh for every create; getChefRig(root) finds its rig. */
export function registerChefs(registry: ModelRegistry): void {
  for (const id of CHEF_IDS) {
    registry.register(`chef:${id}`, (ctx) => createChef(ctx.kit, id).root, {
      replace: true,
      mode: "fresh",
    });
  }
}
