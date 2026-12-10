import { INPUT_CREDITS_MAX, type InputMsg } from "@kc/shared";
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
 * - `seq` must be higher than the last one accepted since the last `reset()` (core: `seq >
 *   lastQueuedSeq`). The runner resets the guard whenever the slot's connection changes, the
 *   moments core resets its own record, so a rejoining client can resume at `ack + 1`.
 * - `seq` must not be above `maxSeq`, a ceiling the caller derives from wall-clock time (a client
 *   sends at most one input per 1/60 s from the start of play).
 * - At most INPUT_CREDITS_MAX inputs between two ticks: core's input budget never banks more.
 */
export class SlotInputGuard {
  private lastSeq = 0;
  private acceptedThisTick = 0;

  /** Records `seq` when it returns `accepted`. */
  admit(seq: number, maxSeq: number): "accepted" | "invalid" | "too_many" {
    if (seq <= this.lastSeq || seq > maxSeq) return "invalid";
    if (this.acceptedThisTick >= INPUT_CREDITS_MAX) return "too_many";
    this.lastSeq = seq;
    this.acceptedThisTick += 1;
    return "accepted";
  }

  /** Call once per simulated tick. */
  nextTick(): void {
    this.acceptedThisTick = 0;
  }

  /** Forgets the sequence and the count. */
  reset(): void {
    this.lastSeq = 0;
    this.acceptedThisTick = 0;
  }
}
