// What walks, drives, turns and falls in a level, at one tick: game-core's own functions of the tick
// (the ones the server and the prediction use) turned into the renderer's poses. Everything follows
// from the latest EnvSnaps and the tick, so a rejoin shows the same as everybody else's screen.
import { TUNING, type EnvMechanicDef, type EnvMechanicId } from "@kc/game-content";
import {
  carsAt,
  carWarnings,
  planksAt,
  walkersAt,
  type CarAt,
  type LevelRuntime,
  type PlankAt,
  type WalkerAt,
} from "@kc/game-core";
import type { CarPose, EruptionPose, LevelView, PlankPose, WalkerPose } from "@kc/game-renderer";
import type { EntityView } from "../game/entityView";
import { TICK_RATE, type EnvSnap } from "../net/protocol";
import { WARNING_TICKS } from "./gangplank";

/** The setters of the renderer's LevelView that this drives. */
export type LooksView = Pick<
  LevelView,
  "setWalkers" | "setCars" | "setCarWarnings" | "setPlanks" | "setEruption"
>;

export interface Tile {
  readonly x: number;
  readonly y: number;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type DefOf<I extends EnvMechanicId> = Extract<EnvMechanicDef, { id: I }>;

const RUMBLE_TICKS = TUNING.rumbleSeconds * TICK_RATE;
/** The shadow of an ember shows for this long before the ember lands. */
const FALL_TICKS = TUNING.emberFallSeconds * TICK_RATE;
const PLANK_TURN_TICKS = Math.round(TUNING.plankTurnSeconds * TICK_RATE);
/** The rumble takes this long to swell from 0 to 1 and to die down again (0.5 s). */
export const RUMBLE_RAMP_TICKS = TICK_RATE / 2;

/** The renderer's angles: 0 = east, growing towards larger y (south). */
const ANGLES = { E: 0, S: Math.PI / 2, W: Math.PI, N: -Math.PI / 2 } as const;

const NOTHING: readonly never[] = [];
/** The volcano before the first snapshot. */
const CALM: EnvSnap = { id: "eruption", phase: 0, since: 0 };

/** The turn from one direction to the next, the short way round. */
function quarterTurn(plank: PlankAt): number {
  const turn = ANGLES[plank.to] - ANGLES[plank.from];
  return turn > Math.PI ? turn - 2 * Math.PI : turn < -Math.PI ? turn + 2 * Math.PI : turn;
}

/**
 * Whether the planks are about to turn: in the last 1.5 s of a rest. They all share one clock. The
 * lamps of all of them blink then, also of one that joins nothing now (game-core's own `warning` is
 * only for planks that can be walked): it tells a waiting chef that the plank is about to come.
 */
function aboutToTurn(def: DefOf<"turning-planks">, ticks: number): boolean {
  const rest = Math.round(def.restSeconds * TICK_RATE);
  const left = rest - (Math.max(0, ticks) % (rest + PLANK_TURN_TICKS));
  return left > 0 && left <= WARNING_TICKS;
}

/**
 * A list that is filled again every frame with the same objects: `begin`, one `next` for each entry,
 * `end`. It makes an object only when it is longer than ever before.
 */
class ReusedList<T> {
  readonly list: T[] = [];
  private readonly made: T[] = [];
  private count = 0;
  private readonly make: () => T;

  constructor(make: () => T) {
    this.make = make;
  }
  begin(): void {
    this.count = 0;
  }
  next(): T {
    let entry = this.made[this.count];
    if (entry === undefined) {
      entry = this.make();
      this.made.push(entry);
    }
    if (this.count === this.list.length) this.list.push(entry);
    this.count += 1;
    return entry;
  }
  end(): readonly T[] {
    if (this.list.length !== this.count) this.list.length = this.count;
    return this.list;
  }
}

export class EnvironmentLooks {
  /** What game-core says for the last tick shown; the sounds listen to it (environmentSounds.ts). */
  walkers: readonly WalkerAt[] = NOTHING;
  cars: readonly CarAt[] = NOTHING;
  /** Per lane. */
  warnings: readonly boolean[] = NOTHING;
  planks: readonly PlankAt[] = NOTHING;
  /** The tiles drawn burning: one list, filled again on every update. */
  readonly fires: Tile[] = [];

