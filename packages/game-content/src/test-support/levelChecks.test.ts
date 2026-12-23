import { describe, expect, it } from "vitest";
import { UPCOMING_LEVELS } from "../levels/upcoming";
import type {
  CarsDef,
  EnvMechanicDef,
  EruptionDef,
  LevelDef,
  TurningPlanksDef,
  WalkersDef,
} from "../schema";
import {
  checkEruption,
  checkPlanks,
  checkRoadsAndGates,
  checkSpawnTiles,
  checkStationAccess,
  checkTraffic,
} from "./levelChecks";

// The package compiles with lib ES2023 and no DOM or Node types, which leave out this global.
declare function structuredClone<T>(value: T): T;

/** A copy of an upcoming level that the test may break. */
function copyOf(id: string): LevelDef {
  const level = UPCOMING_LEVELS.find((l) => l.id === id);
  if (!level) throw new Error(`no level ${id}`);
  return structuredClone(level);
}

function setTile(level: LevelDef, x: number, y: number, ch: string): void {
  const row = level.grid[y] ?? "";
  level.grid[y] = row.slice(0, x) + ch + row.slice(x + 1);
}

function mechanic<T extends EnvMechanicDef>(level: LevelDef, id: T["id"]): T {
  const found = level.environment.find((e): e is T => e.id === id);
  if (!found) throw new Error(`${level.id} has no ${id}`);
  return found;
}

const first = <T>(list: readonly T[]): T => {
  const [item] = list;
  if (item === undefined) throw new Error("empty list");
  return item;
};

describe("checkRoadsAndGates", () => {
  it("reports a hole in the road and a road without a lane", () => {
    const level = copyOf("zebra-crossing");
    expect(checkRoadsAndGates(level)).toEqual([]);
    setTile(level, 4, 5, ".");
    setTile(level, 4, 4, ":");
    expect(checkRoadsAndGates(level)).toEqual([
      'zebra-crossing: lane 1 has "." at (4,5), needs ":"',
      "zebra-crossing: road at (4,4) has no lane",
    ]);
  });

  it("reports a lane without its gate and a gate that ends nothing", () => {
    const level = copyOf("zebra-crossing");
    setTile(level, 14, 5, "#");
    setTile(level, 14, 4, "H");
    expect(checkRoadsAndGates(level)).toEqual([
      'zebra-crossing: lane 1 has "#" at (14,5), needs "H"',
      "zebra-crossing: gate at (14,4) ends no route or lane",
    ]);
  });

  it("reports a gate inside the kitchen", () => {
    const level = copyOf("street-corner");
    setTile(level, 5, 3, "H");
    expect(checkRoadsAndGates(level)).toContain(
      "street-corner: gate at (5,3) is not on the border",
    );
  });

  it("reports a route that runs into a counter, twice over a tile or ends off a gate", () => {
    const level = copyOf("street-corner");
    const route = first(mechanic<WalkersDef>(level, "walkers").routes);
    setTile(level, 5, 4, "C");
    expect(checkRoadsAndGates(level)).toEqual(['street-corner: route 1 runs over "C" at (5,4)']);

    setTile(level, 5, 4, ".");
    route.path = [
      { x: 0, y: 4 },
      { x: 4, y: 4 },
      { x: 3, y: 4 },
      { x: 13, y: 4 },
    ];
    expect(checkRoadsAndGates(level)).toEqual(
      expect.arrayContaining([
        "street-corner: route 1 enters (3,4) twice",
        "street-corner: route 1 enters (4,4) twice",
        'street-corner: route 1 ends at (13,4) on ".", not on a gate',
      ]),
    );
  });
});

describe("checkSpawnTiles", () => {
  it("reports a spawn on a walker's route", () => {
    const level = copyOf("street-corner");
    expect(checkSpawnTiles(level)).toEqual([]);
    const route = first(mechanic<WalkersDef>(level, "walkers").routes);
    route.path = [
      { x: 0, y: 3 },
      { x: 14, y: 3 },
    ];
    expect(checkSpawnTiles(level)).toEqual([
      "street-corner: spawn 1 (3,3) is on a walker's route",
      "street-corner: spawn 2 (11,3) is on a walker's route",
    ]);
  });

  it("reports a spawn on a road", () => {
    const level = copyOf("zebra-crossing");
    first(mechanic<CarsDef>(level, "cars").lanes).at = 4;
    expect(checkSpawnTiles(level)).toContain("zebra-crossing: spawn 1 (3,4) is on a road");
  });

  it("reports a spawn under a plank, and a missing spawn", () => {
    const level = copyOf("first-flight");
    setTile(level, 3, 3, ".");
    setTile(level, 6, 4, "1");
    expect(checkSpawnTiles(level)).toEqual(["first-flight: spawn 1 (6,4) is on a plank tile"]);
    setTile(level, 6, 4, "+");
    expect(checkSpawnTiles(level)).toEqual(["first-flight: spawn 1 is missing"]);
  });
});

describe("checkStationAccess", () => {
  it("reports a station that can only be used from the road or a plank", () => {
    const level = copyOf("zebra-crossing");
    expect(checkStationAccess(level)).toEqual([]);
    setTile(level, 2, 2, ":");
    expect(checkStationAccess(level)).toContain(
      "zebra-crossing with 1 players: r(2,1) can only be used from a road or a plank",
    );
    setTile(level, 2, 2, "+");
    expect(checkStationAccess(level)).toContain(
      "zebra-crossing with 4 players: r(2,1) can only be used from a road or a plank",
    );
  });
});

