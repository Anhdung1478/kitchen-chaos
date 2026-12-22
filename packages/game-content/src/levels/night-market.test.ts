import { describe, expect, it } from "vitest";
import { NIGHT_MARKET } from "./night-market";

const GRID = [
  "################",
  "#CbkucCOOCfhnvC#",
  "#1............2#",
  "#C.BBGG..UUMM.C#",
  "#p............l#",
  "#s.CCCC..CCCC.C#",
  "#C.3........4.C#",
  "#K.CC..CC..BB.T#",
  "#D............W#",
  "#CPCCXCCCCCCCCC#",
  "################",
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

describe("NIGHT_MARKET", () => {
  it("has the exact grid, 16 x 11", () => {
    expect(NIGHT_MARKET.grid).toEqual(GRID);
    expect(NIGHT_MARKET.grid).toHaveLength(11);
    for (const row of NIGHT_MARKET.grid) expect(row).toHaveLength(16);
  });

  it("has the right identity, crates, menu, duration and environment", () => {
    expect(NIGHT_MARKET.id).toBe("night-market");
    expect(NIGHT_MARKET.nameKey).toBe("level.night-market");
    expect(NIGHT_MARKET.crates).toEqual({
      b: "bread",
      k: "pork",
      u: "cucumber",
      c: "carrot",
      f: "beef",
      h: "herbs",
      n: "soup-bones",
      v: "rice-noodles",
      p: "rice-paper",
      s: "shrimp",
      l: "lettuce",
    });
    expect(NIGHT_MARKET.menu).toEqual([
      "pho-beef",
      "pho-bo",
      "banh-mi-pork-lettuce",
      "banh-mi",
      "rolls-shrimp-lettuce",
      "spring-rolls",
    ]);
    expect(NIGHT_MARKET.durationSeconds).toBe(270);
    expect(NIGHT_MARKET.environment).toEqual([]);
    expect(NIGHT_MARKET.testOnly).toBe(false);
  });

  it("has the four difficulty profiles", () => {
    expect(NIGHT_MARKET.profiles["1"]).toEqual({
      orderInterval: 38,
      maxActiveOrders: 2,
      recipeWeights: {
        "pho-beef": 22,
        "pho-bo": 10,
        "banh-mi-pork-lettuce": 23,
        "banh-mi": 10,
        "rolls-shrimp-lettuce": 25,
        "spring-rolls": 10,
      },
      deadlineMultiplier: 1.6,
      starThresholds: [95, 160, 305],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    });
    expect(NIGHT_MARKET.profiles["2"]).toEqual({
      orderInterval: 24,
      maxActiveOrders: 3,
      recipeWeights: {
        "pho-beef": 18,
        "pho-bo": 15,
        "banh-mi-pork-lettuce": 18,
        "banh-mi": 15,
        "rolls-shrimp-lettuce": 19,
        "spring-rolls": 15,
      },
      deadlineMultiplier: 1.1,
      starThresholds: [200, 330, 565],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    });
    expect(NIGHT_MARKET.profiles["3"]).toEqual({
      orderInterval: 20,
      maxActiveOrders: 4,
      recipeWeights: {
        "pho-beef": 14,
        "pho-bo": 20,
        "banh-mi-pork-lettuce": 13,
        "banh-mi": 20,
        "rolls-shrimp-lettuce": 13,
        "spring-rolls": 20,
      },
      deadlineMultiplier: 1.0,
      starThresholds: [310, 520, 815],
      plateCount: 4,
      bowlCount: 3,
      extraStations: [{ x: 10, y: 5, symbol: "B" }],
    });
    expect(NIGHT_MARKET.profiles["4"]).toEqual({
      orderInterval: 16,
      maxActiveOrders: 5,
      recipeWeights: {
        "pho-beef": 9,
        "pho-bo": 24,
        "banh-mi-pork-lettuce": 9,
        "banh-mi": 24,
        "rolls-shrimp-lettuce": 10,
        "spring-rolls": 24,
      },
      deadlineMultiplier: 0.95,
      starThresholds: [405, 675, 1025],
      plateCount: 5,
      bowlCount: 3,
      extraStations: [
        { x: 10, y: 5, symbol: "B" },
        { x: 9, y: 5, symbol: "U" },
      ],
    });
  });

  it("has weights over exactly the menu summing to 100 and overrides on plain counters", () => {
    const sizes = [0, 0, 1, 2];
    (["1", "2", "3", "4"] as const).forEach((n, i) => {
      const p = NIGHT_MARKET.profiles[n];
      expect(Object.keys(p.recipeWeights).sort()).toEqual([...NIGHT_MARKET.menu].sort());
      expect(Object.values(p.recipeWeights).reduce((a, b) => a + b, 0)).toBe(100);
      expect(p.extraStations).toHaveLength(sizes[i] ?? -1);
      for (const o of p.extraStations) {
        expect(NIGHT_MARKET.grid[o.y]?.[o.x]).toBe("C");
      }
    });
    const three = NIGHT_MARKET.profiles["3"].extraStations;
    expect(NIGHT_MARKET.profiles["4"].extraStations.slice(0, three.length)).toEqual(three);
  });

  it("has the expected symbol counts", () => {
    const expected: Record<string, number> = {
      B: 4,
      G: 2,
      U: 2,
      M: 2,
      O: 2,
      K: 1,
      D: 1,
      P: 1,
      W: 1,
      T: 1,
      X: 1,
      F: 0,
      S: 0,
      b: 1,
      k: 1,
      u: 1,
      c: 1,
      f: 1,
      h: 1,
      n: 1,
      v: 1,
      p: 1,
      s: 1,
      l: 1,
    };
    for (const [symbol, n] of Object.entries(expected)) {
      expect(NIGHT_MARKET.grid.join("").split(symbol).length - 1, symbol).toBe(n);
      expect(count(symbol), symbol).toBe(n);
    }
  });

  it("has the spawn tiles, all on floor", () => {
    expect(find("1")).toEqual({ x: 1, y: 2 });
    expect(find("2")).toEqual({ x: 14, y: 2 });
    expect(find("3")).toEqual({ x: 3, y: 6 });
    expect(find("4")).toEqual({ x: 12, y: 6 });
    // Each spawn digit stands on walkable ground: its row neighbours include a floor tile.
    for (const s of ["1", "2", "3", "4"]) {
      const p = find(s);
      expect(p).toBeDefined();
      const row = NIGHT_MARKET.grid[p?.y ?? 0] ?? "";
      const near = [row[(p?.x ?? 0) - 1], row[(p?.x ?? 0) + 1]];
      expect(near.includes("."), s).toBe(true);
    }
  });

  it("is frozen", () => {
    expect(() => NIGHT_MARKET.grid.push("x")).toThrow(TypeError);
  });
});
