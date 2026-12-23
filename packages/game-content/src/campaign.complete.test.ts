import { describe, expect, it } from "vitest";
import { getLevel, listRecipes } from "./accessors";
import { listStages } from "./campaign";
import { CHAPTERS } from "./chapters";

/** The finished campaign of docs/plans/milestone-12.md. */
describe("the whole campaign", () => {
  it("has 3, 5, 7, 5, 5 and 5 stages", () => {
    expect(CHAPTERS.map((c) => c.stages.length)).toEqual([3, 5, 7, 5, 5, 5]);
  });

  it("has every dish of the game on the menu of at least one stage", () => {
    const offered = new Set(listStages().flatMap((id) => getLevel(id).menu));
    expect(
      listRecipes()
        .map((r) => r.id)
        .filter((id) => !offered.has(id)),
    ).toEqual([]);
  });
});
