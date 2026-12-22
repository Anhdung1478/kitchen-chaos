import { describe, expect, it } from "vitest";
import { ManualClock } from "../time/manualClock";
import { UserResets } from "./userResets";

describe("UserResets", () => {
  it("knows a reset after the mark, not before it, at the same millisecond", () => {
    const resets = new UserResets(new ManualClock(), 10_000, 100);
    const before = resets.mark();
    resets.add("anna");
    const after = resets.mark();
    expect(resets.hasSince("anna", before)).toBe(true);
    expect(resets.hasSince("anna", after)).toBe(false);
    expect(resets.hasSince("ben", before)).toBe(false);
    resets.add("ben");
    expect(resets.hasSince("anna", after)).toBe(false);
    resets.add("anna");
    expect(resets.hasSince("anna", after)).toBe(true);
  });

  it("forgets a reset after memoryMs, and the oldest beyond maxEntries", () => {
    const clock = new ManualClock();
    const resets = new UserResets(clock, 10_000, 2);
    for (const id of ["a", "b", "c"]) resets.add(id);
    expect(resets.size()).toBe(2);
    expect(resets.hasSince("a", 0)).toBe(false);
    clock.advance(9_999);
    expect(resets.hasSince("c", 0)).toBe(true);
    clock.advance(1);
    expect(resets.hasSince("c", 0)).toBe(false);
    expect(resets.size()).toBe(0);
  });
});
