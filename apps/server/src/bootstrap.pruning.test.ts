import { describe, expect, it } from "vitest";
import { SlidingWindowLimiter } from "./auth/rateLimiter";
import { startServer } from "./bootstrap";
import { LIMITS } from "./config/limits";
import { systemClock, type Clock, type TimerHandle } from "./time/clock";
import { ManualClock } from "./time/manualClock";
import { createUnitTestDeps } from "./testing/deps";

/**
 * Wraps a real clock and counts the intervals and timeouts it has running: started and not yet
 * cleared (or, for a timeout, not yet fired). Unlike the process's active resources, this sees only
 * the timers started through this clock.
 */
function spyClock(inner: Clock): { clock: Clock; live: () => number; unmatchedClears: number } {
  const running = new Set<number>();
  const spy = { clock: inner, live: () => running.size, unmatchedClears: 0 };
  const clear = (handle: TimerHandle): void => {
    if (!running.delete(handle.id)) spy.unmatchedClears += 1;
  };
  spy.clock = {
    now: () => inner.now(),
    setInterval(fn, ms) {
      const handle = inner.setInterval(fn, ms);
      running.add(handle.id);
      return handle;
    },
    clearInterval(handle) {
      clear(handle);
      inner.clearInterval(handle);
    },
    setTimeout(fn, ms) {
      const handle = inner.setTimeout(() => {
        running.delete(handle.id);
        fn();
      }, ms);
      running.add(handle.id);
      return handle;
    },
    clearTimeout(handle) {
      clear(handle);
      inner.clearTimeout(handle);
    },
  };
  return spy;
}

describe("the limiter prune job", () => {
  it("prunes every registered limiter on the prune interval", async () => {
    const clock = new ManualClock();
    const server = await startServer({ ...createUnitTestDeps(), clock }, { port: 0 });
    try {
      const limiter = new SlidingWindowLimiter({ limit: 1, windowMs: 1000, clock });
      server.services.limiters.push(limiter);
      limiter.record("ip");
      clock.advance(LIMITS.limiterPruneIntervalMs - 1);
      expect(limiter.size()).toBe(1);
      clock.advance(1);
      expect(limiter.size()).toBe(0);
    } finally {
      await server.close();
    }
  });

  it("stops at close(): no prune runs afterwards and no timer remains", async () => {
    const clock = new ManualClock();
    const server = await startServer({ ...createUnitTestDeps(), clock }, { port: 0 });
    const limiter = new SlidingWindowLimiter({ limit: 1, windowMs: 1000, clock });
    server.services.limiters.push(limiter);
    expect(clock.pendingTimers()).toBe(2); // the limiter prune job and the session purge job

    await server.close();

    expect(clock.pendingTimers()).toBe(0);
    limiter.record("ip");
    clock.advance(LIMITS.limiterPruneIntervalMs * 3);
    expect(limiter.size()).toBe(1); // nothing pruned it
  });

  it("closing twice is harmless", async () => {
    const clock = new ManualClock();
    const server = await startServer({ ...createUnitTestDeps(), clock }, { port: 0 });
    await server.close();
    await expect(server.close()).resolves.toBeUndefined();
    expect(clock.pendingTimers()).toBe(0);
  });

  it("leaves no real timer behind with the system clock", async () => {
    const spy = spyClock(systemClock);
    const server = await startServer({ ...createUnitTestDeps(), clock: spy.clock }, { port: 0 });
    expect(spy.live()).toBe(2); // the limiter prune job and the session purge job
    await server.close();
    expect(spy.live()).toBe(0);
    expect(spy.unmatchedClears).toBe(0);
  });

  it("does not leave the job running when the port is taken", async () => {
    const first = await startServer(createUnitTestDeps(), { port: 0 });
    const clock = new ManualClock();
    try {
      await expect(
        startServer({ ...createUnitTestDeps(), clock }, { port: first.port }),
      ).rejects.toThrow(/EADDRINUSE/);
      expect(clock.pendingTimers()).toBe(0);
    } finally {
      await first.close();
    }
  });
});
