// The single moves the scripted chef is made of: a press of E that must work, and what the chef faces.
// Shared by bot.ts and firefighter.ts. Never imported by non-test source.
import type { GameEvent } from "@kc/shared";
import { buildInteractView } from "../interaction";
import type { MatchState, Slot } from "../match";
import type { Driver } from "./driver";
import { longestWait } from "./forecast";

/** Upper bound for one walk to a station, a gangplank wait included. */
export const WALK_TICKS = 2400;

/** The longest a chef may wait for a walkable path: the level's longest wait, plus a second. */
export function maxPathWait(state: MatchState): number {
  return longestWait(state.level) + 60;
}

/** Whether E and Space of the chef go to the station now: a walker or an ember may have moved the chef. */
export function targets(state: MatchState, slot: Slot, stationId: number): boolean {
  const target = buildInteractView(state, slot).target;
  return target?.kind === "station" && target.station.id === stationId;
}

/** Presses E at the station the chef faces; throws, naming `step`, when that is rejected. */
export function press(d: Driver, slot: Slot, stationId: number, step: string): void {
  const before = d.events.length;
  d.interact(slot);
  const rejected = d.events
    .slice(before)
    .find(
      (e): e is Extract<GameEvent, { e: "interactRejected" }> =>
        e.e === "interactRejected" && e.slot === slot,
    );
  if (rejected !== undefined) {
    throw new Error(
      `${step}: E at station ${stationId} rejected (${rejected.reason}) at tick ${d.state.tick}`,
    );
  }
}
