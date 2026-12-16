// What the stations show from the snapshot state: stack counts, heat glow, and the ambient loops
// (cooking, smoke, fire) with their sound. Called after each applied snapshot, never per frame;
// every renderer call is made only on a change.
import {
  setHeatActive,
  setStackCounts,
  type FxLoopHandle,
  type FxSystem,
  type LevelView,
} from "@kc/game-renderer";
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

export class StationLayer {
  private readonly levelView: LevelView;
  private readonly fx: FxSystem;
  private readonly sound: (key: string, name: LoopName | null) => void;
  /** The counts last shown per stack station, as "plates/bowls". */
  private readonly stacks = new Map<number, string>();
  private readonly heat = new Map<number, boolean>();
  private loops: ReadonlyMap<string, LoopSpec> = NO_LOOPS;
  private readonly handles = new Map<string, FxLoopHandle>();
  private disposed = false;

  constructor(
    levelView: LevelView,
    fx: FxSystem,
    sound: (key: string, name: LoopName | null) => void,
  ) {
    this.levelView = levelView;
    this.fx = fx;
    this.sound = sound;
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

  /** Stops every loop and its sound. */
  dispose(): void {
    if (this.disposed) return;
    for (const spec of this.loops.values()) this.stopLoop(spec);
    this.loops = NO_LOOPS;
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
      this.handles.set(spec.id, this.fx.loop(spec.fx, this.levelView.station(spec.stationId)));
    }
    if (spec.sound !== null) this.sound(spec.id, spec.sound);
  }

  private stopLoop(spec: LoopSpec): void {
    this.handles.get(spec.id)?.stop();
    this.handles.delete(spec.id);
    if (spec.sound !== null) this.sound(spec.id, null);
  }
}
