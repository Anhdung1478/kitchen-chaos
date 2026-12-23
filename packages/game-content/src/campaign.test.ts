import { describe, expect, it } from "vitest";
import { getLevel, hasLevel, listLevels } from "./accessors";
import {
  furthestOpenStage,
  isStageOpen,
  listStages,
  openStages,
  stageAfter,
  stageNumber,
} from "./campaign";
import { CHAPTERS } from "./chapters";
import type { ChapterDef } from "./schema";

/** A campaign of its own, so the rule is tested with more stages than one chapter has today. */
const chapters: readonly ChapterDef[] = [
  { id: "starter-kitchen", nameKey: "chapter.starter-kitchen", stages: ["a", "b", "c"] },
  { id: "night-market", nameKey: "chapter.night-market", stages: ["d", "e"] },
];
const open = (stars: Record<string, number>, allOpen = false) =>
  openStages(stars, allOpen, chapters);

describe("CHAPTERS", () => {
  it("lists the six chapters in order, each with the stages that exist", () => {
    expect(CHAPTERS.map((c) => [c.id, c.nameKey, c.stages])).toEqual([
      [
        "starter-kitchen",
        "chapter.starter-kitchen",
        ["first-grill", "frying-corner", "starter-kitchen"],
      ],
      [
        "night-market",
        "chapter.night-market",
        ["pho-stall", "steam-corner", "narrow-alley", "busy-stalls", "night-market"],
      ],
      [
        "floating-restaurant",
        "chapter.floating-restaurant",
        [
          "twin-decks",
          "moving-plank",
          "boiling-deck",
          "slow-simmer",
          "wide-water",
          "dinner-rush",
          "floating-restaurant",
        ],
      ],
      [
        "busy-street",
        "chapter.busy-street",
        ["street-corner", "crowded-pavement", "zebra-crossing", "two-way-street", "rush-hour"],
      ],
      [
        "sky-balloons",
        "chapter.sky-balloons",
        ["first-flight", "two-planks", "three-baskets", "paper-windmill", "above-the-clouds"],
      ],
      [
        "volcano-rim",
        "chapter.volcano-rim",
        ["warm-ground", "ash-rain", "hot-stones", "lava-river", "crater-kitchen"],
      ],
    ]);
  });

  it("gives every stage the theme of its chapter", () => {
    for (const chapter of CHAPTERS) {
      for (const id of chapter.stages) expect(getLevel(id).theme).toBe(chapter.id);
    }
  });

  it("orders the level list like the campaign, the test kitchen last", () => {
    expect(listLevels().map((l) => l.id)).toEqual(listStages());
    expect(listLevels({ includeTest: true }).map((l) => l.id)).toEqual([
      ...listStages(),
      "test-kitchen",
    ]);
  });
});

describe("listStages", () => {
  it("joins the chapters' stages in order", () => {
    expect(listStages(chapters)).toEqual(["a", "b", "c", "d", "e"]);
    expect(listStages()).toEqual([
      "first-grill",
      "frying-corner",
      "starter-kitchen",
      "pho-stall",
      "steam-corner",
      "narrow-alley",
      "busy-stalls",
      "night-market",
      "twin-decks",
      "moving-plank",
      "boiling-deck",
      "slow-simmer",
      "wide-water",
      "dinner-rush",
      "floating-restaurant",
      "street-corner",
      "crowded-pavement",
      "zebra-crossing",
      "two-way-street",
      "rush-hour",
      "first-flight",
      "two-planks",
      "three-baskets",
      "paper-windmill",
      "above-the-clouds",
      "warm-ground",
      "ash-rain",
      "hot-stones",
      "lava-river",
      "crater-kitchen",
    ]);
  });
});

describe("stageNumber", () => {
  it("is chapter and place, both from 1", () => {
    expect(stageNumber("a", chapters)).toBe("1-1");
    expect(stageNumber("c", chapters)).toBe("1-3");
    expect(stageNumber("e", chapters)).toBe("2-2");
    expect(stageNumber("night-market")).toBe("2-5");
  });

  it("is null for a level outside the campaign", () => {
    expect(stageNumber("test-kitchen")).toBeNull();
    expect(stageNumber("nowhere", chapters)).toBeNull();
  });
});

