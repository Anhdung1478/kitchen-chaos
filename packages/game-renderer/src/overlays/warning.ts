import { InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry } from "three";
import { bakeParts } from "../geometry";
import type { RendererKit } from "../kit";
import { instancedMaterial } from "../materials";
import { PALETTE } from "../style/palette";
import type { Vec3Like } from "../types";
import { RING_RADIUS } from "./rings";

/** Badges the pool holds. A request beyond it is ignored. */
export const WARNING_CAPACITY = 32;
/** The badge floats this far above the point it is given. */
export const WARNING_LIFT = 0.42;
export const WARNING_BOB = 0.04;
export const WARNING_BOB_HZ = 3;
/** World radius of the badge disc. */
export const WARNING_RADIUS = 0.16;
/** Seconds of the pop-in: scale 0 to 1.2 to 1. */
export const WARNING_POP_SECONDS = 0.2;
const POP_PEAK = 1.2;
const POP_PEAK_AT = 0.12;
const RING_GAP = 0.03;
/**
 * When the same id also has a ring, the badge sits this far from the point along the camera's up vector: ring radius
 * + badge radius + the bob + a gap, so the two never overlap on screen at any phase of the bob.
 */
export const WARNING_RING_OFFSET = RING_RADIUS + WARNING_RADIUS + WARNING_BOB + RING_GAP;
/** Draw order: the badge after the rings (the ring pool uses 20). */
export const WARNING_RENDER_ORDER = 21;

/** Scale of a badge that was set `age` seconds ago. */
export function warningScale(age: number): number {
  if (age <= 0) return 0;
  if (age < POP_PEAK_AT) {
    const x = age / POP_PEAK_AT;
    return POP_PEAK * x * (2 - x);
  }
  if (age < WARNING_POP_SECONDS) {
    const x = (age - POP_PEAK_AT) / (WARNING_POP_SECONDS - POP_PEAK_AT);
    return POP_PEAK + (1 - POP_PEAK) * x;
  }
  return 1;
}

/** The disc stands on its edge (faces +z, the way a camera-facing instance looks) with a "!" on the front. */
function badgeGeometry(kit: RendererKit): BufferGeometry {
  return kit.geometries.get("overlay:warning-badge", () =>
    bakeParts([
      {
        shape: {
          kind: "cylinder",
          radiusTop: WARNING_RADIUS,
          radiusBottom: WARNING_RADIUS,
          height: 0.03,
          radialSegments: 24,
        },
        color: PALETTE.warning,
        rotation: [Math.PI / 2, 0, 0],
      },
      {
        shape: { kind: "capsule", radius: 0.022, length: 0.11, capSegments: 3, radialSegments: 8 },
        color: PALETTE.white,
        position: [0, 0.04, 0.02],
      },
      {
        shape: { kind: "sphere", radius: 0.026, widthSegments: 10, heightSegments: 8 },
        color: PALETTE.white,
        position: [0, -0.075, 0.02],
        scale: [1, 1, 0.6],
      },
    ]),
  );
}

const scratchMatrix = new Matrix4();
const scratchPosition = new Vector3();
const scratchScale = new Vector3();
const scratchUp = new Vector3();

/** The pool of warning badges: one InstancedMesh, one draw call. */
export interface WarningPool {
  readonly mesh: InstancedMesh;
  readonly count: number;
  /** Adds or moves. A new id when the pool is full is ignored (returns false). */
  set(id: string, at: Vec3Like, ringed: boolean): boolean;
  /** Tells the badge whether the same id has a ring now (it then sits clear of it). */
  setRinged(id: string, ringed: boolean): void;
  remove(id: string): void;
  clear(): void;
  /** Writes the instance matrices at kit time `time`. Allocates nothing. */
  update(time: number, cameraRotation: Quaternion): void;
  dispose(): void;
}

export function createWarningPool(kit: RendererKit): WarningPool {
  const mesh = new InstancedMesh(
    badgeGeometry(kit),
    instancedMaterial(kit.materials, kit.materials.unlit),
    WARNING_CAPACITY,
  );
  mesh.name = "overlay-warnings";
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = WARNING_RENDER_ORDER;

  const positions = new Float32Array(WARNING_CAPACITY * 3);
  // Seconds of kit time in double precision: hours of play keep the pop-in exact.
  const starts = new Float64Array(WARNING_CAPACITY);
  const ringed = new Uint8Array(WARNING_CAPACITY);
  const slots = new Map<string, number>();
  const ids: string[] = [];

  return {
    mesh,
    get count() {
      return ids.length;
    },
    set(id, at, withRing) {
      let slot = slots.get(id);
      if (slot === undefined) {
        if (ids.length >= WARNING_CAPACITY) return false;
        slot = ids.length;
        ids.push(id);
        slots.set(id, slot);
        starts[slot] = kit.time.value;
        mesh.count = ids.length;
      }
      positions[slot * 3] = at.x;
      positions[slot * 3 + 1] = at.y;
      positions[slot * 3 + 2] = at.z;
      ringed[slot] = withRing ? 1 : 0;
      return true;
    },
    setRinged(id, withRing) {
      const slot = slots.get(id);
      if (slot !== undefined) ringed[slot] = withRing ? 1 : 0;
    },
    remove(id) {
      const slot = slots.get(id);
      if (slot === undefined) return;
      const last = ids.length - 1;
      const lastId = ids[last];
      if (lastId !== undefined && slot !== last) {
        positions.copyWithin(slot * 3, last * 3, last * 3 + 3);
        starts[slot] = starts[last] ?? 0;
        ringed[slot] = ringed[last] ?? 0;
        ids[slot] = lastId;
        slots.set(lastId, slot);
      }
      ids.pop();
      slots.delete(id);
      mesh.count = ids.length;
    },
    clear() {
      ids.length = 0;
      slots.clear();
      mesh.count = 0;
    },
    update(time, cameraRotation) {
      // The bob moves every badge every frame, so any live badge means an upload (of the live part only).
      if (ids.length === 0) return;
      scratchUp.set(0, 1, 0).applyQuaternion(cameraRotation);
      const bob = Math.sin(2 * Math.PI * WARNING_BOB_HZ * time) * WARNING_BOB;
      for (let i = 0; i < ids.length; i += 1) {
        const age = time - (starts[i] ?? 0);
        scratchPosition.set(
          positions[i * 3] ?? 0,
          positions[i * 3 + 1] ?? 0,
          positions[i * 3 + 2] ?? 0,
        );
        if (ringed[i] === 1) {
          scratchPosition.addScaledVector(scratchUp, WARNING_RING_OFFSET + bob);
        } else {
          scratchPosition.y += WARNING_LIFT + bob;
        }
        scratchScale.setScalar(warningScale(age));
        scratchMatrix.compose(scratchPosition, cameraRotation, scratchScale);
        mesh.setMatrixAt(i, scratchMatrix);
      }
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, ids.length * 16);
      mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      mesh.removeFromParent();
      mesh.dispose();
    },
  };
}
