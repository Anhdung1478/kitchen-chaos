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
  it("lists the three chapters in order, each with the kitchen that exists", () => {
    expect(CHAPTERS.map((c) => [c.id, c.nameKey, c.stages])).toEqual([
      ["starter-kitchen", "chapter.starter-kitchen", ["starter-kitchen"]],
      ["night-market", "chapter.night-market", ["night-market"]],
      ["floating-restaurant", "chapter.floating-restaurant", ["floating-restaurant"]],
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
    expect(listStages()).toEqual(["starter-kitchen", "night-market", "floating-restaurant"]);
  });
});

describe("stageNumber", () => {
  it("is chapter and place, both from 1", () => {
    expect(stageNumber("a", chapters)).toBe("1-1");
    expect(stageNumber("c", chapters)).toBe("1-3");
    expect(stageNumber("e", chapters)).toBe("2-2");
    expect(stageNumber("night-market")).toBe("2-1");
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
    expect(openStages({ "test-kitchen": 3 }, false)).toEqual(["starter-kitchen"]);
  });

  it("opens everything with the all-open flag", () => {
    expect(open({}, true)).toEqual(["a", "b", "c", "d", "e"]);
  });
});

describe("furthestOpenStage", () => {
  it("is the last open stage", () => {
    expect(furthestOpenStage({}, false, chapters)).toBe("a");
    expect(furthestOpenStage({ a: 1, c: 1 }, false, chapters)).toBe("b");
    expect(furthestOpenStage({ a: 1, b: 1, c: 1, d: 1, e: 1 }, false, chapters)).toBe("e");
    expect(furthestOpenStage({}, true, chapters)).toBe("e");
    expect(furthestOpenStage({}, false)).toBe("starter-kitchen");
  });
});

describe("isStageOpen", () => {
  it("is true for the open stages and false for the closed ones", () => {
    expect(isStageOpen("starter-kitchen", {}, false)).toBe(true);
    expect(isStageOpen("night-market", {}, false)).toBe(false);
    expect(isStageOpen("night-market", { "starter-kitchen": 1 }, false)).toBe(true);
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
    expect(stageAfter("starter-kitchen")).toBe("night-market");
  });

  it("is null after the last stage and outside the campaign", () => {
    expect(stageAfter("e", chapters)).toBeNull();
    expect(stageAfter("test-kitchen")).toBeNull();
    expect(stageAfter("nowhere", chapters)).toBeNull();
  });
});
