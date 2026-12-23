// The cars of Rush Hour, with the real content: whoever keeps off the road is never knocked out,
// whatever the walkers do (milestone-12.md §B3 and §B9, 2).
import { UPCOMING_LEVELS } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { isWalkableTile, type TilePos } from "../level";
import { getPlayer, tickMatch, type MatchState } from "../match";
import { TICK_DT } from "../physics";
import { createRng } from "../rng";
import { newMatch, placeChef } from "../testing/match";
import { feed, startPlaying } from "../testing/run";
import { carsAt } from "./cars";

const LEVEL = UPCOMING_LEVELS.find((l) => l.id === "rush-hour");
/** A chef starts anew, at another place beside the road, this often. */
const ROUND_TICKS = 300;

function isRoad(s: MatchState, x: number, y: number): boolean {
  return s.level.tiles[Math.floor(y) * s.level.width + Math.floor(x)] === "road";
}

/** The pavement tiles beside the road (it runs along x), with the side the road lies on. */
function besideRoad(s: MatchState): { tile: TilePos; road: 1 | -1 }[] {
  const found: { tile: TilePos; road: 1 | -1 }[] = [];
  for (let y = 1; y < s.level.height - 1; y++) {
    for (let x = 1; x < s.level.width - 1; x++) {
      if (!isWalkableTile(s.level, x, y) || isRoad(s, x, y)) continue;
      for (const road of [1, -1] as const) {
        if (isRoad(s, x, y + road)) found.push({ tile: { x, y }, road });
      }
    }
  }
  return found;
}

describe("Rush Hour", () => {
  it.each([1, 2, 3, 4, 5, 6])(
    "seed %i: a chef who stands or walks beside the road is never knocked out, all match long",
    (seed) => {
      if (LEVEL === undefined) throw new Error("no rush-hour");
      const s = newMatch({ level: LEVEL, slots: [0], seed });
      const p = getPlayer(s, 0);
      const env = s.env.find((e) => e.id === "cars");
      if (p === null || env?.id !== "cars") throw new Error("no player or no cars");
      startPlaying(s);
      const places = besideRoad(s);
      const rng = createRng(seed);
      let mx = 0;
      let passed = 0; // ticks with a car right beside the chef
      for (let i = 0; s.phase === "playing"; i++) {
        if (i % ROUND_TICKS === 0) {
          const at = places[rng.int(places.length)];
          if (at === undefined) throw new Error("no pavement");
          const fromRoad = 0.001 + rng.next() * 0.3;
          const y = at.road === 1 ? at.tile.y + 1 - fromRoad : at.tile.y + fromRoad;
          placeChef(s, 0, at.tile.x + 0.5, y, 0);
          mx = rng.int(3) - 1;
        }
        feed(s, 0, { mx });
        const events = tickMatch(s, TICK_DT);
        const { x, y } = p.body;
        expect(
          events.filter((e) => e.e === "knockedOut"),
          `tick ${s.tick}`,
        ).toEqual([]);
        expect(isRoad(s, x, y), `(${x}, ${y}) at tick ${s.tick}`).toBe(false);
        const cars = carsAt(s.level, env.def, s.tick - env.sinceTick);
        if (cars.some((c) => Math.abs(c.x - x) < 0.8 && Math.abs(c.y - y) < 0.8)) passed += 1;
      }
      expect(s.tick).toBe(s.endsAtTick);
      expect(passed).toBeGreaterThan(20);
    },
  );
});
