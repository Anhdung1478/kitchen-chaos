import { Group, type Object3D } from "three";
import type { ModelContext } from "../registry.js";
import { setModelMeta } from "../meta.js";
import { createStackMesh, setStackCounts } from "./stacks.js";

export const DIRTY_STACK_DEFAULTS = { plates: 3, bowls: 1 } as const;

/** A messy pile of dirty plates with dirty bowls on top: two dynamic stack meshes in one group. */
export function createDirtyStack(ctx: ModelContext): Object3D {
  const { kit } = ctx;
  const group = new Group();
  group.add(
    createStackMesh(kit, "plate", true, 10, 0.03),
    createStackMesh(kit, "bowl", true, 8, 0.06),
  );
  setStackCounts(group, DIRTY_STACK_DEFAULTS);
  setModelMeta(group, {
    key: ctx.key,
    family: "item",
    blockout: false,
    anchors: {},
    footprint: [0.395, 0.39],
  });
  return group;
}
