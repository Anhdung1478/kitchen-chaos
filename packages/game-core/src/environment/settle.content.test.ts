// settleChefsOffTiles on the real levels (real content: no fixture source installed): the gangplank of
// the Floating Restaurant, the turning planks of chapter 5 and the burning tiles of chapter 6.
// The Floating Restaurant:
// Row 5 is `#p......=..CC..W#`: the plank is (8, 5), the left deck ends at (7, 5), the right deck
// starts at (9, 5); (8, 4) is a counter and (8, 6) is water. The target is the walkable, non-dynamic
// tile whose centre is nearest to the chef's own position (ties: lower y, then lower x).
import { getLevel, UPCOMING_LEVELS, type EnvMechanicId } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { tuning } from "../content";
import { isWalkableTile, loadLevel, type LevelRuntime, type TilePos } from "../level";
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

const withMechanic = (id: EnvMechanicId) =>
  UPCOMING_LEVELS.filter((l) => l.environment.some((m) => m.id === id)).map(
    (l) => [l.id, l] as const,
  );

/** Places all over the tile where a chef can stand: as far off its centre as a solid neighbour allows, and further beside a free one. */
function placesOn(level: LevelRuntime, tile: TilePos): { x: number; y: number }[] {
  const r = tuning().chefRadius;
  const low = (free: boolean): number => (free ? 0 : r);
  const high = (free: boolean): number => (free ? 0.999 : 1 - r);
  const xs = [
    low(isWalkableTile(level, tile.x - 1, tile.y)),
    0.5,
    high(isWalkableTile(level, tile.x + 1, tile.y)),
  ];
  const ys = [
    low(isWalkableTile(level, tile.x, tile.y - 1)),
    0.5,
    high(isWalkableTile(level, tile.x, tile.y + 1)),
  ];
  return xs.flatMap((dx) => ys.map((dy) => ({ x: tile.x + dx, y: tile.y + dy })));
}

function moved(b: ChefBody, from: { x: number; y: number }): number {
  return Math.sqrt((b.x - from.x) * (b.x - from.x) + (b.y - from.y) * (b.y - from.y));
}

describe("settleChefsOffTiles: off a turning plank", () => {
  it.each(withMechanic("turning-planks"))(
    "%s: onto a basket, at most 2.2 tiles away",
    (_id, def) => {
      const level = loadLevel(def, 1);
      let longest = 0;
      for (const plank of level.planks) {
        for (const tiles of plank.joins) {
          if (tiles === null) continue;
          for (const d of level.dynamicTiles) setTileSolid(level.world, d.pos.x, d.pos.y, true);
          for (const t of tiles) setTileSolid(level.world, t.x, t.y, false);
          const places = tiles.flatMap((t) => placesOn(level, t));
          for (const t of tiles) setTileSolid(level.world, t.x, t.y, true);
          for (const from of places) {
            const b = at(from.x, from.y);
            settleChefsOffTiles(level, tiles, [b]);
            const to = { x: Math.floor(b.x), y: Math.floor(b.y) };
            expect(isWalkableTile(level, to.x, to.y)).toBe(true);
            expect(b).toMatchObject({ x: to.x + 0.5, y: to.y + 0.5, vx: 0, vy: 0 });
            longest = Math.max(longest, moved(b, from));
          }
        }
      }
      expect(longest).toBeGreaterThan(1);
      expect(longest).toBeLessThan(2.2);
    },
  );
});

describe("settleChefsOffTiles: off a burning tile", () => {
  it.each(withMechanic("eruption"))(
    "%s: never over lava or a row of counters: to a tile beside it or round its corner",
    (_id, def) => {
      const level = loadLevel(def, 1);
      let tiles = 0;
      for (let y = 0; y < level.height; y++) {
        for (let x = 0; x < level.width; x++) {
          if (!isWalkableTile(level, x, y)) continue;
          tiles += 1;
          const places = placesOn(level, { x, y });
          setTileSolid(level.world, x, y, true);
          for (const from of places) {
            const b = at(from.x, from.y);
            settleChefsOffTiles(level, [{ x, y }], [b]);
            const [dx, dy] = [Math.floor(b.x) - x, Math.floor(b.y) - y];
            const beside = Math.abs(dx) + Math.abs(dy) === 1;
            const roundCorner =
              Math.abs(dx) === 1 &&
              Math.abs(dy) === 1 &&
              (isWalkableTile(level, x + dx, y) || isWalkableTile(level, x, y + dy));
            expect(beside || roundCorner, `from (${from.x}, ${from.y}) to (${b.x}, ${b.y})`).toBe(
              true,
            );
          }
          setTileSolid(level.world, x, y, false);
        }
      }
      expect(tiles).toBeGreaterThan(30);
    },
  );
});
