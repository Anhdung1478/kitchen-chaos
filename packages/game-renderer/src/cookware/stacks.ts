import {
  Color,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Object3D,
} from "three";
import { createPrng } from "../geometry.js";
import type { RendererKit } from "../kit.js";
import { instancedMaterial } from "../materials.js";
import { markDynamic } from "../meta.js";
import {
  bowlGeometry,
  bowlRimGeometry,
  lacquerBowlGeometry,
  lacquerRimGeometry,
  plateGeometry,
  plateRimGeometry,
} from "./containers.js";

export { bowlGeometry, plateGeometry } from "./containers.js";

const Y_AXIS = new Vector3(0, 1, 0);
const YAW_JITTER = 0.3;
const OFFSET_JITTER = 0.015;
/** Every other piece is a little darker so the rims read as separate pieces. */
const ODD_TINT = new Color(0.85, 0.85, 0.85);
const EVEN_TINT = new Color(1, 1, 1);
/** The rim-only pieces are a hair narrower, so the top one hides inside the full piece drawn over it. */
const RIM_SHRINK = 0.996;

interface StackInfo {
  readonly step: number;
  readonly dirty: boolean;
}

function stackInfo(mesh: Object3D): StackInfo | null {
  const info: unknown = mesh.userData["stack"];
  if (
    typeof info === "object" &&
    info !== null &&
    "step" in info &&
    typeof info.step === "number" &&
    "dirty" in info &&
    typeof info.dirty === "boolean"
  ) {
    return { step: info.step, dirty: info.dirty };
  }
  return null;
}

/** Piece `index` of a stack: its height, and for a dirty stack a deterministic yaw and offset. */
function pieceMatrix(index: number, step: number, dirty: boolean, shrink: number): Matrix4 {
  let yaw = 0;
  let dx = 0;
  let dz = 0;
  if (dirty) {
    const next = createPrng(index);
    yaw = (next() * 2 - 1) * YAW_JITTER;
    dx = (next() * 2 - 1) * OFFSET_JITTER;
    dz = (next() * 2 - 1) * OFFSET_JITTER;
  }
  return new Matrix4().compose(
    new Vector3(dx, index * step, dz),
    new Quaternion().setFromAxisAngle(Y_AXIS, yaw),
    new Vector3(shrink, 1, shrink),
  );
}

/** Which rim-only geometry goes with a full geometry; found through the geometry so clones need no extra state. */
const RIM_OF = new WeakMap<BufferGeometry, BufferGeometry>();

/** The top piece is never tinted; pieces alternate downwards by their distance from it. */
const tintOf = (fromTop: number): Color => (fromTop % 2 === 1 ? ODD_TINT : EVEN_TINT);

function topOf(stack: InstancedMesh): InstancedMesh | null {
  const top = stack.children.find((child) => child instanceof InstancedMesh);
  return top instanceof InstancedMesh ? top : null;
}

/** Sets how many pieces are drawn: the rim-only pieces below, one full piece on top. */
function showCount(stack: InstancedMesh, wanted: number, force = false): void {
  const info = stackInfo(stack);
  const count = Math.max(
    0,
    Math.min(Math.floor(Number.isFinite(wanted) ? wanted : 0), stack.instanceMatrix.count),
  );
  const changed = force || count !== stack.count;
  stack.count = count;
  stack.visible = count > 0;
  if (changed) {
    for (let i = 0; i < count; i += 1) stack.setColorAt(i, tintOf(count - 1 - i));
    if (stack.instanceColor) stack.instanceColor.needsUpdate = true;
  }
  const top = topOf(stack);
  if (!top || !info) return;
  // With one piece the stack mesh itself draws it in full and the top mesh rests; otherwise the stack mesh draws
  // rims and the top mesh draws the full top piece.
  const rim = RIM_OF.get(top.geometry);
  if (rim) stack.geometry = count === 1 ? top.geometry : rim;
  top.visible = count > 1;
  top.count = count > 1 ? 1 : 0;
  if (count < 2) return;
  top.setMatrixAt(0, pieceMatrix(count - 1, info.step, info.dirty, 1));
  top.setColorAt(0, EVEN_TINT);
  top.instanceMatrix.needsUpdate = true;
  if (top.instanceColor) top.instanceColor.needsUpdate = true;
}

/**
 * An instanced stack of `capacity` plates or bowls, `step` apart in y from the mesh's own origin (the caller positions
 * the mesh at the bottom of the stack), named "stack-plate" or "stack-bowl" and marked dynamic. `count` is the number of
 * pieces. The pieces below the top one use a rim-only geometry (they are covered by the piece above); the top one is a
 * full-geometry child mesh ("stack-plate-top"), kept in step by setStackCounts. Every instance is drawn at first:
 * lower the count with setStackCounts. A dirty stack is messy: each index gets a deterministic yaw (±0.3 rad) and an
 * xz offset (±0.015) from createPrng(index); a clean stack is neat. Odd pieces are tinted 0.85 so rims read apart.
 */
export function createStackMesh(
  kit: RendererKit,
  kind: "plate" | "bowl",
  dirty: boolean,
  capacity: number,
  step: number,
): InstancedMesh {
  const rim: BufferGeometry =
    kind === "plate" ? plateRimGeometry(kit, dirty) : bowlRimGeometry(kit, dirty);
  const full: BufferGeometry =
    kind === "plate" ? plateGeometry(kit, dirty) : bowlGeometry(kit, dirty);
  const material = instancedMaterial(
    kit.materials,
    dirty ? kit.materials.matte : kit.materials.glossy,
    true,
  );
  const mesh = new InstancedMesh(rim, material, capacity);
  mesh.name = `stack-${kind}`;
  for (let i = 0; i < capacity; i += 1) {
    mesh.setMatrixAt(i, pieceMatrix(i, step, dirty, RIM_SHRINK));
  }
  mesh.instanceMatrix.needsUpdate = true;
  const top = new InstancedMesh(full, material, 1);
  top.name = `stack-${kind}-top`;
  for (const part of [mesh, top]) {
    part.castShadow = true;
    part.receiveShadow = true;
    // The count changes at runtime, so a culling sphere of the full stack would be stale.
    part.frustumCulled = false;
    markDynamic(part);
  }
  RIM_OF.set(full, rim);
  mesh.add(top);
  mesh.userData["stack"] = { step, dirty };
  showCount(mesh, capacity, true);
  return mesh;
}

/** Turns the bowls of a stack, clean or dirty, into the dark bowls of ramen. A no-op on models without such a stack. */
export function darkenStackedBowls(object: Object3D, kit: RendererKit): void {
  const bowls = object.getObjectByName("stack-bowl");
  if (!(bowls instanceof InstancedMesh)) return;
  const top = topOf(bowls);
  const info = stackInfo(bowls);
  if (top === null || info === null) return;
  const full = lacquerBowlGeometry(kit, info.dirty);
  RIM_OF.set(full, lacquerRimGeometry(kit, info.dirty));
  top.geometry = full;
  showCount(bowls, bowls.count, true);
}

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
  if (plates instanceof InstancedMesh) showCount(plates, counts.plates);
  if (bowls instanceof InstancedMesh) showCount(bowls, counts.bowls);
  if (plates instanceof InstancedMesh && bowls instanceof InstancedMesh) {
    const step = stackInfo(plates)?.step ?? 0;
    bowls.position.y = plates.position.y + plates.count * step;
  }
}
