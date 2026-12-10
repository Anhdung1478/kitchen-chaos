// Drives a match through the real tickMatch loop for game-core tests. Never imported by non-test source.
import type { GameEvent, InputMsg } from "@kc/shared";
import { getPlayer, queueInput, tickMatch, type MatchState, type Slot } from "../match";
import { TICK_DT } from "../physics";

/** Ticks until state.tick === state.startsAtTick (play has begun); returns all events. */
export function startPlaying(state: MatchState): GameEvent[] {
  const events: GameEvent[] = [];
  while (state.tick < state.startsAtTick) events.push(...tickMatch(state, TICK_DT));
  return events;
}

/** Runs n ticks; returns all their events in order. */
export function runTicks(state: MatchState, n: number): GameEvent[] {
  const events: GameEvent[] = [];
  for (let i = 0; i < n; i++) events.push(...tickMatch(state, TICK_DT));
  return events;
}

/**
 * Queues one input for `slot` with seq = lastQueuedSeq + 1 and returns it: { seq, mx: 0, my: 0,
 * prep: false, ...fields }. queueInput may still drop it (countdown, no credit, disconnected).
 * Throws for a slot with no player.
 */
export function feed(
  state: MatchState,
  slot: Slot,
  fields?: Partial<Omit<InputMsg, "seq">>,
): InputMsg {
  const p = getPlayer(state, slot);
  if (p === null) throw new Error(`feed: no player in slot ${slot}`);
  const msg: InputMsg = { seq: p.input.lastQueuedSeq + 1, mx: 0, my: 0, prep: false, ...fields };
  queueInput(state, slot, msg);
  return msg;
}
