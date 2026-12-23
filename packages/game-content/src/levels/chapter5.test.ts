import { PLAYER_COUNTS } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { getRecipe } from "../accessors";
import type { LevelDef, TurningPlanksDef } from "../schema";
import { parseGrid, walkableTiles } from "../test-support/grid";
import { UPCOMING_CHAPTERS, UPCOMING_LEVELS } from "./upcoming";

/** The plan's table (docs/plans/milestone-12.md, Chapter 5): menu and time of each stage. */
const PLAN = {
  "first-flight": {
    seconds: 270,
    menu: ["ramen-egg", "ramen-chicken", "ramen-shrimp", "rolls-veggie"],
  },
  "two-planks": {
    seconds: 270,
    menu: ["curry-chicken", "curry-potato", "rice-pork-cucumber", "fried-rice-carrot"],
  },
  "three-baskets": {
    seconds: 300,
    menu: ["pho-bo", "pho-chicken", "rolls-shrimp-lettuce", "rolls-pork"],
  },
  "paper-windmill": {
    seconds: 330,
    menu: ["curry-chicken", "curry-rice", "curry-veggie", "rice-pork-egg"],
  },
  "above-the-clouds": {
    seconds: 330,
    menu: ["ramen", "ramen-shrimp-egg", "pho-bo", "pho-chicken-herbs", "rolls-shrimp-lettuce"],
  },
};

const stage = (id: string): LevelDef => {
  const level = UPCOMING_LEVELS.find((l) => l.id === id);
  if (!level) throw new Error(`no level ${id}`);
  return level;
};
const planks = (id: string): TurningPlanksDef => {
  const def = stage(id).environment.find((e): e is TurningPlanksDef => e.id === "turning-planks");
  if (!def) throw new Error(`${id} has no turning planks`);
  return def;
};

/** The groups of floor joined without any plank. */
function baskets(id: string): number {
  const g = parseGrid(stage(id), null);
  const floor = walkableTiles(g, false).filter((p) => g.at(p.x, p.y) !== "+");
  const left = new Set(floor.map((p) => `${p.x},${p.y}`));
  let count = 0;
  for (const start of floor) {
    if (!left.delete(`${start.x},${start.y}`)) continue;
    count += 1;
    const todo = [start];
    for (let p = todo.pop(); p !== undefined; p = todo.pop()) {
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const next = { x: p.x + dx, y: p.y + dy };
        if (left.delete(`${next.x},${next.y}`)) todo.push(next);
      }
    }
  }
  return count;
}

it("lists the five stages of Sky Balloons in order", () => {
  const chapter = UPCOMING_CHAPTERS.find((c) => c.id === "sky-balloons");
  expect(chapter?.nameKey).toBe("chapter.sky-balloons");
  expect(chapter?.stages).toEqual(Object.keys(PLAN));
});

describe.each(Object.entries(PLAN))("chapter 5: %s", (id, { seconds, menu }) => {
  const level = stage(id);

  it("has the menu, the time and the look of the plan", () => {
    expect(level.menu).toEqual(menu);
    expect(level.durationSeconds).toBe(seconds);
    expect(level.theme).toBe("sky-balloons");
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

describe("chapter 5: what each stage adds", () => {
  const ids = Object.keys(PLAN);

  it("has two balloons, then three", () => {
    expect(ids.map(baskets)).toEqual([2, 2, 3, 3, 3]);
  });

  it("has one plank, then two, four round the middle balloon and one on each side", () => {
    expect(ids.map((id) => planks(id).planks.length)).toEqual([1, 2, 2, 4, 3]);
  });

  it("never rests longer than the stage before", () => {
    const rests = ids.map((id) => planks(id).restSeconds);
    expect(rests).toEqual([...rests].sort((a, b) => b - a));
  });
});
