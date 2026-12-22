import { describe, expect, it } from "vitest";
import { TEST_KITCHEN } from "./test-kitchen";

const GRID = ["########", "##nU.O##", "#g1..4e#", "#K3.2.T#", "##WBhD##", "########"];

const PROFILE = {
  orderInterval: 30,
  maxActiveOrders: 1,
  recipeWeights: { ramen: 1 },
  deadlineMultiplier: 3,
  starThresholds: [40, 90, 150],
  plateCount: 0,
  bowlCount: 2,
  extraStations: [],
};

function at(x: number, y: number): string | undefined {
  return TEST_KITCHEN.grid[y]?.[x];
}

function find(symbol: string): { x: number; y: number } | undefined {
  for (let y = 0; y < TEST_KITCHEN.grid.length; y++) {
    const x = (TEST_KITCHEN.grid[y] ?? "").indexOf(symbol);
    if (x >= 0) return { x, y };
  }
  return undefined;
}

describe("TEST_KITCHEN", () => {
  it("has the exact grid and identity", () => {
    expect(TEST_KITCHEN.grid).toEqual(GRID);
    expect(TEST_KITCHEN.id).toBe("test-kitchen");
    expect(TEST_KITCHEN.nameKey).toBe("level.test-kitchen");
    expect(TEST_KITCHEN.testOnly).toBe(true);
    expect(TEST_KITCHEN.durationSeconds).toBe(60);
    expect(TEST_KITCHEN.menu).toEqual(["ramen"]);
    expect(TEST_KITCHEN.environment).toEqual([]);
    expect(TEST_KITCHEN.crates).toEqual({
      n: "soup-bones",
      g: "wheat-noodles",
      e: "egg",
      h: "chicken",
    });
  });

  it("has the same profile for 1, 2, 3 and 4 players", () => {
    expect(TEST_KITCHEN.profiles["1"]).toEqual(PROFILE);
    expect(TEST_KITCHEN.profiles["2"]).toEqual(PROFILE);
    expect(TEST_KITCHEN.profiles["3"]).toEqual(PROFILE);
    expect(TEST_KITCHEN.profiles["4"]).toEqual(PROFILE);
  });

  it("has the spawn tiles", () => {
    expect(find("1")).toEqual({ x: 2, y: 2 });
    expect(find("2")).toEqual({ x: 4, y: 3 });
    expect(find("3")).toEqual({ x: 2, y: 3 });
    expect(find("4")).toEqual({ x: 5, y: 2 });
  });

  it("matches the adjacency table the E2E script relies on", () => {
    const up = [0, -1] as const;
    const down = [0, 1] as const;
    const left = [-1, 0] as const;
    const right = [1, 0] as const;
    const rows: [number, number, readonly [number, number], string][] = [
      [2, 2, up, "n"],
      [2, 2, left, "g"],
      [3, 2, up, "U"],
      [4, 1, left, "U"],
      [4, 1, right, "O"],
      [5, 2, right, "e"],
      [5, 2, up, "O"],
      [4, 3, down, "h"],
      [3, 3, down, "B"],
      [2, 3, down, "W"],
      [2, 3, left, "K"],
      [5, 3, down, "D"],
      [5, 3, right, "T"],
    ];
    for (const [x, y, [dx, dy], symbol] of rows) {
      expect(at(x, y), `standing (${x},${y})`).toMatch(/^[.1-4]$/);
      expect(at(x + dx, y + dy), `from (${x},${y}) by (${dx},${dy})`).toBe(symbol);
    }
  });

  it("has a nook at (4,1) reachable only from (4,2)", () => {
    expect(at(4, 1)).toBe(".");
    const walkable = [up(), down(), left(), right()].filter(([x, y]) =>
      /^[.1-4]$/.test(at(x, y) ?? "#"),
    );
    expect(walkable).toEqual([[4, 2]]);

    function up(): [number, number] {
      return [4, 0];
    }
    function down(): [number, number] {
      return [4, 2];
    }
    function left(): [number, number] {
      return [3, 1];
    }
    function right(): [number, number] {
      return [5, 1];
    }
  });

  it("uses only the allowed characters and a wall border", () => {
    for (const ch of TEST_KITCHEN.grid.join("")) {
      expect("#.1234ngehUOKBWDT").toContain(ch);
    }
    const last = TEST_KITCHEN.grid.length - 1;
    expect(TEST_KITCHEN.grid[0]).toBe("#".repeat(8));
    expect(TEST_KITCHEN.grid[last]).toBe("#".repeat(8));
    for (const row of TEST_KITCHEN.grid) {
      expect(row[0]).toBe("#");
      expect(row[row.length - 1]).toBe("#");
    }
  });

  it("is frozen", () => {
    expect(() => TEST_KITCHEN.grid.push("x")).toThrow(TypeError);
  });
});
