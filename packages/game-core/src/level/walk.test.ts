import { describe, expect, it } from "vitest";
import { useFixtureContent } from "../testing/content";
import { LEVEL_OPEN, withLevel } from "../testing/fixtures";
import { loadLevel } from "./load";
import { isFirmFloor, walkFrom } from "./walk";

useFixtureContent();

describe("walkFrom", () => {
  const level = loadLevel(
    withLevel(LEVEL_OPEN, {
      id: "fx-walk",
      grid: ["########", "#1.C.2~#", "#..C..~C", "#3...4~#", "########"],
    }),
    2,
  );
  const at = (x: number, y: number) => {
    const s = level.stations.find((c) => c.x === x && c.y === y);
    if (s === undefined) throw new Error(`no station at (${x},${y})`);
    return s;
  };
  const way = walkFrom(level, { x: 1, y: 1 }, (x, y) => isFirmFloor(level, x, y));

  it("counts the steps to the nearest tile beside a station, round what stands in the way", () => {
    expect(way(at(3, 1))).toBe(1);
    expect(way(at(3, 2))).toBe(2);
    const fromRight = walkFrom(level, { x: 5, y: 1 }, (x, y) => isFirmFloor(level, x, y));
    expect(fromRight(at(3, 1))).toBe(1);
  });

  it("knows no way over water, nor round the edge of the map", () => {
    expect(way(at(7, 2))).toBe(Infinity);
  });
});
