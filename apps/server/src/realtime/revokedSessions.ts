import type { Clock } from "../time/clock";

/**
 * Session ids logged out in the last `memoryMs`, at most `maxEntries` of them (the oldest is
 * forgotten first). A handshake whose session look-up finished just before a logout reaches the
 * `connection` handler after `disconnectSession` ran; this lets the handler refuse it. Entries expire
 * lazily on the injected clock: no timer.
 */
export class RevokedSessions {
  /** Session id to the time it was added; insertion order is time order (the clock never runs back). */
  private readonly added = new Map<string, number>();

  constructor(
    private readonly clock: Clock,
    private readonly memoryMs: number,
    private readonly maxEntries: number,
  ) {}

  add(sessionId: string): void {
    this.expire();
    this.added.delete(sessionId);
    while (this.added.size >= this.maxEntries) {
      const oldest = this.added.keys().next();
      if (oldest.done === true) break;
      this.added.delete(oldest.value);
    }
    this.added.set(sessionId, this.clock.now());
  }

  has(sessionId: string): boolean {
    this.expire();
    return this.added.has(sessionId);
  }

  size(): number {
    this.expire();
    return this.added.size;
  }

  private expire(): void {
    const cutoff = this.clock.now() - this.memoryMs;
    for (const [sessionId, at] of this.added) {
      if (at > cutoff) return;
      this.added.delete(sessionId);
    }
  }
}
