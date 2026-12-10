import { describe, expect, it } from "vitest";
import { scriptedRandom, systemRandom } from "./random.js";

describe("scriptedRandom", () => {
  it("returns scripted ints modulo maxExclusive, then falls back", () => {
    const r = scriptedRandom({ ints: [3, 40] });
    expect(r.int(32)).toBe(3);
    expect(r.int(32)).toBe(8);
    const x = r.int(10);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThan(10);
  });

  it("returns scripted uuids then random ones, and bytes of requested length", () => {
    const r = scriptedRandom({ uuids: ["u1"] });
    expect(r.uuid()).toBe("u1");
    expect(r.uuid()).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.bytes(32).length).toBe(32);
  });
});

describe("systemRandom", () => {
  it("produces values in range", () => {
    expect(systemRandom.int(5)).toBeLessThan(5);
    expect(systemRandom.bytes(8).length).toBe(8);
  });
});
