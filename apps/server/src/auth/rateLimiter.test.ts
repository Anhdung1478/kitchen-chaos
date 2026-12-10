import { describe, expect, it, vi } from "vitest";
import { ManualClock } from "../time/manualClock";
import type { Logger } from "../util/logger";
import { SlidingWindowLimiter, startLimiterPruning } from "./rateLimiter";

const WINDOW = 15 * 60 * 1000;

function setup(limit = 5, windowMs = WINDOW) {
  const clock = new ManualClock(1_000_000);
  const limiter = new SlidingWindowLimiter({ limit, windowMs, clock });
  return { clock, limiter };
}

describe("SlidingWindowLimiter", () => {
  it("is limited once the limit is reached", () => {
    const { limiter } = setup();
    for (let i = 0; i < 4; i++) limiter.record("k");
    expect(limiter.isLimited("k")).toBe(false);
    limiter.record("k");
    expect(limiter.count("k")).toBe(5);
    expect(limiter.isLimited("k")).toBe(true);
  });

  it("slides exactly at the window boundary", () => {
    const { clock, limiter } = setup();
    limiter.record("k"); // the event at t = 0
    clock.advance(1000);
    for (let i = 0; i < 4; i++) limiter.record("k"); // four more at t = 1000
    expect(limiter.isLimited("k")).toBe(true);

    clock.advance(WINDOW - 1000 - 1); // now = t0 + WINDOW - 1
    expect(limiter.count("k")).toBe(5);
    expect(limiter.isLimited("k")).toBe(true);

    clock.advance(1); // now = t0 + WINDOW: the first event leaves
    expect(limiter.count("k")).toBe(4);
    expect(limiter.isLimited("k")).toBe(false);
  });

  it("reports retryAfterMs as the time until the oldest counted event leaves", () => {
    const { clock, limiter } = setup();
    expect(limiter.retryAfterMs("k")).toBe(0);
    for (let i = 0; i < 5; i++) limiter.record("k");
    expect(limiter.retryAfterMs("k")).toBe(WINDOW);
    clock.advance(1000);
    expect(limiter.retryAfterMs("k")).toBe(WINDOW - 1000);
    clock.advance(WINDOW - 1000 - 1);
    expect(limiter.retryAfterMs("k")).toBe(1);
    clock.advance(1);
    expect(limiter.retryAfterMs("k")).toBe(0);
  });

  it("is 0 below the limit and counts down to the event that frees a slot when over it", () => {
    const { clock, limiter } = setup(2, 1000);
    limiter.record("k");
    expect(limiter.retryAfterMs("k")).toBe(0);
    clock.advance(100);
    limiter.record("k");
    clock.advance(100);
    limiter.record("k"); // 3 events at 0, 100, 200 with limit 2: the 100 ms event must leave
    expect(limiter.isLimited("k")).toBe(true);
    expect(limiter.retryAfterMs("k")).toBe(900); // the event at 100 frees the slot at 1100
    clock.advance(800); // now = 1000: the event at 0 left, two remain: still limited
    expect(limiter.isLimited("k")).toBe(true);
    expect(limiter.retryAfterMs("k")).toBe(100);
    clock.advance(100); // now = 1100: only the event at 200 remains
    expect(limiter.isLimited("k")).toBe(false);
  });

  it("tryConsume allows the limit then refuses without recording the refusal", () => {
    const { clock, limiter } = setup();
    for (let i = 0; i < 5; i++) expect(limiter.tryConsume("k")).toBe(true);
    for (let i = 0; i < 10; i++) expect(limiter.tryConsume("k")).toBe(false);
    expect(limiter.count("k")).toBe(5);
    clock.advance(WINDOW);
    expect(limiter.tryConsume("k")).toBe(true);
  });

  it("keeps keys independent", () => {
    const { limiter } = setup();
    for (let i = 0; i < 5; i++) limiter.record("a");
    expect(limiter.isLimited("a")).toBe(true);
    expect(limiter.isLimited("b")).toBe(false);
    expect(limiter.count("b")).toBe(0);
    expect(limiter.tryConsume("b")).toBe(true);
    expect(limiter.count("a")).toBe(5);
  });

  it("reset clears one key only", () => {
    const { limiter } = setup();
    for (let i = 0; i < 5; i++) {
      limiter.record("a");
      limiter.record("b");
    }
    limiter.reset("a");
    expect(limiter.count("a")).toBe(0);
    expect(limiter.isLimited("a")).toBe(false);
    expect(limiter.isLimited("b")).toBe(true);
    expect(limiter.size()).toBe(1);
  });

  it("prune drops idle keys so memory does not grow", () => {
    const { clock, limiter } = setup();
    for (let i = 0; i < 1000; i++) limiter.record(`ip-${i}`);
    expect(limiter.size()).toBe(1000);
    limiter.prune();
    expect(limiter.size()).toBe(1000); // all still inside the window
    clock.advance(WINDOW - 1);
    limiter.prune();
    expect(limiter.size()).toBe(1000);
    clock.advance(1);
    limiter.prune();
    expect(limiter.size()).toBe(0);
  });

  it("prune keeps a key that still has an event in the window and forgets the old ones", () => {
    const { clock, limiter } = setup();
    limiter.record("old");
    clock.advance(WINDOW - 10);
    limiter.record("fresh");
    clock.advance(10);
    limiter.prune();
    expect(limiter.size()).toBe(1);
    expect(limiter.count("fresh")).toBe(1);
    expect(limiter.count("old")).toBe(0);
  });

  it("does not store a key for read-only calls", () => {
    const { limiter } = setup();
    limiter.count("x");
    limiter.isLimited("x");
    limiter.retryAfterMs("x");
    limiter.reset("x");
    expect(limiter.size()).toBe(0);
  });

  it("does not let a hostile key collide with another key", () => {
    const { limiter } = setup(1, WINDOW);
    const long = "a".repeat(100_000);
    const hostile = [
      "ip:1.2.3.4",
      "ip",
      "1.2.3.4",
      "ip:1.2.3.4:",
      "a\0b",
      "a",
      "b",
      "a:b",
      "__proto__",
      "constructor",
      "toString",
      "hasOwnProperty",
      "",
      long,
      `${long}b`,
      "ключ",
      "\u{1F600}",
    ];
    for (const key of hostile) expect(limiter.tryConsume(key)).toBe(true);
    expect(limiter.size()).toBe(hostile.length);
    for (const key of hostile) expect(limiter.isLimited(key)).toBe(true);
    expect(limiter.isLimited("not-recorded")).toBe(false);
  });

  it("rejects a nonsensical configuration", () => {
    const clock = new ManualClock();
    expect(() => new SlidingWindowLimiter({ limit: 0, windowMs: 1000, clock })).toThrow();
    expect(() => new SlidingWindowLimiter({ limit: 1, windowMs: 0, clock })).toThrow();
    expect(() => new SlidingWindowLimiter({ limit: 1.5, windowMs: 1000, clock })).toThrow();
    for (const maxKeys of [0, -1, 2.5, Number.NaN]) {
      expect(
        () => new SlidingWindowLimiter({ limit: 1, windowMs: 1000, clock, maxKeys }),
      ).toThrow();
    }
  });
});

