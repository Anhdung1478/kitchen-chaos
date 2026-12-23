// The moment at which walkers, cars, planks and embers are drawn. `MatchRuntime.lookTick` is the
// tick of the drawn local chef; on a link that jitters it stands still or jumps by a tick or two in
// some frames, which a car (0.12 tiles a tick) shows as judder. This clock runs evenly and follows it.

/**
 * The most this clock may be off `lookTick`, in ticks (16.7 ms). The walkers push the predicted chef
 * at the true tick, and the fastest one the rules allow walks 3 tiles a second, 0.05 tiles a tick: so
 * a walker is never drawn more than 0.05 tiles from where it pushes.
 */
export const MAX_OFF_TICKS = 1;
/** Farther off than this (a rejoin, a tab that slept) the clock is set anew, backwards too. */
export const JUMP_TICKS = 15;
/** The time constant with which it closes what is left of the difference. */
const FOLLOW_MS = 100;
const TICKS_PER_MS = 60 / 1000;

export class LookClock {
  /** The tick to draw at; never less than before, but for a jump. NaN before the first update. */
  tick = Number.NaN;
  /** The last update set the clock anew: what lies between was not seen. */
  jumped = false;
  private lastMs = 0;

  /** Once per frame: the runtime's lookTick, and the frame's time in milliseconds. */
  update(lookTick: number, nowMs: number): number {
    const passed = Math.max(0, nowMs - this.lastMs);
    this.lastMs = nowMs;
    this.jumped = !(Math.abs(lookTick - this.tick) <= JUMP_TICKS); // the first one too: NaN
    if (this.jumped) {
      this.tick = lookTick;
      return this.tick;
    }
    let next = this.tick + passed * TICKS_PER_MS;
    next += (lookTick - next) * (1 - Math.exp(-passed / FOLLOW_MS));
    next = Math.min(lookTick + MAX_OFF_TICKS, Math.max(lookTick - MAX_OFF_TICKS, next));
    if (next > this.tick) this.tick = next;
    return this.tick;
  }
}
