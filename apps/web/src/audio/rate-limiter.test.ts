import { describe, expect, it } from "vitest";
import { createRateLimiter } from "./rate-limiter";

function clock(): { now: () => number; set(ms: number): void } {
  let t = 0;
  return {
    now: () => t,
    set(ms: number) {
      t = ms;
    },
  };
}

describe("createRateLimiter", () => {
  it("enforces the minimum gap between starts of one sound", () => {
    const c = clock();
    const limiter = createRateLimiter({ chop: { minGapMs: 80 } }, 30, c.now);
    expect(limiter.allow("chop")).toBe(true);
    c.set(40);
    expect(limiter.allow("chop")).toBe(false);
    c.set(90);
    expect(limiter.allow("chop")).toBe(true);
  });

  it("does not let a refused call move the gap window", () => {
    const c = clock();
    const limiter = createRateLimiter({ chop: { minGapMs: 80 } }, 30, c.now);
    expect(limiter.allow("chop")).toBe(true);
    c.set(70);
    expect(limiter.allow("chop")).toBe(false);
    // 80 ms after the allowed start, though only 10 ms after the refused one.
    c.set(80);
    expect(limiter.allow("chop")).toBe(true);
  });

  it("keeps the gap per sound name", () => {
    const c = clock();
    const limiter = createRateLimiter(
      { chop: { minGapMs: 80 }, place: { minGapMs: 40 } },
      30,
      c.now,
    );
    expect(limiter.allow("chop")).toBe(true);
    expect(limiter.allow("place")).toBe(true);
    expect(limiter.allow("chop")).toBe(false);
  });

  it("applies no gap to a name missing from the config", () => {
    const c = clock();
    const limiter = createRateLimiter({}, 30, c.now);
    expect(limiter.allow("anything")).toBe(true);
    expect(limiter.allow("anything")).toBe(true);
  });

  it("refuses the 31st start in a rolling 1000 ms and allows again once the window passes", () => {
    const c = clock();
    const limiter = createRateLimiter({}, 30, c.now);
    for (let i = 0; i < 30; i++) {
      c.set(i * 10);
      expect(limiter.allow(`s${i}`)).toBe(true);
    }
    c.set(300);
    expect(limiter.allow("extra")).toBe(false);
    // The first start (t = 0) is still inside the window at 999 ms…
    c.set(999);
    expect(limiter.allow("extra")).toBe(false);
    // …and leaves it at 1000 ms, which frees exactly one slot.
    c.set(1000);
    expect(limiter.allow("extra")).toBe(true);
    expect(limiter.allow("extra2")).toBe(false);
    c.set(1010);
    expect(limiter.allow("extra2")).toBe(true);
  });

  it("does not count refused calls against the global cap", () => {
    const c = clock();
    const limiter = createRateLimiter({ chop: { minGapMs: 80 } }, 3, c.now);
    expect(limiter.allow("chop")).toBe(true);
    for (let i = 0; i < 10; i++) expect(limiter.allow("chop")).toBe(false);
    expect(limiter.allow("a")).toBe(true);
    expect(limiter.allow("b")).toBe(true);
    expect(limiter.allow("c")).toBe(false);
  });
});
