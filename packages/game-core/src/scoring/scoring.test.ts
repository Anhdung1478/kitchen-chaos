import { describe, expect, it } from "vitest";
import { setContentSource } from "../content";
import { FIXTURE_CONTENT, useFixtureContent } from "../testing/content";
import { FIXTURE_TUNING } from "../testing/fixtures";
import { applyExpiry, applyServe, createScoreState, starsFor, tipFor } from "./scoring";

useFixtureContent();

describe("createScoreState", () => {
  it("starts at the documented values", () => {
    expect(createScoreState()).toEqual({
      score: 0,
      combo: 1,
      bestCombo: 1,
      ordersCompleted: 0,
      ordersFailed: 0,
      tipsTotal: 0,
    });
  });
});

describe("tipFor (duration 300)", () => {
  it.each([
    [300, 12],
    [201, 12],
    [200, 8],
    [101, 8],
    [100, 4],
    [1, 4],
    [0, 4],
    [-5, 4],
  ])("ticksLeft %i gives %i", (left, tip) => {
    expect(tipFor(left, 300)).toBe(tip);
  });

  it("uses integer comparison for a duration not divisible by 3 (duration 100)", () => {
    // 67*3 = 201 > 200 high; 66*3 = 198 > 100 mid; 33*3 = 99 <= 100 low; 34*3 = 102 > 100 mid.
    expect(tipFor(67, 100)).toBe(12);
    expect(tipFor(66, 100)).toBe(8);
    expect(tipFor(34, 100)).toBe(8);
    expect(tipFor(33, 100)).toBe(4);
  });
});

describe("applyServe", () => {
  it("five oldest-order serves use multipliers 1, 2, 3, 4, 4", () => {
    const s = createScoreState();
    const results = [1, 2, 3, 4, 5].map(() => applyServe(s, true, 20, 12));
    expect(results.map((r) => r.combo)).toEqual([1, 2, 3, 4, 4]);
    expect(results.map((r) => r.total)).toEqual([32, 44, 56, 68, 68]);
    expect(s.score).toBe(32 + 44 + 56 + 68 + 68);
    expect(s.tipsTotal).toBe(12 + 24 + 36 + 48 + 48);
    expect(s.bestCombo).toBe(4);
    expect(s.combo).toBe(4);
    expect(s.ordersCompleted).toBe(5);
  });

  it("an out-of-order serve uses multiplier 1 and resets combo; the next oldest serve uses 1", () => {
    const s = createScoreState();
    applyServe(s, true, 20, 12);
    applyServe(s, true, 20, 12);
    expect(s.combo).toBe(3);
    const out = applyServe(s, false, 20, 8);
    expect(out).toEqual({ combo: 1, total: 28 });
    expect(s.combo).toBe(1);
    expect(s.bestCombo).toBe(2);
    const next = applyServe(s, true, 20, 12);
    expect(next.combo).toBe(1);
    expect(s.combo).toBe(2);
    expect(s.ordersCompleted).toBe(4);
    expect(s.tipsTotal).toBe(12 + 24 + 8 + 12);
  });
});

describe("applyExpiry", () => {
  it("at score 4 removes 4 and leaves 0", () => {
    const s = createScoreState();
    s.score = 4;
    s.combo = 3;
    expect(applyExpiry(s)).toBe(4);
    expect(s.score).toBe(0);
    expect(s.combo).toBe(1);
    expect(s.ordersFailed).toBe(1);
  });

  it("at score 30 removes 10 and leaves 20", () => {
    const s = createScoreState();
    s.score = 30;
    s.combo = 4;
    expect(applyExpiry(s)).toBe(10);
    expect(s.score).toBe(20);
    expect(s.combo).toBe(1);
    expect(s.ordersFailed).toBe(1);
  });

  it("removes exactly the penalty at score 10 and 11, and nothing at score 0", () => {
    const a = createScoreState();
    a.score = 10;
    expect(applyExpiry(a)).toBe(10);
    expect(a.score).toBe(0);
    const b = createScoreState();
    b.score = 11;
    expect(applyExpiry(b)).toBe(10);
    expect(b.score).toBe(1);
    const c = createScoreState();
    expect(applyExpiry(c)).toBe(0);
    expect(c.score).toBe(0);
    expect(c.ordersFailed).toBe(1);
  });
});

describe("starsFor with thresholds [60, 120, 180]", () => {
  it.each([
    [0, 0],
    [59, 0],
    [60, 1],
    [61, 1],
    [119, 1],
    [120, 2],
    [121, 2],
    [179, 2],
    [180, 3],
    [181, 3],
    [10000, 3],
  ] as const)("score %i gives %i stars", (score, stars) => {
    expect(starsFor(score, [60, 120, 180])).toBe(stars);
  });
});

describe("scoring follows tuning, not literals", () => {
  it("uses tips 20/15/9, combo cap 3 and expiry penalty 7 from a different tuning", () => {
    setContentSource({
      ...FIXTURE_CONTENT,
      tuning: {
        ...FIXTURE_TUNING,
        tipHigh: 20,
        tipMid: 15,
        tipLow: 9,
        maxCombo: 3,
        expiryPenalty: 7,
      },
    });
    expect(tipFor(201, 300)).toBe(20);
    expect(tipFor(200, 300)).toBe(15);
    expect(tipFor(100, 300)).toBe(9);

    const s = createScoreState();
    const combos = [1, 2, 3, 4].map(() => applyServe(s, true, 10, 5).combo);
    expect(combos).toEqual([1, 2, 3, 3]);
    expect(s.combo).toBe(3);

    s.score = 30;
    expect(applyExpiry(s)).toBe(7);
    expect(s.score).toBe(23);
    s.score = 5;
    expect(applyExpiry(s)).toBe(5);
    // useFixtureContent's beforeEach/afterEach reinstalls the fixture for every test.
  });
});
