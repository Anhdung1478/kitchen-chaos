import type { Camera } from "three";
import { createBlockout } from "./blockout";
import { BUILTIN_REGISTRARS } from "./builtins";
import { createGeometryCache, type GeometryCache } from "./geometry";
import { ALL_MODEL_KEYS, parseModelKey } from "./keys";
import { createMaterialLibrary, type MaterialLibrary } from "./materials";
import { createModelRegistry, type ModelRegistry } from "./registry";
import type { QualityLevel } from "./types";

export interface KitResource {
  update?(dt: number, camera: Camera | null): void;
  dispose(): void;
}

export interface RendererKit {
  readonly registry: ModelRegistry;
  readonly materials: MaterialLibrary;
  readonly geometries: GeometryCache;
  readonly quality: QualityLevel;
  /** Same object as materials.time. */
  readonly time: { value: number };
  readonly disposed: boolean;
  /** Whether looping decorative motion (twinkle, sway, water, steam) is held still. Off by default. */
  readonly reducedMotion: boolean;
  setQuality(quality: QualityLevel): void;
  onQualityChange(listener: (quality: QualityLevel) => void): () => void;
  /**
   * Turns reduced motion on or off. While on, environments and looping decorative effects hold a steady, pleasant
   * frame; gameplay effects (burning smoke, progress, score pop-ups) are not affected, and a fire burns on with its
   * flames held still and no sparks. The gangplank's rock and
   * lamp blink keep animating too: they are gameplay signals (2 Hz, below the flash threshold).
   */
  setReducedMotion(on: boolean): void;
  onReducedMotionChange(listener: (on: boolean) => void): () => void;
  /** Used by create* functions: the kit updates and disposes the resource; the returned function un-tracks it. */
  own(resource: KitResource): () => void;
  /** Advances time and every owned resource (fx, text, overlays, highlight, level views, water). Call once per frame. */
  update(dt: number, camera: Camera | null): void;
  /** Disposes owned resources, then every cached geometry, material and template. Idempotent. */
  dispose(): void;
}

/** Registers a blockout model for every key in ALL_MODEL_KEYS, then every built-in generator (replace: true). */
export function createRendererKit(options?: {
  readonly quality?: QualityLevel;
  readonly reducedMotion?: boolean;
}): RendererKit {
  const materials = createMaterialLibrary();
  const geometries = createGeometryCache();
  const registry = createModelRegistry(() => kit, { blockout: createBlockout });
  // Copy-on-write: own() and un-tracking replace the array, so update() can walk the current one with no copy per
  // frame, and a resource removed or added during an update does not disturb the walk.
  let owned: readonly KitResource[] = [];
  const listeners = new Set<(quality: QualityLevel) => void>();
  let quality: QualityLevel = options?.quality ?? "high";
  const motionListeners = new Set<(on: boolean) => void>();
  let reducedMotion = options?.reducedMotion ?? false;
  let disposed = false;

  const kit: RendererKit = {
    registry,
    materials,
    geometries,
    get quality() {
      return quality;
    },
    get reducedMotion() {
      return reducedMotion;
    },
    time: materials.time,
    get disposed() {
      return disposed;
    },
    setQuality(next) {
      if (next === quality) return;
      quality = next;
      for (const listener of [...listeners]) listener(next);
    },
    onQualityChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setReducedMotion(on) {
      if (on === reducedMotion) return;
      reducedMotion = on;
      for (const listener of [...motionListeners]) listener(on);
    },
    onReducedMotionChange(listener) {
      motionListeners.add(listener);
      return () => {
        motionListeners.delete(listener);
      };
    },
    own(resource) {
      if (disposed) throw new Error("RendererKit: own() after dispose()");
      owned = [...owned, resource];
      return () => {
        if (owned.includes(resource)) owned = owned.filter((r) => r !== resource);
      };
    },
    update(dt, camera) {
      materials.time.value += dt;
      const list = owned;
      for (let i = 0; i < list.length; i += 1) list[i]?.update?.(dt, camera);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      let failed = false;
      let firstError: unknown;
      // Resources go first: they may still use geometries and materials while disposing. One that throws
      // must not stop the others.
      const list = owned;
      for (let i = list.length - 1; i >= 0; i -= 1) {
        try {
          list[i]?.dispose();
        } catch (error) {
          if (!failed) firstError = error;
          failed = true;
        }
      }
      owned = [];
      registry.clearTemplates();
      geometries.dispose();
      materials.dispose();
      if (failed) throw firstError;
    },
  };

  for (const key of ALL_MODEL_KEYS) {
    const family = parseModelKey(key)?.family;
    registry.register(key, createBlockout, {
      mode: family === "chef" || family === "env" ? "fresh" : "template",
    });
  }
  for (const registrar of BUILTIN_REGISTRARS) registrar(registry);
  return kit;
}
