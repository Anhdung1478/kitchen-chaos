// The per-player input queue (contracts §5.2). The server runs it as the authority on what each
// chef does; it is the last line of defence behind the server's schema check and input gate, so it
// trusts nothing: hostile values are ignored, never thrown on; each slot's queue and budget are its
// own; the queue never holds more than INPUT_QUEUE_MAX inputs; a dropped input allocates nothing.
import type { InputMsg } from "@kc/shared";
import {
  INPUT_CATCHUP_THRESHOLD,
  INPUT_MAX_PER_TICK,
  INPUT_QUEUE_MAX,
  INPUT_STALE_TICKS,
} from "@kc/shared";
import type { InputQueueState, MatchState } from "./types";

export interface TickInput {
  input: InputMsg;
  real: boolean;
}

/** The stored copy: the known fields only, each press present only when it is exactly true. */
function copyOf(r: Record<string, unknown>, seq: number, mx: number, my: number): InputMsg {
  const msg: InputMsg = { seq, mx, my, prep: r["prep"] === true };
  if (r["dash"] === true) msg.dash = true;
  if (r["interact"] === true) msg.interact = true;
  if (r["throw"] === true) msg.throw = true;
  return msg;
}

/**
 * Accepts or drops one input (§5.2). Ignored, with no state change, unless: the phase is
 * "playing"; the slot's player is present and connected; seq is a non-negative safe integer
 * (Number.isSafeInteger(seq) && seq >= 0, as the wire schema); mx and my are finite numbers; and
 * seq > lastQueuedSeq. Dropped if credits < 1. Otherwise it costs one credit, becomes
 * lastQueuedSeq, resets ticksSinceReceived and a copy is appended; beyond INPUT_QUEUE_MAX waiting,
 * the oldest are dropped. Never throws on bad input. A client that sends the largest safe integer
 * locks its own slot for the rest of the match; that harms only the sender and is accepted.
 */
export function queueInput(state: MatchState, slot: number, input: InputMsg): void {
  if (state.phase !== "playing") return;
  const p = state.players.find((pl) => pl.slot === slot);
  if (p === undefined || !p.present || !p.connected) return;
  if (typeof input !== "object" || input === null) return;
  const r = input as unknown as Record<string, unknown>;
  const { seq, mx, my } = r;
  if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 0) return;
  if (typeof mx !== "number" || !Number.isFinite(mx)) return;
  if (typeof my !== "number" || !Number.isFinite(my)) return;
  const q = p.input;
  if (!(seq > q.lastQueuedSeq)) return;
  if (!(q.credits >= 1)) return;
  q.credits -= 1;
  q.lastQueuedSeq = seq;
  q.ticksSinceReceived = 0;
  q.queue.push(copyOf(r, seq, mx, my));
  while (q.queue.length > INPUT_QUEUE_MAX) q.queue.shift();
}

/**
 * Takes this tick's inputs from the queue (§5.2). With an empty queue, one synthesized input
 * (real: false): seq = ackSeq, the last applied move and prep, or zeros once ticksSinceReceived ≥
 * INPUT_STALE_TICKS, and no presses. Otherwise the oldest one when fewer than
 * INPUT_CATCHUP_THRESHOLD are waiting, else the oldest min(INPUT_MAX_PER_TICK, waiting) ("up to
 * INPUT_MAX_PER_TICK"). ackSeq and the last* fields are tickMatch's.
 */
export function takeTickInputs(q: InputQueueState): TickInput[] {
  const waiting = q.queue.length;
  if (waiting === 0) {
    const stale = q.ticksSinceReceived >= INPUT_STALE_TICKS;
    const input: InputMsg = {
      seq: q.ackSeq,
      mx: stale ? 0 : q.lastMx,
      my: stale ? 0 : q.lastMy,
      prep: stale ? false : q.lastPrep,
    };
    return [{ input, real: false }];
  }
  const n = waiting >= INPUT_CATCHUP_THRESHOLD ? Math.min(INPUT_MAX_PER_TICK, waiting) : 1;
  return q.queue.splice(0, n).map((input) => ({ input, real: true }));
}
