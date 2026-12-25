import type { LevelDef, StationTypeDef } from "@kc/game-content";
import type { PlayerCount } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { setContentSource } from "../content";
import { isSolid, setTileSolid } from "../physics";
import { FIXTURE_CONTENT, useFixtureContent } from "../testing/content";
import { LEVEL_KITCHEN, LEVEL_OPEN, LEVEL_WATER, withLevel } from "../testing/fixtures";
import { LEVEL_CARS, LEVEL_ERUPTION, LEVEL_PLANKS, LEVEL_WALKERS } from "../testing/mechanicLevels";
import { loadLevel } from "./load";
import type { LevelRuntime } from "./types";

useFixtureContent();

/** Copy of a level with the grid rows replaced (and the legend/profiles shared, never written). */
function withGrid(level: LevelDef, grid: string[]): LevelDef {
  return withLevel(level, { grid });
}

function deepCopy(level: LevelDef): LevelDef {
  return JSON.parse(JSON.stringify(level)) as LevelDef;
}

function withExtra(
  level: LevelDef,
  count: `${PlayerCount}`,
  extraStations: { x: number; y: number; symbol: string }[],
): LevelDef {
  return withLevel(level, {
    profiles: { ...level.profiles, [count]: { ...level.profiles[count], extraStations } },
  });
}

// Station ids of LEVEL_KITCHEN, written by hand from the row-major rule (fixtures.ts comment).
const KITCHEN_STATIONS: [number, string, number, number][] = [
  [1, "crate", 1, 1],
  [2, "crate", 2, 1],
  [3, "crate", 3, 1],
  [4, "crate", 4, 1],
  [5, "crate", 5, 1],
  [6, "serving-window", 6, 1],
  [7, "plate-stack", 7, 1],
  [8, "bowl-stack", 8, 1],
  [9, "board", 1, 3],
  [10, "counter", 4, 3],
  [11, "counter", 5, 3],
  [12, "stove", 8, 3],
  [13, "board", 1, 4],
  [14, "counter", 4, 4],
  [15, "counter", 5, 4],
  [16, "stove", 8, 4],
  [17, "grill", 1, 5],
  [18, "stove", 8, 5],
  [19, "dish-rack", 1, 7],
  [20, "sink", 2, 7],
  [21, "dirty-return", 3, 7],
  [22, "trash", 4, 7],
  [23, "counter", 5, 7],
  [24, "crate", 6, 7],
  [25, "crate", 7, 7],
  [26, "stove", 8, 7],
];

describe("loadLevel: LEVEL_KITCHEN at 2 players", () => {
  const level = loadLevel(LEVEL_KITCHEN, 2);

  it("has the size, the 26 stations with their ids, types and positions", () => {
    expect(level.width).toBe(10);
    expect(level.height).toBe(9);
    expect(level.playerCount).toBe(2);
    expect(level.stations.map((s) => [s.id, s.type, s.x, s.y])).toEqual(KITCHEN_STATIONS);
  });

  it("pins symbols, crate ingredients and the blank state", () => {
    expect(level.stations.map((s) => s.symbol).join("")).toBe("recokOPWBCCUBCCFGMRKDTXbuS");
    expect(level.stations[0]?.crateIngredient).toBe("rice");
    expect(level.stations[24]?.crateIngredient).toBe("cucumber");
    expect(level.stations[8]?.crateIngredient).toBeNull();
    expect(level.stations[0]).toEqual({
      id: 1,
      type: "crate",
      x: 1,
      y: 1,
      symbol: "r",
      crateIngredient: "rice",
      itemId: null,
      clean: 0,
      rackPlates: 0,
      rackBowls: 0,
      dirtyPlates: 0,
      dirtyBowls: 0,
      workTicks: 0,
      fire: null,
    });
  });

  it("has the spawns", () => {
    expect(level.spawns).toEqual([
      { x: 1, y: 2 },
      { x: 8, y: 2 },
      { x: 1, y: 6 },
      { x: 8, y: 6 },
    ]);
  });

  it("lists the initial equipment in station id order", () => {
    expect(level.initialEquipment).toEqual([
      { stationId: 12, def: "pot" },
      { stationId: 16, def: "pan" },
      { stationId: 18, def: "steamer" },
      { stationId: 23, def: "extinguisher" },
    ]);
  });

  it("builds tiles, stationIdAt and the collision world", () => {
    expect(level.tiles).toHaveLength(90);
    expect(level.tiles.every((t) => t === "wall" || t === "floor")).toBe(true);
    expect(level.tiles[0]).toBe("wall");
    expect(level.tiles[2 * 10 + 1]).toBe("floor"); // spawn
    expect(level.tiles[3 * 10 + 1]).toBe("floor"); // station
    expect(level.stationIdAt[1 * 10 + 1]).toBe(1);
    expect(level.stationIdAt[2 * 10 + 2]).toBe(0);
    expect(isSolid(level.world, 0, 0)).toBe(true);
    expect(isSolid(level.world, 4, 3)).toBe(true);
    expect(isSolid(level.world, 8, 7)).toBe(true);
    expect(isSolid(level.world, 1, 2)).toBe(false);
    expect(level.dynamicTiles).toEqual([]);
  });
});

