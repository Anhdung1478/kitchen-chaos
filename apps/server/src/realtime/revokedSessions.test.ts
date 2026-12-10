import { describe, expect, it } from "vitest";
import { ManualClock } from "../time/manualClock";
import { RevokedSessions } from "./revokedSessions";

describe("RevokedSessions", () => {
  it("remembers a session id for memoryMs on the injected clock", () => {
    const clock = new ManualClock();
    const revoked = new RevokedSessions(clock, 10_000, 100);
    revoked.add("s1");
    clock.advance(9_999);
    expect(revoked.has("s1")).toBe(true);
    expect(revoked.has("s2")).toBe(false);
    clock.advance(1);
    expect(revoked.has("s1")).toBe(false);
    expect(revoked.size()).toBe(0);
  });

  it("keeps at most maxEntries, forgetting the oldest first", () => {
    const clock = new ManualClock();
    const revoked = new RevokedSessions(clock, 10_000, 3);
    for (const id of ["a", "b", "c", "d"]) revoked.add(id);
    expect(revoked.size()).toBe(3);
    expect(revoked.has("a")).toBe(false);
    expect(revoked.has("d")).toBe(true);
  });

  it("adding an id again restarts its memory", () => {
    const clock = new ManualClock();
    const revoked = new RevokedSessions(clock, 10_000, 3);
    revoked.add("a");
    clock.advance(6_000);
    revoked.add("b");
    revoked.add("a");
    clock.advance(6_000);
    expect(revoked.has("a")).toBe(true);
    expect(revoked.has("b")).toBe(true);
  });
});
