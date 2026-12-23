// The volcano: rumble, falling embers and burning floor tiles (milestone-12.md §B5). This file has the
// timetable, the draw of the tiles, the landing and the burning out; tickFire counts the spread of the
// floor fires, and Space puts them out (processing/fire.ts, processing/work.ts).
import type { EnvSnap, GameEvent } from "@kc/shared";
import type { EnvMechanicDef, EruptionDef } from "@kc/game-content";
import { ticks, tuning } from "../content";
import { destroyItem, floorItemAt } from "../items";
import { stationAt, type LevelRuntime, type TilePos } from "../level";
import type { MatchState } from "../match";
import { setTileSolid, type ChefBody } from "../physics";
import { burnItem, endFloorFire } from "../processing";
import { settleChefsOffTiles } from "./settle";
import type { Ember, EnvMechanic, EnvRuntime, EruptionRuntime } from "./types";

const CALM = 0;
const RUMBLE = 1;
const FALLING = 2;
/** An eruption that starts later than this before the end of the match is left out (§B5). */
const LAST_START_SECONDS = 10;

function asEruption(env: EnvRuntime): EruptionRuntime {
  if (env.id !== "eruption") throw new Error(`eruption: expected an eruption, got ${env.id}`);
  return env;
}

/** Every floor tile without a station (station tiles are "floor" too), row by row. */
function floorTiles(level: LevelRuntime): TilePos[] {
  const out: TilePos[] = [];
  for (let y = 0; y < level.height; y++) {
    for (let x = 0; x < level.width; x++) {
      if (level.tiles[y * level.width + x] === "floor" && stationAt(level, x, y) === null) {
        out.push({ x, y });
      }
    }
  }
  return out;
}

function runtime(
  def: EruptionDef,
  level: LevelRuntime,
  phase: number,
  sinceTick: number,
): EruptionRuntime {
  const tiles = floorTiles(level);
  return { id: "eruption", def, phase, sinceTick, tiles, embers: [], fires: [] };
}

const isAt = (t: TilePos, x: number, y: number): boolean => t.x === x && t.y === y;

/** True when an eruption begins ticks(rumbleSeconds) after the current tick. */
function rumbleBegins(def: EruptionDef, state: MatchState): boolean {
  const start = state.tick + ticks(tuning().rumbleSeconds);
  if (start + ticks(LAST_START_SECONDS) > state.endsAtTick) return false;
  for (let j = 0; ; j++) {
    const s = state.startsAtTick + ticks(def.firstSeconds + j * def.everySeconds);
    if (s >= start) return s === start;
  }
}

/** The tiles an ember may hit, row by row: no spawn, not beside the extinguisher's counter, not burning. */
function candidateTiles(env: EruptionRuntime, level: LevelRuntime): TilePos[] {
  const homes: TilePos[] = [];
  for (const e of level.initialEquipment) {
    const s = e.def === "extinguisher" ? level.stations[e.stationId - 1] : undefined;
    if (s !== undefined) homes.push(s);
  }
  return env.tiles.filter(
    ({ x, y }) =>
      !level.spawns.some((s) => isAt(s, x, y)) &&
      !homes.some((h) => Math.abs(h.x - x) + Math.abs(h.y - y) === 1) &&
      !env.fires.some((f) => isAt(f, x, y)),
  );
}

/** The embers of the eruption that starts now: one draw each, without putting back. */
function drawEmbers(env: EruptionRuntime, state: MatchState): Ember[] {
  const { emberStaggerSeconds, emberFallSeconds } = tuning();
  const list = candidateTiles(env, state.level);
  const count = Math.min(env.def.embers[state.level.playerCount - 1] ?? 0, list.length);
  const embers: Ember[] = [];
  for (let i = 0; i < count; i++) {
    const [tile] = list.splice(state.rng.int(list.length), 1);
    if (tile === undefined) break; // unreachable: int(n) < n
    const landTick = state.tick + i * ticks(emberStaggerSeconds) + ticks(emberFallSeconds);
    embers.push({ x: tile.x, y: tile.y, landTick });
  }
  return embers;
}

/** A loose ingredient is destroyed with its fillings; food in a vessel burns, and the vessel stays. */
function burnFloorItem(state: MatchState, { x, y }: TilePos): void {
  const item = floorItemAt(state, x, y);
  if (item === null) return;
  if (item.kind === "ingredient") destroyItem(state, item.id);
  else burnItem(state, item, false);
}

