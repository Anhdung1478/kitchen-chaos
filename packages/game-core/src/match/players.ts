// Players joining, losing and leaving a running match (contracts §3.12, §5.10).
import { dropHeldNearChef } from "../items";
import type { MatchState, PlayerState, Slot } from "./types";

/** The player with that slot, present or not, or null. */
export function getPlayer(state: MatchState, slot: Slot): PlayerState | null {
  return state.players.find((p) => p.slot === slot) ?? null;
}

/**
 * Socket attached or lost; effective only for a present player whose flag changes. On false: the
 * waiting inputs are dropped and lastQueuedSeq = ackSeq, so the rejoining client resumes at
 * ack + 1; the input becomes neutral (lastMx = lastMy = 0, lastPrep = false), so after a drop of
 * any length the chef never resumes the old move on its own; disconnectedAtTick = tick; playerLeft.
 * On true: playerBack, nothing else is reset. The chef stays in the world.
 */
export function setPlayerConnected(state: MatchState, slot: Slot, connected: boolean): void {
  const p = getPlayer(state, slot);
  if (p === null || !p.present || p.connected === connected) return;
  if (connected) {
    p.connected = true;
    p.disconnectedAtTick = null;
    state.pendingEvents.push({ e: "playerBack", slot });
  } else {
    p.input.queue = [];
    p.input.lastQueuedSeq = p.input.ackSeq;
    p.input.lastMx = 0;
    p.input.lastMy = 0;
    p.input.lastPrep = false;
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
