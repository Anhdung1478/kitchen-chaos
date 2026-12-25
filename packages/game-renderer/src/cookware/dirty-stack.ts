import { Group, type Object3D } from "three";
import type { ModelContext } from "../registry.js";
import { setModelMeta } from "../meta.js";
import { createPile, setStackCounts } from "./stacks.js";

export const DIRTY_STACK_DEFAULTS = { plates: 3, bowls: 1 } as const;

/** A messy pile of dirty plates with dirty bowls on top. */
export function createDirtyStack(ctx: ModelContext): Object3D {
  const { kit } = ctx;
  const group = new Group();
  group.add(createPile(kit, { dirty: true, plates: 10, bowls: 8 }));
  setStackCounts(group, DIRTY_STACK_DEFAULTS);
  setModelMeta(group, {
    key: ctx.key,
    family: "item",
    blockout: false,
    anchors: {},
    footprint: [0.345, 0.345],
  });
  return group;
}
