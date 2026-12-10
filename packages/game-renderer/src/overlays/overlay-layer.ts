import { Group, Quaternion, type Camera } from "three";
import type { RendererKit } from "../kit";
import type { Vec3Like } from "../types";
import { createRingPool, type RingState } from "./rings";
import { createWarningPool } from "./warning";

const EMPTY_RING: RingState = { kind: "cook", progress: 0 };

export interface OverlayLayer {
  /** Add to the scene root (identity transform). Two draw calls whatever the number of rings and badges. */
  readonly root: Group;
  /** A null `at` removes the ring. A new id when 64 rings exist is ignored. */
  setRing(id: string, at: Vec3Like | null, state?: RingState): void;
  /** The "!" badge. A null `at` removes it. A new id when 32 badges exist is ignored. */
  setWarning(id: string, at: Vec3Like | null): void;
  clear(): void;
  dispose(): void;
}

export function createOverlayLayer(kit: RendererKit): OverlayLayer {
  const rings = createRingPool(kit);
  const warnings = createWarningPool(kit);
  const root = new Group();
  root.name = "overlay-layer";
  root.add(rings.mesh, warnings.mesh);
  // Until the first update with a camera, rings face +z: the direction a camera at identity looks from.
  const rotation = new Quaternion();

  const release = kit.own({
    update(_dt: number, camera: Camera | null) {
      if (camera !== null) camera.getWorldQuaternion(rotation);
      rings.update(rotation);
      warnings.update(kit.time.value, rotation);
    },
    dispose() {
      rings.dispose();
      warnings.dispose();
      root.removeFromParent();
    },
  });

  return {
    root,
    setRing(id, at, state) {
      if (at === null) rings.remove(id);
      else rings.set(id, at, state ?? EMPTY_RING);
    },
    setWarning(id, at) {
      if (at === null) warnings.remove(id);
      else warnings.set(id, at);
    },
    clear() {
      rings.clear();
      warnings.clear();
    },
    dispose() {
      release();
      rings.dispose();
      warnings.dispose();
      root.removeFromParent();
    },
  };
}
