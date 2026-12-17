// settleChefsOffTiles on the real Floating Restaurant (real content: no fixture source installed).
// Row 5 is `#p......=..CC..W#`: the plank is (8, 5), the left deck ends at (7, 5), the right deck
// starts at (9, 5); (8, 4) is a counter and (8, 6) is water. The target is the walkable, non-dynamic
// tile whose centre is nearest to the chef's own position (ties: lower y, then lower x).
import { getLevel } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { loadLevel, type LevelRuntime } from "../level";
import { setTileSolid, type ChefBody } from "../physics";
import { settleChefsOffTiles } from "./settle";

const PLANK = [{ x: 8, y: 5 }];

function retracted(): LevelRuntime {
  const level = loadLevel(getLevel("floating-restaurant"), 2);
  setTileSolid(level.world, 8, 5, true);
  return level;
}

function at(x: number, y: number): ChefBody {
  return { x, y, vx: 2, vy: -1, facing: 0, dashTicks: 0, dashCooldownTicks: 0 };
}

describe("settleChefsOffTiles: the nearest deck tile to the chef", () => {
  it.each([
    [8.57, 5.35, 9.5, 5.5], // the playtest case: nearly across → the right deck
    [8.14, 5.35, 7.5, 5.5],
    [8.5, 5.35, 7.5, 5.5], // exactly halfway: the tie goes to the lower x
    [8.5, 5.5, 7.5, 5.5], // the plank tile's centre: tie → lower x
  ])("a chef at (%f, %f) goes to (%f, %f) at rest", (x, y, ex, ey) => {
    const level = retracted();
    const b = at(x, y);
    settleChefsOffTiles(level, PLANK, [b]);
    expect(b).toMatchObject({ x: ex, y: ey, vx: 0, vy: 0 });
  });

  it("two chefs on the plank, one on each half, go to different decks", () => {
    const level = retracted();
    const left = at(8.3, 5.5);
    const right = at(8.7, 5.5);
    settleChefsOffTiles(level, PLANK, [left, right]);
    expect(left).toMatchObject({ x: 7.5, y: 5.5 });
    expect(right).toMatchObject({ x: 9.5, y: 5.5 });
  });

  it("a blocked nearest tile is skipped: the next-nearest walkable tile, (7, 5), is used", () => {
    const level = retracted();
    setTileSolid(level.world, 9, 5, true);
    const b = at(8.57, 5.35);
    settleChefsOffTiles(level, PLANK, [b]);
    // (7,5): 1.07² + 0.15² ≈ 1.17 beats (9,4): 0.93² + 0.85² ≈ 1.59 and (9,6) ≈ 2.19.
    expect(b).toMatchObject({ x: 7.5, y: 5.5, vx: 0, vy: 0 });
  });

  it("an occupied nearest tile is still used (occupancy is not considered; the chef push separates them)", () => {
    const level = retracted();
    const standing = at(9.5, 5.5);
    standing.vx = 0;
    standing.vy = 0;
    const b = at(8.57, 5.35);
    settleChefsOffTiles(level, PLANK, [standing, b]);
    expect(b).toMatchObject({ x: 9.5, y: 5.5, vx: 0, vy: 0 });
    expect(standing).toMatchObject({ x: 9.5, y: 5.5 });
  });
});
