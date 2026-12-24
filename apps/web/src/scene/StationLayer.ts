// What the stations show from the snapshot state: stack counts, heat glow, and the ambient loops
// (cooking, smoke, fire) with their sound. Called after each applied snapshot, never per frame;
// every renderer call is made only on a change.
import {
  setHeatActive,
  setStackCounts,
  type FxLoopHandle,
  type FxSystem,
  type LevelView,
  type RendererKit,
} from "@kc/game-renderer";
import type { Object3D } from "three";
import type { LoopName } from "../audio";
import type { EntityView, StationView } from "../game/entityView";
import { activeLoops, diffLoops, type LoopSpec } from "../game/view/ambientLoops";

/** Station types whose model shows a plate and/or bowl count. */
const STACK_TYPES: ReadonlySet<string> = new Set([
  "plate-stack",
  "bowl-stack",
  "sink",
  "dirty-return",
]);

const NO_LOOPS: ReadonlyMap<string, LoopSpec> = new Map();
/** Duration (s) of the trash bin lid flip-open and bounce-shut animation. */
const TRASH_ANIM_SECONDS = 0.45;
const TRASH_OPEN_ANGLE = -1.05;

/** A trash lid on the move: the lid in the scene and the one in the station's outline proxy. */
interface LidSwing {
  elapsed: number;
  readonly lids: readonly Object3D[];
}

function trashLidAngle(elapsed: number): number {
  const t = Math.min(1, Math.max(0, elapsed / TRASH_ANIM_SECONDS));
  if (t < 0.3) {
    // Fast swing open (ease-out quadratic).
    const u = t / 0.3;
    return TRASH_OPEN_ANGLE * (1 - (1 - u) * (1 - u));
  }
  if (t < 0.8) {
    // Snap shut (ease-in-out).
    const u = (t - 0.3) / 0.5;
    return TRASH_OPEN_ANGLE * (1 - u * u * (3 - 2 * u));
  }
  // Small settle bounce.
  const u = (t - 0.8) / 0.2;
  return -0.14 * Math.sin(u * Math.PI);
}

export class StationLayer {
  private readonly levelView: LevelView;
  private readonly fx: FxSystem;
  private readonly sound: (key: string, name: LoopName | null) => void;
  private readonly kit: Pick<RendererKit, "reducedMotion">;
  /** The counts last shown per stack station, as "plates/bowls". */
  private readonly stacks = new Map<number, string>();
  private readonly heat = new Map<number, boolean>();
  private loops: ReadonlyMap<string, LoopSpec> = NO_LOOPS;
  private readonly handles = new Map<string, FxLoopHandle>();
  private readonly swings = new Map<number, LidSwing>();
  private burning = 0;
  private flames = 1;
  private disposed = false;

  constructor(
    levelView: LevelView,
    fx: FxSystem,
    sound: (key: string, name: LoopName | null) => void,
    kit: Pick<RendererKit, "reducedMotion"> = { reducedMotion: false },
  ) {
    this.levelView = levelView;
    this.fx = fx;
    this.sound = sound;
    this.kit = kit;
  }

  /** How many stations burn: they share the smoke and the sparks of fires with the burning floor (floorFlames.ts). */
  get fires(): number {
    return this.burning;
  }

  /** How strongly their fires smoke and spark from now on (0..1). */
  setFlames(intensity: number): void {
    this.flames = intensity;
    for (const spec of this.loops.values()) {
      if (spec.fx === "flames") this.handles.get(spec.id)?.setIntensity(intensity);
    }
  }

  sync(view: EntityView): void {
    if (this.disposed) return;
    const next = activeLoops(view);
    for (const s of view.stations.values()) {
      if (STACK_TYPES.has(s.type)) this.showStack(s);
      if (s.type === "stove") this.showHeat(s.id, next.has(`cook:${s.id}`));
      else if (s.type === "grill") this.showHeat(s.id, view.onStation(s.id) !== null);
    }
    const { start, stop } = diffLoops(this.loops, next);
    for (const spec of stop) this.stopLoop(spec);
    for (const spec of start) this.startLoop(spec);
    this.loops = next;
  }

  /**
   * Plays the lid flip animation on a trash station when an item is dropped into it (not under reduced
   * motion). The outline proxy's lid turns too, so the target highlight follows the open lid.
   */
  triggerTrash(stationId: number): void {
    if (this.disposed || this.kit.reducedMotion) return;
    const running = this.swings.get(stationId);
    if (running !== undefined) {
      running.elapsed = 0;
      return;
    }
    const lids: Object3D[] = [];
    for (const model of [
      this.levelView.station(stationId),
      this.levelView.stationProxy(stationId),
    ]) {
      const lid = model.getObjectByName("lid");
      if (lid !== undefined) lids.push(lid);
    }
    this.swings.set(stationId, { elapsed: 0, lids });
  }

  /** Per frame: advances any active trash-lid animations; reduced motion shuts the lids at once. */
  update(dt: number): void {
    if (this.disposed || this.swings.size === 0) return;
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    for (const [id, swing] of this.swings) {
      swing.elapsed += step;
      const done = this.kit.reducedMotion || swing.elapsed >= TRASH_ANIM_SECONDS;
      const angle = done ? 0 : trashLidAngle(swing.elapsed);
      for (const lid of swing.lids) lid.rotation.x = angle;
      if (done) this.swings.delete(id);
    }
  }

  /** Stops every loop and its sound. */
  dispose(): void {
    if (this.disposed) return;
    for (const spec of this.loops.values()) this.stopLoop(spec);
    this.loops = NO_LOOPS;
    this.swings.clear();
    this.disposed = true;
  }

  private showStack(s: StationView): void {
    const shown = `${s.plates}/${s.bowls}`;
    if (this.stacks.get(s.id) === shown) return;
    this.stacks.set(s.id, shown);
    setStackCounts(this.levelView.station(s.id), { plates: s.plates, bowls: s.bowls });
  }

  private showHeat(id: number, active: boolean): void {
    if (this.heat.get(id) === active) return;
    this.heat.set(id, active);
    setHeatActive(this.levelView.station(id), active);
  }

  private startLoop(spec: LoopSpec): void {
    if (spec.fx !== null) {
      const handle = this.fx.loop(spec.fx, this.levelView.station(spec.stationId));
      this.handles.set(spec.id, handle);
      if (spec.fx === "flames") {
        this.burning += 1;
        if (this.flames !== 1) handle.setIntensity(this.flames);
      }
    }
    if (spec.sound !== null) this.sound(spec.id, spec.sound);
  }

  private stopLoop(spec: LoopSpec): void {
    this.handles.get(spec.id)?.stop();
    this.handles.delete(spec.id);
    if (spec.fx === "flames") this.burning -= 1;
    if (spec.sound !== null) this.sound(spec.id, null);
  }
}
