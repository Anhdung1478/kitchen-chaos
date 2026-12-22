import { describe, expect, it } from "vitest";
import { STARTER_KITCHEN } from "./starter-kitchen";

const GRID = [
  "##############",
  "#CbkuCOOCreCC#",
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
    });
    expect(STARTER_KITCHEN.menu).toEqual([
      "banh-mi-pork",
      "banh-mi-egg",
      "banh-mi-pork-cucumber",
      "rice-egg",
      "fried-rice-carrot",
      "rice-pork-cucumber",
    ]);
    expect(STARTER_KITCHEN.durationSeconds).toBe(240);
    expect(STARTER_KITCHEN.environment).toEqual([]);
    expect(STARTER_KITCHEN.testOnly).toBe(false);
  });

  it("has the four difficulty profiles", () => {
    expect(STARTER_KITCHEN.profiles["1"]).toEqual({
      orderInterval: 55,
      maxActiveOrders: 2,
      recipeWeights: {
        "banh-mi-pork": 22,
        "banh-mi-egg": 23,
        "banh-mi-pork-cucumber": 10,
        "rice-egg": 23,
        "fried-rice-carrot": 12,
        "rice-pork-cucumber": 10,
      },
      deadlineMultiplier: 2.8,
      starThresholds: [40, 65, 130],
      plateCount: 3,
      bowlCount: 0,
      extraStations: [],
    });
    expect(STARTER_KITCHEN.profiles["2"]).toEqual({
      orderInterval: 30,
      maxActiveOrders: 3,
      recipeWeights: {
        "banh-mi-pork": 20,
        "banh-mi-egg": 20,
        "banh-mi-pork-cucumber": 13,
        "rice-egg": 20,
        "fried-rice-carrot": 14,
        "rice-pork-cucumber": 13,
      },
      deadlineMultiplier: 1.6,
      starThresholds: [85, 140, 255],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    });
    expect(STARTER_KITCHEN.profiles["3"]).toEqual({
      orderInterval: 19,
      maxActiveOrders: 3,
      recipeWeights: {
        "banh-mi-pork": 17,
        "banh-mi-egg": 17,
        "banh-mi-pork-cucumber": 16,
        "rice-egg": 18,
        "fried-rice-carrot": 16,
        "rice-pork-cucumber": 16,
      },
      deadlineMultiplier: 1.5,
      starThresholds: [140, 230, 385],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [{ x: 5, y: 4, symbol: "B" }],
    });
    expect(STARTER_KITCHEN.profiles["4"]).toEqual({
      orderInterval: 16,
      maxActiveOrders: 4,
      recipeWeights: {
        "banh-mi-pork": 14,
        "banh-mi-egg": 14,
        "banh-mi-pork-cucumber": 19,
        "rice-egg": 15,
        "fried-rice-carrot": 19,
        "rice-pork-cucumber": 19,
      },
      deadlineMultiplier: 1.4,
      starThresholds: [175, 290, 490],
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
