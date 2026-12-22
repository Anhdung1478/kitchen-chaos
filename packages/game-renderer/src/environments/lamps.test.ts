import { describe, expect, it } from "vitest";
import { layoutFromAscii } from "./ascii-layout";
import { servingPasses } from "./lamps";

const passes = (rows: readonly string[]) =>
  servingPasses(layoutFromAscii("night-market", rows, {})).map(({ x, z, front }) => [
    x,
    z,
    ...front.map((n) => n + 0),
  ]);

describe("servingPasses", () => {
  it("takes windows side by side as one, with the step towards the kitchen", () => {
    expect(passes(["#####", "#COO#", "#...#", "#####"])).toEqual([[3, 1.5, 0, 1]]);
    expect(passes(["#####", "#..O#", "#..O#", "#...#", "#####"])).toEqual([[3.5, 2, -1, 0]]);
  });

  it("keeps windows apart that do not touch, and finds none where there is none", () => {
    expect(passes(["#####", "#O.O#", "#...#", "#####"])).toHaveLength(2);
    expect(passes(["#####", "#...#", "#####"])).toEqual([]);
  });
});
