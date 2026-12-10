// The per-player input queue (contracts §5.2). It is the authority on what each chef does, and the
// browser's prediction runs it without the server's gate in front, so it trusts nothing: hostile
// values are ignored, never thrown on; each slot's queue and budget are its own; the queue never
// holds more than INPUT_QUEUE_MAX inputs.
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

/** A copy of the known fields of `raw`, or null unless seq, mx and my are finite numbers. */
function sanitize(raw: unknown): InputMsg | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const { seq, mx, my } = r;
  if (typeof seq !== "number" || typeof mx !== "number" || typeof my !== "number") return null;
  if (!Number.isFinite(seq) || !Number.isFinite(mx) || !Number.isFinite(my)) return null;
  const msg: InputMsg = { seq, mx, my, prep: r["prep"] === true };
  if (r["dash"] === true) msg.dash = true;
  if (r["interact"] === true) msg.interact = true;
  if (r["throw"] === true) msg.throw = true;
  return msg;
}

/**
 * Accepts or drops one input (§5.2). Ignored unless the phase is "playing", the slot's player is
 * present and connected, seq/mx/my are finite and seq > lastQueuedSeq. Dropped if credits < 1.
 * Otherwise it costs one credit, becomes lastQueuedSeq, resets ticksSinceReceived and is appended;
 * beyond INPUT_QUEUE_MAX waiting, the oldest are dropped. Never throws on bad input.
 */
export function queueInput(state: MatchState, slot: number, input: InputMsg): void {
  if (state.phase !== "playing") return;
  const p = state.players.find((pl) => pl.slot === slot);
  if (p === undefined || !p.present || !p.connected) return;
  const msg = sanitize(input);
  const q = p.input;
  if (msg === null || !(msg.seq > q.lastQueuedSeq)) return;
  if (!(q.credits >= 1)) return;
  q.credits -= 1;
  q.lastQueuedSeq = msg.seq;
  q.ticksSinceReceived = 0;
  q.queue.push(msg);
  while (q.queue.length > INPUT_QUEUE_MAX) q.queue.shift();
}

/**
 * Takes this tick's inputs from the queue (§5.2). With an empty queue, one synthesized input
 * (real: false): seq = ackSeq, the last applied move and prep, or zeros once ticksSinceReceived ≥
 * INPUT_STALE_TICKS, and no presses. Otherwise the oldest one, or INPUT_MAX_PER_TICK of them when
 * at least INPUT_CATCHUP_THRESHOLD are waiting. ackSeq and the last* fields are tickMatch's.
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
