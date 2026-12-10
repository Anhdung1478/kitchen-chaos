import { describe, expect, it } from "vitest";
import { setTileSolid } from "../physics";
import { useFixtureContent } from "../testing/content";
import { LEVEL_KITCHEN, LEVEL_WATER } from "../testing/fixtures";
import { loadLevel } from "./load";
import { isWalkableTile, stationAt } from "./query";

useFixtureContent();

describe("stationAt", () => {
  const level = loadLevel(LEVEL_KITCHEN, 2);

  it("returns the station on a tile", () => {
    expect(stationAt(level, 8, 3)?.type).toBe("stove");
    expect(stationAt(level, 8, 3)?.id).toBe(12);
    expect(stationAt(level, 1, 1)).toBe(level.stations[0]);
  });

  it("returns null for no station, walls and out of bounds", () => {
    expect(stationAt(level, 2, 2)).toBeNull();
    expect(stationAt(level, 0, 0)).toBeNull();
    expect(stationAt(level, -1, 0)).toBeNull();
    expect(stationAt(level, 0, -1)).toBeNull();
    expect(stationAt(level, 10, 1)).toBeNull();
    expect(stationAt(level, 1, 9)).toBeNull();
    expect(stationAt(level, 1.5, 1)).toBeNull();
    expect(stationAt(level, Number.NaN, 1)).toBeNull();
  });
});

describe("isWalkableTile", () => {
  const level = loadLevel(LEVEL_KITCHEN, 2);

  it.each([
    ["wall", 0, 0, false],
    ["station", 4, 3, false],
    ["floor", 2, 2, true],
    ["spawn", 1, 2, true],
    ["x below the grid", -1, 2, false],
    ["x beyond the grid", 10, 2, false],
    ["y below the grid", 2, -1, false],
    ["y beyond the grid", 2, 9, false],
    ["non-integer", 2.5, 2, false],
  ])("%s", (_name, x, y, expected) => {
    expect(isWalkableTile(level, x, y)).toBe(expected);
  });

  it("is false for water and follows the world for a gangplank", () => {
    const water = loadLevel(LEVEL_WATER, 2);
    expect(isWalkableTile(water, 4, 1)).toBe(false);
    expect(isWalkableTile(water, 4, 2)).toBe(true);
    setTileSolid(water.world, 4, 2, true);
    expect(isWalkableTile(water, 4, 2)).toBe(false);
  });
});
