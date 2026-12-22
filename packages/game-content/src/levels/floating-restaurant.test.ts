import { describe, expect, it } from "vitest";
import { FLOATING_RESTAURANT } from "./floating-restaurant";

const GRID = [
  "#################",
  "#CngehrC~CUUUMOC#",
  "#t......C......C#",
  "#C.BB.1.~.2....K#",
  "#y......C..CC..D#",
  "#p......=..CC..W#",
  "#s.BB.3.~.4....P#",
  "#l......C......T#",
  "#CvCCCCC~CUMCXCC#",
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
    });
    expect(Object.keys(FLOATING_RESTAURANT.crates)).toHaveLength(11);
    expect(FLOATING_RESTAURANT.menu).toEqual([
      "ramen-chicken",
      "ramen",
      "curry-chicken",
      "curry-rice",
      "rolls-shrimp-lettuce",
      "spring-rolls",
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
        "ramen-chicken": 22,
        ramen: 10,
        "curry-chicken": 20,
        "curry-rice": 10,
        "rolls-shrimp-lettuce": 28,
        "spring-rolls": 10,
      },
      deadlineMultiplier: 2.0,
      starThresholds: [75, 120, 225],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    });
    expect(FLOATING_RESTAURANT.profiles["2"]).toEqual({
      orderInterval: 28,
      maxActiveOrders: 3,
      recipeWeights: {
        "ramen-chicken": 18,
        ramen: 15,
        "curry-chicken": 17,
        "curry-rice": 15,
        "rolls-shrimp-lettuce": 20,
        "spring-rolls": 15,
      },
      deadlineMultiplier: 1.2,
      starThresholds: [150, 255, 460],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    });
    expect(FLOATING_RESTAURANT.profiles["3"]).toEqual({
      orderInterval: 23,
      maxActiveOrders: 4,
      recipeWeights: {
        "ramen-chicken": 13,
        ramen: 20,
        "curry-chicken": 13,
        "curry-rice": 20,
        "rolls-shrimp-lettuce": 14,
        "spring-rolls": 20,
      },
      deadlineMultiplier: 1.1,
      starThresholds: [235, 395, 655],
      plateCount: 4,
      bowlCount: 3,
      extraStations: [{ x: 11, y: 4, symbol: "B" }],
    });
    expect(FLOATING_RESTAURANT.profiles["4"]).toEqual({
      orderInterval: 19,
      maxActiveOrders: 4,
      recipeWeights: {
        "ramen-chicken": 9,
        ramen: 24,
        "curry-chicken": 9,
        "curry-rice": 25,
        "rolls-shrimp-lettuce": 9,
        "spring-rolls": 24,
      },
      deadlineMultiplier: 1.0,
      starThresholds: [325, 545, 850],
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
      G: 0,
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
    for (const s of ["O", "K", "D", "P", "W", "T"]) {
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
