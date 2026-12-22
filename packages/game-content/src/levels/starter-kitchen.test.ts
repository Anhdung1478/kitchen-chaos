import { describe, expect, it } from "vitest";
import { STARTER_KITCHEN } from "./starter-kitchen";

const GRID = [
  "##############",
  "#CbkuCOOCreoC#",
  "#C..........C#",
  "#c.1......2.U#",
  "#B...CCCC...F#",
  "#B...CCCC...G#",
  "#C.3......4.G#",
  "#T..........C#",
  "#CPCKCDCXCCCC#",
  "##############",
];

function count(symbol: string): number {
  return GRID.join("").split(symbol).length - 1;
}

function find(symbol: string): { x: number; y: number } | undefined {
  for (let y = 0; y < GRID.length; y++) {
    const x = (GRID[y] ?? "").indexOf(symbol);
    if (x >= 0) return { x, y };
  }
  return undefined;
}

describe("STARTER_KITCHEN", () => {
  it("has the exact grid, 14 x 10", () => {
    expect(STARTER_KITCHEN.grid).toEqual(GRID);
    expect(STARTER_KITCHEN.grid).toHaveLength(10);
    for (const row of STARTER_KITCHEN.grid) expect(row).toHaveLength(14);
  });

  it("has the right identity, crates, menu, duration and environment", () => {
    expect(STARTER_KITCHEN.id).toBe("starter-kitchen");
    expect(STARTER_KITCHEN.nameKey).toBe("level.starter-kitchen");
    expect(STARTER_KITCHEN.crates).toEqual({
      b: "bread",
      k: "pork",
      u: "cucumber",
      c: "carrot",
      r: "rice",
      e: "egg",
      o: "onion",
    });
    expect(STARTER_KITCHEN.menu).toEqual(["banh-mi", "fried-rice"]);
    expect(STARTER_KITCHEN.durationSeconds).toBe(240);
    expect(STARTER_KITCHEN.environment).toEqual([]);
    expect(STARTER_KITCHEN.testOnly).toBe(false);
  });

  it("has the four difficulty profiles", () => {
    expect(STARTER_KITCHEN.profiles["1"]).toEqual({
      orderInterval: 50,
      maxActiveOrders: 2,
      recipeWeights: { "banh-mi": 50, "fried-rice": 50 },
      deadlineMultiplier: 2.0,
      starThresholds: [60, 95, 160],
      plateCount: 3,
      bowlCount: 0,
      extraStations: [],
    });
    expect(STARTER_KITCHEN.profiles["2"]).toEqual({
      orderInterval: 22,
      maxActiveOrders: 3,
      recipeWeights: { "banh-mi": 40, "fried-rice": 60 },
      deadlineMultiplier: 1.0,
      starThresholds: [105, 170, 340],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    });
    expect(STARTER_KITCHEN.profiles["3"]).toEqual({
      orderInterval: 18,
      maxActiveOrders: 4,
      recipeWeights: { "banh-mi": 50, "fried-rice": 50 },
      deadlineMultiplier: 0.95,
      starThresholds: [190, 320, 550],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [{ x: 5, y: 4, symbol: "B" }],
    });
    expect(STARTER_KITCHEN.profiles["4"]).toEqual({
      orderInterval: 15,
      maxActiveOrders: 5,
      recipeWeights: { "banh-mi": 60, "fried-rice": 40 },
      deadlineMultiplier: 0.9,
      starThresholds: [270, 450, 755],
      plateCount: 6,
      bowlCount: 0,
      extraStations: [
        { x: 5, y: 4, symbol: "B" },
        { x: 8, y: 5, symbol: "G" },
      ],
    });
  });

  it("has weights summing to 100 and overrides that replace plain counters", () => {
    const sizes = [0, 0, 1, 2];
    (["1", "2", "3", "4"] as const).forEach((n, i) => {
      const p = STARTER_KITCHEN.profiles[n];
      expect(Object.values(p.recipeWeights).reduce((a, b) => a + b, 0)).toBe(100);
      expect(p.extraStations).toHaveLength(sizes[i] ?? -1);
      for (const o of p.extraStations) {
        expect(STARTER_KITCHEN.grid[o.y]?.[o.x]).toBe("C");
      }
    });
  });

  it("has the expected station counts and spawn tiles", () => {
    const expected: Record<string, number> = {
      O: 2,
      U: 1,
      F: 1,
      G: 2,
      B: 2,
      P: 1,
      K: 1,
      D: 1,
      T: 1,
      X: 1,
      W: 0,
      M: 0,
      S: 0,
    };
    for (const [symbol, n] of Object.entries(expected)) {
      expect(STARTER_KITCHEN.grid.join("").split(symbol).length - 1, symbol).toBe(n);
    }
    expect(count("O")).toBe(2);
    expect(find("1")).toEqual({ x: 3, y: 3 });
    expect(find("2")).toEqual({ x: 10, y: 3 });
    expect(find("3")).toEqual({ x: 3, y: 6 });
    expect(find("4")).toEqual({ x: 10, y: 6 });
  });

  it("is frozen", () => {
    expect(() => STARTER_KITCHEN.grid.push("x")).toThrow(TypeError);
  });
});
