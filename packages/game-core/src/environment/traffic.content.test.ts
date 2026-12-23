// Walkers and cars of the real stages, tick by tick for a whole match, with the code the game runs. The
// level check checkTraffic of game-content applies the same two limits to its own copy of the formulas
// (content cannot import the core); this test keeps the two from drifting apart (milestone-12.md §B7, 4).
import { listLevels, UPCOMING_LEVELS, VEHICLES } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { ticks } from "../content";
import { loadLevel } from "../level";
import { carsAt } from "./cars";
import { walkersAt } from "./walkers";

/** Two walkers are never closer than this, centre to centre, in tiles. */
const WALKER_SPACING = 0.7;
/** A walker's centre is never closer than this to a car's box. */
const WALKER_CAR_GAP = 0.5;
const EPS = 1e-9;

const STAGES = [...listLevels(), ...UPCOMING_LEVELS].filter((l) =>
  l.environment.some((m) => m.id === "walkers"),
);

describe("walkers and cars keep apart, all match long", () => {
  it("covers the three stages with walkers", () => {
    expect(STAGES.map((l) => l.id)).toEqual(["street-corner", "crowded-pavement", "rush-hour"]);
  });

  it.each(STAGES.map((l) => [l.id, l] as const))("%s", (_id, def) => {
    const level = loadLevel(def, 1);
    const walkers = def.environment.find((m) => m.id === "walkers");
    const cars = def.environment.find((m) => m.id === "cars");
    if (walkers === undefined) throw new Error("no walkers");
    let nearestWalkers = Infinity;
    let nearestCar = Infinity;
    let pairs = 0;
    for (let tick = 0; tick <= ticks(def.durationSeconds); tick++) {
      const people = walkersAt(level, walkers, tick);
      const driving = cars === undefined ? [] : carsAt(level, cars, tick);
      people.forEach((a, i) => {
        for (const b of people.slice(i + 1)) {
          pairs += 1;
          const [dx, dy] = [a.x - b.x, a.y - b.y];
          nearestWalkers = Math.min(nearestWalkers, Math.sqrt(dx * dx + dy * dy));
        }
        for (const c of driving) {
          const box = VEHICLES[c.vehicle];
          const alongX = cars?.lanes[c.lane]?.axis === "x";
          const dx = Math.abs(a.x - c.x) - (alongX ? box.length : box.width) / 2;
          const dy = Math.abs(a.y - c.y) - (alongX ? box.width : box.length) / 2;
          const [ox, oy] = [Math.max(dx, 0), Math.max(dy, 0)];
          nearestCar = Math.min(nearestCar, Math.sqrt(ox * ox + oy * oy));
        }
      });
    }
    expect(pairs).toBeGreaterThan(1000);
    expect(nearestWalkers).toBeGreaterThanOrEqual(WALKER_SPACING - EPS);
    expect(nearestCar).toBeGreaterThanOrEqual(WALKER_CAR_GAP - EPS);
    if (cars !== undefined) expect(nearestCar).toBeLessThan(5); // they do come near each other
  });
});
