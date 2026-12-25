import { describe, expect, it } from "vitest";
import { FLOATING_RESTAURANT } from "./floating-restaurant";

const GRID = [
  "#################",
  "#CngehrC~CUUUMOC#",
  "#t......C......C#",
  "#C.BB.1.~.2....C#",
  "#y......C..CC..D#",
  "#p......=..RK..W#",
  "#s.BB.3.~.4....P#",
  "#l......C......T#",
  "#CvkCCCC~CUMGXCC#",
  "#################",
];

function positions(symbol: string): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  GRID.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      if (ch === symbol) out.push({ x, y });
    });
  });
  return out;
}

function count(symbol: string): number {
  return positions(symbol).length;
}

function find(symbol: string): { x: number; y: number } | undefined {
  return positions(symbol)[0];
}

describe("FLOATING_RESTAURANT", () => {
  it("has the exact grid, 17 x 10", () => {
    expect(FLOATING_RESTAURANT.grid).toEqual(GRID);
    expect(FLOATING_RESTAURANT.grid).toHaveLength(10);
    for (const row of FLOATING_RESTAURANT.grid) expect(row).toHaveLength(17);
  });

  it("has the right identity, crates, menu, duration and gangplank data", () => {
    expect(FLOATING_RESTAURANT.id).toBe("floating-restaurant");
    expect(FLOATING_RESTAURANT.nameKey).toBe("level.floating-restaurant");
    expect(FLOATING_RESTAURANT.crates).toEqual({
      n: "soup-bones",
      g: "wheat-noodles",
      e: "egg",
      h: "chicken",
      r: "rice",
      t: "potato",
      y: "curry-block",
      p: "rice-paper",
      s: "shrimp",
      l: "lettuce",
      v: "rice-noodles",
      k: "pork",
    });
    expect(Object.keys(FLOATING_RESTAURANT.crates)).toHaveLength(12);
    expect(FLOATING_RESTAURANT.menu).toEqual([
      "ramen",
      "ramen-shrimp-egg",
      "curry-rice",
      "spring-rolls",
      "rolls-pork-noodles",
    ]);
    expect(FLOATING_RESTAURANT.durationSeconds).toBe(300);
    expect(FLOATING_RESTAURANT.environment).toEqual([
      { id: "gangplank", extendedSeconds: 10, retractedSeconds: 8, startsExtended: true },
    ]);
    expect(FLOATING_RESTAURANT.testOnly).toBe(false);
  });

  it("has the four difficulty profiles", () => {
    expect(FLOATING_RESTAURANT.profiles["1"]).toEqual({
      orderInterval: 45,
      maxActiveOrders: 2,
      recipeWeights: {
        ramen: 22,
        "ramen-shrimp-egg": 23,
        "curry-rice": 12,
        "spring-rolls": 29,
        "rolls-pork-noodles": 14,
      },
      deadlineMultiplier: 3.25,
      starThresholds: [55, 80, 105],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    });
    expect(FLOATING_RESTAURANT.profiles["2"]).toEqual({
      orderInterval: 22,
      maxActiveOrders: 3,
      recipeWeights: {
        ramen: 21,
        "ramen-shrimp-egg": 21,
        "curry-rice": 18,
        "spring-rolls": 22,
        "rolls-pork-noodles": 18,
      },
      deadlineMultiplier: 1.57,
      starThresholds: [60, 135, 205],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    });
    expect(FLOATING_RESTAURANT.profiles["3"]).toEqual({
      orderInterval: 14,
      maxActiveOrders: 4,
      recipeWeights: {
        ramen: 19,
        "ramen-shrimp-egg": 20,
        "curry-rice": 21,
        "spring-rolls": 20,
        "rolls-pork-noodles": 20,
      },
      deadlineMultiplier: 1.43,
      starThresholds: [80, 195, 320],
      plateCount: 4,
      bowlCount: 3,
      extraStations: [{ x: 11, y: 4, symbol: "B" }],
    });
    expect(FLOATING_RESTAURANT.profiles["4"]).toEqual({
      orderInterval: 10.5,
      maxActiveOrders: 5,
      recipeWeights: {
        ramen: 17,
        "ramen-shrimp-egg": 18,
        "curry-rice": 24,
        "spring-rolls": 18,
        "rolls-pork-noodles": 23,
      },
      deadlineMultiplier: 1.38,
      starThresholds: [90, 305, 455],
      plateCount: 5,
      bowlCount: 3,
      extraStations: [
        { x: 11, y: 4, symbol: "B" },
        { x: 12, y: 4, symbol: "U" },
      ],
    });
  });

  it("has weights over exactly the menu summing to 100 and overrides on plain counters", () => {
    const sizes = [0, 0, 1, 2];
    (["1", "2", "3", "4"] as const).forEach((n, i) => {
      const p = FLOATING_RESTAURANT.profiles[n];
      expect(Object.keys(p.recipeWeights).sort()).toEqual([...FLOATING_RESTAURANT.menu].sort());
      expect(Object.values(p.recipeWeights).reduce((a, b) => a + b, 0)).toBe(100);
      expect(p.extraStations).toHaveLength(sizes[i] ?? -1);
      for (const o of p.extraStations) {
        expect(FLOATING_RESTAURANT.grid[o.y]?.[o.x]).toBe("C");
      }
    });
    const three = FLOATING_RESTAURANT.profiles["3"].extraStations;
    expect(FLOATING_RESTAURANT.profiles["4"].extraStations.slice(0, three.length)).toEqual(three);
  });

  it("has one gangplank at (8,5) inside the water column", () => {
    expect(count("=")).toBe(1);
    expect(find("=")).toEqual({ x: 8, y: 5 });
    const column = [1, 2, 3, 4, 5, 6, 7, 8].map((y) => FLOATING_RESTAURANT.grid[y]?.[8]);
    expect(column.join(" ")).toBe("~ C ~ C = ~ C ~");
  });

  it("has the expected symbol counts, before and after the 4-player overrides", () => {
    const expected: Record<string, number> = {
      U: 4,
      M: 2,
      B: 4,
      O: 1,
      K: 1,
      D: 1,
      P: 1,
      W: 1,
      T: 1,
      X: 1,
      G: 1,
      F: 0,
    };
    for (const [symbol, n] of Object.entries(expected)) {
      expect(count(symbol), symbol).toBe(n);
    }
    const grid = FLOATING_RESTAURANT.grid.map((row) => [...row]);
    for (const o of FLOATING_RESTAURANT.profiles["4"].extraStations) {
      const row = grid[o.y];
      if (row) row[o.x] = o.symbol;
    }
    const flat = grid.flat();
    expect(flat.filter((c) => c === "U")).toHaveLength(5);
    expect(flat.filter((c) => c === "B")).toHaveLength(5);
  });

  it("puts the spawns on floor tiles, 1 and 3 on the left deck, 2 and 4 on the right", () => {
    expect(find("1")).toEqual({ x: 6, y: 3 });
    expect(find("2")).toEqual({ x: 10, y: 3 });
    expect(find("3")).toEqual({ x: 6, y: 6 });
    expect(find("4")).toEqual({ x: 10, y: 6 });
    for (const s of ["1", "2", "3", "4"]) {
      const p = find(s);
      const row = FLOATING_RESTAURANT.grid[p?.y ?? 0] ?? "";
      const near = [row[(p?.x ?? 0) - 1], row[(p?.x ?? 0) + 1]];
      expect(near.includes("."), s).toBe(true);
    }
    expect(find("1")?.x).toBeLessThan(8);
    expect(find("3")?.x).toBeLessThan(8);
    expect(find("2")?.x).toBeGreaterThan(8);
    expect(find("4")?.x).toBeGreaterThan(8);
  });

  it("keeps the boards on the left deck and the cooking and service stations on the right", () => {
    for (const p of positions("B")) expect(p.x).toBeLessThanOrEqual(7);
    for (const s of ["O", "K", "R", "D", "P", "W", "T", "G"]) {
      for (const p of positions(s)) expect(p.x, s).toBeGreaterThanOrEqual(9);
    }
  });

  it("is frozen", () => {
    expect(() => FLOATING_RESTAURANT.grid.push("x")).toThrow(TypeError);
    expect(() => {
      (FLOATING_RESTAURANT.environment as unknown as unknown[]).push(1);
    }).toThrow(TypeError);
  });
});
