// The sounds that follow from the timetables and not from a server event (milestone-12.md §B6): the
// horn and the pass of a car, the creak and the lock of the planks, a walker's steps, the wind of the
// sky and the crackle of burning tiles. It listens to what EnvironmentLooks has just shown, on the
// clock everything is drawn at. That clock may be set back by a few ticks: each thing is heard once.
import type { LevelRuntime } from "@kc/game-core";
import type { LoopName, OneShotName, PlayOptions } from "../game/audioBridge";
import { TICK_RATE } from "../net/protocol";
import type { EnvironmentLooks, Tile } from "./environmentLooks";

export interface SoundSink {
  play(name: OneShotName, options?: PlayOptions): void;
  /** Starts the loop under `key`, or stops it (null). */
  loop(key: string, name: LoopName | null): void;
}

/** A walker is heard within this many tiles of my chef. */
export const STEPS_WITHIN = 4;
export const STEP_TICKS = 0.45 * TICK_RATE;
/**
 * The loops that are to sound are asked for again this often: the engine refuses one while it is
 * locked (before the player's first key) or full, and does not start it by itself later.
 */
const ASK_AGAIN_TICKS = TICK_RATE / 2;
const WIND = "wind";
/** How far to the side a sound from the edge of the kitchen comes. */
const PAN_WIDTH = 0.7;
const NONE = -1;

export class EnvironmentSounds {
  private readonly level: LevelRuntime;
  private readonly sink: SoundSink;
  private readonly windy: boolean;
  /** Per lane: whether its warning was on, and the last car heard. */
  private readonly warned: boolean[] = [];
  private readonly passed: number[] = [];
  private turning = false;
  /** The latest tick listened to. */
  private heardTo = Number.NEGATIVE_INFINITY;
  private nextStep = Number.NEGATIVE_INFINITY;
  /** Where my chef was last on the field. */
  private readonly ears = { x: 0, y: 0 };
  /** The tiles (y * width + x) whose fire sounds, and those that are to sound, the nearest first. */
  private readonly sounding: number[] = [];
  private readonly wanted: number[] = [];
  private readonly fireKeys: (string | undefined)[] = [];
  private askedAt = Number.NEGATIVE_INFINITY;
  private stopped = false;

  constructor(level: LevelRuntime, sink: SoundSink) {
    this.level = level;
    this.sink = sink;
    this.windy = level.def.theme === "sky-balloons";
    this.ears.x = level.width / 2;
    this.ears.y = level.height / 2;
  }

  /**
   * After each `looks.update(tick)`. `jumped`: the time before `tick` was not seen (the first frame,
   * a tab that slept), so what began in it is not heard. `me`: my chef while on the field.
   */
  update(
    looks: EnvironmentLooks,
    tick: number,
    jumped: boolean,
    me: { readonly x: number; readonly y: number } | null,
  ): void {
    if (this.stopped) return;
    if (me !== null) {
      this.ears.x = me.x;
      this.ears.y = me.y;
    }
    // Set back, the clock comes to the same moments again: they wait, with what was on at the latest.
    if (tick >= this.heardTo) {
      this.heardTo = tick;
      this.hearCars(looks, jumped);
      this.hearPlanks(looks, jumped);
    }
    if (me !== null) this.hearSteps(looks, tick);
    this.hearLoops(looks, tick, jumped);
  }

