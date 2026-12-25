// The local chef's target, per frame: the prompt from game-core's promptFor (recomputed only when
// the snapshot or the chef moved), published to the target store (which notifies only on change),
// the target outlined by this kit's one highlight, then the world-anchored labels projected.
import type { Target } from "@kc/game-core";
import {
  createTargetHighlight,
  setStackCounts,
  type RendererKit,
  type SlotIndex,
  type TargetHighlight,
} from "@kc/game-renderer";
import type { Camera, Object3D } from "three";
import type { MatchRuntime } from "../game/runtime";
import { useTargetStore } from "../state/target";
import { anchors } from "./anchors";
import { createBlockoutLookup, type BlockoutLookup } from "./blockoutLookup";
import { PromptTracker } from "./promptTracker";
import { registerSceneLookup, sceneLookup, sceneLookupVersion } from "./sceneLookup";

/** Stations whose model shows a stack: their proxy gets the live counts before it is outlined. */
const STACK_TYPES: ReadonlySet<string> = new Set([
  "plate-stack",
  "bowl-stack",
  "sink",
  "dirty-return",
  "dish-rack",
]);

function sameTarget(a: Target | null, b: Target | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind === "station") return b.kind === "station" && a.stationId === b.stationId;
  return b.kind === "floorItem" && a.itemId === b.itemId;
}

export class TargetDriver {
  readonly highlight: TargetHighlight;
  private readonly runtime: MatchRuntime;
  private readonly tracker: PromptTracker;
  private readonly blockout: BlockoutLookup;
  private readonly unregister: () => void;
  private readonly unsubscribe: () => void;
  /** The target the highlight shows, and the lookup version it was resolved with. */
  private aimed: Target | null = null;
  private version = -1;
  private object: Object3D | null = null;
  private plates = -1;
  private bowls = -1;

  /**
   * Creates the highlight (added under `parent`, which has an identity transform) in the local
   * slot's colour, and registers the blockout lookup at priority 0 (the kitchen scene's LevelView
   * lookup overrides it).
   */
  constructor(kit: RendererKit, runtime: MatchRuntime, parent: Object3D) {
    this.runtime = runtime;
    this.highlight = createTargetHighlight(kit);
    parent.add(this.highlight.root);
    if (runtime.mySlot >= 0 && runtime.mySlot <= 3) {
      this.highlight.setSlot(runtime.mySlot as SlotIndex);
    }
    this.blockout = createBlockoutLookup(runtime.level);
    this.unregister = registerSceneLookup(this.blockout, 0);
    this.tracker = new PromptTracker(runtime);
    this.unsubscribe = runtime.subscribe({ onApplied: () => this.tracker.invalidate() });
  }

  frame(camera: Camera, size: { width: number; height: number }): void {
    const prompt = this.tracker.update();
    useTargetStore.getState().set(prompt);
    useTargetStore.getState().aim(this.tracker.throwTaker);
    this.aim(prompt?.target ?? null);
    anchors.project(camera, size);
  }

  dispose(): void {
    this.unsubscribe();
    this.highlight.dispose();
    this.unregister();
    this.blockout.dispose();
    useTargetStore.getState().set(null);
    useTargetStore.getState().aim(null);
  }

  /**
   * Points the highlight at `target`. The object is resolved again only when the target or the
   * lookup changed, or while it is still missing (a floor item whose model is loading).
   */
  private aim(target: Target | null): void {
    const version = sceneLookupVersion();
    const same = sameTarget(this.aimed, target) && this.version === version;
    if (same && (target === null || this.object !== null)) {
      if (target?.kind === "station") this.syncStack(target.stationId, this.object);
      return;
    }
    const lookup = sceneLookup();
    let object: Object3D | null = null;
    if (target !== null && lookup !== null) {
      object =
        target.kind === "station"
          ? lookup.stationProxy(target.stationId)
          : lookup.itemObject(target.itemId);
    }
    if (!same) {
      this.plates = -1;
      this.bowls = -1;
    }
    if (target?.kind === "station") this.syncStack(target.stationId, object);
    if (!same || object !== this.object) this.highlight.setTarget(object);
    this.aimed = target;
    this.version = version;
    this.object = object;
  }

  /** Shows the station's live stack counts on its proxy (only when they changed). */
  private syncStack(stationId: number, object: Object3D | null): void {
    const station = this.runtime.view.stations.get(stationId);
    if (object === null || station === undefined || !STACK_TYPES.has(station.type)) return;
    if (station.plates === this.plates && station.bowls === this.bowls) return;
    this.plates = station.plates;
    this.bowls = station.bowls;
    setStackCounts(object, { plates: station.plates, bowls: station.bowls });
  }
}