/** The embers land. First all tiles turn solid, then the chefs move, as in the client's predictEnvStep. */
function land(
  env: EruptionRuntime,
  landing: readonly Ember[],
  state: MatchState,
  events: GameEvent[],
): void {
  const { level, tick } = state;
  for (const { x, y } of landing) {
    setTileSolid(level.world, x, y, true);
    env.fires.push({ x, y, sinceTick: tick, spreadTicks: 0, sprayTicks: 0 });
  }
  env.fires.sort((a, b) => a.y - b.y || a.x - b.x);
  const bodies: ChefBody[] = [];
  for (const p of state.players) if (p.present && p.outUntilTick === null) bodies.push(p.body);
  settleChefsOffTiles(level, landing, bodies);
  for (const ember of landing) {
    burnFloorItem(state, ember);
    events.push({ e: "emberLanded", x: ember.x, y: ember.y });
  }
}

function setPhase(env: EruptionRuntime, phase: number, tick: number): void {
  env.phase = phase;
  env.sinceTick = tick;
}

/** phase 0 = calm, 1 = rumble for rumbleSeconds, 2 = embers in the air. */
export const eruption: EnvMechanic = Object.freeze({
  id: "eruption",

  init(def: EnvMechanicDef, level: LevelRuntime, startsAtTick: number): EnvRuntime {
    if (def.id !== "eruption") throw new Error(`eruption: expected an eruption def, got ${def.id}`);
    return runtime(def, level, CALM, startsAtTick);
  },

  tick(env: EnvRuntime, state: MatchState, events: GameEvent[]): void {
    const e = asEruption(env);
    const t = state.tick;
    const { floorFireSeconds, rumbleSeconds } = tuning();

    const burntOut = e.fires.filter((f) => t - f.sinceTick >= ticks(floorFireSeconds));
    for (const f of burntOut) endFloorFire(state, f.x, f.y, false, events);

    if (e.phase === CALM && rumbleBegins(e.def, state)) {
      setPhase(e, RUMBLE, t);
      events.push({ e: "rumble" });
    } else if (e.phase === RUMBLE && t - e.sinceTick >= ticks(rumbleSeconds)) {
      setPhase(e, FALLING, t);
      e.embers = drawEmbers(e, state);
    }
    if (e.phase !== FALLING) return;
    const landing = e.embers.filter((m) => m.landTick <= t);
    if (landing.length > 0) {
      e.embers = e.embers.filter((m) => m.landTick > t);
      land(e, landing, state, events);
    }
    if (e.embers.length === 0) setPhase(e, CALM, t);
  },

  /** False where it burns and where an ember has landed by atTick. The end of a fire is not extrapolated. */
  isWalkableAt(env: EnvRuntime, x: number, y: number, atTick: number): boolean {
    const { embers, fires } = asEruption(env);
    if (fires.some((f) => isAt(f, x, y))) return false;
    return !embers.some((m) => m.landTick <= atTick && isAt(m, x, y));
  },

  /** `embers` and `fires` are left out when there are none. */
  toSnap(env: EnvRuntime): EnvSnap {
    const { phase, sinceTick, embers, fires } = asEruption(env);
    const snap: EnvSnap = { id: "eruption", phase, since: sinceTick };
    if (embers.length > 0) snap.embers = embers.map((e) => [e.x, e.y, e.landTick]);
    if (fires.length > 0) {
      const needed = ticks(tuning().extinguishSeconds);
      snap.fires = fires.map((f) => [
        f.x,
        f.y,
        Math.min(100, Math.floor((100 * f.sprayTicks) / needed)),
      ]);
    }
    return snap;
  },

  /** The wire says where it burns, not since when nor how far the spraying is in ticks: those are 0. */
  fromSnap(snap: EnvSnap, level: LevelRuntime): EnvRuntime {
    if (!Number.isInteger(snap.phase) || snap.phase < CALM || snap.phase > FALLING) {
      throw new Error(`eruption: snapshot phase ${snap.phase} (rule: 0, 1 or 2)`);
    }
    const def = level.def.environment.find((m) => m.id === "eruption");
    if (def === undefined) throw new Error(`eruption: level ${level.def.id} has no eruption`);
    const env = runtime(def, level, snap.phase, snap.since);
    env.embers = (snap.embers ?? []).map(([x, y, landTick]) => ({ x, y, landTick }));
    env.fires = (snap.fires ?? []).map(([x, y]) => ({
      x,
      y,
      sinceTick: 0,
      spreadTicks: 0,
      sprayTicks: 0,
    }));
    return env;
  },
});
