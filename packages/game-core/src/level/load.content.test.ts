import { listLevels, UPCOMING_LEVELS, type LevelDef } from "@kc/game-content";
import { PLAYER_COUNTS } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { parseGrid } from "../../../game-content/src/test-support/grid";
import { isSolid } from "../physics";
import { loadLevel } from "./load";

// Real content, no fixtures: the station ids must match the content package's own parser.
const COUNTS = PLAYER_COUNTS;
const levels = [...listLevels({ includeTest: true }), ...UPCOMING_LEVELS];

function brief(stations: { id: number; x: number; y: number; type: string }[]): unknown[] {
  return stations.map((s) => ({ id: s.id, x: s.x, y: s.y, type: s.type }));
}

/** The tile of every map symbol that is not a station, a spawn or plain floor. */
const TILES: Readonly<Record<string, string>> = {
  "#": "wall",
  "~": "water",
  "=": "gangplank",
  ":": "road",
  H: "gate",
  "+": "plank",
};

const UNIT = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] } as const;

/**
 * The plank tiles a chef can walk on at the start: those of each plank's first direction, when all of
 * them are "+" and it ends beside a floor tile (milestone-12.md §B4).
 */
function planksDown(def: LevelDef, at: (x: number, y: number) => string | null): Set<string> {
  const down = new Set<string>();
  const planks = def.environment.find((m) => m.id === "turning-planks")?.planks ?? [];
  for (const { pivot, length, directions } of planks) {
    const [dx, dy] = UNIT[directions[0] ?? "N"];
    const tiles = Array.from({ length }, (_, i) => [pivot.x + i * dx, pivot.y + i * dy] as const);
    const end = at(pivot.x + length * dx, pivot.y + length * dy) ?? "";
    if (!tiles.every(([x, y]) => at(x, y) === "+") || !/^[.1-4]$/.test(end)) continue;
    for (const [x, y] of tiles) down.add(`${x},${y}`);
  }
  return down;
}

