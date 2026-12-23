// Cars that drive along their lanes on a fixed timetable and knock chefs out (milestone-12.md §B3).
// They follow from the tick alone, so the snapshot only says when the clock started. A stub until
// task 12.2: no car comes and nobody is hit.
import type { EnvSnap, GameEvent } from "@kc/shared";
import type { CarsDef, EnvMechanicDef, VehicleId } from "@kc/game-content";
import type { LevelRuntime } from "../level";
import type { MatchState } from "../match";
import type { CarsRuntime, EnvMechanic, EnvRuntime } from "./types";

/** One car on the field, or up to 2 tiles outside it. */
export interface CarAt {
  lane: number; // index in def.lanes
  n: number; // the n-th car of the lane, from 0
  x: number; // the centre, in tiles
  y: number;
  direction: 1 | -1; // as the lane's
  vehicle: VehicleId;
}

/** The cars `ticksSinceStart` ticks after play began, by lane, then by n. */
export function carsAt(level: LevelRuntime, def: CarsDef, ticksSinceStart: number): CarAt[] {
  void level;
  void def;
  void ticksSinceStart;
  return [];
}

/** Per lane: true in the carWarnSeconds before each car starts. */
export function carWarnings(level: LevelRuntime, def: CarsDef, ticksSinceStart: number): boolean[] {
  void level;
  void ticksSinceStart;
  return def.lanes.map(() => false);
}

/** Tick step 6b: every present chef a car touches is knocked out, in slot order. */
export function hitByCars(state: MatchState, events: GameEvent[]): void {
  void state;
  void events;
}

function runtime(def: CarsDef, sinceTick: number): CarsRuntime {
  return { id: "cars", def, phase: 0, sinceTick, tiles: [] };
}

export const cars: EnvMechanic = Object.freeze({
  id: "cars",

  init(def: EnvMechanicDef, level: LevelRuntime, startsAtTick: number): EnvRuntime {
    void level;
    if (def.id !== "cars") throw new Error(`cars: expected a cars def, got ${def.id}`);
    return runtime(def, startsAtTick);
  },

  tick(): void {}, // the hits are step 6b (hitByCars), after every chef has moved

  isWalkableAt(): boolean {
    return true; // it has no tiles
  },

  toSnap(env: EnvRuntime): EnvSnap {
    return { id: env.id, phase: env.phase, since: env.sinceTick };
  },

  fromSnap(snap: EnvSnap, level: LevelRuntime): EnvRuntime {
    if (snap.phase !== 0) throw new Error(`cars: snapshot phase ${snap.phase} (rule: 0)`);
    const def = level.def.environment.find((m) => m.id === "cars");
    if (def === undefined) throw new Error(`cars: level ${level.def.id} has no cars`);
    return runtime(def, snap.since);
  },
});
