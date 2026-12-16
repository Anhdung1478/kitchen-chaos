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

function isDynamic(object: Object3D): boolean {
  const kc: unknown = object.userData["kc"];
  return typeof kc === "object" && kc !== null && "dynamic" in kc && kc.dynamic === true;
}

/** Visible, plain (not instanced) meshes outside any dynamic or invisible subtree, grouped by material in walk order. */
function collect(root: Object3D): Map<Material, Mesh[]> {
  const groups = new Map<Material, Mesh[]>();
  const walk = (o: Object3D): void => {
    if (!o.visible || isDynamic(o)) return;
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
 * castShadow and receiveShadow on. Instanced meshes, invisible subtrees and every subtree marked dynamic are left out
 * (they stay live elsewhere). The merged geometries are new: the caller owns and disposes them (they are not in the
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
