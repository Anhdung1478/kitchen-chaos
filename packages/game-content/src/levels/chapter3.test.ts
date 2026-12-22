import { PLAYER_COUNTS } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { getLevel, getRecipe } from "../accessors";
import { flood, parseGrid, type Pos } from "../test-support/grid";
import { TUNING } from "../tuning";

/** The plan's table (docs/plans/milestone-11.md, Chapter 3): menu and time of each stage. */
const PLAN = {
  "twin-decks": {
    seconds: 240,
    menu: ["ramen-plain", "ramen-egg", "ramen-chicken", "rolls-shrimp-lettuce"],
  },
  "moving-plank": {
    seconds: 270,
    menu: ["curry-plain", "curry-chicken", "curry-potato", "rolls-pork"],
  },
  "boiling-deck": {
    seconds: 270,
    menu: ["ramen-shrimp", "ramen-chicken", "ramen", "fried-rice-onion"],
  },
  "slow-simmer": {
    seconds: 270,
    menu: ["curry-rice", "curry-veggie", "rice-pork-cucumber", "fried-rice"],
  },
  "wide-water": {
    seconds: 300,
    menu: ["ramen-shrimp-egg", "ramen", "spring-rolls", "rolls-veggie"],
  },
  "dinner-rush": {
    seconds: 300,
    menu: [
      "banh-mi-pork-egg",
      "rice-pork-egg",
      "fried-rice",
      "rolls-pork-noodles",
      "rolls-shrimp-lettuce",
    ],
  },
  "floating-restaurant": {
    seconds: 300,
    menu: ["ramen", "ramen-shrimp-egg", "curry-rice", "spring-rolls", "rolls-pork-noodles"],
  },
};

const key = (p: Pos): string => `${p.x},${p.y}`;
const count = (id: string, symbol: string): number =>
  getLevel(id).grid.join("").split(symbol).length - 1;

describe.each(Object.entries(PLAN))("chapter 3: %s", (id, { seconds, menu }) => {
  const level = getLevel(id);

  it("has the menu and the time of the plan", () => {
    expect(level.menu).toEqual(menu);
    expect(level.durationSeconds).toBe(seconds);
  });

  it("has a crate for every ingredient of its menu and no other", () => {
    const needed = menu.flatMap((r) => getRecipe(r).components.map((c) => c.ingredient));
    expect(new Set(Object.values(level.crates))).toEqual(new Set(needed));
  });

  it("lets every chef reach the whole kitchen on foot, with the gangplank out", () => {
    for (const n of PLAYER_COUNTS) {
      const g = parseGrid(level, n);
      const [first, ...others] = g.spawns.slice(0, n).filter((s): s is Pos => s !== null);
      if (first === undefined) throw new Error("no spawn");
      const reach = flood(g, [first], true);
      for (const s of others) expect(reach.has(key(s)), `${n}`).toBe(true);
    }
  });
});

describe("chapter 3: what each stage adds", () => {
  it("has the most pots on the boiling deck and few stoves on the slow simmer", () => {
    const pots = ["twin-decks", "moving-plank", "boiling-deck"].map((id) => count(id, "U"));
    expect(pots).toEqual([2, 2, 4]);
    expect(count("slow-simmer", "U") + count("slow-simmer", "F")).toBe(3);
  });

  it("has water in the wide-water stage that a throw just crosses, onto floor and onto a counter", () => {
    const { grid } = getLevel("wide-water");
    for (const [y, landing] of [
      [5, "."],
      [6, "C"],
      [7, "."],
    ] as const) {
      expect(grid[y]?.slice(4, 10)).toBe(`.~~~~${landing}`);
    }
    expect(TUNING.throwRange).toBe(5);
  });
});