describe("loadLevel on the real levels", () => {
  it("covers every level", () => {
    expect(levels.map((l) => l.id)).toEqual([
      "first-grill",
      "frying-corner",
      "starter-kitchen",
      "pho-stall",
      "steam-corner",
      "narrow-alley",
      "busy-stalls",
      "night-market",
      "twin-decks",
      "moving-plank",
      "boiling-deck",
      "slow-simmer",
      "wide-water",
      "dinner-rush",
      "floating-restaurant",
      "test-kitchen",
      "street-corner",
      "crowded-pavement",
      "zebra-crossing",
      "two-way-street",
      "rush-hour",
      "first-flight",
      "two-planks",
      "three-baskets",
      "paper-windmill",
      "above-the-clouds",
      "warm-ground",
      "ash-rain",
      "hot-stones",
      "lava-river",
      "crater-kitchen",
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

    it.each(COUNTS)("builds consistent tiles, ids, world and equipment at %i players", (n) => {
      const level = loadLevel(def, n);
      const parsed = parseGrid(def, n);
      const startsExtended = def.environment.find((m) => m.id === "gangplank")?.startsExtended;
      const down = planksDown(def, parsed.at);
      const stationTiles = new Set(parsed.stations.map((s) => `${s.x},${s.y}`));
      let nonZero = 0;
      for (const s of level.stations) {
        expect(level.stationIdAt[s.y * level.width + s.x]).toBe(s.id);
      }
      for (let y = 0; y < level.height; y++) {
        for (let x = 0; x < level.width; x++) {
          const ch = parsed.at(x, y);
          const expectedTile = TILES[ch ?? ""] ?? "floor";
          expect(level.tiles[y * level.width + x], `tile (${x},${y})`).toBe(expectedTile);
          const isStation = stationTiles.has(`${x},${y}`);
          expect(level.stationIdAt[y * level.width + x] !== 0, `station (${x},${y})`).toBe(
            isStation,
          );
          if (isStation) nonZero++;
          const solid =
            ch === "#" ||
            ch === "~" ||
            ch === "H" ||
            isStation ||
            (ch === "=" && startsExtended === false) ||
            (ch === "+" && !down.has(`${x},${y}`));
          expect(isSolid(level.world, x, y), `solid (${x},${y})`).toBe(solid);
        }
      }
      expect(level.stationIdAt.filter((id) => id !== 0)).toHaveLength(level.stations.length);
      expect(nonZero).toBe(level.stations.length);
      const equipment = parsed.stations.flatMap((s) =>
        s.cookware !== null
          ? [{ stationId: s.id, def: s.cookware }]
          : s.extinguisher
            ? [{ stationId: s.id, def: "extinguisher" }]
            : [],
      );
      expect(level.initialEquipment).toEqual(equipment);
      expect(level.initialEquipment.length).toBeGreaterThan(0);
    });

    it("has the same station ids and positions at 1, 2, 3 and 4 players", () => {
      const [a, b, c, d] = COUNTS.map((n) =>
        brief(loadLevel(def, n).stations.map((s) => ({ ...s, type: "" }))),
      );
      expect(b).toEqual(a);
      expect(c).toEqual(a);
      expect(d).toEqual(a);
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

describe("starter-kitchen ids pinned by hand", () => {
  const def = levels.find((l) => l.id === "starter-kitchen");
  if (def === undefined) throw new Error("starter-kitchen missing");
  // Rows 1..8 of the grid, scanned top to bottom, left to right:
  // y1 ids 1-12, y2 13-14, y3 15-16, y4 17-22, y5 23-28, y6 29-30, y7 31-32, y8 33-44.
  const expected: [number, string, number, number][] = [
    [1, "C", 1, 1],
    [2, "b", 2, 1],
    [3, "k", 3, 1],
    [4, "u", 4, 1],
    [5, "C", 5, 1],
    [6, "O", 6, 1],
    [7, "O", 7, 1],
    [8, "C", 8, 1],
    [9, "r", 9, 1],
    [10, "e", 10, 1],
    [11, "C", 11, 1],
    [12, "C", 12, 1],
    [13, "C", 1, 2],
    [14, "C", 12, 2],
    [15, "c", 1, 3],
    [16, "U", 12, 3],
    [17, "B", 1, 4],
    [18, "C", 5, 4],
    [19, "C", 6, 4],
    [20, "C", 7, 4],
    [21, "C", 8, 4],
    [22, "F", 12, 4],
    [23, "B", 1, 5],
    [24, "C", 5, 5],
    [25, "C", 6, 5],
    [26, "C", 7, 5],
    [27, "C", 8, 5],
    [28, "G", 12, 5],
    [29, "C", 1, 6],
    [30, "G", 12, 6],
    [31, "T", 1, 7],
    [32, "C", 12, 7],
    [33, "C", 1, 8],
    [34, "P", 2, 8],
    [35, "C", 3, 8],
    [36, "K", 4, 8],
    [37, "C", 5, 8],
    [38, "D", 6, 8],
    [39, "C", 7, 8],
    [40, "X", 8, 8],
    [41, "C", 9, 8],
    [42, "C", 10, 8],
    [43, "C", 11, 8],
    [44, "C", 12, 8],
  ];

  it.each([1, 2] as const)("%i players: 44 stations, no overrides", (n) => {
    const level = loadLevel(def, n);
    expect(level.stations.map((s) => [s.id, s.symbol, s.x, s.y])).toEqual(expected);
    expect(level.initialEquipment).toEqual([
      { stationId: 16, def: "pot" },
      { stationId: 22, def: "pan" },
      { stationId: 40, def: "extinguisher" },
    ]);
  });

  it("4 players: same ids and positions, counters 18 and 27 become B and G", () => {
    const level = loadLevel(def, 4);
    const withOverrides = expected.map(([id, symbol, x, y]) => [
      id,
      id === 18 ? "B" : id === 27 ? "G" : symbol,
      x,
      y,
    ]);
    expect(level.stations.map((s) => [s.id, s.symbol, s.x, s.y])).toEqual(withOverrides);
    expect(level.stations[17]?.type).toBe("board");
    expect(level.stations[26]?.type).toBe("grill");
  });
});

describe("floating-restaurant tiles", () => {
  const def = levels.find((l) => l.id === "floating-restaurant");
  if (def === undefined) throw new Error("floating-restaurant missing");

  it.each(COUNTS)(
    "has one gangplank at (8,5) and water at x=8 on rows 1,3,6,8 at %i players",
    (n) => {
      const level = loadLevel(def, n);
      const at = (x: number, y: number): string | undefined => level.tiles[y * level.width + x];
      expect(level.dynamicTiles).toEqual([{ pos: { x: 8, y: 5 }, mechanic: "gangplank" }]);
      expect(at(8, 5)).toBe("gangplank");
      expect(level.tiles.filter((t) => t === "gangplank")).toHaveLength(1);
      const water = [];
      for (let y = 0; y < level.height; y++) {
        for (let x = 0; x < level.width; x++) if (at(x, y) === "water") water.push([x, y]);
      }
      expect(water).toEqual([
        [8, 1],
        [8, 3],
        [8, 6],
        [8, 8],
      ]);
      expect(isSolid(level.world, 8, 5)).toBe(false);
      expect(isSolid(level.world, 8, 6)).toBe(true);
    },
  );
});
