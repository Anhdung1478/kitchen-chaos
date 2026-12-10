import { Group, Quaternion, type Camera } from "three";
import type { RendererKit } from "../kit";
import type { Vec3Like } from "../types";
import { warnInDevelopment } from "./dev-warning";
import { createRingPool, RING_CAPACITY, type RingState } from "./rings";
import { createWarningPool, WARNING_CAPACITY } from "./warning";

const EMPTY_RING: RingState = { kind: "cook", progress: 0 };

export interface OverlayLayer {
  /** Add to the scene root (identity transform). Two draw calls whatever the number of rings and badges. */
  readonly root: Group;
  /** A null `at` removes the ring. A new id when 64 rings exist is ignored. */
  /** Live rings and badges. */
  readonly count: { readonly rings: number; readonly warnings: number };
  /** What the pools hold (64 and 32). A request beyond it is dropped, with one development warning. */
  readonly capacity: { readonly rings: number; readonly warnings: number };
  setRing(id: string, at: Vec3Like | null, state?: RingState): void;
  /** The "!" badge. With a ring of the same id it floats clear of the ring. A null `at` removes it. A new id when 32 badges exist is ignored. */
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

  let warnedRings = false;
  let warnedWarnings = false;

  return {
    root,
    count: {
      get rings() {
        return rings.count;
      },
      get warnings() {
        return warnings.count;
      },
    },
    capacity: { rings: RING_CAPACITY, warnings: WARNING_CAPACITY },
    setRing(id, at, state) {
      if (at === null) rings.remove(id);
      else if (!rings.set(id, at, state ?? EMPTY_RING) && !warnedRings) {
        warnedRings = true;
        warnInDevelopment(`overlay layer is full (${RING_CAPACITY} rings): ring "${id}" dropped`);
      }
      warnings.setRinged(id, rings.has(id));
    },
    setWarning(id, at) {
      if (at === null) warnings.remove(id);
      else if (!warnings.set(id, at, rings.has(id)) && !warnedWarnings) {
        warnedWarnings = true;
        warnInDevelopment(
          `overlay layer is full (${WARNING_CAPACITY} badges): badge "${id}" dropped`,
        );
      }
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
