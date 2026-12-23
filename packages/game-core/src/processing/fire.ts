// Fire (contracts §3.8, §5.5, G7): burning stations burn what is on them, count their spread timer and
// spread to one flammable, non-burning orthogonal neighbour every ticks(fireSpreadSeconds). Rng use: one
// int(n) per spread with n ≥ 1 candidates, in station id order of the burning stations; none otherwise.
// Burning floor tiles (milestone-12.md §B5) come after the stations, row by row, by the same rule: they
// light stations, never another floor tile. Only an eruption lights the floor (environment/eruption.ts).
import type { GameEvent } from "@kc/shared";
import { content, ticks, tuning } from "../content";
import type { FloorFire } from "../environment";
import { stationAt, type FireState, type StationInstance, type TilePos } from "../level";
import type { MatchState } from "../match";
import { setTileSolid } from "../physics";
import { burnEverythingOn, igniteStation } from "./heat";

const SIDES: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const NO_FIRES: readonly FloorFire[] = Object.freeze([]);

/** The burning floor tiles, row by row; none in a level without an eruption. */
export function floorFires(state: MatchState): readonly FloorFire[] {
  for (const env of state.env) if (env.id === "eruption") return env.fires;
  return NO_FIRES;
}

/** The fire on floor tile (x, y) ends: the tile is walkable again. No-op when it does not burn. */
export function endFloorFire(
  state: MatchState,
  x: number,
  y: number,
  sprayed: boolean,
  events: GameEvent[],
): void {
  for (const env of state.env) {
    if (env.id !== "eruption") continue;
    const at = env.fires.findIndex((f) => f.x === x && f.y === y);
    if (at < 0) return;
    env.fires.splice(at, 1);
    setTileSolid(state.level.world, x, y, false);
    events.push({ e: "floorFireOut", x, y, sprayed });
    return;
  }
}

/** The orthogonal neighbour stations of tile `s` that are flammable and not burning, sorted by id. */
function spreadCandidates(state: MatchState, s: TilePos): StationInstance[] {
  const out: StationInstance[] = [];
  for (const [dx, dy] of SIDES) {
    const n = stationAt(state.level, s.x + dx, s.y + dy);
    if (n !== null && n.fire === null && content().stationTypes[n.type].flammable) out.push(n);
  }
  return out.sort((a, b) => a.id - b.id);
}

/** One tick of the spread timer of a fire on tile `at`; when it is due, one neighbour station catches fire. */
function countSpread(state: MatchState, at: TilePos, fire: FireState, events: GameEvent[]): void {
  fire.spreadTicks += 1;
  if (fire.spreadTicks < ticks(tuning().fireSpreadSeconds)) return;
  fire.spreadTicks = 0;
  const candidates = spreadCandidates(state, at);
  if (candidates.length === 0) return;
  const target = candidates[state.rng.int(candidates.length)];
  if (target !== undefined) igniteStation(state, target.id, events);
}

/**
 * Burning stations: burn their ingredients, advance spread timers, spread with the rng. Iterates the stations that are
 * burning when it starts (G7): a station a spread ignites during the loop neither spreads nor counts this tick; one that
 * tickHeat ignited earlier in the same tick is included (its spread timer is 1 after that tick).
 * Then the burning floor tiles count and spread in the same way; what lies on them burnt when the ember landed.
 */
export function tickFire(state: MatchState, events: GameEvent[]): void {
  const burning = state.level.stations.filter((s) => s.fire !== null).sort((a, b) => a.id - b.id);
  for (const s of burning) {
    const fire = s.fire;
    if (fire === null) continue; // nothing in this loop puts a fire out; kept for the type
    burnEverythingOn(state, s.id);
    countSpread(state, s, fire, events);
  }
  for (const fire of floorFires(state)) countSpread(state, fire, fire, events);
}
