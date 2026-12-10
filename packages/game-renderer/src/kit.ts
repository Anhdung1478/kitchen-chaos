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
  setQuality(quality: QualityLevel): void;
  onQualityChange(listener: (quality: QualityLevel) => void): () => void;
  /** Used by create* functions: the kit updates and disposes the resource; the returned function un-tracks it. */
  own(resource: KitResource): () => void;
  /** Advances time and every owned resource (fx, text, overlays, highlight, level views, water). Call once per frame. */
  update(dt: number, camera: Camera | null): void;
  /** Disposes owned resources, then every cached geometry, material and template. Idempotent. */
  dispose(): void;
}

/** Registers a blockout model for every key in ALL_MODEL_KEYS, then every built-in generator (replace: true). */
export function createRendererKit(options?: { readonly quality?: QualityLevel }): RendererKit {
  const materials = createMaterialLibrary();
  const geometries = createGeometryCache();
  const registry = createModelRegistry(() => kit, { blockout: createBlockout });
  const owned: KitResource[] = [];
  const listeners = new Set<(quality: QualityLevel) => void>();
  let quality: QualityLevel = options?.quality ?? "high";
  let disposed = false;

  const kit: RendererKit = {
    registry,
    materials,
    geometries,
    get quality() {
      return quality;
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
    own(resource) {
      if (disposed) throw new Error("RendererKit: own() after dispose()");
      owned.push(resource);
      return () => {
        const index = owned.indexOf(resource);
        if (index >= 0) owned.splice(index, 1);
      };
    },
    update(dt, camera) {
      materials.time.value += dt;
      for (const resource of [...owned]) resource.update?.(dt, camera);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      let failed = false;
      let firstError: unknown;
      // Resources go first: they may still use geometries and materials while disposing. One that throws
      // must not stop the others.
      for (let i = owned.length - 1; i >= 0; i -= 1) {
        try {
          owned[i]?.dispose();
        } catch (error) {
          if (!failed) firstError = error;
          failed = true;
        }
      }
      owned.length = 0;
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
