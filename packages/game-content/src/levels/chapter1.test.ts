import { describe, expect, it } from "vitest";
import { getLevel, getRecipe } from "../accessors";

/** The plan's table (docs/plans/milestone-11.md, Chapter 1): menu and time of each stage. */
const PLAN = {
  "first-grill": { seconds: 180, menu: ["banh-mi-pork", "banh-mi-pork-cucumber"] },
  "frying-corner": {
    seconds: 210,
    menu: ["banh-mi-egg", "banh-mi-pork-lettuce", "banh-mi-veggie", "banh-mi-egg-cucumber"],
  },
  "starter-kitchen": {
    seconds: 240,
    menu: ["rice-egg", "rice-pork", "fried-rice-carrot", "banh-mi-egg", "banh-mi-pork-cucumber"],
  },
};

describe.each(Object.entries(PLAN))("chapter 1: %s", (id, { seconds, menu }) => {
  const level = getLevel(id);

  it("has the menu and the time of the plan", () => {
    expect(level.menu).toEqual(menu);
    expect(level.durationSeconds).toBe(seconds);
  });

  it("has a crate for every ingredient of its menu and no other", () => {
    const needed = menu.flatMap((r) => getRecipe(r).components.map((c) => c.ingredient));
    expect(new Set(Object.values(level.crates))).toEqual(new Set(needed));
  });
});
