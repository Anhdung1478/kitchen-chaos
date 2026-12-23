import { Box3, Mesh, type Object3D } from "three";
import type { ModelFamily } from "../../keys.js";
import { setModelMeta } from "../../meta.js";
import type { ModelContext } from "../../registry.js";

/** Gives a finished model its metadata, with the footprint it really has. */
export function withMeta<T extends Object3D>(ctx: ModelContext, root: T, family: ModelFamily): T {
  const { min, max } = new Box3().setFromObject(root);
  setModelMeta(root, {
    key: ctx.key,
    family,
    blockout: false,
    anchors: {},
    footprint: [Math.max(-min.x, max.x), Math.max(-min.z, max.z)],
  });
  return root;
}

/** The mesh called `name` in `root`. */
export function meshOf(root: Object3D, name: string): Mesh {
  const found = root.getObjectByName(name);
  if (!(found instanceof Mesh)) throw new Error(`${root.name} has no mesh "${name}"`);
  return found;
}
