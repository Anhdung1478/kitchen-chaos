import { describe, expect, it } from "vitest";
import { content } from "../../src/content";
import { loadLevel } from "../../src/level";
import { LEVEL_KITCHEN } from "../../src/testing/fixtures";
import { useFixtureContent } from "../../src/testing/content";
import { MODEL, estimateLevel, estimateRecipe, stationDistance } from "./model";
import type { LevelEstimate } from "./model";
import { renderReport } from "./report";

useFixtureContent();

describe("stationDistance", () => {
  it("counts BFS steps between the closest access tiles", () => {
    const level = loadLevel(LEVEL_KITCHEN, 2);
    expect(stationDistance(level, 1, 12)).toBe(7);
    expect(stationDistance(level, 12, 1)).toBe(7);
  });
  it("is 0 from a station to itself", () => {
    const level = loadLevel(LEVEL_KITCHEN, 2);
    expect(stationDistance(level, 5, 5)).toBe(0);
  });
});

describe("estimateRecipe", () => {
  it("fried rice: chop plus wash seconds, and the interaction count of the rule", () => {
    const level = loadLevel(LEVEL_KITCHEN, 2);
    const e = estimateRecipe(level, content().recipe("fried-rice"));
    expect(e.recipeId).toBe("fried-rice");
    expect(e.handsOnSeconds).toBe(5.5);
    expect(e.interactions).toBe(24);
    expect(e.cookWaitSeconds).toBe(10);
    expect(e.stationBusy).toEqual({ board: 3, "stove:boil": 10, "stove:fry": 6, sink: 2.5 });
    const walk = (e.walkTiles * MODEL.walkOverhead) / 4.2;
    expect(e.labourSeconds).toBeCloseTo(5.5 + walk + 24 * MODEL.interactSeconds, 9);
  });
  it("banh-mi uses the grill and has no cookware", () => {
    const level = loadLevel(LEVEL_KITCHEN, 2);
    const e = estimateRecipe(level, content().recipe("banh-mi"));
    // bread is chopped first in the fixture content: 3 chopped, 2 grilled
    expect(e.interactions).toBe(2 * 4 + 2 * 3 + 2 * 2 + 4 + 2);
    expect(e.stationBusy["grill"]).toBe(5 + 8);
  });
});

describe("estimateLevel", () => {
  it("more players serve at least as many orders; thresholds are ascending positive integers", () => {
    const two = estimateLevel(LEVEL_KITCHEN, 2);
    const three = estimateLevel(LEVEL_KITCHEN, 3);
    expect(three.ordersAverage).toBeGreaterThanOrEqual(two.ordersAverage);
    for (const e of [two, three]) {
      const [a, b, c] = e.suggested;
      expect(Number.isInteger(a) && Number.isInteger(b) && Number.isInteger(c)).toBe(true);
      expect(a).toBeGreaterThanOrEqual(5);
      expect(b).toBeGreaterThan(a);
      expect(c).toBeGreaterThan(b);
      expect(e.scoreFast).toBeGreaterThanOrEqual(e.scoreAverage);
      expect(e.current).toEqual([20, 60, 100]);
    }
  });
  it("is deterministic", () => {
    expect(estimateLevel(LEVEL_KITCHEN, 4)).toEqual(estimateLevel(LEVEL_KITCHEN, 4));
  });
});

describe("renderReport", () => {
  it("has one table row per estimate and lists every MODEL constant", () => {
    const base = estimateLevel(LEVEL_KITCHEN, 2);
    const list: LevelEstimate[] = [
      { ...base, players: 2 },
      { ...base, players: 3 },
      { ...base, players: 4 },
    ];
    const text = renderReport(list);
    expect(text.split("\n").filter((l) => l.startsWith(`| ${base.levelId} `))).toHaveLength(3);
    for (const key of Object.keys(MODEL)) expect(text).toContain(key);
    for (const value of Object.values(MODEL)) expect(text).toContain(String(value));
  });
});
