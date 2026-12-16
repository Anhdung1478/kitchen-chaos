import {
  Group,
  InstancedMesh,
  Mesh,
  type BufferGeometry,
  type Material,
  type Object3D,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { normalizeGeometry, triangleCount } from "../geometry.js";
import { isDynamic } from "../meta.js";

/** Whether a hidden subtree holds a mergeable mesh (an empty marker, instanced or dynamic parts are harmless). */
function holdsStaticMesh(o: Object3D): boolean {
  if (isDynamic(o)) return false;
  if (o instanceof Mesh && !(o instanceof InstancedMesh)) return true;
  return o.children.some(holdsStaticMesh);
}

/**
 * Plain (not instanced) meshes outside any dynamic subtree, grouped by material in walk order. A static part that
 * starts hidden is an error: merged, it could never be shown; a part that is shown later must be marked dynamic.
 */
function collect(root: Object3D): Map<Material, Mesh[]> {
  const groups = new Map<Material, Mesh[]>();
  const walk = (o: Object3D): void => {
    if (isDynamic(o)) return;
    if (!o.visible) {
      if (!holdsStaticMesh(o)) return;
      throw new Error(
        `mergeStatic: "${o.name}" is invisible but not dynamic; a static part that is shown later must be marked with markDynamic`,
      );
    }
    if (o instanceof Mesh && !(o instanceof InstancedMesh)) {
      const material: unknown = o.material;
      if (Array.isArray(material)) {
        throw new Error(
          `mergeStatic: "${o.name}" has several materials; split it into one mesh per material`,
        );
      }
      const list = groups.get(o.material as Material);
      if (list === undefined) groups.set(o.material as Material, [o]);
      else list.push(o);
    }
    for (const child of o.children) walk(child);
  };
  walk(root);
  return groups;
}

/**
 * Bakes the world transform of every visible static mesh under `root` and merges them into one Mesh per material,
 * castShadow and receiveShadow on. Instanced meshes and every subtree marked dynamic are left out (they stay live
 * elsewhere); a hidden subtree holding a mesh that is not marked dynamic throws. The merged geometries are new: the caller owns and disposes them (they are not in the
 * kit's geometry cache). Same input, same output, bit for bit.
 */
export function mergeStatic(root: Object3D): {
  group: Group;
  drawCalls: number;
  triangles: number;
} {
  root.updateWorldMatrix(true, true);
  const group = new Group();
  group.name = "static";
  let triangles = 0;
  for (const [material, meshes] of collect(root)) {
    const parts: BufferGeometry[] = meshes.map((mesh) =>
      normalizeGeometry(mesh.geometry).applyMatrix4(mesh.matrixWorld),
    );
    const merged = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    if (merged === null) throw new Error("mergeStatic: the geometries could not be merged");
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    const mesh = new Mesh(merged, material);
    mesh.name = `static-${material.name !== "" ? material.name : material.type}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    triangles += triangleCount(merged);
  }
  return { group, drawCalls: group.children.length, triangles };
}
