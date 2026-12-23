// The moment at which walkers, cars, planks and embers are drawn. `MatchRuntime.lookTick` is the
// tick of the drawn local chef; on a link that jitters it stands still or jumps by a tick or two in
// some frames, which a car (0.12 tiles a tick) shows as judder. This clock runs evenly and follows it.

/**
 * The most this clock may be behind `lookTick`, in ticks (16.7 ms), and the most by which it runs ahead
 * of one that goes on or stands. The walkers push the predicted chef at `lookTick`, and the fastest one
 * the rules allow walks 3 tiles a second, 0.05 tiles a tick: so a walker is drawn at most 0.05 tiles
 * behind the place where it pushes.
 */
export const MAX_LAG_TICKS = 1;
/**
 * When `lookTick` steps back (a late message), the clock stands still until it is in time again: a
 * walker is then drawn up to 0.2 tiles ahead of where it pushes, a car (7 tiles a second) half a tile.
 * With a longer lead it is set back to `lookTick` in one step: better a hop that is seen than a car
 * drawn far from where it hits.
 */
export const MAX_LEAD_TICKS = 4;
/** Farther behind than this (a tab that slept) the clock is set anew, and what lies between is unseen. */
export const JUMP_TICKS = 15;
/** The time constant with which it closes what is left of the difference. */
const FOLLOW_MS = 100;
const TICKS_PER_MS = 60 / 1000;
const ROUNDING = 1e-6;

export class LookClock {
  /**
   * The tick to draw at: from `lookTick - MAX_LAG_TICKS` to `lookTick + MAX_LEAD_TICKS`, and never less
   * than before, unless it was set back. NaN before the first update.
   */
  tick = Number.NaN;
  /** The last update set the clock anew, forwards: what lies between was not seen. */
  jumped = false;
  private lastMs = 0;

  /** Once per frame: the runtime's lookTick, and the frame's time in milliseconds. */
  update(lookTick: number, nowMs: number): number {
    const passed = Math.max(0, nowMs - this.lastMs);
    this.lastMs = nowMs;
    this.jumped = !(lookTick - this.tick <= JUMP_TICKS); // the first one too: NaN
    if (this.jumped || this.tick - lookTick > MAX_LEAD_TICKS + ROUNDING) {
      this.tick = lookTick;
      return this.tick;
    }
    let next = this.tick + passed * TICKS_PER_MS;
    next += (lookTick - next) * (1 - Math.exp(-passed / FOLLOW_MS));
    next = Math.min(lookTick + MAX_LAG_TICKS, Math.max(lookTick - MAX_LAG_TICKS, next));
    if (next > this.tick) this.tick = next;
    return this.tick;
  }
}
