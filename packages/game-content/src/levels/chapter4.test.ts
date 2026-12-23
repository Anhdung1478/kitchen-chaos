import { PLAYER_COUNTS } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { getRecipe } from "../accessors";
import type { CarsDef, LevelDef, WalkersDef } from "../schema";
import { UPCOMING_CHAPTERS, UPCOMING_LEVELS } from "./upcoming";

/** The plan's table (docs/plans/milestone-12.md, Chapter 4): menu and time of each stage. */
const PLAN = {
  "street-corner": {
    seconds: 240,
    menu: ["banh-mi-pork-lettuce", "banh-mi-pork-cucumber", "banh-mi-egg-cucumber", "banh-mi"],
  },
  "crowded-pavement": {
    seconds: 270,
    menu: ["pho-beef", "pho-chicken", "rolls-pork", "rolls-veggie"],
  },
  "zebra-crossing": {
    seconds: 270,
    menu: ["rice-pork-cucumber", "fried-rice-carrot", "fried-rice-onion", "rice-pork-egg"],
  },
  "two-way-street": {
    seconds: 300,
    menu: ["pho-bo", "pho-chicken-herbs", "banh-mi", "rolls-shrimp-lettuce"],
  },
  "rush-hour": {
    seconds: 300,
    menu: ["banh-mi", "banh-mi-pork-egg", "rice-pork-egg", "fried-rice", "rolls-pork-noodles"],
  },
};

const stage = (id: string): LevelDef => {
  const level = UPCOMING_LEVELS.find((l) => l.id === id);
  if (!level) throw new Error(`no level ${id}`);
  return level;
};
const routes = (id: string) =>
  stage(id).environment.find((e): e is WalkersDef => e.id === "walkers")?.routes ?? [];
const lanes = (id: string) =>
  stage(id).environment.find((e): e is CarsDef => e.id === "cars")?.lanes ?? [];

it("lists the five stages of Busy Street in order", () => {
  const chapter = UPCOMING_CHAPTERS.find((c) => c.id === "busy-street");
  expect(chapter?.nameKey).toBe("chapter.busy-street");
  expect(chapter?.stages).toEqual(Object.keys(PLAN));
});

describe.each(Object.entries(PLAN))("chapter 4: %s", (id, { seconds, menu }) => {
  const level = stage(id);

  it("has the menu, the time and the look of the plan", () => {
    expect(level.menu).toEqual(menu);
    expect(level.durationSeconds).toBe(seconds);
    expect(level.theme).toBe("busy-street");
    expect(level.nameKey).toBe(`level.${id}`);
    expect(level.testOnly).toBe(false);
  });

  it("has a crate for every ingredient of its menu and no other", () => {
    const needed = menu.flatMap((r) => getRecipe(r).components.map((c) => c.ingredient));
    expect(new Set(Object.values(level.crates))).toEqual(new Set(needed));
  });

  it("adds one station for 3 players and a second one for 4", () => {
    expect(PLAYER_COUNTS.map((n) => level.profiles[`${n}`].extraStations.length)).toEqual([
      0, 0, 1, 2,
    ]);
  });
});

describe("chapter 4: what each stage adds", () => {
  const ids = Object.keys(PLAN);

  it("has people first, in one stream and then two crossing ones", () => {
    expect(ids.map((id) => routes(id).length)).toEqual([1, 2, 0, 0, 2]);
  });

  it("has cars from the third stage: one lane, then both ways", () => {
    expect(ids.map((id) => lanes(id).length)).toEqual([0, 0, 1, 2, 2]);
    for (const id of ["two-way-street", "rush-hour"]) {
      expect(lanes(id).map((l) => l.direction)).toEqual([1, -1]);
      expect(lanes(id).map((l) => l.vehicle)).toEqual(["van", "scooter"]);
    }
  });
});