describe("SlidingWindowLimiter.release", () => {
  it("removes the newest event, so the oldest still decides the retry time", () => {
    const { clock, limiter } = setup(2);
    const t0 = clock.now();
    limiter.record("k");
    clock.advance(100);
    limiter.record("k");
    clock.advance(100);
    limiter.record("k"); // events at t0, t0+100, t0+200
    limiter.release("k");
    expect(limiter.count("k")).toBe(2);
    expect(limiter.isLimited("k")).toBe(true);
    // The blocking event is still the one at t0: the newest (t0+200) was removed.
    expect(limiter.retryAfterMs("k")).toBe(t0 + WINDOW - clock.now());
    limiter.release("k");
    expect(limiter.count("k")).toBe(1);
    expect(limiter.isLimited("k")).toBe(false);
  });

  it("never goes below zero, deletes an emptied key and ignores an unknown one", () => {
    const { limiter } = setup();
    limiter.release("unknown");
    expect(limiter.size()).toBe(0);
    limiter.record("k");
    limiter.release("k");
    expect(limiter.size()).toBe(0);
    limiter.release("k");
    expect(limiter.count("k")).toBe(0);
    expect(limiter.size()).toBe(0);
    expect(limiter.tryConsume("k")).toBe(true);
    expect(limiter.count("k")).toBe(1);
  });

  it("does not remove an expired event or a key's earlier live events beyond the newest", () => {
    const { clock, limiter } = setup();
    limiter.record("old");
    clock.advance(WINDOW);
    limiter.release("old"); // its only event has expired: nothing to give back
    expect(limiter.size()).toBe(0);

    limiter.record("mixed");
    clock.advance(WINDOW - 10);
    limiter.record("mixed");
    clock.advance(10); // the first event has expired, the second is live
    limiter.release("mixed");
    expect(limiter.count("mixed")).toBe(0);
    expect(limiter.size()).toBe(0);
  });
});

