import type { Clock } from "../time/clock";

/**
 * The users whose password was reset in the last `memoryMs`, at most `maxEntries` of them (the
 * oldest is forgotten first). A handshake takes a `mark` before it reads its session; if its user
 * was reset after that mark, the session it read is out of date, whichever session it was. Marks
 * count resets instead of milliseconds, so a login right after the reset is never mistaken for an
 * old one. Entries expire lazily on the injected clock: no timer.
 */
export class UserResets {
  private resets = 0;
  /** User id to its last reset; insertion order is time order (the clock never runs back). */
  private readonly last = new Map<string, { reset: number; at: number }>();

  constructor(
    private readonly clock: Clock,
    private readonly memoryMs: number,
    private readonly maxEntries: number,
  ) {}

  /** The number of the latest reset of any user. */
  mark(): number {
    return this.resets;
  }

  add(userId: string): void {
    this.expire();
    this.last.delete(userId);
    while (this.last.size >= this.maxEntries) {
      const oldest = this.last.keys().next();
      if (oldest.done === true) break;
      this.last.delete(oldest.value);
    }
    this.resets += 1;
    this.last.set(userId, { reset: this.resets, at: this.clock.now() });
  }

  /** True when the user was reset after `mark` was taken. */
  hasSince(userId: string, mark: number): boolean {
    this.expire();
    return (this.last.get(userId)?.reset ?? 0) > mark;
  }

  size(): number {
    this.expire();
    return this.last.size;
  }

  private expire(): void {
    const cutoff = this.clock.now() - this.memoryMs;
    for (const [userId, { at }] of this.last) {
      if (at > cutoff) return;
      this.last.delete(userId);
    }
  }
}