  private readonly level: LevelRuntime;
  private readonly view: Pick<EntityView, "env" | "floorFires">;
  private readonly shown: LooksView;
  private readonly walking: DefOf<"walkers"> | null;
  private readonly driving: DefOf<"cars"> | null;
  private readonly turning: DefOf<"turning-planks"> | null;
  private readonly erupting: boolean;

  private readonly walkerPoses = new ReusedList<Mutable<WalkerPose>>(() => ({
    look: "shopper",
    x: 0,
    y: 0,
    angle: 0,
    walked: 0,
  }));
  private readonly carPoses = new ReusedList<Mutable<CarPose>>(() => ({
    vehicle: "van",
    x: 0,
    y: 0,
    angle: 0,
  }));
  private readonly plankPoses = new ReusedList<Mutable<PlankPose>>(() => ({
    angle: 0,
    joined: false,
    warning: false,
  }));
  private readonly shadows = new ReusedList<Mutable<EruptionPose["shadows"][number]>>(() => ({
    x: 0,
    y: 0,
    grown: 0,
  }));
  /** Embers that have landed on this clock while the server's word of the fire is on its way. */
  private readonly landed = new ReusedList<Mutable<Tile>>(() => ({ x: 0, y: 0 }));
  private readonly eruption: Mutable<EruptionPose>;
  /** The EnvSnap the burning tiles were read with, and those tiles: a change comes with a new one. */
  private readFor: EnvSnap | null = null;
  private readonly said: Tile[] = [];
  /** The tick of the last update; NaN before the first. */
  private lastTick = Number.NaN;

  constructor(level: LevelRuntime, view: Pick<EntityView, "env" | "floorFires">, shown: LooksView) {
    this.level = level;
    this.view = view;
    this.shown = shown;
    const { environment } = level.def;
    this.walking = environment.find((m) => m.id === "walkers") ?? null;
    this.driving = environment.find((m) => m.id === "cars") ?? null;
    this.turning = environment.find((m) => m.id === "turning-planks") ?? null;
    this.erupting = environment.some((m) => m.id === "eruption");
    this.eruption = { rumble: 0, shadows: this.shadows.list, fires: this.fires };
  }

  /** Shows the level as it is at `tick` (fractional). Once per frame; the tick may be set back a little. */
  update(tick: number): void {
    if (this.walking !== null) this.showWalkers(this.walking, tick);
    if (this.driving !== null) this.showCars(this.driving, tick);
    if (this.turning !== null) this.showPlanks(this.turning, tick);
    if (this.erupting) this.showEruption(tick);
    this.lastTick = tick;
  }

  /** Ticks since the mechanic's clock began: before it while there is no snapshot of it yet. */
  private ticksOf(id: EnvMechanicId, tick: number): number {
    const snap = this.view.env.get(id);
    return snap === undefined ? -1 : tick - snap.since;
  }

  private showWalkers(def: DefOf<"walkers">, tick: number): void {
    const ticks = this.ticksOf("walkers", tick);
    const walkers = walkersAt(this.level, def, ticks);
    this.walkers = walkers;
    const poses = this.walkerPoses;
    poses.begin();
    for (let i = 0; i < walkers.length; i++) {
      const w = walkers[i]!;
      const pose = poses.next();
      pose.look = w.look;
      pose.x = w.x;
      pose.y = w.y;
      pose.angle = Math.atan2(w.hy, w.hx);
      pose.walked = w.walked;
    }
    this.shown.setWalkers(poses.end());
  }

