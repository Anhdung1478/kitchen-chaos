import { InstancedMesh, Matrix4, Quaternion, Vector3, type Object3D } from "three";
import { createPrng } from "../geometry.js";
import type { RendererKit } from "../kit.js";
import { markDynamic } from "../meta.js";
import { bowlGeometry, plateGeometry } from "./containers.js";

export { bowlGeometry, plateGeometry } from "./containers.js";

const Y_AXIS = new Vector3(0, 1, 0);
const YAW_JITTER = 0.3;
const OFFSET_JITTER = 0.015;

interface StackInfo {
  readonly step: number;
}

function stackInfo(mesh: Object3D): StackInfo | null {
  const info: unknown = mesh.userData["stack"];
  if (
    typeof info === "object" &&
    info !== null &&
    "step" in info &&
    typeof info.step === "number"
  ) {
    return { step: info.step };
  }
  return null;
}

/**
 * An instanced stack of `capacity` plates or bowls, `step` apart in y from the mesh's own origin (the caller positions
 * the mesh at the bottom of the stack), named "stack-plate" or "stack-bowl" and marked dynamic. Every instance is drawn:
 * lower `count` to show fewer. A dirty stack is messy: each index gets a deterministic yaw (±0.3 rad) and an xz offset
 * (±0.015) from createPrng(index); a clean stack is neat.
 */
export function createStackMesh(
  kit: RendererKit,
  kind: "plate" | "bowl",
  dirty: boolean,
  capacity: number,
  step: number,
): InstancedMesh {
  const geometry = kind === "plate" ? plateGeometry(kit, dirty) : bowlGeometry(kit, dirty);
  const material = dirty ? kit.materials.matte : kit.materials.glossy;
  const mesh = new InstancedMesh(geometry, material, capacity);
  mesh.name = `stack-${kind}`;
  const matrix = new Matrix4();
  const rotation = new Quaternion();
  const one = new Vector3(1, 1, 1);
  for (let i = 0; i < capacity; i += 1) {
    let yaw = 0;
    let dx = 0;
    let dz = 0;
    if (dirty) {
      const next = createPrng(i);
      yaw = (next() * 2 - 1) * YAW_JITTER;
      dx = (next() * 2 - 1) * OFFSET_JITTER;
      dz = (next() * 2 - 1) * OFFSET_JITTER;
    }
    rotation.setFromAxisAngle(Y_AXIS, yaw);
    matrix.compose(new Vector3(dx, i * step, dz), rotation, one);
    mesh.setMatrixAt(i, matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // The count changes at runtime, so the culling sphere of the full stack would be stale.
  mesh.frustumCulled = false;
  mesh.userData["stack"] = { step };
  markDynamic(mesh);
  return mesh;
}

const clampCount = (mesh: InstancedMesh, wanted: number): number =>
  Math.max(
    0,
    Math.min(Math.floor(Number.isFinite(wanted) ? wanted : 0), mesh.instanceMatrix.count),
  );

/**
 * Sets the visible count of the children named "stack-plate" and "stack-bowl" (capped at their capacity) and, when
 * both exist, rests the bowls' base on the top plate. A no-op on models without stacks.
 */
export function setStackCounts(
  object: Object3D,
  counts: { readonly plates: number; readonly bowls: number },
): void {
  const plates = object.getObjectByName("stack-plate");
  const bowls = object.getObjectByName("stack-bowl");
  if (plates instanceof InstancedMesh) plates.count = clampCount(plates, counts.plates);
  if (bowls instanceof InstancedMesh) bowls.count = clampCount(bowls, counts.bowls);
  if (plates instanceof InstancedMesh && bowls instanceof InstancedMesh) {
    const step = stackInfo(plates)?.step ?? 0;
    bowls.position.y = plates.position.y + plates.count * step;
  }
}
