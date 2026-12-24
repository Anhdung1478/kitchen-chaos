import { InstancedMesh, Matrix4, type Material, type Mesh, type Object3D } from "three";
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

const copiesOf = (part: Mesh): number => (part instanceof InstancedMesh ? part.count : 1);

/**
 * Draws copies of the meshes `parts` of `model`, with one instanced mesh for each geometry among them however many
 * copies there are: nine walkers cost a frame no more draw calls than one of each look, and parts that share a geometry
 * (the legs of the porter) share a mesh, called after the first; a part that is instanced itself (the wheels of a van)
 * leaves all its copies. The model itself is never drawn. Whoever moves the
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
  const each = groups.map((group) => group.reduce((sum, part) => sum + copiesOf(part), 0));
  const meshes = groups.map((group, i) => {
    const part = group[0] as Mesh;
    const material = part.material as Material;
    const mesh = new InstancedMesh(
      part.geometry,
      part instanceof InstancedMesh ? material : instancedMaterial(kit.materials, material),
      capacity * (each[i] ?? 1),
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
  const matrix = new Matrix4();
  let count = 0;
  return {
    add() {
      if (count >= capacity) return;
      model.updateMatrixWorld();
      for (let i = 0; i < meshes.length; i += 1) {
        const group = groups[i];
        const mesh = meshes[i];
        if (group === undefined || mesh === undefined) continue;
        let at = count * (each[i] ?? 1);
        for (let j = 0; j < group.length; j += 1) {
          const part = group[j];
          if (part === undefined) continue;
          for (let k = 0; k < copiesOf(part); k += 1) {
            if (part instanceof InstancedMesh) part.getMatrixAt(k, matrix);
            else matrix.identity();
            mesh.setMatrixAt(at, matrix.premultiply(part.matrixWorld));
            at += 1;
          }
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
        mesh.count = count * (each[i] ?? 1);
        mesh.visible = count > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
