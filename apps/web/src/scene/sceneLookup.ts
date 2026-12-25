// How the scene's label and highlight layer finds the 3D things a prompt is about, whichever level
// view is mounted: the blockout's (registered by TargetLayer at priority 0) or the renderer's
// LevelView with the item layer (registered by the kitchen scene at a higher priority).
import type { ContainerKind } from "@kc/game-content";
import { getStackCounts, stackPoint, type LevelView } from "@kc/game-renderer";
import type { Object3D, Vector3 } from "three";

export interface SceneLookup {
  /** The outline mesh for a station (LevelView.stationProxy); null when there is none. */
  stationProxy(id: number): Object3D | null;
  /** The object drawn for an item (ItemLayer.objectFor); null while not built. */
  itemObject(id: number): Object3D | null;
  /**
   * Writes the world point where an item placed on the station sits (LevelView.itemAnchor) into
   * `out`; false (and `out` untouched) for a station the level does not have.
   */
  itemAnchor(id: number, out: Vector3): boolean;
  /** Writes the world point of the station's progress ring (LevelView.ringAnchor); false if unknown. */
  ringAnchor(id: number, out: Vector3): boolean;
  /**
   * Writes the world point just above the station's pile of clean dishes of that kind as it is drawn now
   * (stackPoint); false when no such dish is seen there, a dish that is still on its way included.
   */
  pileTop(id: number, kind: ContainerKind, out: Vector3): boolean;
  /**
   * How many clean dishes of that kind are drawn on the station's pile now, one on its way not
   * included; null where no pile is drawn.
   */
  pileCount(id: number, kind: ContainerKind): number | null;
}

interface Registration {
  readonly lookup: SceneLookup;
  readonly priority: number;
}

const registrations: Registration[] = [];
let current: SceneLookup | null = null;
let version = 0;

function pick(): void {
  let best: Registration | null = null;
  for (const r of registrations) if (best === null || r.priority >= best.priority) best = r;
  const next = best?.lookup ?? null;
  if (next !== current) {
    current = next;
    version += 1;
  }
}

/**
 * Makes `lookup` available; the highest priority wins (the latest among equals). Returns the
 * function that takes it back.
 */
export function registerSceneLookup(lookup: SceneLookup, priority: number): () => void {
  const r: Registration = { lookup, priority };
  registrations.push(r);
  pick();
  return () => {
    const i = registrations.indexOf(r);
    if (i >= 0) registrations.splice(i, 1);
    pick();
  };
}

/** The lookup in use, or null when no scene is mounted. */
export function sceneLookup(): SceneLookup | null {
  return current;
}

/** Grows whenever the lookup in use changes (resolved objects must be looked up again). */
export function sceneLookupVersion(): number {
  return version;
}

/**
 * The lookup of the renderer's level view and the item layer, for the kitchen scene to register
 * (priority 1) once both exist: `registerSceneLookup(levelViewLookup(levelView, (id) =>
 * items.objectFor(id)), 1)`, and the returned function called on unmount.
 */
export function levelViewLookup(
  levelView: Pick<LevelView, "layout" | "station" | "stationProxy" | "itemAnchor" | "ringAnchor">,
  objectFor: (itemId: number) => Object3D | null,
): SceneLookup {
  // The level view throws for a station it does not have; the lookup reports it instead.
  const known = new Set(levelView.layout.stations.map((s) => s.id));
  return {
    stationProxy: (id) => (known.has(id) ? levelView.stationProxy(id) : null),
    itemObject: objectFor,
    itemAnchor(id, out) {
      if (!known.has(id)) return false;
      levelView.itemAnchor(id, out);
      return true;
    },
    ringAnchor(id, out) {
      if (!known.has(id)) return false;
      levelView.ringAnchor(id, out);
      return true;
    },
    pileTop(id, kind, out) {
      if (!known.has(id)) return false;
      const model = levelView.station(id);
      const counts = getStackCounts(model);
      if (counts === null || (kind === "plate" ? counts.plates : counts.bowls) === 0) return false;
      return stackPoint(model, kind, out) !== null;
    },
    pileCount(id, kind) {
      const counts = known.has(id) ? getStackCounts(levelView.station(id)) : null;
      return counts === null ? null : kind === "plate" ? counts.plates : counts.bowls;
    },
  };
}