  /** The match is over or the kitchen goes: ends the loops, and nothing is heard any more. */
  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    if (this.windy) this.sink.loop(WIND, null);
    for (const tile of this.sounding) this.sink.loop(this.fireKey(tile), null);
    this.sounding.length = 0;
  }

  private play(name: OneShotName, x: number): void {
    const pan = ((2 * x) / this.level.width - 1) * PAN_WIDTH;
    this.sink.play(name, { pan: Math.min(1, Math.max(-1, pan)) });
  }

  private hearCars(looks: EnvironmentLooks, jumped: boolean): void {
    const { warnings, cars } = looks;
    for (let lane = 0; lane < warnings.length; lane++) {
      const on = warnings[lane] === true;
      if (on && this.warned[lane] !== true && !jumped) this.play("carHorn", this.entryOf(lane));
      this.warned[lane] = on;
    }
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i]!;
      if (car.n <= (this.passed[car.lane] ?? NONE)) continue;
      this.passed[car.lane] = car.n;
      if (!jumped) this.play("carPass", car.x);
    }
  }

  /** The column at which a lane's cars come in. */
  private entryOf(lane: number): number {
    for (const m of this.level.def.environment) {
      const def = m.id === "cars" ? m.lanes[lane] : undefined;
      if (def === undefined) continue;
      if (def.axis === "y") return def.at + 0.5;
      return def.direction === 1 ? 0 : this.level.width;
    }
    return this.level.width / 2;
  }

  /** All planks of a level turn together, so one sound stands for them, from the middle of them. */
  private hearPlanks(looks: EnvironmentLooks, jumped: boolean): void {
    const first = looks.planks[0];
    if (first === undefined) return;
    const turning = first.turned > 0;
    if (turning !== this.turning && !jumped) {
      this.play(turning ? "plankCreak" : "plankLock", this.middleOfPlanks());
    }
    this.turning = turning;
  }

  private middleOfPlanks(): number {
    for (const m of this.level.def.environment) {
      if (m.id !== "turning-planks") continue;
      return m.planks.reduce((sum, p) => sum + p.pivot.x + 0.5, 0) / m.planks.length;
    }
    return this.level.width / 2;
  }

  private hearSteps(looks: EnvironmentLooks, tick: number): void {
    if (tick < this.nextStep) return;
    let nearest = Number.NaN;
    let least = STEPS_WITHIN * STEPS_WITHIN;
    for (let i = 0; i < looks.walkers.length; i++) {
      const w = looks.walkers[i]!;
      const d = this.distance(w.x, w.y);
      if (d > least) continue;
      least = d;
      nearest = w.x;
    }
    if (Number.isNaN(nearest)) return;
    this.play("walkerStep", nearest);
    // In time with the step before, unless that was long ago.
    this.nextStep = (tick - this.nextStep < STEP_TICKS ? this.nextStep : tick) + STEP_TICKS;
  }

  /** Squared, from my chef. */
  private distance(x: number, y: number): number {
    const dx = x - this.ears.x;
    const dy = y - this.ears.y;
    return dx * dx + dy * dy;
  }

  private hearLoops(looks: EnvironmentLooks, tick: number, jumped: boolean): void {
    this.chooseFires(looks.fires);
    const { wanted, sounding } = this;
    let same = wanted.length === sounding.length;
    for (let i = 0; i < wanted.length; i++) if (!sounding.includes(wanted[i]!)) same = false;
    if (same && !jumped && tick - this.askedAt < ASK_AGAIN_TICKS) return;
    this.askedAt = tick;
    if (this.windy) this.sink.loop(WIND, "wind");
    // First the ones that are to end: the engine has room for two.
    for (let i = 0; i < sounding.length; i++) {
      if (!wanted.includes(sounding[i]!)) this.sink.loop(this.fireKey(sounding[i]!), null);
    }
    sounding.length = 0;
    for (let i = 0; i < wanted.length; i++) {
      sounding.push(wanted[i]!);
      this.sink.loop(this.fireKey(wanted[i]!), "fire");
    }
  }

  /** The two burning tiles nearest my chef, into `wanted`: the engine takes no third. */
  private chooseFires(fires: readonly Tile[]): void {
    let first = NONE;
    let second = NONE;
    let firstAt = Number.POSITIVE_INFINITY;
    let secondAt = Number.POSITIVE_INFINITY;
    for (let i = 0; i < fires.length; i++) {
      const { x, y } = fires[i]!;
      const d = this.distance(x + 0.5, y + 0.5);
      const index = y * this.level.width + x;
      if (d < firstAt) {
        second = first;
        secondAt = firstAt;
        first = index;
        firstAt = d;
      } else if (d < secondAt) {
        second = index;
        secondAt = d;
      }
    }
    const count = first === NONE ? 0 : second === NONE ? 1 : 2;
    if (this.wanted.length !== count) this.wanted.length = count;
    if (count > 0) this.wanted[0] = first;
    if (count > 1) this.wanted[1] = second;
  }

  private fireKey(tile: number): string {
    const { width } = this.level;
    return (this.fireKeys[tile] ??= `floorfire:${tile % width},${Math.floor(tile / width)}`);
  }
}
