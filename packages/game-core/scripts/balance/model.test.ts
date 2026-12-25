import { describe, expect, it } from "vitest";
import { content } from "../../src/content";
import { loadLevel } from "../../src/level";
import { LEVEL_KITCHEN, LEVEL_WATER } from "../../src/testing/fixtures";
import { useFixtureContent } from "../../src/testing/content";
import {
  MODEL,
  estimateLevel,
  estimateRecipe,
  ownOrderShare,
  stationDistance,
  stationLeg,
  suggestStars,
} from "./model";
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

describe("gangplank", () => {
  it("adds the expected wait of one crossing", () => {
    const level = loadLevel(LEVEL_WATER, 2);
    const leg = stationLeg(level, 1, 2);
    expect(leg.steps).toBe(6);
    expect(leg.wait).toBeCloseTo((8 * 8) / (2 * (10 + 8)), 12);
    expect(stationLeg(level, 1, 1).wait).toBe(0);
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

describe("suggestStars", () => {
  const scores = { average: 400, nearPerfect: 1000, slow: 300 };
  it("takes the first star from the chapter's share and leaves the others alone", () => {
    expect(suggestStars("starter-kitchen", scores, 15)).toEqual([100, 400, 700]);
    expect(suggestStars("night-market", scores, 15)).toEqual([130, 400, 700]);
    expect(suggestStars("floating-restaurant", scores, 15)).toEqual([160, 400, 700]);
  });
  it("asks no more for the first star than a slow team scores, rounded down", () => {
    expect(suggestStars("starter-kitchen", { ...scores, slow: 79 }, 15)).toEqual([75, 400, 700]);
  });
  it("asks no more for the second and third star than those teams score, rounded down", () => {
    const odd = { average: 404, nearPerfect: 1004, slow: 300 };
    expect(suggestStars("starter-kitchen", odd, 15)).toEqual([100, 400, 700]);
    expect(suggestStars("starter-kitchen", { ...odd, average: 409 }, 15)).toEqual([100, 405, 705]);
  });
  it("never asks for less than two dishes for the first star", () => {
    // 2 x (15 + 4) = 38 -> 40, above 0.25 x 100.
    const low = { average: 100, nearPerfect: 300, slow: 90 };
    expect(suggestStars("starter-kitchen", low, 15)).toEqual([40, 100, 200]);
    expect(suggestStars("starter-kitchen", { ...low, slow: 10 }, 15)).toEqual([40, 100, 200]);
    const none = { average: 0, nearPerfect: 0, slow: 0 };
    expect(suggestStars("starter-kitchen", none, 15)).toEqual([40, 45, 50]);
  });
});

describe("ownOrderShare", () => {
  const profile = { orderInterval: 10, maxActiveOrders: 5 };
  it("is 1 for one chef: an empty queue gets an order at once", () => {
    expect(ownOrderShare(200, { orderInterval: 500, maxActiveOrders: 1 }, 1, 30)).toBe(1);
  });
  it("counts the time until every chef has an order, when orders come fast enough", () => {
    // Orders at 0, 3, 13 and 23 s: all four chefs have one from 23 s on.
    expect(ownOrderShare(230, profile, 4, 40)).toBeCloseTo(0.9, 2);
  });
  it("falls when orders come slowly, or too few may be open", () => {
    expect(ownOrderShare(230, { ...profile, orderInterval: 30 }, 4, 40)).toBe(0);
    expect(ownOrderShare(230, { ...profile, maxActiveOrders: 3 }, 4, 40)).toBe(0);
  });
});

describe("estimateLevel", () => {
  it("more players serve at least as many orders; thresholds are ascending positive integers", () => {
    const one = estimateLevel(LEVEL_KITCHEN, 1);
    const two = estimateLevel(LEVEL_KITCHEN, 2);
    const three = estimateLevel(LEVEL_KITCHEN, 3);
    expect(two.ordersAverage).toBeGreaterThanOrEqual(one.ordersAverage);
    expect(three.ordersAverage).toBeGreaterThanOrEqual(two.ordersAverage);
    for (const e of [one, two, three]) {
      const [a, b, c] = e.suggested;
      expect(Number.isInteger(a) && Number.isInteger(b) && Number.isInteger(c)).toBe(true);
      expect(a).toBeGreaterThanOrEqual(5);
      expect(b).toBeGreaterThan(a);
      expect(c).toBeGreaterThan(b);
      expect(e.scoreFast).toBeGreaterThanOrEqual(e.scoreAverage);
      expect(e.current).toEqual([20, 60, 100]);
    }
  });
  it("pins the numbers of the fixture kitchen with 2 players", () => {
    // An average team has a dish every 29.8 s of the 240 s, but the first after 34.9 s: 7 dishes. With the
    // tips of the engine, times 1.5 at most, that is 202 points in half of the draws. A fast team: one
    // every 20.5 s, the first after 26.9 s, times 3 at most: 11 dishes, 490 points.
    const e = estimateLevel(LEVEL_KITCHEN, 2);
    expect(e.averageTeam.secondsPerDish).toBeCloseTo(29.849, 3);
    expect(e.averageTeam.leastSeconds).toBeCloseTo(34.94, 3);
    expect(e.averageTeam.mostCombo).toBe(MODEL.averageCombo);
    expect(e.ordersAverage).toBe(7);
    expect(e.ordersFast).toBe(11);
    expect(e.scoreAverage).toBe(202);
    expect(e.scoreFast).toBe(490);
    expect(e.bottleneck).toBe("team");
    // 0.25 x 202 = 50.5 -> 50; 202 -> 200; 202 + 0.5 x (490 - 202) = 346 -> 345.
    expect(e.suggested).toEqual([50, 200, 345]);
    expect(e.skippedRecipes).toEqual(["ramen"]);
  });
  it("pins the walk of one fried rice", () => {
    const e = estimateRecipe(loadLevel(LEVEL_KITCHEN, 2), content().recipe("fried-rice"));
    expect(e.walkTiles).toBe(40);
  });
  it("limits orders by supply when the team outruns the order spawns", () => {
    const slow = {
      ...LEVEL_KITCHEN,
      profiles: {
        ...LEVEL_KITCHEN.profiles,
        "4": { ...LEVEL_KITCHEN.profiles["4"], orderInterval: 200 },
      },
    };
    const e = estimateLevel(slow, 4);
    expect(e.bottleneck).toBe("order supply");
    expect(e.ordersAverage).toBe(11);
    expect(estimateLevel(LEVEL_KITCHEN, 4).ordersAverage).toBeGreaterThan(e.ordersAverage);
  });
  it("throws for a real level that cannot cook its menu", () => {
    expect(() => estimateLevel({ ...LEVEL_KITCHEN, testOnly: false }, 2)).toThrow(/ramen/);
  });
  it("is deterministic", () => {
    expect(estimateLevel(LEVEL_KITCHEN, 4)).toEqual(estimateLevel(LEVEL_KITCHEN, 4));
  });
});

describe("renderReport", () => {
  it("adds a table of the dishes with their work and values when given them", () => {
    const dish = { id: "ramen", family: "ramen", ingredients: 4, work: 39.44, baseScore: 22 };
    const text = renderReport([], [{ ...dish, deadlineSeconds: 85, difficulty: 2 }]);
    expect(text).toContain("| ramen | ramen | 4 | 39.4 | 22 | 85 s | 2 |");
    expect(renderReport([])).not.toContain("## Dishes");
  });
  it("has one row per estimate in both level tables and lists every MODEL constant", () => {
    const base = estimateLevel(LEVEL_KITCHEN, 2);
    const list: LevelEstimate[] = [
      { ...base, players: 1 },
      { ...base, players: 2 },
      { ...base, players: 3 },
      { ...base, players: 4 },
    ];
    const text = renderReport(list);
    expect(text.split("\n").filter((l) => l.startsWith(`| ${base.levelId} `))).toHaveLength(8);
    for (const key of Object.keys(MODEL)) expect(text).toContain(key);
    for (const value of Object.values(MODEL)) expect(text).toContain(String(value));
  });
});
