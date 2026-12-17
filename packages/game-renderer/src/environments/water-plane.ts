import { Mesh, type Object3D } from "three";

/** The userData key of the mark: plain JSON, so it survives Object3D.clone. */
const MARK = "kcWaterPlane";

/**
 * Marks `mesh` as a level's animated water plane (floating-restaurant/water.ts): ground dressing with a budget of its
 * own (51,200 triangles at high, 2 at low), left out of `LevelView.stats` and of the environment's triangle budget.
 * Only the mesh itself is marked, never its children.
 */
export function markWaterPlane(mesh: Mesh): void {
  mesh.userData[MARK] = true;
}

/** Whether `object` is a mesh marked with `markWaterPlane`. */
export function isWaterPlane(object: Object3D): object is Mesh {
  return object instanceof Mesh && object.userData[MARK] === true;
}

/** Every marked water plane under `root` (itself included), in traversal order. */
export function findWaterPlanes(root: Object3D): Mesh[] {
  const found: Mesh[] = [];
  root.traverse((o) => {
    if (isWaterPlane(o)) found.push(o);
  });
  return found;
}
