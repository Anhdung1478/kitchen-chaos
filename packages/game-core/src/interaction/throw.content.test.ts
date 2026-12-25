// Missed throws on the stages of the game (contracts §5.7): wherever one ends, over water, sky, lava or
// floor, the ingredient gets to the nearest free counter, and a chef can reach that counter.
import { CHAPTERS, getLevel } from "@kc/game-content";
import { PLAYER_COUNTS } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { loadLevel, type LevelRuntime } from "../level";
import type { Slot } from "../match";
import { itemsOnFloor, nearestCounter } from "../items";
import { give, ingredientInit } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { advanceFlight, flightEnd } from "./flight";
import { resolveThrow, stepFlights } from "./throw";

const STAGES = CHAPTERS.flatMap((c) => c.stages);
const DECKS = CHAPTERS[2]?.stages ?? [];
const SIDES = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;
/** Right, down, left and up. */
const FACINGS = [0, 64, 128, 192];

const isDry = (level: LevelRuntime, x: number, y: number): boolean => {
  const i = y * level.width + x;
  if (x < 0 || y < 0 || x >= level.width || y >= level.height) return false;
  return level.stationIdAt[i] === 0 && ["floor", "road"].includes(level.tiles[i] ?? "");
};

/** The tiles chefs can come to from the spawns of `players` chefs, planks and gangplank included. */
function reached(level: LevelRuntime, players: number): Set<string> {
  const comesAndGoes = level.dynamicTiles.map(({ pos }) => `${pos.x},${pos.y}`);
  const todo = level.spawns.slice(0, players).map((s) => [s.x, s.y] as const);
  const seen = new Set(todo.map(String));
  for (let at = todo.pop(); at !== undefined; at = todo.pop()) {
    for (const [dx, dy] of SIDES) {
      const next = [at[0] + dx, at[1] + dy] as const;
      if (seen.has(String(next))) continue;
      if (!isDry(level, ...next) && !comesAndGoes.includes(String(next))) continue;
      seen.add(String(next));
      todo.push(next);
    }
  }
  return seen;
}

describe.each(STAGES)("%s", (id) => {
  it("every counter a missed throw can go to is within reach of the chefs who play, at 1 to 4 players", () => {
    for (const n of PLAYER_COUNTS) {
      const level = loadLevel(getLevel(id), n);
      const tiles = reached(level, n);
      const left = level.stations.filter((s) => s.type === "counter");
      let found = 0;
      // Take the nearest one away, again and again, until there is none.
      for (;;) {
        const s = nearestCounter(level, 0, 0, (c) => left.includes(c));
        if (s === null) break;
        left.splice(left.indexOf(s), 1);
        found += 1;
        const near = SIDES.some(([dx, dy]) => tiles.has(`${s.x + dx},${s.y + dy}`));
        expect(near, `${n} players: counter ${s.id} at (${s.x},${s.y})`).toBe(true);
      }
      expect(found, `${n} players: counters`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("the decks on the water", () => {
  /** How many throws straight along a row or column of the stage end over water. */
  const overWater = new Map<string, number>();

  it.each(DECKS)("%s: a throw nothing takes goes to the counter nearest to its end", (id) => {
    let count = 0;
    const slots: Slot[] = [0, 1, 2, 3];
    const { level } = newMatch({ level: getLevel(id), slots });
    for (let y = 0; y < level.height; y++) {
      for (let x = 0; x < level.width; x++) {
        if (!isDry(level, x, y)) continue;
        for (const facing of FACINGS) {
          const s = newMatch({ level: getLevel(id), slots });
          for (const p of s.players) if (p.slot !== 0) p.connected = false;
          placeChef(s, 0, x + 0.5, y + 0.5, facing);
          const item = give(s, 0, ingredientInit("rice"));
          resolveThrow(s, 0, []);
          let { loc } = item;
          if (loc.kind !== "flying") throw new Error("not thrown");
          let last = advanceFlight(loc);
          const scene = { level: s.level, catchers: [], receives: () => true };
          while (flightEnd(loc, last, scene) === null) last = advanceFlight(last);
          const [tx, ty] = [Math.floor(last.x), Math.floor(last.y)];
          const tile = s.level.tiles[ty * s.level.width + tx];
          if (s.level.stationIdAt[ty * s.level.width + tx] !== 0) continue; // a station took it
          const free = s.level.stations.filter(
            (c) =>
              c.type === "counter" &&
              c.itemId === null &&
              SIDES.some(([dx, dy]) => isDry(s.level, c.x + dx, c.y + dy)),
          );
          const best = Math.min(
            ...free.map((c) => Math.hypot(c.x + 0.5 - last.x, c.y + 0.5 - last.y)),
          );
          while (item.loc.kind === "flying") stepFlights(s, []);
          loc = item.loc;
          const at = loc.kind === "onStation" ? s.level.stations[loc.stationId - 1] : undefined;
          expect(at?.type, `from (${x},${y}) facing ${facing}`).toBe("counter");
          const d = Math.hypot((at?.x ?? 0) + 0.5 - last.x, (at?.y ?? 0) + 0.5 - last.y);
          expect(d).toBeCloseTo(best, 9);
          expect(itemsOnFloor(s)).toEqual([]);
          if (tile === "water" || tile === "gangplank") count += 1;
        }
      }
    }
    overWater.set(id, count);
  });

  it("throws that end over water are among them on most stages", () => {
    const wet = [...overWater.values()].filter((n) => n > 0);
    expect(wet.length, JSON.stringify([...overWater])).toBeGreaterThanOrEqual(4);
  });
});