  private showCars(def: DefOf<"cars">, tick: number): void {
    const ticks = this.ticksOf("cars", tick);
    const cars = carsAt(this.level, def, ticks);
    this.cars = cars;
    const poses = this.carPoses;
    poses.begin();
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i]!;
      const pose = poses.next();
      pose.vehicle = car.vehicle;
      pose.x = car.x;
      pose.y = car.y;
      if (def.lanes[car.lane]?.axis === "y") pose.angle = car.direction === 1 ? ANGLES.S : ANGLES.N;
      else pose.angle = car.direction === 1 ? ANGLES.E : ANGLES.W;
    }
    this.shown.setCars(poses.end());
    this.warnings = carWarnings(this.level, def, ticks);
    this.shown.setCarWarnings(this.warnings);
  }

  private showPlanks(def: DefOf<"turning-planks">, tick: number): void {
    const ticks = this.ticksOf("turning-planks", tick);
    const planks = planksAt(this.level, def, ticks);
    this.planks = planks;
    const warning = aboutToTurn(def, ticks);
    const poses = this.plankPoses;
    poses.begin();
    for (let i = 0; i < planks.length; i++) {
      const plank = planks[i]!;
      const pose = poses.next();
      // At rest exactly the direction's angle: `turned` is 0 (the board lies flat only there).
      pose.angle = ANGLES[plank.from] + quarterTurn(plank) * plank.turned;
      pose.joined = plank.joined;
      pose.warning = warning;
    }
    this.shown.setPlanks(poses.end());
  }

  private showEruption(tick: number): void {
    const snap = this.view.env.get("eruption") ?? CALM;
    if (snap !== this.readFor) {
      this.readFor = snap;
      this.said.length = 0;
      for (const fire of this.view.floorFires.values()) this.said.push(fire);
    }
    const { said, fires, shadows, landed } = this;
    let burning = 0;
    for (; burning < said.length; burning++) fires[burning] = said[burning]!;

    shadows.begin();
    landed.begin();
    const embers = snap.phase === 2 ? snap.embers : undefined;
    for (let i = 0; embers !== undefined && i < embers.length; i++) {
      const ember = embers[i]!;
      const left = ember[2] - tick;
      // The snapshot lists every ember of the eruption from its start: a later one is no shadow yet
      // (the renderer draws a ring for any `grown`, also 0).
      if (left > FALL_TICKS || this.isSaid(ember[0], ember[1])) continue;
      if (left <= 0) {
        const tile = landed.next();
        tile.x = ember[0];
        tile.y = ember[1];
        fires[burning++] = tile;
        continue;
      }
      const shadow = shadows.next();
      shadow.x = ember[0];
      shadow.y = ember[1];
      shadow.grown = Math.min(1, Math.max(0, 1 - left / FALL_TICKS));
    }
    shadows.end();
    if (fires.length !== burning) fires.length = burning;

    this.eruption.rumble = this.rumbleAt(snap, tick);
    this.shown.setEruption(this.eruption);
  }

  /** Whether the last snapshot shows the tile burning. */
  private isSaid(x: number, y: number): boolean {
    for (let i = 0; i < this.said.length; i++) {
      const tile = this.said[i]!;
      if (tile.x === x && tile.y === y) return true;
    }
    return false;
  }

  /**
   * 0 at rest; from the first tick of the rumble up to 1 in half a second, 1 until its 3 seconds are
   * over, and down to 0 in the first half second of the falling embers. It goes towards its goal at a
   * steady pace, so it never jumps: not when the word of the rumble comes late, nor after a rejoin.
   */
  private rumbleAt(snap: EnvSnap, tick: number): number {
    const goal = snap.phase === 1 && tick < snap.since + RUMBLE_TICKS ? 1 : 0;
    const passed = tick - this.lastTick;
    const now = this.eruption.rumble;
    if (!(passed > 0) || now === goal) return now; // the first update too: NaN
    const step = passed / RUMBLE_RAMP_TICKS;
    return goal === 1 ? Math.min(1, now + step) : Math.max(0, now - step);
  }
}
