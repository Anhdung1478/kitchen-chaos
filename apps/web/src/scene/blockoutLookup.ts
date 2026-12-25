// A SceneLookup from the grid alone (no level view): a box proxy per station for the outline, anchors
// at the counter top, and no item objects. The kitchen scene's level-view lookup takes over from it.
import type { LevelRuntime } from "@kc/game-core";
import { DIMENSIONS } from "@kc/game-renderer";
import { BoxGeometry, Mesh, MeshBasicMaterial, type Vector3 } from "three";
import type { SceneLookup } from "./sceneLookup";

/** Height of a blockout progress ring above the counter top. */
const RING_LIFT = 0.55;

export interface BlockoutLookup extends SceneLookup {
  dispose(): void;
}

export function createBlockoutLookup(level: LevelRuntime): BlockoutLookup {
  const geometry = new BoxGeometry(
    DIMENSIONS.stationFootprint,
    DIMENSIONS.counterTop,
    DIMENSIONS.stationFootprint,
  );
  const material = new MeshBasicMaterial();
  const proxies = new Map<number, Mesh>();
  const tile = (id: number) => level.stations[id - 1] ?? null;
  return {
    stationProxy(id) {
      const cached = proxies.get(id);
      if (cached !== undefined) return cached;
      const s = tile(id);
      if (s === null) return null;
      const proxy = new Mesh(geometry, material);
      proxy.name = `station-proxy:${id}`;
      proxy.position.set(s.x + 0.5, DIMENSIONS.counterTop / 2, s.y + 0.5);
      proxy.matrixAutoUpdate = false;
      proxy.updateMatrix();
      proxy.updateMatrixWorld(true);
      proxies.set(id, proxy);
      return proxy;
    },
    itemObject: () => null,
    itemAnchor(id, out: Vector3) {
      const s = tile(id);
      if (s === null) return false;
      out.set(s.x + 0.5, DIMENSIONS.counterTop, s.y + 0.5);
      return true;
    },
    ringAnchor(id, out: Vector3) {
      const s = tile(id);
      if (s === null) return false;
      out.set(s.x + 0.5, DIMENSIONS.counterTop + RING_LIFT, s.y + 0.5);
      return true;
    },
    // Blocks show no dishes: a count hangs over the middle of its station.
    pileTop(id, _kind, out: Vector3) {
      const s = tile(id);
      if (s === null) return false;
      out.set(s.x + 0.5, DIMENSIONS.counterTop, s.y + 0.5);
      return true;
    },
    pileCount: () => null,
    dispose() {
      proxies.clear();
      geometry.dispose();
      material.dispose();
    },
  };
}
