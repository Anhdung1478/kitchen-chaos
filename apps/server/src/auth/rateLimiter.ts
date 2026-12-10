import type { Clock } from "../time/clock";
import type { Logger } from "../util/logger";

export interface SlidingWindowLimiterOptions {
  limit: number;
  windowMs: number;
  clock: Clock;
  /**
   * The most keys stored at once (default: no cap). When full, a key that is not stored is treated
   * as limited: `isLimited` is true, `tryConsume` refuses, `record` drops the event and
   * `retryAfterMs` is `windowMs`. Stored keys are never evicted; expired ones leave at `prune()`.
   */
  maxKeys?: number;
  /** Warned at most once per `prune()` interval when a new key is refused because the limiter is full. */
  logger?: Logger;
}

/**
 * A sliding log of event times per key. An event at time `t` counts while `now - t < windowMs`.
 * Keys live in a `Map`, so any string (very long, with separators, `__proto__`) is just its own key.
 * Idle keys are dropped by `prune()`.
 */
export class SlidingWindowLimiter {
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly clock: Clock;
  private readonly maxKeys: number;
  private readonly logger: Logger | undefined;
  /** Whether the "full" warning was logged since the last `prune()`. */
  private fullLogged = false;
  /** Event times per key, oldest first (the clock never runs backwards). Never holds an empty list. */
  private readonly events = new Map<string, number[]>();

  constructor(opts: SlidingWindowLimiterOptions) {
    if (!Number.isInteger(opts.limit) || opts.limit < 1) {
      throw new Error("SlidingWindowLimiter: limit must be a positive integer");
    }
    if (!Number.isFinite(opts.windowMs) || opts.windowMs <= 0) {
      throw new Error("SlidingWindowLimiter: windowMs must be positive");
    }
    if (opts.maxKeys !== undefined && (!Number.isInteger(opts.maxKeys) || opts.maxKeys < 1)) {
      throw new Error("SlidingWindowLimiter: maxKeys must be a positive integer");
    }
    this.limit = opts.limit;
    this.windowMs = opts.windowMs;
    this.clock = opts.clock;
    this.maxKeys = opts.maxKeys ?? Number.POSITIVE_INFINITY;
    this.logger = opts.logger;
  }

  /** Events for `key` in (now - windowMs, now]. */
  count(key: string): number {
    return this.live(key)?.length ?? 0;
  }

  /** True when the key has reached the limit, or is not stored and the limiter is full. */
  isLimited(key: string): boolean {
    const list = this.live(key);
    if (list === undefined) return this.refusesNewKey();
    return list.length >= this.limit;
  }

  /** Records an event; a new key is dropped when the limiter is full. */
  record(key: string): void {
    const now = this.clock.now();
    const list = this.live(key);
    if (list !== undefined) list.push(now);
    else if (!this.refusesNewKey()) this.events.set(key, [now]);
  }

  /** Records the event and returns true unless the key is already limited; a refusal is not recorded. */
  tryConsume(key: string): boolean {
    if (this.isLimited(key)) return false;
    this.record(key);
    return true;
  }

  reset(key: string): void {
    this.events.delete(key);
  }

  /**
   * Milliseconds until the key can be used again: 0 when it is not limited, otherwise the time until
   * enough old events have left the window to bring the count below the limit (for a count equal to
   * the limit, that is the time until the oldest event leaves).
   */
  retryAfterMs(key: string): number {
    const list = this.live(key);
    if (list === undefined) return this.events.size >= this.maxKeys ? this.windowMs : 0;
    if (list.length < this.limit) return 0;
    const blocking = list[list.length - this.limit];
    if (blocking === undefined) return 0;
    return Math.max(0, blocking + this.windowMs - this.clock.now());
  }

  /** Drops every key with no event in the window, and re-arms the "full" warning. */
  prune(): void {
    for (const key of [...this.events.keys()]) this.live(key);
    this.fullLogged = false;
  }

  /** The number of keys currently stored. */
  size(): number {
    return this.events.size;
  }

  /** True when there is no room for another key; warns once per prune interval (never the key). */
  private refusesNewKey(): boolean {
    if (this.events.size < this.maxKeys) return false;
    if (!this.fullLogged) {
      this.fullLogged = true;
      this.logger?.warn("rate limiter full: refusing new keys", {
        maxKeys: this.maxKeys,
        limit: this.limit,
        windowMs: this.windowMs,
      });
    }
    return true;
  }

  /** The key's events still in the window; trims the expired ones and forgets an emptied key. */
  private live(key: string): number[] | undefined {
    const list = this.events.get(key);
    if (list === undefined) return undefined;
    const cutoff = this.clock.now() - this.windowMs;
    let expired = 0;
    while (expired < list.length && (list[expired] as number) <= cutoff) expired++;
    if (expired === list.length) {
      this.events.delete(key);
      return undefined;
    }
    if (expired > 0) list.splice(0, expired);
    return list;
  }
}

/**
 * Prunes every limiter in `limiters` each `intervalMs` on the injected clock. The array is read at
 * each tick, so limiters registered later are included. Returns the function that stops the job.
 */
export function startLimiterPruning(
  clock: Clock,
  limiters: readonly SlidingWindowLimiter[],
  intervalMs: number,
): () => void {
  const handle = clock.setInterval(() => {
    for (const limiter of limiters) limiter.prune();
  }, intervalMs);
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    clock.clearInterval(handle);
  };
}