describe("loadLevel: overrides", () => {
  it("replaces plain counters only, so the ids stay the same at 3 and 4 players", () => {
    const l3 = loadLevel(LEVEL_KITCHEN, 3);
    const l4 = loadLevel(LEVEL_KITCHEN, 4);
    expect(l3.stations).toHaveLength(26);
    expect(l4.stations).toHaveLength(26);
    expect(l3.stations[9]).toMatchObject({ id: 10, type: "board", symbol: "B", x: 4, y: 3 });
    expect(l3.stations[10]).toMatchObject({ id: 11, type: "counter", symbol: "C" });
    expect(l4.stations[9]).toMatchObject({ id: 10, type: "board", symbol: "B" });
    expect(l4.stations[10]).toMatchObject({ id: 11, type: "grill", symbol: "G" });
    expect(l4.stations.map((s) => [s.id, s.x, s.y])).toEqual(
      KITCHEN_STATIONS.map(([id, , x, y]) => [id, x, y]),
    );
  });

  it("can turn a counter into a crate and a cookware stove with equipment", () => {
    const def = withExtra(LEVEL_KITCHEN, "2", [
      { x: 4, y: 4, symbol: "k" },
      { x: 5, y: 4, symbol: "U" },
    ]);
    const level = loadLevel(def, 2);
    expect(level.stations[13]).toMatchObject({ id: 14, type: "crate", crateIngredient: "pork" });
    expect(level.stations[14]).toMatchObject({ id: 15, type: "stove", symbol: "U" });
    expect(level.initialEquipment.map((e) => [e.stationId, e.def])).toEqual([
      [12, "pot"],
      [15, "pot"],
      [16, "pan"],
      [18, "steamer"],
      [23, "extinguisher"],
    ]);
  });
});

