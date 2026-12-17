// Fire (contracts §3.8, §5.5, G7): burning stations burn what is on them, count their spread timer and
// spread to one flammable, non-burning orthogonal neighbour every ticks(fireSpreadSeconds). Rng use: one
// int(n) per spread with n ≥ 1 candidates, in station id order of the burning stations; none otherwise.
import type { GameEvent } from "@kc/shared";
import { content, ticks, tuning } from "../content";
import { stationAt, type StationInstance } from "../level";
import type { MatchState } from "../match";
import { burnEverythingOn, igniteStation } from "./heat";

const SIDES: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** The orthogonal neighbour stations of `s` that are flammable and not burning, sorted by id. */
function spreadCandidates(state: MatchState, s: StationInstance): StationInstance[] {
  const out: StationInstance[] = [];
  for (const [dx, dy] of SIDES) {
    const n = stationAt(state.level, s.x + dx, s.y + dy);
    if (n !== null && n.fire === null && content().stationTypes[n.type].flammable) out.push(n);
  }
  return out.sort((a, b) => a.id - b.id);
}

/**
 * Burning stations: burn their ingredients, advance spread timers, spread with the rng. Iterates the stations that are
 * burning when it starts (G7): a station a spread ignites during the loop neither spreads nor counts this tick; one that
 * tickHeat ignited earlier in the same tick is included (its spread timer is 1 after that tick).
 */
export function tickFire(state: MatchState, events: GameEvent[]): void {
  const burning = state.level.stations.filter((s) => s.fire !== null).sort((a, b) => a.id - b.id);
  const spreadAt = ticks(tuning().fireSpreadSeconds);
  for (const s of burning) {
    const fire = s.fire;
    if (fire === null) continue; // nothing in this loop puts a fire out; kept for the type
    burnEverythingOn(state, s.id);
    fire.spreadTicks += 1;
    if (fire.spreadTicks < spreadAt) continue;
    fire.spreadTicks = 0;
    const candidates = spreadCandidates(state, s);
    if (candidates.length === 0) continue;
    const target = candidates[state.rng.int(candidates.length)];
    if (target !== undefined) igniteStation(state, target.id, events);
  }
}
