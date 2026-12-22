// Players joining, losing and leaving a running match (contracts §3.12, §5.10).
import { dropHeldNearChef } from "../items";
import type { InputQueueState, MatchState, PlayerState, Slot } from "./types";

/** The player with that slot, present or not, or null. */
export function getPlayer(state: MatchState, slot: Slot): PlayerState | null {
  return state.players.find((p) => p.slot === slot) ?? null;
}

/**
 * The input starts again for the player's next connection: the waiting inputs are dropped and
 * lastQueuedSeq = ackSeq, so the client resumes at ack + 1; the input becomes neutral (lastMx =
 * lastMy = 0, lastPrep = false), so the chef never carries on with a move of the old connection.
 * The budget (credits) and ackSeq stay, so connecting again gains nothing.
 */
function restartInput(q: InputQueueState): void {
  q.queue = [];
  q.lastQueuedSeq = q.ackSeq;
  q.lastMx = 0;
  q.lastMy = 0;
  q.lastPrep = false;
}

/**
 * Socket attached or lost, for a present player. On false: the input starts again (restartInput),
 * disconnectedAtTick = tick, playerLeft; nothing if already disconnected. On true: playerBack. On
 * true for a player who is still connected (a new socket took over a live one: a page reload, or a
 * return before the server noticed the loss): the input starts again, no event. The chef stays in
 * the world.
 */
export function setPlayerConnected(state: MatchState, slot: Slot, connected: boolean): void {
  const p = getPlayer(state, slot);
  if (p === null || !p.present) return;
  if (p.connected === connected) {
    if (connected) restartInput(p.input);
  } else if (connected) {
    p.connected = true;
    p.disconnectedAtTick = null;
    state.pendingEvents.push({ e: "playerBack", slot });
  } else {
    restartInput(p.input);
    p.connected = false;
    p.disconnectedAtTick = state.tick;
    state.pendingEvents.push({ e: "playerLeft", slot });
  }
}

/**
 * room:leave mid-match, for a present player: the held item is dropped first (dropHeldNearChef; its
 * place event goes to pendingEvents), then present = false (no body in collisions, targeting or
 * snapshots from now on), the waiting inputs are dropped, and playerLeft if it was connected.
 */
export function removePlayer(state: MatchState, slot: Slot): void {
  const p = getPlayer(state, slot);
  if (p === null || !p.present) return;
  dropHeldNearChef(state, slot, state.pendingEvents);
  p.present = false;
  p.input.queue = [];
  if (p.connected) {
    p.connected = false;
    state.pendingEvents.push({ e: "playerLeft", slot });
  }
}
