import { describe, expect, it } from "vitest";
import { SlidingWindowLimiter } from "./auth/rateLimiter";
import { startServer } from "./bootstrap";
import { LIMITS } from "./config/limits";
import { systemClock } from "./time/clock";
import { ManualClock } from "./time/manualClock";
import { createUnitTestDeps } from "./testing/deps";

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
    const timers = (): number =>
      process.getActiveResourcesInfo().filter((name) => name === "Timeout").length;
    const before = timers();
    const server = await startServer({ ...createUnitTestDeps(), clock: systemClock }, { port: 0 });
    const during = timers();
    await server.close();
    const after = timers();
    expect(during).toBe(before + 2); // the limiter prune job and the session purge job
    expect(after).toBe(before);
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
