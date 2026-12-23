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

/**
 * The limit for fighting fires: a whole match. When half the kitchen burns, a chef may be at it until the
 * end; it plays on, and the end of the match ends the script.
 */
export function fightTicks(state: MatchState): number {
  return state.endsAtTick - state.startsAtTick;
}

/** The most rounds in a row a loop may go without a single step of the driver. */
const MAX_STILL_ROUNDS = 100;

/**
 * The limit of a loop: call the result once a round. It throws, saying `what`, after maxSteps steps of the
 * driver (steps, not ticks of the match: those stand still when the match is over), and when the loop
 * goes round and round without any step.
 */
export function stepLimit(d: Driver, maxSteps: number, what: string): () => void {
  const from = d.steps;
  let last = from;
  let still = 0;
  return () => {
    still = d.steps === last ? still + 1 : 0;
    last = d.steps;
    if (d.steps - from < maxSteps && still <= MAX_STILL_ROUNDS) return;
    throw new Error(`${what}: not done within ${maxSteps} ticks (tick ${d.state.tick})`);
  };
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
