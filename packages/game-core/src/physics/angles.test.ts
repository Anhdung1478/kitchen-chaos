import { describe, expect, it } from "vitest";
import { cosOfDegrees } from "./angles";

describe("cosOfDegrees", () => {
  it("is exact at 0 and within 1e-15 of the true cosine at the angles the rules use", () => {
    expect(cosOfDegrees(0)).toBe(1);
    const table: [number, number][] = [
      [30, Math.sqrt(3) / 2],
      [45, Math.SQRT1_2],
      [60, 0.5],
      [90, 0],
    ];
    for (const [deg, cos] of table) expect(Math.abs(cosOfDegrees(deg) - cos)).toBeLessThan(1e-15);
  });

  it("is even and gives the same double on every call", () => {
    for (const deg of [1, 12.5, 37, 59.999, 89]) {
      expect(cosOfDegrees(-deg)).toBe(cosOfDegrees(deg));
      expect(cosOfDegrees(deg)).toBe(cosOfDegrees(deg));
    }
  });
});