describe("loadLevel: LEVEL_OPEN and LEVEL_WATER", () => {
  it("LEVEL_OPEN has one station", () => {
    const level = loadLevel(LEVEL_OPEN, 4);
    expect(level.stations.map((s) => [s.id, s.type, s.x, s.y])).toEqual([[1, "counter", 3, 3]]);
    expect(level.initialEquipment).toEqual([]);
  });

  it("LEVEL_WATER pins the ids of every station", () => {
    const level = loadLevel(LEVEL_WATER, 2);
    expect(level.stations.map((s) => [s.id, s.symbol, s.x, s.y])).toEqual([
      [1, "X", 1, 1],
      [2, "U", 7, 1],
      [3, "B", 6, 3],
      [4, "k", 1, 4],
      [5, "C", 2, 4],
      [6, "P", 7, 4],
    ]);
    expect(level.initialEquipment).toEqual([
      { stationId: 1, def: "extinguisher" },
      { stationId: 2, def: "pot" },
    ]);
  });

  it("LEVEL_WATER has an extended gangplank at (4,2)", () => {
    const level = loadLevel(LEVEL_WATER, 2);
    expect(level.tiles[2 * 9 + 4]).toBe("gangplank");
    expect(level.dynamicTiles).toEqual([{ pos: { x: 4, y: 2 }, mechanic: "gangplank" }]);
    expect(isSolid(level.world, 4, 2)).toBe(false);
    expect(level.tiles[1 * 9 + 4]).toBe("water");
    expect(isSolid(level.world, 4, 1)).toBe(true);
  });

  it("a retracted start makes the gangplank solid", () => {
    const def = withLevel(LEVEL_WATER, {
      environment: [
        { id: "gangplank", extendedSeconds: 10, retractedSeconds: 8, startsExtended: false },
      ],
    });
    const level = loadLevel(def, 2);
    expect(isSolid(level.world, 4, 2)).toBe(true);
    expect(level.dynamicTiles).toHaveLength(1);
  });
});

