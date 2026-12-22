import { describe, expect, it } from "vitest";
import { layoutFromAscii } from "../ascii-layout";
import { wallBlocks } from "./stall-roofs";

const blocks = (...rows: string[]) => wallBlocks(layoutFromAscii("night-market", rows, {}));

describe("wallBlocks", () => {
  it("finds the wall block of an L-shaped kitchen, without the border", () => {
    expect(blocks("#######", "#.....#", "#..####", "#..####", "#######")).toEqual([
      { x: 3, y: 2, width: 3, height: 2 },
    ]);
  });

  it("finds one block in each corner of a cross, the largest that fits", () => {
    const arm = "####..###";
    const found = blocks("#########", arm, arm, "#.......#", arm, arm, "#########");
    expect(found).toEqual([
      { x: 1, y: 1, width: 3, height: 2 },
      { x: 1, y: 4, width: 3, height: 2 },
      { x: 6, y: 1, width: 2, height: 2 },
      { x: 6, y: 4, width: 2, height: 2 },
    ]);
  });

  it("leaves out single posts and thin walls", () => {
    expect(blocks("######", "#.##.#", "#....#", "#.#..#", "######")).toEqual([]);
  });
});
