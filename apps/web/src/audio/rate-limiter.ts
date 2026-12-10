/** A start counts against the global cap for this long. */
const WINDOW_MS = 1000;

export interface RateLimiter {
  /** True (and the start is recorded) if `name` may start now; a refusal records nothing. */
  allow(name: string): boolean;
}

/**
 * Per-name minimum gaps plus a global cap of `globalMaxPerSecond` starts in any rolling 1000 ms.
 * A name missing from `config` has no gap. A start leaves the window when it is 1000 ms old.
 */
export function createRateLimiter(
  config: Record<string, { minGapMs: number }>,
  globalMaxPerSecond: number,
  now: () => number,
): RateLimiter {
  const lastStart = new Map<string, number>();
  const window: number[] = [];

  return {
    allow(name) {
      const t = now();
      while (window.length > 0 && t - (window[0] as number) >= WINDOW_MS) window.shift();
      if (window.length >= globalMaxPerSecond) return false;
      const last = lastStart.get(name);
      const gap = config[name]?.minGapMs ?? 0;
      if (last !== undefined && t - last < gap) return false;
      lastStart.set(name, t);
      window.push(t);
      return true;
    },
  };
}
