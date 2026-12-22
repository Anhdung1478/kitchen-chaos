import { PLAYER_COUNTS } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { getLevel, getRecipe } from "../accessors";
import { parseGrid, walkableTiles, type Pos } from "../test-support/grid";

/** The plan's table (docs/plans/milestone-11.md, Chapter 2): menu and time of each stage. */
const PLAN = {
  "pho-stall": { seconds: 240, menu: ["pho-plain", "pho-beef", "pho-chicken"] },
  "steam-corner": {
    seconds: 240,
    menu: ["rolls-shrimp", "rolls-shrimp-lettuce", "rolls-veggie", "banh-mi-pork-lettuce"],
  },
  "narrow-alley": { seconds: 240, menu: ["pho-beef", "pho-chicken", "rolls-veggie", "rolls-pork"] },
  "busy-stalls": { seconds: 270, menu: ["pho-beef", "pho-bo", "rolls-shrimp-lettuce", "banh-mi"] },
  "night-market": {
    seconds: 270,
    menu: ["pho-bo", "pho-chicken-herbs", "banh-mi", "rolls-pork", "spring-rolls"],
  },
};

const key = (p: Pos): string => `${p.x},${p.y}`;
const around = (p: Pos): Pos[] => [
  { x: p.x + 1, y: p.y },
  { x: p.x - 1, y: p.y },
  { x: p.x, y: p.y + 1 },
  { x: p.x, y: p.y - 1 },
];

/** The floor tiles that cut the others in two when a chef stands on them. */
function bottlenecks(tiles: readonly Pos[]): string[] {
  return tiles.map(key).filter((blocked) => {
    const left = new Set(tiles.map(key).filter((k) => k !== blocked));
    const start = tiles.find((p) => left.has(key(p)));
    const todo = start === undefined ? [] : [start];
    for (let p = todo.pop(); p !== undefined; p = todo.pop()) {
      if (left.delete(key(p))) todo.push(...around(p));
    }
    return left.size > 0;
  });
}

describe.each(Object.entries(PLAN))("chapter 2: %s", (id, { seconds, menu }) => {
  const level = getLevel(id);

  it("has the menu and the time of the plan", () => {
    expect(level.menu).toEqual(menu);
    expect(level.durationSeconds).toBe(seconds);
  });

  it("has a crate for every ingredient of its menu and no other", () => {
    const needed = menu.flatMap((r) => getRecipe(r).components.map((c) => c.ingredient));
    expect(new Set(Object.values(level.crates))).toEqual(new Set(needed));
  });

  it("has a second way round every tile, so a chef in an aisle shuts nobody in", () => {
    expect(bottlenecks(walkableTiles(parseGrid(level, null), false))).toEqual([]);
  });

  it("lets no chef at the sink stand in front of the clean dishes", () => {
    for (const n of PLAYER_COUNTS) {
      const g = parseGrid(level, n);
      const floor = new Set(walkableTiles(g, false).map(key));
      const access = (types: readonly string[]) =>
        g.stations
          .filter((s) => types.includes(s.type))
          .flatMap((s) => around(s).map(key))
          .filter((k) => floor.has(k));
      const sinks = access(["sink"]);
      expect(access(["plate-stack", "bowl-stack"]).filter((k) => sinks.includes(k))).toEqual([]);
    }
  });
});

describe("bottlenecks", () => {
  it("finds the middle of a one-tile corridor", () => {
    const row = [0, 1, 2].map((x) => ({ x, y: 0 }));
    expect(bottlenecks(row)).toEqual(["1,0"]);
  });
});