describe("SlidingWindowLimiter with maxKeys", () => {
  function capped(maxKeys: number, limit: number) {
    const clock = new ManualClock(1_000_000);
    const warnings: { msg: string; fields: Record<string, unknown> | undefined }[] = [];
    const logger: Logger = {
      info: () => undefined,
      warn: (msg, fields) => warnings.push({ msg, fields }),
      error: () => undefined,
    };
    const limiter = new SlidingWindowLimiter({ limit, windowMs: WINDOW, clock, maxKeys, logger });
    const sweeps = vi.spyOn(limiter as unknown as { sweep: () => void }, "sweep");
    return { clock, limiter, warnings, sweeps };
  }

  /** Stores `keys` with `events` events each, all at the current time. */
  function fill(limiter: SlidingWindowLimiter, keys: string[], events: number) {
    for (const key of keys) for (let i = 0; i < events; i++) limiter.record(key);
  }

  it("admits a new key at once when every stored key has expired, without waiting for prune", () => {
    const { clock, limiter } = capped(3, 1);
    fill(limiter, ["a", "b", "c"], 1);
    clock.advance(WINDOW);
    expect(limiter.isLimited("new")).toBe(false);
    expect(limiter.tryConsume("new")).toBe(true);
    expect(limiter.size()).toBe(1);
  });

  it("evicts the oldest key that is not limited and keeps the limited ones", () => {
    const { limiter } = capped(4, 2);
    fill(limiter, ["limited-1"], 2);
    fill(limiter, ["open-1"], 1);
    fill(limiter, ["limited-2"], 2);
    fill(limiter, ["open-2"], 1);

    expect(limiter.tryConsume("new-1")).toBe(true);
    expect(limiter.count("open-1")).toBe(0); // the oldest unlimited key went
    expect(limiter.count("open-2")).toBe(1);
    expect(limiter.tryConsume("new-2")).toBe(true);
    expect(limiter.count("open-2")).toBe(0);
    for (const key of ["limited-1", "limited-2"]) expect(limiter.isLimited(key)).toBe(true);
    expect(limiter.size()).toBe(4);
  });

  it("keeps serving the keys it already stores while full", () => {
    const { limiter } = capped(3, 2);
    fill(limiter, ["k0", "k1", "k2"], 1);
    expect(limiter.tryConsume("k0")).toBe(true);
    expect(limiter.isLimited("k0")).toBe(true);
    expect(limiter.tryConsume("k0")).toBe(false);
    expect(limiter.retryAfterMs("k1")).toBe(0);
    expect(limiter.size()).toBe(3);
  });

  it("refuses a new key only when every stored key is limited, with the time until one frees", () => {
    const { clock, limiter } = capped(3, 1);
    limiter.record("k0");
    clock.advance(10_000);
    limiter.record("k1");
    clock.advance(10_000);
    limiter.record("k2");
    clock.advance(10_000); // k0 frees at +WINDOW, which is WINDOW - 30 s from now

    expect(limiter.isLimited("new")).toBe(true);
    expect(limiter.tryConsume("new")).toBe(false);
    limiter.record("new");
    expect(limiter.count("new")).toBe(0);
    expect(limiter.size()).toBe(3);
    expect(limiter.retryAfterMs("new")).toBe(WINDOW - 30_000);
    for (const key of ["k0", "k1", "k2"]) expect(limiter.isLimited(key)).toBe(true);

    clock.advance(WINDOW - 30_000);
    expect(limiter.tryConsume("new")).toBe(true);
    expect(limiter.count("k0")).toBe(0);
    expect(limiter.isLimited("k1")).toBe(true);
  });

  it("never evicts a limited key, however many new keys arrive", () => {
    const { clock, limiter } = capped(3, 1);
    fill(limiter, ["victim-1", "victim-2", "victim-3"], 1);
    for (let round = 0; round < 5; round++) {
      for (let i = 0; i < 100; i++) expect(limiter.tryConsume(`flood-${round}-${i}`)).toBe(false);
      clock.advance(1000);
    }
    for (const key of ["victim-1", "victim-2", "victim-3"])
      expect(limiter.isLimited(key)).toBe(true);
  });

  it("scans the stored keys at most once per second under a flood", () => {
    const { clock, limiter, sweeps } = capped(3, 1);
    fill(limiter, ["a", "b", "c"], 1);
    expect(sweeps).not.toHaveBeenCalled(); // no scan while there is room

    for (let i = 0; i < 1000; i++) limiter.tryConsume(`flood-${i}`);
    expect(sweeps).toHaveBeenCalledTimes(1);
    clock.advance(999);
    for (let i = 0; i < 1000; i++) limiter.tryConsume(`more-${i}`);
    expect(sweeps).toHaveBeenCalledTimes(1);
    clock.advance(1);
    for (let i = 0; i < 1000; i++) limiter.tryConsume(`again-${i}`);
    expect(sweeps).toHaveBeenCalledTimes(2);
  });

  it("evicts without a new scan while the last scan is under a second old", () => {
    const { limiter, sweeps } = capped(3, 2);
    fill(limiter, ["a", "b", "c"], 1);
    for (let i = 0; i < 50; i++) expect(limiter.tryConsume(`new-${i}`)).toBe(true);
    expect(sweeps).toHaveBeenCalledTimes(1);
    expect(limiter.size()).toBe(3);
  });

  it("logs a refusal once per prune interval, without the key", () => {
    const { limiter, warnings } = capped(3, 1);
    fill(limiter, ["k0", "k1", "k2"], 1);
    for (let i = 0; i < 10; i++) limiter.tryConsume(`secret-${i}`);
    limiter.record("secret-x");
    limiter.isLimited("secret-y");
    expect(warnings).toEqual([
      {
        msg: "rate limiter full: refusing new keys",
        fields: { maxKeys: 3, limit: 1, windowMs: WINDOW },
      },
    ]);
    limiter.prune();
    limiter.tryConsume("secret-z");
    expect(warnings).toHaveLength(2);
    expect(JSON.stringify(warnings)).not.toContain("secret");
  });

  it("does not log, scan or evict while below the cap", () => {
    const { limiter, warnings, sweeps } = capped(3, 1);
    fill(limiter, ["k0", "k1"], 1);
    expect(limiter.tryConsume("new")).toBe(true);
    expect(warnings).toEqual([]);
    expect(sweeps).not.toHaveBeenCalled();
    expect(limiter.size()).toBe(3);
  });
});

describe("startLimiterPruning", () => {
  it("prunes every limiter on each interval, including ones added later", () => {
    const clock = new ManualClock(0);
    const a = new SlidingWindowLimiter({ limit: 1, windowMs: 1000, clock });
    const limiters = [a];
    startLimiterPruning(clock, limiters, 5000);
    a.record("x");
    clock.advance(4999);
    expect(a.size()).toBe(1);
    clock.advance(1);
    expect(a.size()).toBe(0);

    const b = new SlidingWindowLimiter({ limit: 1, windowMs: 1000, clock });
    limiters.push(b);
    b.record("y");
    clock.advance(5000);
    expect(b.size()).toBe(0);
  });

  it("stops: no prune runs and no timer remains after the returned stop function", () => {
    const clock = new ManualClock(0);
    const limiter = new SlidingWindowLimiter({ limit: 1, windowMs: 1000, clock });
    const stop = startLimiterPruning(clock, [limiter], 5000);
    expect(clock.pendingTimers()).toBe(1);
    stop();
    expect(clock.pendingTimers()).toBe(0);
    limiter.record("x");
    clock.advance(60_000);
    expect(limiter.size()).toBe(1); // nothing pruned it
    stop(); // stopping twice is harmless
  });
});
