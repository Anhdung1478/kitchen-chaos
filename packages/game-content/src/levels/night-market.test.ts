import { describe, expect, it } from "vitest";
import { NIGHT_MARKET } from "./night-market";

const GRID = [
  "################",
  "#CbkucCOOCfhnvC#",
  "#1............2#",
  "#..BBGG..UUMM..#",
  "#p............l#",
  "#s.CCCC..CCCC.g#",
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
      g: "chicken",
    });
    expect(NIGHT_MARKET.menu).toEqual([
      "pho-bo",
      "pho-chicken-herbs",
      "banh-mi",
      "rolls-pork",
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
        "pho-bo": 16,
        "pho-chicken-herbs": 16,
        "banh-mi": 14,
        "rolls-pork": 30,
        "spring-rolls": 24,
      },
      deadlineMultiplier: 1.8,
      starThresholds: [55, 175, 295],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    });
    expect(NIGHT_MARKET.profiles["2"]).toEqual({
      orderInterval: 18,
      maxActiveOrders: 3,
      recipeWeights: {
        "pho-bo": 18,
        "pho-chicken-herbs": 18,
        "banh-mi": 18,
        "rolls-pork": 25,
        "spring-rolls": 21,
      },
      deadlineMultiplier: 1.3,
      starThresholds: [115, 355, 625],
      plateCount: 3,
      bowlCount: 3,
      extraStations: [],
    });
    expect(NIGHT_MARKET.profiles["3"]).toEqual({
      orderInterval: 11,
      maxActiveOrders: 4,
      recipeWeights: {
        "pho-bo": 20,
        "pho-chicken-herbs": 20,
        "banh-mi": 22,
        "rolls-pork": 19,
        "spring-rolls": 19,
      },
      deadlineMultiplier: 1.25,
      starThresholds: [180, 545, 935],
      plateCount: 4,
      bowlCount: 4,
      extraStations: [{ x: 10, y: 5, symbol: "B" }],
    });
    expect(NIGHT_MARKET.profiles["4"]).toEqual({
      orderInterval: 8,
      maxActiveOrders: 5,
      recipeWeights: {
        "pho-bo": 22,
        "pho-chicken-herbs": 22,
        "banh-mi": 26,
        "rolls-pork": 14,
        "spring-rolls": 16,
      },
      deadlineMultiplier: 1.1,
      starThresholds: [145, 715, 1270],
      plateCount: 5,
      bowlCount: 4,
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
      g: 1,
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
