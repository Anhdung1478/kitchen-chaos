// Cars that drive along their lanes on a fixed timetable and knock chefs out (milestone-12.md §B3).
// They follow from the tick alone, so the snapshot only says when the clock started.
import type { EnvSnap, GameEvent } from "@kc/shared";
import { TICK_RATE } from "@kc/shared";
import type { CarLane, CarsDef, EnvMechanicDef, VehicleId } from "@kc/game-content";
import { ticks, tuning, VEHICLES } from "../content";
import { dropHeldNearChef } from "../items";
import type { LevelRuntime } from "../level";
import type { MatchState, PlayerState } from "../match";
import type { CarsRuntime, EnvMechanic, EnvRuntime } from "./types";

/** A car's centre starts and ends this many tiles outside the grid. */
const OUTSIDE = 2;
/** Facing byte of a chef at the spawn: 64 = down, toward the camera (contracts §5.3), as in createMatch. */
const SPAWN_FACING = 64;

/** One car on the field, or up to 2 tiles outside it. */
export interface CarAt {
  lane: number; // index in def.lanes
  n: number; // the n-th car of the lane, from 0
  x: number; // the centre, in tiles
  y: number;
  direction: 1 | -1; // as the lane's
  vehicle: VehicleId;
}

/** The tick, counted from the start of play, on which car n of a lane starts. */
function startOf(lane: CarLane, n: number): number {
  return ticks(lane.offsetSeconds + n * lane.everySeconds);
}

/** A car number at or before the first one that starts after `seconds` seconds of play, less one for the rounding. */
function firstAfter(lane: CarLane, seconds: number): number {
  return Math.max(0, Math.floor((seconds - lane.offsetSeconds) / lane.everySeconds) - 1);
}

/** The cars `ticksSinceStart` ticks after play began, by lane, then by n. */
export function carsAt(level: LevelRuntime, def: CarsDef, ticksSinceStart: number): CarAt[] {
  const speed = tuning().carSpeed;
  const found: CarAt[] = [];
  def.lanes.forEach((lane, index) => {
    const length = lane.axis === "x" ? level.width : level.height;
    const way = length + 2 * OUTSIDE;
    let n = firstAfter(lane, ticksSinceStart / TICK_RATE - way / speed);
    for (; startOf(lane, n) <= ticksSinceStart; n++) {
      const driven = ((ticksSinceStart - startOf(lane, n)) * speed) / TICK_RATE;
      if (driven > way) continue;
      const along = lane.direction === 1 ? driven - OUTSIDE : length + OUTSIDE - driven;
      const across = lane.at + 0.5;
      found.push({
        lane: index,
        n,
        x: lane.axis === "x" ? along : across,
        y: lane.axis === "x" ? across : along,
        direction: lane.direction,
        vehicle: lane.vehicle,
      });
    }
  });
  return found;
}

/** Per lane: true in the carWarnSeconds before each car starts. */
export function carWarnings(level: LevelRuntime, def: CarsDef, ticksSinceStart: number): boolean[] {
  void level; // a car starts by the clock alone
  const warnTicks = ticks(tuning().carWarnSeconds);
  return def.lanes.map((lane) => {
    let n = firstAfter(lane, ticksSinceStart / TICK_RATE);
    while (startOf(lane, n) <= ticksSinceStart) n++;
    return startOf(lane, n) - ticksSinceStart <= warnTicks;
  });
}

function isOnRoad(level: LevelRuntime, point: { x: number; y: number }): boolean {
  return level.tiles[Math.floor(point.y) * level.width + Math.floor(point.x)] === "road";
}

/** Is the point inside the car's box grown by carHitMargin on every side? */
function isHit(def: CarsDef, car: CarAt, point: { x: number; y: number }): boolean {
  const { length, width } = VEHICLES[car.vehicle];
  const margin = tuning().carHitMargin;
  const alongX = def.lanes[car.lane]?.axis === "x";
  const halfX = (alongX ? length : width) / 2 + margin;
  const halfY = (alongX ? width : length) / 2 + margin;
  return Math.abs(point.x - car.x) < halfX && Math.abs(point.y - car.y) < halfY;
}

/**
 * Knocks out a chef who is on the field: event knockedOut with the place, the held item to the
 * nearest free floor tile that is not road, the body to the own spawn at rest, no work this tick,
 * and out until tick + ticks(knockoutSeconds).
 */
function knockOut(state: MatchState, p: PlayerState, events: GameEvent[]): void {
  const spawn = state.level.spawns[p.spawnIndex];
  if (spawn === undefined) throw new Error(`knockOut: no spawn ${p.spawnIndex + 1}`);
  const { body } = p;
  events.push({
    e: "knockedOut",
    slot: p.slot,
    x: Math.round(body.x * 100),
    y: Math.round(body.y * 100),
  });
  dropHeldNearChef(state, p.slot, events, { avoidRoad: true }); // from where the car hit
  body.x = spawn.x + 0.5;
  body.y = spawn.y + 0.5;
  body.vx = 0;
  body.vy = 0;
  body.facing = SPAWN_FACING;
  body.dashTicks = 0;
  body.dashCooldownTicks = 0;
  p.activity.chopping = false;
  p.activity.washing = false;
  p.activity.spraying = false;
  p.outUntilTick = state.tick + ticks(tuning().knockoutSeconds);
}

/**
 * Tick step 6b: every chef on the field whose centre is on a road tile and inside a car's grown box
 * is knocked out, in slot order. The box reaches a little over the edge of the road, but beside the
 * road a chef is always safe.
 */
export function hitByCars(state: MatchState, events: GameEvent[]): void {
  for (const env of state.env) {
    if (env.id !== "cars") continue;
    const { def } = env;
    const driving = carsAt(state.level, def, state.tick - env.sinceTick);
    if (driving.length === 0) continue;
    for (const p of state.players) {
      if (!p.present || p.outUntilTick !== null || !isOnRoad(state.level, p.body)) continue;
      if (driving.some((car) => isHit(def, car, p.body))) knockOut(state, p, events);
    }
  }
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
