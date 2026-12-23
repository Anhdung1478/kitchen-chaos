import { InstancedMesh, type Material, type Mesh, type Object3D } from "three";
import type { RendererKit } from "../../kit.js";
import { instancedMaterial } from "../../materials.js";

/** Up to so many copies of one model, each in a pose of its own. */
export interface Crowd {
  /** Adds a copy that looks as the model stands now. When the crowd is full it is left out. */
  add(): void;
  /** Takes every copy away again. */
  clear(): void;
  /** Draws the copies added since `clear`. */
  show(): void;
}

/**
 * Draws copies of the meshes `parts` of `model`, with one instanced mesh for each geometry among them however many
 * copies there are: nine walkers cost a frame no more draw calls than one of each look, and parts that share a geometry
 * (the axles of a van) share a mesh, called after the first. The model itself is never drawn. Whoever moves the
 * copies poses the model, calls `add`, and poses it for the next one. Nothing is made after this function returns.
 */
export function createCrowd(
  kit: RendererKit,
  parent: Object3D,
  model: Object3D,
  parts: readonly Mesh[],
  capacity: number,
): Crowd {
  const groups = parts
    .filter((part, i) => parts.findIndex((other) => other.geometry === part.geometry) === i)
    .map((first) => parts.filter((part) => part.geometry === first.geometry));
  const meshes = groups.map((group) => {
    const part = group[0] as Mesh;
    const mesh = new InstancedMesh(
      part.geometry,
      instancedMaterial(kit.materials, part.material as Material),
      capacity * group.length,
    );
    mesh.name = `${model.name}|${part.name}`;
    mesh.castShadow = part.castShadow;
    mesh.receiveShadow = part.receiveShadow;
    mesh.count = 0;
    mesh.visible = false;
    // The copies move: no bounding sphere to keep up to date.
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  });
  let count = 0;
  return {
    add() {
      if (count >= capacity) return;
      model.updateMatrixWorld();
      for (let i = 0; i < meshes.length; i += 1) {
        const group = groups[i];
        if (group === undefined) continue;
        for (let j = 0; j < group.length; j += 1) {
          const part = group[j];
          if (part !== undefined)
            meshes[i]?.setMatrixAt(count * group.length + j, part.matrixWorld);
        }
      }
      count += 1;
    },
    clear() {
      count = 0;
    },
    show() {
      for (let i = 0; i < meshes.length; i += 1) {
        const mesh = meshes[i];
        if (mesh === undefined) continue;
        mesh.count = count * (groups[i]?.length ?? 1);
        mesh.visible = count > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
