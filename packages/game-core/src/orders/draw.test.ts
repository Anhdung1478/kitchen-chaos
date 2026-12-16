import { describe, expect, it } from "vitest";
import type { Rng } from "../rng";
import { useFixtureContent } from "../testing/content";
import { drawRecipe } from "./draw";

useFixtureContent();

function stub(value: number): Rng & { calls: number } {
  const rng = {
    calls: 0,
    next() {
      rng.calls += 1;
      return value;
    },
    int(n: number) {
      return Math.floor(rng.next() * n);
    },
  };
  return rng;
}

const menu = ["a", "b"];

describe("drawRecipe", () => {
  it.each([
    [0.49, null, { a: 1, b: 1 }, "a"],
    [0.5, null, { a: 1, b: 1 }, "b"],
    [0.25, "a", { a: 1, b: 1 }, "a"], // x = 0.25 * 1.35 = 0.3375 < 0.35
    [0.26, "a", { a: 1, b: 1 }, "b"],
    [0.99, "a", { a: 1, b: 0 }, "a"], // only one positive weight: no repeat factor
    [0.999999, null, { a: 1, b: 1 }, "b"],
  ])("x=%s last=%s weights=%j -> %s", (x, last, weights, expected) => {
    expect(drawRecipe(stub(x), menu, weights, last)).toBe(expected);
  });

  it("falls back to the last recipe with a positive weight when rounding leaves no pick", () => {
    expect(drawRecipe(stub(1), ["a", "b", "c"], { a: 1, b: 1, c: 0 }, null)).toBe("b");
  });

  it("treats a missing weight as zero", () => {
    expect(drawRecipe(stub(0.1), menu, { b: 2 }, null)).toBe("b");
  });

  it("calls next() exactly once", () => {
    const rng = stub(0.3);
    drawRecipe(rng, menu, { a: 1, b: 1 }, "b");
    expect(rng.calls).toBe(1);
  });

  it("throws when all weights are zero", () => {
    expect(() => drawRecipe(stub(0.3), menu, { a: 0, b: 0 }, null)).toThrow();
  });
});