describe("openStages", () => {
  it("opens only the first stage with no progress", () => {
    expect(open({})).toEqual(["a"]);
    expect(open({ a: 0 })).toEqual(["a"]);
  });

  it("opens up to the first stage not won, across chapters", () => {
    expect(open({ a: 1, b: 3, c: 1 })).toEqual(["a", "b", "c", "d"]);
  });

  it("opens everything once everything is won", () => {
    expect(open({ a: 1, b: 1, c: 1, d: 1, e: 1 })).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("does not let stars on a later stage open anything before the gap", () => {
    expect(open({ d: 3, e: 2 })).toEqual(["a"]);
    expect(open({ a: 1, c: 2 })).toEqual(["a", "b"]);
  });

  it("counts the later stage as won as soon as the gap closes", () => {
    expect(open({ a: 1, c: 2, b: 1 })).toEqual(["a", "b", "c", "d"]);
  });

  it("ignores unknown levels and the test kitchen in the stars", () => {
    expect(open({ "test-kitchen": 3, nowhere: 3 })).toEqual(["a"]);
    expect(openStages({ "test-kitchen": 3 }, false)).toEqual(["first-grill"]);
  });

  it.each([0.5, -1, NaN])("does not take %s stars for a win", (stars) => {
    expect(open({ a: stars })).toEqual(["a"]);
  });

  it("opens everything with the all-open flag", () => {
    expect(open({}, true)).toEqual(["a", "b", "c", "d", "e"]);
  });
});

describe("the chapters of the campaign", () => {
  it.each([
    ["floating-restaurant", "street-corner", "3-7", "4-1"],
    ["rush-hour", "first-flight", "4-5", "5-1"],
    ["above-the-clouds", "warm-ground", "5-5", "6-1"],
  ])("opens the next chapter only when %s is won", (last, next, lastNumber, nextNumber) => {
    expect([stageNumber(last), stageNumber(next)]).toEqual([lastNumber, nextNumber]);
    const before = listStages().slice(0, listStages().indexOf(last));
    const stars = Object.fromEntries(before.map((id) => [id, 1]));
    expect(isStageOpen(next, stars, false)).toBe(false);
    expect(isStageOpen(next, { ...stars, [last]: 0 }, false)).toBe(false);
    expect(isStageOpen(next, { ...stars, [last]: 1 }, false)).toBe(true);
  });
});

describe("furthestOpenStage", () => {
  it("is the last open stage", () => {
    expect(furthestOpenStage({}, false, chapters)).toBe("a");
    expect(furthestOpenStage({ a: 1, c: 1 }, false, chapters)).toBe("b");
    expect(furthestOpenStage({ a: 1, b: 1, c: 1, d: 1, e: 1 }, false, chapters)).toBe("e");
    expect(furthestOpenStage({}, true, chapters)).toBe("e");
    expect(furthestOpenStage({}, false)).toBe("first-grill");
  });
});

describe("isStageOpen", () => {
  it("is true for the open stages and false for the closed ones", () => {
    const chapter1 = { "first-grill": 1, "frying-corner": 2, "starter-kitchen": 1 };
    expect(isStageOpen("first-grill", {}, false)).toBe(true);
    expect(isStageOpen("frying-corner", {}, false)).toBe(false);
    expect(isStageOpen("pho-stall", { "starter-kitchen": 1 }, false)).toBe(false);
    expect(isStageOpen("pho-stall", chapter1, false)).toBe(true);
    expect(isStageOpen("floating-restaurant", {}, true)).toBe(true);
  });

  it("never locks the test kitchen, and never opens an unknown level", () => {
    expect(hasLevel("test-kitchen")).toBe(true);
    expect(isStageOpen("test-kitchen", {}, false)).toBe(true);
    expect(isStageOpen("nowhere", {}, true)).toBe(false);
  });
});

describe("stageAfter", () => {
  it("is the next stage, also across chapters", () => {
    expect(stageAfter("a", chapters)).toBe("b");
    expect(stageAfter("c", chapters)).toBe("d");
    expect(stageAfter("starter-kitchen")).toBe("pho-stall");
  });

  it("is null after the last stage and outside the campaign", () => {
    expect(stageAfter("e", chapters)).toBeNull();
    expect(stageAfter("test-kitchen")).toBeNull();
    expect(stageAfter("nowhere", chapters)).toBeNull();
  });
});
