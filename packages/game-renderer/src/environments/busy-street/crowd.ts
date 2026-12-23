import { InstancedMesh, type Material, type Mesh, type Object3D } from "three";
import type { RendererKit } from "../../kit.js";
import { instancedMaterial } from "../../materials.js";

/** Up to so many copies of one model, each in a pose of its own. */
export interface Crowd {
  /** Adds a copy that looks as the model stands now, and as long as there is room. */
  add(): void;
  /** Takes every copy away again. */
  clear(): void;
  /** Draws the copies added since `clear`. */
  show(): void;
}

/**
 * Draws copies of the meshes `parts` of `model`, each with one instanced mesh however many copies there are: nine
 * walkers cost a frame no more draw calls than one of each look. The model itself is never drawn. Whoever moves the
 * copies poses the model, calls `add`, and poses it for the next one. Nothing is made after this function returns.
 */
export function createCrowd(
  kit: RendererKit,
  parent: Object3D,
  model: Object3D,
  parts: readonly Mesh[],
  capacity: number,
): Crowd {
  const meshes = parts.map((part) => {
    const mesh = new InstancedMesh(
      part.geometry,
      instancedMaterial(kit.materials, part.material as Material),
      capacity,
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
        const part = parts[i];
        if (part !== undefined) meshes[i]?.setMatrixAt(count, part.matrixWorld);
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
        mesh.count = count;
        mesh.visible = count > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