describe("loadLevel: validation", () => {
  const cases: [string, () => LevelDef, PlayerCount, RegExp][] = [
    [
      "ragged rows",
      () =>
        withGrid(LEVEL_OPEN, [
          "#######",
          "#.....#",
          "#.1.2.#",
          "#..C.#",
          "#.3.4.#",
          "#.....#",
          "#######",
        ]),
      2,
      /row 3 has length 6, expected 7/,
    ],
    ["no rows", () => withGrid(LEVEL_OPEN, []), 2, /no rows/],
    [
      "unknown symbol",
      () =>
        withGrid(LEVEL_OPEN, [
          "#######",
          "#.....#",
          "#.1.2.#",
          "#..C.Z#",
          "#.3.4.#",
          "#.....#",
          "#######",
        ]),
      2,
      /unknown symbol "Z" at \(5,3\)/,
    ],
    [
      "lowercase letter missing from crates",
      () =>
        withGrid(LEVEL_OPEN, [
          "#######",
          "#.....#",
          "#.1.2.#",
          "#..Cq.#",
          "#.3.4.#",
          "#.....#",
          "#######",
        ]),
      2,
      /unknown symbol "q" at \(4,3\)/,
    ],
    [
      "spawn 3 missing",
      () =>
        withGrid(LEVEL_OPEN, [
          "#######",
          "#.....#",
          "#.1.2.#",
          "#..C..#",
          "#...4.#",
          "#.....#",
          "#######",
        ]),
      2,
      /spawn "3" is missing/,
    ],
    [
      "spawn 2 twice",
      () =>
        withGrid(LEVEL_OPEN, [
          "#######",
          "#.....#",
          "#.1.2.#",
          "#..C..#",
          "#.3.4.#",
          "#...2.#",
          "#######",
        ]),
      2,
      /spawn "2" appears twice, at \(4,2\) and \(4,5\)/,
    ],
    [
      "override on a floor tile",
      () => withExtra(LEVEL_KITCHEN, "2", [{ x: 2, y: 2, symbol: "B" }]),
      2,
      /override 0 at \(2,2\).*target is "\."/,
    ],
    [
      "override on a station that is not a plain counter",
      () => withExtra(LEVEL_KITCHEN, "2", [{ x: 1, y: 3, symbol: "G" }]),
      2,
      /override 0 at \(1,3\).*target is "B"/,
    ],
    [
      "the same override tile twice",
      () =>
        withExtra(LEVEL_KITCHEN, "4", [
          { x: 4, y: 3, symbol: "B" },
          { x: 4, y: 3, symbol: "G" },
        ]),
      4,
      /override 1 at \(4,3\).*overridden twice/,
    ],
    [
      "override symbol Q",
      () => withExtra(LEVEL_KITCHEN, "2", [{ x: 4, y: 3, symbol: "Q" }]),
      2,
      /replacement "Q" is not a station symbol/,
    ],
    [
      "override symbol that is not a station (wall)",
      () => withExtra(LEVEL_KITCHEN, "2", [{ x: 4, y: 3, symbol: "#" }]),
      2,
      /replacement "#" is not a station symbol/,
    ],
    [
      "override with a crate letter missing from crates",
      () => withExtra(LEVEL_KITCHEN, "2", [{ x: 4, y: 3, symbol: "z" }]),
      2,
      /replacement "z" is not a station symbol/,
    ],
    [
      "override out of bounds (x)",
      () => withExtra(LEVEL_KITCHEN, "2", [{ x: 10, y: 3, symbol: "B" }]),
      2,
      /override 0 at \(10,3\).*outside the grid/,
    ],
    [
      "override out of bounds (y)",
      () => withExtra(LEVEL_KITCHEN, "2", [{ x: 4, y: 9, symbol: "B" }]),
      2,
      /override 0 at \(4,9\).*outside the grid/,
    ],
    ["empty first row", () => withGrid(LEVEL_OPEN, ["", ""]), 2, /row 0 is empty/],
    [
      "override with a fractional x",
      () => withExtra(LEVEL_KITCHEN, "2", [{ x: 4.5, y: 3, symbol: "B" }]),
      2,
      /override 0 at \(4\.5,3\).*outside the grid/,
    ],
    [
      "override with a fractional y",
      () => withExtra(LEVEL_KITCHEN, "2", [{ x: 4, y: 3.5, symbol: "B" }]),
      2,
      /override 0 at \(4,3\.5\).*outside the grid/,
    ],
    [
      "override with a negative x",
      () => withExtra(LEVEL_KITCHEN, "2", [{ x: -1, y: 3, symbol: "B" }]),
      2,
      /override 0 at \(-1,3\).*outside the grid/,
    ],
    [
      "override on the extinguisher counter X",
      () => withExtra(LEVEL_KITCHEN, "2", [{ x: 5, y: 7, symbol: "B" }]),
      2,
      /override 0 at \(5,7\).*target is "X"/,
    ],
    [
      "override with a spawn digit",
      () => withExtra(LEVEL_KITCHEN, "2", [{ x: 4, y: 3, symbol: "1" }]),
      2,
      /replacement "1" is not a station symbol/,
    ],
    [
      "override with floor",
      () => withExtra(LEVEL_KITCHEN, "2", [{ x: 4, y: 3, symbol: "." }]),
      2,
      /replacement "\." is not a station symbol/,
    ],
    [
      "ragged rows together with an out-of-bounds override (shape is reported first)",
      () =>
        withExtra(
          withGrid(LEVEL_OPEN, [
            "#######",
            "#.....#",
            "#.1.2.#",
            "#..C.#",
            "#.3.4.#",
            "#.....#",
            "#######",
          ]),
          "2",
          [{ x: 6, y: 3, symbol: "B" }],
        ),
      2,
      /row 3 has length 6, expected 7/,
    ],
    [
      "gangplank without the mechanic",
      () => withLevel(LEVEL_WATER, { environment: [] }),
      2,
      /"=" at \(4,2\) needs a gangplank/,
    ],
    [
      "a turning plank without the mechanic",
      () => withLevel(LEVEL_PLANKS, { environment: [] }),
      2,
      /"\+" at \(3,2\) needs a turning-planks environment mechanic/,
    ],
    [
      "a road without cars",
      () => withLevel(LEVEL_CARS, { environment: LEVEL_WALKERS.environment }),
      2,
      /":" at \(1,2\) needs a cars environment mechanic/,
    ],
    [
      "a gate without walkers or cars",
      () => withLevel(LEVEL_WALKERS, { environment: LEVEL_ERUPTION.environment }),
      2,
      /"H" at \(0,2\) needs a walkers or cars environment mechanic/,
    ],
  ];

  it.each(cases)("throws on %s", (_name, make, players, pattern) => {
    const def = make();
    const run = (): unknown => loadLevel(def, players);
    expect(run).toThrow(/^loadLevel\(fx-/);
    expect(run).toThrow(pattern);
  });

  it("names the level id", () => {
    expect(() => loadLevel(withLevel(LEVEL_OPEN, { grid: [] }), 2)).toThrow("loadLevel(fx-open): ");
  });

  it("throws on a station type the content does not define", () => {
    const rest = Object.fromEntries(
      Object.entries(FIXTURE_CONTENT.stationTypes).filter(([type]) => type !== "board"),
    ) as Record<string, StationTypeDef>;
    setContentSource({
      ...FIXTURE_CONTENT,
      stationTypes: rest as typeof FIXTURE_CONTENT.stationTypes,
    });
    expect(() => loadLevel(LEVEL_KITCHEN, 2)).toThrow(
      /station type "board" of "B" at \(1,3\) is not defined/,
    );
  });
});

describe("loadLevel: dynamic tiles", () => {
  it("lists every gangplank row by row, then column by column", () => {
    const def = withGrid(LEVEL_WATER, [
      "#########",
      "#X.=~=.U#",
      "#1..=..2#",
      "#3..~.B4#",
      "#kC=~..P#",
      "#########",
    ]);
    expect(loadLevel(def, 2).dynamicTiles).toEqual([
      { pos: { x: 3, y: 1 }, mechanic: "gangplank" },
      { pos: { x: 5, y: 1 }, mechanic: "gangplank" },
      { pos: { x: 4, y: 2 }, mechanic: "gangplank" },
      { pos: { x: 3, y: 4 }, mechanic: "gangplank" },
    ]);
  });
});

describe("loadLevel: purity", () => {
  it("returns equal runtimes for the same def and leaves the def unchanged", () => {
    const before = deepCopy(LEVEL_KITCHEN);
    const a = loadLevel(LEVEL_KITCHEN, 4);
    const b = loadLevel(LEVEL_KITCHEN, 4);
    expect(a).toEqual(b);
    expect(LEVEL_KITCHEN).toEqual(before);
  });

  it("does not mutate a deep-frozen def", () => {
    const frozen = deepCopy(LEVEL_KITCHEN);
    const freeze = (o: unknown): void => {
      if (typeof o === "object" && o !== null && !Object.isFrozen(o)) {
        Object.freeze(o);
        Object.values(o).forEach(freeze);
      }
    };
    freeze(frozen);
    expect(() => loadLevel(frozen, 4)).not.toThrow();
  });

  it("returns independent runtimes", () => {
    const a = loadLevel(LEVEL_KITCHEN, 2);
    const b = loadLevel(LEVEL_KITCHEN, 2);
    setTileSolid(a.world, 1, 2, true);
    const first = a.stations[0];
    if (first !== undefined) first.clean = 5;
    expect(isSolid(b.world, 1, 2)).toBe(false);
    expect(b.stations[0]?.clean).toBe(0);
  });
});

describe("loadLevel: the tiles of Milestone 12", () => {
  /** The solid map as rows: "x" solid, "." walkable. */
  const solidRows = (level: LevelRuntime): string[] =>
    Array.from({ length: level.height }, (_, y) =>
      Array.from({ length: level.width }, (_, x) => (isSolid(level.world, x, y) ? "x" : ".")).join(
        "",
      ),
    );
  /** LEVEL_PLANKS with other directions or another row. */
  const planks = (directions: ("N" | "E" | "S" | "W")[], length: 2 | 3 = 3): LevelDef =>
    withLevel(LEVEL_PLANKS, {
      environment: [
        {
          id: "turning-planks",
          restSeconds: 5,
          planks: [{ pivot: { x: 3, y: 2 }, length, directions }],
        },
      ],
    });
  const EAST = [
    { x: 3, y: 2 },
    { x: 4, y: 2 },
    { x: 5, y: 2 },
  ];
  const SOUTH = [
    { x: 3, y: 2 },
    { x: 3, y: 3 },
    { x: 3, y: 4 },
  ];

  it("walkers: a gate is solid, the pavement is not", () => {
    const level = loadLevel(LEVEL_WALKERS, 2);
    expect(solidRows(level)).toEqual(["xxxxxxx", "x.....x", "x.....x", "x.....x", "xxxxxxx"]);
    expect(level.tiles[2 * 7]).toBe("gate");
    expect(level.dynamicTiles).toEqual([]);
    expect(level.planks).toEqual([]);
  });

  it("cars: the road is walkable, its gates are solid", () => {
    const level = loadLevel(LEVEL_CARS, 2);
    expect(solidRows(level)).toEqual(["xxxxxxx", "x.....x", "x.....x", "x.....x", "xxxxxxx"]);
    expect(level.tiles.slice(14, 21)).toEqual([
      "gate",
      "road",
      "road",
      "road",
      "road",
      "road",
      "gate",
    ]);
    expect(level.dynamicTiles).toEqual([]);
  });

  it("an eruption: only walls, lava and the counter are solid, and no tile is dynamic", () => {
    const level = loadLevel(LEVEL_ERUPTION, 2);
    expect(solidRows(level)).toEqual(["xxxxxxx", "x..x..x", "x..x..x", "x.....x", "xxxxxxx"]);
    expect(level.dynamicTiles).toEqual([]);
  });

  it("turning planks: only the tiles of the first direction are walkable, and all are dynamic", () => {
    const level = loadLevel(LEVEL_PLANKS, 2);
    expect(solidRows(level)).toEqual([
      "xxxxxxxxx",
      "x..xxx..x",
      "x.......x",
      "x..xxx..x",
      "xxxxxxxxx",
      "xxx.xxxxx",
      "xxxxxxxxx",
    ]);
    expect(level.dynamicTiles).toEqual(
      [...EAST, ...SOUTH.slice(1)].map((pos) => ({ pos, mechanic: "turning-planks" })),
    );
  });

  it("works out where a plank joins: two directions do, one points into the sky", () => {
    const def = LEVEL_PLANKS.environment[0];
    expect(def?.id === "turning-planks" && def.planks[0]).toBe(
      loadLevel(LEVEL_PLANKS, 2).planks[0]?.def,
    );
    expect(loadLevel(LEVEL_PLANKS, 2).planks[0]?.joins).toEqual([EAST, SOUTH, EAST, null]);
  });

  it("all planks are solid when the first direction does not join", () => {
    const level = loadLevel(planks(["N", "E"]), 2);
    expect(level.planks[0]?.joins).toEqual([null, EAST]);
    expect(EAST.every((t) => isSolid(level.world, t.x, t.y))).toBe(true);
  });

  it("does not join when the plank is too short, or its end is a station, another plank or off the map", () => {
    // Two tiles end over the third plank tile.
    expect(loadLevel(planks(["E", "S"], 2), 2).planks[0]?.joins).toEqual([null, null]);
    const counter = withGrid(LEVEL_PLANKS, [
      ...LEVEL_PLANKS.grid.slice(0, 2),
      "~..+++C.~",
      ...LEVEL_PLANKS.grid.slice(3),
    ]);
    expect(loadLevel(counter, 2).planks[0]?.joins[0]).toBeNull();
    const edge = withGrid(LEVEL_PLANKS, LEVEL_PLANKS.grid.slice(0, 5));
    expect(loadLevel(edge, 2).planks[0]?.joins).toEqual([EAST, null, EAST, null]);
  });
});
