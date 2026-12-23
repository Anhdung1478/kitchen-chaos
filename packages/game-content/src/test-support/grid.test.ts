import { describe, expect, it } from "vitest";
import type { PlayerCount } from "@kc/shared";
import type { DifficultyProfile, LevelDef, TileOverride } from "../schema";
import { applyOverrides, flood, isWalkable, parseGrid, walkableTiles } from "./grid";

type Extra = Partial<Record<`${PlayerCount}`, TileOverride[]>>;

function profile(extraStations: TileOverride[]): DifficultyProfile {
  return {
    orderInterval: 20,
    maxActiveOrders: 3,
    recipeWeights: { ramen: 1 },
    deadlineMultiplier: 1,
    starThresholds: [10, 20, 30],
    plateCount: 2,
    bowlCount: 2,
    extraStations,
  };
}

function makeLevel(
  grid: string[],
  crates: Record<string, string> = {},
  extra: Extra = {},
): LevelDef {
  return {
    id: "synthetic",
    nameKey: "level.synthetic",
    grid,
    crates,
    menu: ["ramen"],
    durationSeconds: 240,
    profiles: {
      "1": profile(extra["1"] ?? []),
      "2": profile(extra["2"] ?? []),
      "3": profile(extra["3"] ?? []),
      "4": profile(extra["4"] ?? []),
    },
    environment: [],
    theme: "test-kitchen",
    testOnly: false,
  };
}

const BASIC = ["#####", "#C1B#", "#2.k#", "#####"];

describe("parseGrid", () => {
  it("numbers stations in scan order and records spawns", () => {
    const g = parseGrid(makeLevel(BASIC, { k: "pork" }), null);
    expect(g.stations.map((s) => [s.id, s.symbol, s.x, s.y])).toEqual([
      [1, "C", 1, 1],
      [2, "B", 3, 1],
      [3, "k", 3, 2],
    ]);
    expect(g.spawns).toEqual([{ x: 2, y: 1 }, { x: 1, y: 2 }, null, null]);
    expect(g.at(0, 0)).toBe("#");
    expect(g.at(-1, 5)).toBe("#");
    expect(g.stations[2]).toMatchObject({ type: "crate", crateIngredient: "pork" });
  });

  it("numbers across rows and fills cookware and extinguisher", () => {
    const g = parseGrid(makeLevel(["#####", "#U.X#", "#CFS#", "#####"]), null);
    expect(g.stations.map((s) => s.symbol)).toEqual(["U", "X", "C", "F", "S"]);
    expect(g.stations[0]).toMatchObject({ id: 1, cookware: "pot", type: "stove" });
    expect(g.stations[1]?.extinguisher).toBe(true);
    expect(g.stations[3]?.cookware).toBe("pan");
    expect(g.stations[4]?.cookware).toBeNull();
  });

  it("throws on unknown symbols, unknown crate letters, repeated spawns and ragged rows", () => {
    expect(() => parseGrid(makeLevel(["###", "#Z#", "###"]), null)).toThrow(
      'unknown symbol "Z" at (1,1)',
    );
    expect(() => parseGrid(makeLevel(["###", "#q#", "###"]), null)).toThrow(
      'unknown crate letter "q"',
    );
    expect(() => parseGrid(makeLevel(["####", "#11#", "####"]), null)).toThrow("duplicate spawn");
    expect(() => parseGrid(makeLevel(["###", "#.", "###"]), null)).toThrow("row 1");
  });
});

