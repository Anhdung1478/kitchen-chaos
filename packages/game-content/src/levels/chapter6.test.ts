import { PLAYER_COUNTS } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { getRecipe, listIngredients, listLevels, listRecipes } from "../accessors";
import { CHAPTERS } from "../chapters";
import type { EruptionDef, LevelDef } from "../schema";
import { validateContent } from "../validate";
import { UPCOMING_CHAPTERS, UPCOMING_LEVELS } from "./upcoming";

/** The plan's table (docs/plans/milestone-12.md, Chapter 6): menu and time of each stage. */
const PLAN = {
  "warm-ground": {
    seconds: 270,
    menu: ["rice-pork-cucumber", "banh-mi-pork-cucumber", "banh-mi-pork-lettuce", "rice-pork-egg"],
  },
  "ash-rain": {
    seconds: 270,
    menu: ["ramen-chicken", "ramen-shrimp", "rolls-shrimp-lettuce", "ramen"],
  },
  "hot-stones": {
    seconds: 300,
    menu: ["pho-bo", "pho-chicken-herbs", "spring-rolls", "rolls-pork-noodles"],
  },
  "lava-river": {
    seconds: 300,
    menu: ["curry-rice", "curry-potato", "rice-pork-egg", "rolls-pork-noodles"],
  },
  "crater-kitchen": {
    seconds: 330,
    menu: ["banh-mi-pork-egg", "rice-pork-egg", "fried-rice", "curry-rice", "banh-mi"],
  },
};

const stage = (id: string): LevelDef => {
  const level = UPCOMING_LEVELS.find((l) => l.id === id);
  if (!level) throw new Error(`no level ${id}`);
  return level;
};
const eruption = (id: string): EruptionDef => {
  const def = stage(id).environment.find((e): e is EruptionDef => e.id === "eruption");
  if (!def) throw new Error(`${id} has no eruption`);
  return def;
};

it("lists the five stages of the Volcano Rim in order", () => {
  const chapter = UPCOMING_CHAPTERS.find((c) => c.id === "volcano-rim");
  expect(chapter?.nameKey).toBe("chapter.volcano-rim");
  expect(chapter?.stages).toEqual(Object.keys(PLAN));
});

it("can be opened as it is: the three new chapters pass the content check after the old ones", () => {
  expect(() =>
    validateContent({
      ingredients: listIngredients(),
      recipes: listRecipes(),
      levels: [...listLevels({ includeTest: true }), ...UPCOMING_LEVELS],
      chapters: [...CHAPTERS, ...UPCOMING_CHAPTERS],
    }),
  ).not.toThrow();
});

describe.each(Object.entries(PLAN))("chapter 6: %s", (id, { seconds, menu }) => {
  const level = stage(id);

  it("has the menu, the time and the look of the plan", () => {
    expect(level.menu).toEqual(menu);
    expect(level.durationSeconds).toBe(seconds);
    expect(level.theme).toBe("volcano-rim");
    expect(level.nameKey).toBe(`level.${id}`);
    expect(level.testOnly).toBe(false);
  });

  it("has a crate for every ingredient of its menu and no other", () => {
    const needed = menu.flatMap((r) => getRecipe(r).components.map((c) => c.ingredient));
    expect(new Set(Object.values(level.crates))).toEqual(new Set(needed));
  });

  it("has one extinguisher and adds a station for 3 players and a second one for 4", () => {
    expect(level.grid.join("").split("X")).toHaveLength(2);
    expect(PLAYER_COUNTS.map((n) => level.profiles[`${n}`].extraStations.length)).toEqual([
      0, 0, 1, 2,
    ]);
  });
});

describe("chapter 6: what each stage adds", () => {
  const ids = Object.keys(PLAN);

  it("erupts sooner and more often from stage to stage", () => {
    for (const read of [
      (id: string) => eruption(id).firstSeconds,
      (id: string) => eruption(id).everySeconds,
    ]) {
      const values = ids.map(read);
      expect(values).toEqual([...values].sort((a, b) => b - a));
    }
  });

  it("drops no fewer embers than the stage before, at every number of players", () => {
    for (const n of PLAYER_COUNTS) {
      const embers = ids.map((id) => eruption(id).embers[n - 1] ?? 0);
      expect(embers, `${n}`).toEqual([...embers].sort((a, b) => a - b));
    }
  });
});
