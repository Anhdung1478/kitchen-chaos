// What the stations show from the snapshot state: stack counts, heat glow, and the ambient loops
// (cooking, smoke, fire) with their sound. Called after each applied snapshot; every renderer call is
// made only on a change. Per frame only what moves: a trash lid, and a washed dish on its way from the
// sink to the rack beside it.
import type { ContainerKind } from "@kc/game-content";
import {
  setArrivingDish,
  setHeatActive,
  setStackCounts,
  stackPoint,
  type FxLoopHandle,
  type FxSystem,
  type LevelView,
  type RendererKit,
} from "@kc/game-renderer";
import { Vector3, type Object3D } from "three";
import type { LoopName } from "../audio";
import type { EntityView, StationView } from "../game/entityView";
import { activeLoops, diffLoops, type LoopSpec } from "../game/view/ambientLoops";

/** Station types whose model shows a plate and/or bowl count. */
const STACK_TYPES: ReadonlySet<string> = new Set([
  "plate-stack",
  "bowl-stack",
  "sink",
  "dirty-return",
  "dish-rack",
]);

/** How long a washed dish is on its way to the rack, and how high it jumps over the straight line (tiles). */
export const HOP_SECONDS = 0.45;
export const HOP_HEIGHT = 0.45;

const NO_LOOPS: ReadonlyMap<string, LoopSpec> = new Map();
/** Duration (s) of the trash bin lid flip-open and bounce-shut animation. */
const TRASH_ANIM_SECONDS = 0.45;
const TRASH_OPEN_ANGLE = -1.05;

/** A trash lid on the move: the lid in the scene and the one in the station's outline proxy. */
interface LidSwing {
  elapsed: number;
  readonly lids: readonly Object3D[];
}

interface Counts {
  readonly plates: number;
  readonly bowls: number;
}

/** A washed dish on its way: the rack counts it once it is there. */
interface Hop {
  readonly kind: ContainerKind;
  readonly from: Vector3;
  readonly to: Vector3;
  readonly landed: Counts;
  elapsed: number;
}

/** The kind of the one dish that `now` has more than `before`; null for any other change. */
function oneMore(before: Counts, now: Counts): ContainerKind | null {
  const plates = now.plates - before.plates;
  const bowls = now.bowls - before.bowls;
  if (plates === 1 && bowls === 0) return "plate";
  return plates === 0 && bowls === 1 ? "bowl" : null;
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
  /** The counts of each stack station as of the last sync. */
  private readonly stacks = new Map<number, Counts>();
  private readonly hops = new Map<number, Hop>();
  /** The dirty dishes each sink had at the last sync. */
  private readonly basins = new Map<number, Counts>();
  private readonly at = new Vector3();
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
      if (STACK_TYPES.has(s.type)) this.showStack(s, view);
      if (s.type === "stove") this.showHeat(s.id, next.has(`cook:${s.id}`));
      else if (s.type === "grill") this.showHeat(s.id, view.onStation(s.id) !== null);
    }
    for (const s of view.stations.values()) {
      if (s.type === "sink") this.basins.set(s.id, { plates: s.plates, bowls: s.bowls });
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

  /** Per frame: moves the trash lids and the washed dishes; reduced motion ends both at once. */
  update(dt: number): void {
    if (this.disposed || (this.swings.size === 0 && this.hops.size === 0)) return;
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    for (const [id, hop] of this.hops) {
      hop.elapsed += step;
      if (this.kit.reducedMotion || hop.elapsed >= HOP_SECONDS) this.land(id, hop.landed);
      else this.drawHop(id, hop);
    }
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
    for (const [id, hop] of this.hops) this.land(id, hop.landed);
    this.disposed = true;
  }

  private showStack(s: StationView, view: EntityView): void {
    const before = this.stacks.get(s.id);
    if (before?.plates === s.plates && before.bowls === s.bowls) return;
    const now: Counts = { plates: s.plates, bowls: s.bowls };
    this.stacks.set(s.id, now);
    if (s.type === "dish-rack" && before !== undefined && !this.kit.reducedMotion) {
      const washed = oneMore(before, now);
      if (washed !== null && this.startHop(s, view, washed, before, now)) return;
    }
    this.land(s.id, now);
  }

  /**
   * Lets the dish just washed jump from the sink beside the rack onto its pile; false when it cannot, or
   * when no dish left the sink: then a chef has put a clean one back.
   */
  private startHop(
    rack: StationView,
    view: EntityView,
    kind: ContainerKind,
    before: Counts,
    landed: Counts,
  ): boolean {
    let sink: StationView | null = null;
    for (const s of view.stations.values()) {
      if (s.type === "sink" && Math.abs(s.x - rack.x) + Math.abs(s.y - rack.y) === 1) sink = s;
    }
    if (sink === null) return false;
    const dishes = kind === "plate" ? "plates" : "bowls";
    if ((this.basins.get(sink.id)?.[dishes] ?? 0) <= sink[dishes]) return false;
    // A dish still on its way is there first.
    this.land(rack.id, before);
    const from = stackPoint(this.levelView.station(sink.id), kind);
    const to = stackPoint(this.levelView.station(rack.id), kind);
    if (from === null || to === null) return false;
    const hop: Hop = { kind, from, to, landed, elapsed: 0 };
    this.hops.set(rack.id, hop);
    this.drawHop(rack.id, hop);
    return true;
  }

  private drawHop(id: number, { kind, from, to, elapsed }: Hop): void {
    const t = elapsed / HOP_SECONDS;
    this.at.lerpVectors(from, to, t);
    this.at.y += HOP_HEIGHT * 4 * t * (1 - t);
    setArrivingDish(this.levelView.station(id), { kind, at: this.at });
  }

  /** Shows the counts of a station with nothing on its way to it. */
  private land(id: number, counts: Counts): void {
    const station = this.levelView.station(id);
    if (this.hops.delete(id)) setArrivingDish(station, null);
    setStackCounts(station, counts);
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
