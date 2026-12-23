import { CHAPTERS, listStages, type ChapterDef } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { bestStarsOf, campaignSummary, otherLevels, stageThatOpens, starCount } from "./progress";
import { FULL_CAMPAIGN } from "./testing/fullCampaign";

const progress = (levelId: string, bestStars: 0 | 1 | 2 | 3) => ({
  levelId,
  bestScore: 10,
  bestStars,
  matchesCompleted: 1,
});

describe("campaignSummary", () => {
  it("a new player is at 1-1 with no stars out of 3 per stage", () => {
    expect(campaignSummary({}, FULL_CAMPAIGN)).toEqual({ stage: "1-1", stars: 0, total: 90 });
    expect(campaignSummary({}).total).toBe(listStages(CHAPTERS).length * 3);
  });

  it("names the first stage not won, and counts the stars of every campaign stage", () => {
    const stars = { "s1-1": 1, "s1-2": 3, "s1-3": 2, "s2-1": 1, "s2-2": 0, "s2-4": 2 };
    expect(campaignSummary(stars, FULL_CAMPAIGN)).toEqual({ stage: "2-2", stars: 9, total: 90 });
  });

  it("does not count the test kitchen or a level that is gone", () => {
    expect(campaignSummary({ "test-kitchen": 3, gone: 2 }, FULL_CAMPAIGN).stars).toBe(0);
  });

  it("has no stage left when every stage is won", () => {
    const all = Object.fromEntries(listStages(FULL_CAMPAIGN).map((id) => [id, 3]));
    expect(campaignSummary(all, FULL_CAMPAIGN)).toEqual({ stage: null, stars: 90, total: 90 });
  });
});

it("bestStarsOf turns the profile's list into stars by level", () => {
  expect(bestStarsOf([progress("a", 2), progress("b", 0)])).toEqual({ a: 2, b: 0 });
});

it("starCount counts one chapter", () => {
  const chapter = FULL_CAMPAIGN[0] as ChapterDef;
  expect(starCount({ "s1-1": 2, "s2-1": 3 }, chapter.stages)).toEqual({ stars: 2, total: 9 });
});

describe("stageThatOpens", () => {
  const open = ["s1-1", "s1-2"];
  it("is the stage before, across chapters too", () => {
    expect(stageThatOpens("s1-3", open, null, FULL_CAMPAIGN)).toBe("1-2");
    expect(stageThatOpens("s2-1", open, null, FULL_CAMPAIGN)).toBe("1-3");
  });
  it("is null for an open stage and for a level outside the campaign", () => {
    expect(stageThatOpens("s1-2", open, null, FULL_CAMPAIGN)).toBeNull();
    expect(stageThatOpens("test-kitchen", open, null, FULL_CAMPAIGN)).toBeNull();
  });
  it("skips stages the host has already won with friends", () => {
    const stars = { "s1-1": 1, "s1-3": 2 };
    expect(stageThatOpens("s2-1", open, stars, FULL_CAMPAIGN)).toBe("1-2");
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
