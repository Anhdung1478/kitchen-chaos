import { CHAPTERS, listStages, type ChapterDef } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { bestStarsOf, campaignSummary, otherLevels, stageThatOpens, starCount } from "./progress";

const progress = (levelId: string, bestStars: 0 | 1 | 2 | 3) => ({
  levelId,
  bestScore: 10,
  bestStars,
  matchesCompleted: 1,
});

describe("campaignSummary", () => {
  it("a new player is at 1-1 with no stars out of 3 per stage", () => {
    expect(campaignSummary({})).toEqual({ stage: "1-1", stars: 0, total: 90 });
  });

  it("names the first stage not won, and counts the stars of every campaign stage", () => {
    const stars = {
      "first-grill": 1,
      "frying-corner": 3,
      "starter-kitchen": 2,
      "pho-stall": 1,
      "steam-corner": 0,
      "busy-stalls": 2,
    };
    expect(campaignSummary(stars)).toEqual({ stage: "2-2", stars: 9, total: 90 });
  });

  it("does not count the test kitchen or a level that is gone", () => {
    expect(campaignSummary({ "test-kitchen": 3, gone: 2 }).stars).toBe(0);
  });

  it("has no stage left when every stage is won", () => {
    const all = Object.fromEntries(listStages().map((id) => [id, 3]));
    expect(campaignSummary(all)).toEqual({ stage: null, stars: 90, total: 90 });
  });
});

it("bestStarsOf turns the profile's list into stars by level", () => {
  expect(bestStarsOf([progress("a", 2), progress("b", 0)])).toEqual({ a: 2, b: 0 });
});

it("starCount counts one chapter", () => {
  const chapter = CHAPTERS[0] as ChapterDef;
  expect(starCount({ "first-grill": 2, "pho-stall": 3 }, chapter.stages)).toEqual({
    stars: 2,
    total: 9,
  });
});

describe("stageThatOpens", () => {
  const open = ["first-grill", "frying-corner"];
  it("is the stage before, across chapters too", () => {
    expect(stageThatOpens("starter-kitchen", open, null)).toBe("1-2");
    expect(stageThatOpens("pho-stall", open, null)).toBe("1-3");
  });
  it("is null for an open stage and for a level outside the campaign", () => {
    expect(stageThatOpens("frying-corner", open, null)).toBeNull();
    expect(stageThatOpens("test-kitchen", open, null)).toBeNull();
  });
  it("skips stages the host has already won with friends", () => {
    const stars = { "first-grill": 1, "starter-kitchen": 2 };
    expect(stageThatOpens("pho-stall", open, stars)).toBe("1-2");
  });
});

describe("otherLevels", () => {
  it("offers the test kitchen only where test levels are on", () => {
    expect(otherLevels("production", "starter-kitchen")).toEqual([]);
    expect(otherLevels("test", "starter-kitchen")).toEqual(["test-kitchen"]);
  });
  it("always has the room's own level", () => {
    expect(otherLevels("production", "from-the-future")).toEqual(["from-the-future"]);
    expect(otherLevels("test", "test-kitchen")).toEqual(["test-kitchen"]);
  });
});
