import { INPUT_CREDITS_MAX, TICK_RATE, type InputMsg } from "@kc/shared";
import type { EnginePhase } from "./engine";

// Server-side input checks (network-protocol.md §4). Everything here comes from a client, so it is
// treated as hostile: nothing throws, every refusal is a verdict.

export type InputVerdict = "accepted" | "invalid" | "wrong_phase" | "not_in_match" | "too_many";

type Refusal = { verdict: Exclude<InputVerdict, "accepted"> };

/**
 * The stateless checks. `!slotActive` → `not_in_match`; outside `playing` → `wrong_phase`; a payload
 * that is not an InputMsg (wrong types, a non-finite number, a seq that is not a non-negative safe
 * integer) → `invalid`. Otherwise the move vector is clamped to length 1 and a clean copy, holding
 * only the InputMsg fields, is accepted.
 */
export function checkInput(
  input: InputMsg,
  phase: EnginePhase,
  slotActive: boolean,
): { verdict: "accepted"; input: InputMsg } | Refusal {
  if (!slotActive) return { verdict: "not_in_match" };
  if (phase !== "playing") return { verdict: "wrong_phase" };
  let clean: InputMsg | null;
  try {
    clean = parseInput(input);
  } catch {
    clean = null; // a getter or proxy that throws
  }
  return clean ? { verdict: "accepted", input: clean } : { verdict: "invalid" };
}

function parseInput(value: unknown): InputMsg | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const { seq, mx, my, prep, dash, interact } = raw;
  const throwPressed = raw.throw;
  if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 0) return null;
  if (!isFiniteNumber(mx) || !isFiniteNumber(my)) return null;
  if (typeof prep !== "boolean") return null;
  if (!isOptionalPress(dash) || !isOptionalPress(interact) || !isOptionalPress(throwPressed)) {
    return null;
  }
  const length = Math.hypot(mx, my);
  const divisor = length > 1 ? length : 1;
  const clean: InputMsg = { seq, mx: mx / divisor, my: my / divisor, prep };
  if (dash) clean.dash = true;
  if (interact) clean.interact = true;
  if (throwPressed) clean.throw = true;
  return clean;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isOptionalPress(value: unknown): value is true | undefined {
  return value === undefined || value === true;
}

/**
 * The stateful checks for one slot: the sequence order and the per-tick rate. They are never
 * stricter than core's own rules (contracts.md §5.2), so an honest client is never refused here:
 * - `seq` must be higher than the last one accepted in this session (core: `seq >
 *   lastQueuedSeq`). A session begins with each `match:start` the player is sent (`startSession`):
 *   the client then numbers its inputs from that keyframe's `ack + 1`.
 * - `seq` must not be further ahead than the time since the session began allows: a client sends
 *   at most one input per tick. After the session's first input there is a second of slack, for a
 *   client clock that runs fast (0.1 % fast is 0.6 s over a 10-minute match). The first one gets
 *   none: a number left over from an older connection, which would block every number up to it, is
 *   refused.
 * - At most INPUT_CREDITS_MAX inputs between two ticks: core's input budget never banks more.
 */
export class SlotInputGuard {
  /** The highest number used: the session's ack, then the last input accepted. */
  private lastSeq = 0;
  private acceptedThisTick = 0;
  private sessionAck = 0;
  private sessionTick = 0;
  /** No input of this session has been accepted yet. */
  private fresh = false;

  /**
   * The player was sent a `match:start` whose keyframe has this `ack`, at `nowTicks` of elapsed
   * match time. The count of this tick stays, so a new session gains no extra inputs.
   */
  startSession(ack: number, nowTicks: number): void {
    this.lastSeq = ack;
    this.sessionAck = ack;
    this.sessionTick = nowTicks;
    this.fresh = true;
  }

  /** Records `seq` when it returns `accepted`. `nowTicks`: the elapsed match time in ticks. */
  admit(seq: number, nowTicks: number): "accepted" | "invalid" | "too_many" {
    const slack = this.fresh ? 1 : TICK_RATE;
    const maxSeq = this.sessionAck + (nowTicks - this.sessionTick) + slack;
    if (seq <= this.lastSeq || seq > maxSeq) return "invalid";
    if (this.acceptedThisTick >= INPUT_CREDITS_MAX) return "too_many";
    this.fresh = false;
    this.lastSeq = seq;
    this.acceptedThisTick += 1;
    return "accepted";
  }

  /** Call once per simulated tick. */
  nextTick(): void {
    this.acceptedThisTick = 0;
  }
}
