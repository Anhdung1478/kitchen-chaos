import type { Clock } from "../time/clock";
import type { Logger } from "../util/logger";

export interface SlidingWindowLimiterOptions {
  limit: number;
  windowMs: number;
  clock: Clock;
  /**
   * The most keys stored at once (default: no cap). When a new key arrives and the limiter is full:
   * (a) expired keys are dropped, at most once per second; (b) if still full, the oldest stored key
   * that is not limited is evicted; (c) only when every stored key is limited is the new key refused
   * as limited (`isLimited` true, `tryConsume` false, `record` dropped, `retryAfterMs` the time until
   * one can be admitted). A limited key is never evicted.
   */
  maxKeys?: number;
  /** Warned at most once per `prune()` interval when a new key is refused because every key is limited. */
  logger?: Logger;
}

/** The least time between two scans of all keys made to admit a new key into a full limiter. */
const FULL_SCAN_INTERVAL_MS = 1000;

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
  /** When a full limiter may next drop expired keys and restart its eviction pass. */
  private nextScanAt = Number.NEGATIVE_INFINITY;
  /** The eviction pass over the keys, oldest first; undefined once it has found nothing more. */
  private evictionPass: Iterator<string> | undefined;
  /** The earliest time a key seen limited during the current eviction pass stops being limited. */
  private passFreeAt = Number.POSITIVE_INFINITY;
  /** Until when a new key is refused, set when the eviction pass ends without finding a key. */
  private refusedUntil = Number.NEGATIVE_INFINITY;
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
    if (list === undefined) return !this.makeRoom();
    return list.length >= this.limit;
  }

  /** Records an event; a new key is dropped when the limiter is full. */
  record(key: string): void {
    const now = this.clock.now();
    const list = this.live(key);
    if (list !== undefined) list.push(now);
    else if (this.makeRoom()) this.events.set(key, [now]);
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
   * Gives back one event: removes the key's newest live event (a no-op for an unknown key or one
   * whose events have all expired) and forgets the key when none is left.
   */
  release(key: string): void {
    const list = this.live(key);
    if (list === undefined) return;
    list.pop();
    if (list.length === 0) this.events.delete(key);
  }

  /**
   * Milliseconds until the key can be used again: 0 when it is not limited, otherwise the time until
   * enough old events have left the window to bring the count below the limit (for a count equal to
   * the limit, that is the time until the oldest event leaves).
   */
  retryAfterMs(key: string): number {
    const list = this.live(key);
    const now = this.clock.now();
    if (list === undefined) {
      return this.events.size >= this.maxKeys ? Math.max(0, this.refusedUntil - now) : 0;
    }
    return Math.max(0, this.freeAt(list) - now);
  }

  /** Drops every key with no event in the window, and re-arms the "full" warning. */
  prune(): void {
    this.sweep();
    this.fullLogged = false;
  }

  /** The number of keys currently stored. */
  size(): number {
    return this.events.size;
  }

  /** When the key stops being limited: now or earlier if it is not limited. */
  private freeAt(list: number[]): number {
    const blocking = list[list.length - this.limit];
    return blocking === undefined ? Number.NEGATIVE_INFINITY : blocking + this.windowMs;
  }

  /** Drops every key with no event in the window. */
  private sweep(): void {
    for (const key of [...this.events.keys()]) this.live(key);
  }

  /**
   * True when there is room for one more key, making room if the limiter is full: drop expired keys
   * (at most once per second, which also restarts the eviction pass), else evict the oldest key that
   * is not limited. False only when every key is limited; warns once per prune interval (never a key).
   */
  private makeRoom(): boolean {
    if (this.events.size < this.maxKeys) return true;
    const now = this.clock.now();
    if (now >= this.nextScanAt) {
      this.nextScanAt = now + FULL_SCAN_INTERVAL_MS;
      this.sweep();
      this.evictionPass = this.events.keys();
      this.passFreeAt = Number.POSITIVE_INFINITY;
      if (this.events.size < this.maxKeys) return true;
    }
    if (this.evictOne()) return true;
    this.refusedUntil = Math.max(this.passFreeAt, this.nextScanAt);
    if (!this.fullLogged) {
      this.fullLogged = true;
      this.logger?.warn("rate limiter full: refusing new keys", {
        maxKeys: this.maxKeys,
        limit: this.limit,
        windowMs: this.windowMs,
      });
    }
    return false;
  }

  /**
   * Continues the eviction pass (a live `Map` iterator, so each key is visited once per pass) to the
   * next key that is not limited and removes it. False when the pass ends without one.
   */
  private evictOne(): boolean {
    const pass = this.evictionPass;
    if (pass === undefined) return false;
    for (let next = pass.next(); next.done !== true; next = pass.next()) {
      const list = this.live(next.value);
      if (list === undefined) return true; // it had expired and is gone
      if (list.length < this.limit) {
        this.events.delete(next.value);
        return true;
      }
      this.passFreeAt = Math.min(this.passFreeAt, this.freeAt(list));
    }
    this.evictionPass = undefined;
    return false;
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
