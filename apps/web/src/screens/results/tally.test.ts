import { describe, expect, it } from "vitest";
import { tallyMs, tallyValue } from "./tally";

const thresholds: [number, number, number] = [40, 130, 215];
const at = (score: number, stars: 0 | 1 | 2 | 3, ms: number) =>
  tallyValue({ score, stars, starThresholds: thresholds }, ms, 450);

describe("tallyValue", () => {
  it("reaches the points of each star a beat after the last, then the score", () => {
    expect([0, 450, 900, 1350, 1800].map((ms) => at(260, 3, ms))).toEqual([0, 40, 130, 215, 260]);
    expect(tallyMs(3, 450)).toBe(1800);
  });

  it("never goes down and never past the score", () => {
    let last = 0;
    for (let ms = 0; ms <= 2500; ms += 10) {
      const n = at(172, 2, ms);
      expect(n).toBeGreaterThanOrEqual(last);
      expect(Number.isInteger(n)).toBe(true);
      last = n;
    }
    expect(last).toBe(172);
  });

  it("counts a score without a star in one beat", () => {
    expect(at(24, 0, 0)).toBe(0);
    expect(at(24, 0, 225)).toBeGreaterThan(12);
    expect(at(24, 0, 450)).toBe(24);
  });

  it("stays on a score that is just what the last star needs", () => {
    expect(at(215, 3, 1350)).toBe(215);
    expect(at(215, 3, 1500)).toBe(215);
  });
});