describe("checkTraffic", () => {
  it("reports walkers that start too close behind each other", () => {
    const level = copyOf("street-corner");
    expect(checkTraffic(level)).toEqual([]);
    first(mechanic<WalkersDef>(level, "walkers").routes).everySeconds = 0.4;
    expect(checkTraffic(level)).toEqual([
      "street-corner: two walkers are 0.56 tiles apart at 2.40 s",
    ]);
  });

  it("reports a walker that meets a car", () => {
    const level = copyOf("rush-hour");
    expect(checkTraffic(level)).toEqual([]);
    for (const lane of mechanic<CarsDef>(level, "cars").lanes) lane.everySeconds = 3.1;
    const problems = checkTraffic(level);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^rush-hour: a walker is 0\.\d\d tiles from a car at /);
  });
});

describe("checkPlanks", () => {
  const planksOf = (level: LevelDef): TurningPlanksDef =>
    mechanic<TurningPlanksDef>(level, "turning-planks");

  it("reports a plank tile without the mechanic", () => {
    const level = copyOf("first-flight");
    expect(checkPlanks(level)).toEqual([]);
    level.environment = [];
    expect(checkPlanks(level)).toHaveLength(3);
    expect(checkPlanks(level)[0]).toBe('first-flight: "+" at (6,3) without turning planks');
  });

  it("reports a plank that joins nothing, its stray tiles and the parted baskets", () => {
    const level = copyOf("first-flight");
    setTile(level, 8, 3, "~");
    expect(checkPlanks(level)).toEqual([
      "first-flight: plank 1 joins in no direction",
      'first-flight: "+" at (6,3) belongs to no joining direction',
      'first-flight: "+" at (7,3) belongs to no joining direction',
      "first-flight: 2 separate parts even with every plank joined",
    ]);
  });

  it("reports a plank that waits more than 20 s", () => {
    const level = copyOf("first-flight");
    planksOf(level).restSeconds = 25;
    expect(checkPlanks(level)).toEqual(["first-flight: plank 1 waits 26.6 s between two joins"]);
  });

  it("reports a pivot away from every basket", () => {
    const level = copyOf("first-flight");
    setTile(level, 5, 3, "~");
    expect(checkPlanks(level)).toContain(
      "first-flight: plank 1 has no basket floor beside its pivot",
    );
  });

  it("reports something in the way of a turning plank", () => {
    const level = copyOf("first-flight");
    setTile(level, 7, 4, "#");
    expect(checkPlanks(level)).toEqual([
      'first-flight: plank 1 points or sweeps over "#" at (7,4)',
    ]);
  });

  it("reports two planks over one tile", () => {
    const level = copyOf("above-the-clouds");
    const [, second] = planksOf(level).planks;
    if (!second) throw new Error("no second plank");
    second.directions = ["W", "S"]; // the plan's first draft: both point over (8,4)
    expect(checkPlanks(level)).toEqual(["above-the-clouds: plank 2 shares (8,4) with plank 1"]);
  });

  it("reports baskets that are one without the planks", () => {
    const level = copyOf("first-flight");
    for (let x = 6; x <= 8; x++) setTile(level, x, 3, ".");
    expect(checkPlanks(level)).toContain(
      "first-flight: 1 baskets without the planks, needs 2 or 3",
    );
  });

  it("reports more than three baskets", () => {
    const level = copyOf("three-baskets");
    setTile(level, 2, 2, "#");
    setTile(level, 2, 3, "#");
    setTile(level, 2, 4, "#");
    setTile(level, 3, 1, "#");
    setTile(level, 1, 2, ".");
    setTile(level, 3, 6, "#");
    setTile(level, 13, 1, "#");
    setTile(level, 14, 2, ".");
    setTile(level, 13, 2, "#");
    expect(checkPlanks(level).join("\n")).toMatch(/[4-9] baskets without the planks/);
  });
});

describe("checkEruption", () => {
  it("reports a road or a plank in an eruption level", () => {
    const level = copyOf("warm-ground");
    expect(checkEruption(level)).toEqual([]);
    setTile(level, 1, 2, ":");
    setTile(level, 2, 2, "=");
    setTile(level, 3, 2, "+");
    expect(checkEruption(level)).toEqual([
      'warm-ground: an eruption level with ":" at (1,2)',
      'warm-ground: an eruption level with "=" at (2,2)',
      'warm-ground: an eruption level with "+" at (3,2)',
    ]);
  });

  it("reports a tile whose fire would cut the floor in two", () => {
    const level = copyOf("warm-ground");
    for (let y = 2; y <= 7; y++) if (y !== 4) setTile(level, 4, y, "#");
    expect(checkEruption(level)).toContain("warm-ground: a fire at (4,4) cuts the floor in two");
  });

  it("reports too few places for the most embers", () => {
    const level = copyOf("warm-ground");
    mechanic<EruptionDef>(level, "eruption").embers = [2, 2, 3, 40];
    const problems = checkEruption(level);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^warm-ground: \d+ candidate tiles for 40 embers$/);
  });
});
