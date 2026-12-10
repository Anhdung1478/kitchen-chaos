import { listLevels } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { parseGrid } from "../../../game-content/src/test-support/grid";
import { loadLevel } from "./load";

// Real content, no fixtures: the station ids must match the content package's own parser.
const COUNTS = [2, 3, 4] as const;
const levels = listLevels({ includeTest: true });

function brief(stations: { id: number; x: number; y: number; type: string }[]): unknown[] {
  return stations.map((s) => ({ id: s.id, x: s.x, y: s.y, type: s.type }));
}

describe("loadLevel on the real levels", () => {
  it("covers the four real levels", () => {
    expect(levels.map((l) => l.id)).toEqual([
      "starter-kitchen",
      "night-market",
      "floating-restaurant",
      "test-kitchen",
    ]);
  });

  describe.each(levels.map((l) => [l.id, l] as const))("%s", (_id, def) => {
    it.each(COUNTS)("loads at %i players and agrees with the content parser", (n) => {
      const level = loadLevel(def, n);
      const parsed = parseGrid(def, n);
      expect(brief(level.stations)).toEqual(brief(parsed.stations));
      expect(level.stations.map((s) => s.crateIngredient)).toEqual(
        parsed.stations.map((s) => s.crateIngredient),
      );
      expect(level.stations.map((s) => s.symbol)).toEqual(parsed.stations.map((s) => s.symbol));
      expect(level.spawns).toEqual(parsed.spawns);
      expect(level.width).toBe(parsed.width);
      expect(level.height).toBe(parsed.height);
    });

    it("has the same station ids and positions at 2, 3 and 4 players", () => {
      const [a, b, c] = COUNTS.map((n) =>
        brief(loadLevel(def, n).stations.map((s) => ({ ...s, type: "" }))),
      );
      expect(b).toEqual(a);
      expect(c).toEqual(a);
    });
  });
});

describe("real level station ids pinned by hand", () => {
  it("test-kitchen: rows scanned top to bottom, left to right", () => {
    const def = levels.find((l) => l.id === "test-kitchen");
    if (def === undefined) throw new Error("test-kitchen missing");
    // Grid: ##nU.O## / #g1..4e# / #K3.2.T# / ##WBhD##
    const level = loadLevel(def, 2);
    expect(level.stations.map((s) => [s.id, s.symbol, s.type, s.x, s.y])).toEqual([
      [1, "n", "crate", 2, 1],
      [2, "U", "stove", 3, 1],
      [3, "O", "serving-window", 5, 1],
      [4, "g", "crate", 1, 2],
      [5, "e", "crate", 6, 2],
      [6, "K", "sink", 1, 3],
      [7, "T", "trash", 6, 3],
      [8, "W", "bowl-stack", 2, 4],
      [9, "B", "board", 3, 4],
      [10, "h", "crate", 4, 4],
      [11, "D", "dirty-return", 5, 4],
    ]);
    expect(level.initialEquipment).toEqual([{ stationId: 2, def: "pot" }]);
  });
});