describe("overrides", () => {
  const extra: Extra = { "3": [{ x: 1, y: 1, symbol: "B" }] };
  const def = makeLevel(BASIC, { k: "pork" }, extra);

  it("replaces a counter for its player count only, keeping ids", () => {
    const three = parseGrid(def, 3);
    expect(three.stations[0]).toMatchObject({ id: 1, symbol: "B", type: "board" });
    expect(three.stations.map((s) => s.id)).toEqual([1, 2, 3]);
    expect(parseGrid(def, 2).stations[0]?.symbol).toBe("C");
    expect(parseGrid(def, null).stations[0]?.symbol).toBe("C");
  });

  it("leaves the ids and positions of unaffected stations unchanged", () => {
    const base = parseGrid(def, null).stations;
    const over = parseGrid(def, 3).stations;
    for (const [i, s] of base.entries()) {
      if (i === 0) continue;
      expect(over[i]).toEqual(s);
    }
    expect(over.map((s) => [s.id, s.x, s.y])).toEqual(base.map((s) => [s.id, s.x, s.y]));
  });

  it("does not modify the level's grid", () => {
    applyOverrides(def, 3);
    expect(def.grid).toEqual(BASIC);
  });

  const bad = (o: TileOverride[], crates: Record<string, string> = { k: "pork" }): (() => void) => {
    const d = makeLevel(["#####", "#C.X#", "#2Ck#", "#####"], crates, { "4": o });
    return () => applyOverrides(d, 4);
  };

  it.each([
    ["outside the grid", [{ x: 9, y: 9, symbol: "B" }], "(9,9) is outside the grid"],
    ["floor", [{ x: 2, y: 1, symbol: "B" }], '(2,1) targets ".", which is not a plain counter'],
    ["wall", [{ x: 0, y: 0, symbol: "B" }], '(0,0) targets "#"'],
    ["spawn", [{ x: 1, y: 2, symbol: "B" }], '(1,2) targets "2"'],
    ["extinguisher counter", [{ x: 3, y: 1, symbol: "B" }], '(3,1) targets "X"'],
    ["crate", [{ x: 3, y: 2, symbol: "B" }], '(3,2) targets "k"'],
    ["water symbol", [{ x: 1, y: 1, symbol: "~" }], '(1,1) symbol "~" is not a station or crate'],
    ["unknown crate", [{ x: 1, y: 1, symbol: "q" }], '(1,1) symbol "q" is not a station or crate'],
    [
      "duplicate",
      [
        { x: 1, y: 1, symbol: "B" },
        { x: 1, y: 1, symbol: "G" },
      ],
      "duplicate override (1,1)",
    ],
  ] as [string, TileOverride[], string][])("rejects %s", (_n, o, msg) => {
    expect(bad(o)).toThrow(msg);
    expect(bad(o)).toThrow('level "synthetic"');
  });

  it("accepts a crate letter from crates as replacement", () => {
    const d = makeLevel(BASIC, { k: "pork" }, { "2": [{ x: 1, y: 1, symbol: "k" }] });
    expect(parseGrid(d, 2).stations[0]).toMatchObject({ type: "crate", crateIngredient: "pork" });
  });
});

describe("walkability and flood", () => {
  const water = parseGrid(makeLevel(["#######", "#1.~.2#", "#######"]), null);
  const plank = parseGrid(makeLevel(["#######", "#1.=.2#", "#######"]), null);

  it("isWalkable follows the contract", () => {
    expect(isWalkable(".", false)).toBe(true);
    expect(isWalkable("3", false)).toBe(true);
    expect(isWalkable("=", false)).toBe(false);
    expect(isWalkable("=", true)).toBe(true);
    for (const ch of ["#", "~", "C", "k"]) expect(isWalkable(ch, true)).toBe(false);
  });

  it("water blocks the flood", () => {
    const start = water.spawns[0];
    expect(start).not.toBeNull();
    const seen = flood(water, start ? [start] : [], true);
    expect([...seen].sort()).toEqual(["1,1", "2,1"]);
  });

  it("gangplank blocks only when not walkable", () => {
    const start = plank.spawns[0] ? [plank.spawns[0]] : [];
    expect(flood(plank, start, false).has("5,1")).toBe(false);
    expect(flood(plank, start, true).has("5,1")).toBe(true);
  });

  it("never enters stations or walls, and ignores non-walkable starts", () => {
    const g = parseGrid(makeLevel(BASIC, { k: "pork" }), null);
    const seen = flood(g, [{ x: 2, y: 1 }], false);
    expect([...seen].sort()).toEqual(["1,2", "2,1", "2,2"]);
    expect(flood(g, [{ x: 1, y: 1 }], false).size).toBe(0);
  });

  it("walkableTiles lists floor and spawns, and gangplanks when walkable", () => {
    expect(walkableTiles(plank, false)).toHaveLength(4);
    expect(walkableTiles(plank, true)).toHaveLength(5);
  });

  it("walks on the road and on turning planks, never through a gate or over the sky", () => {
    for (const gangplankWalkable of [false, true]) {
      expect([":", "+", "H", "~"].map((ch) => isWalkable(ch, gangplankWalkable))).toEqual([
        true,
        true,
        false,
        false,
      ]);
    }
    const g = parseGrid(makeLevel(["~~~~~~~", "H1:.++~", "~~~~~~~"]), null);
    const from = [{ x: 1, y: 1 }];
    expect([...flood(g, from, false)].sort()).toEqual(["1,1", "2,1", "3,1", "4,1", "5,1"]);
  });
});
