import { describe, expect, it } from "vitest";
import { ManualClock } from "./manualClock.js";

describe("ManualClock", () => {
  it("fires a 100 ms timeout at 100 ms, not at 99 ms, with now() at due time", () => {
    const clock = new ManualClock(1000);
    const seen: number[] = [];
    clock.setTimeout(() => seen.push(clock.now()), 100);
    clock.advance(99);
    expect(seen).toEqual([]);
    clock.advance(1);
    expect(seen).toEqual([1100]);
  });

  it("fires a 4 ms interval exactly 250 times during advance(1000)", () => {
    const clock = new ManualClock();
    let count = 0;
    clock.setInterval(() => count++, 4);
    clock.advance(1000);
    expect(count).toBe(250);
  });

  it("fires same-time timers in creation order and nested timers inside the window", () => {
    const clock = new ManualClock(0);
    const log: string[] = [];
    clock.setTimeout(() => log.push("a"), 10);
    clock.setTimeout(() => {
      log.push("b");
      clock.setTimeout(() => log.push(`c@${clock.now()}`), 5);
    }, 10);
    clock.advance(20);
    expect(log).toEqual(["a", "b", "c@15"]);
    expect(clock.now()).toBe(20);
  });

  it("clears timeouts and intervals and reports pendingTimers", () => {
    const clock = new ManualClock();
    let count = 0;
    const t = clock.setTimeout(() => count++, 10);
    const i = clock.setInterval(() => count++, 10);
    expect(clock.pendingTimers()).toBe(2);
    clock.clearTimeout(t);
    clock.clearInterval(i);
    expect(clock.pendingTimers()).toBe(0);
    clock.advance(100);
    expect(count).toBe(0);
  });

  it("advanceAsync lets a promise chain started in a timer resolve", async () => {
    const clock = new ManualClock();
    let done = false;
    clock.setTimeout(() => {
      void Promise.resolve()
        .then(() => Promise.resolve())
        .then(() => {
          done = true;
        });
    }, 5);
    await clock.advanceAsync(10);
    expect(done).toBe(true);
    expect(clock.now()).toBe(Date.UTC(2026, 0, 1) + 10);
  });
});
