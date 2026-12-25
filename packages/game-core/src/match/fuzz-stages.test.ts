// The fuzz on every stage of the game, with the real content: chefs who press at random, throw at each
// other and at stations, lose their connection for a while and, one of them, leave for good, among each
// stage's own dangers (walkers, cars, turning planks, the gangplank, the eruption). Random chefs hardly ever
// serve or wash, so in one run of each stage dish runners carry, wash and fill dishes, which come back dirty now
// and then (testing/dishwork.ts). runFuzz checks every invariant after every tick, and that nothing ever lies on
// the floor.
import { CHAPTERS, getLevel } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { createDishwork } from "../testing/dishwork";
import { runFuzz, type FuzzResult, type FuzzTotals, type Role } from "../testing/fuzz";
import type { Slot } from "./types";

interface Cast {
  seed: number;
  roles: Role[];
  dishwork?: boolean;
}

const TICKS = 8000;
const LEAVES_AT = 5000;
const SLOTS: Slot[] = [0, 1, 2, 3];
const RUNNERS: Cast = {
  seed: 3,
  roles: ["dishRunner", "dishRunner", "dishRunner", "dishRunner"],
  dishwork: true,
};
const CASTS: readonly Cast[] = [
  { seed: 1, roles: ["random", "random", "random", "random"] },
  { seed: 2, roles: ["thrower", "catcher", "random", "thrower"] },
  RUNNERS,
];

const cache = new Map<string, FuzzResult>();
function run(id: string, { seed, roles, dishwork }: Cast): FuzzResult {
  const key = `${id}/${seed}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const level = getLevel(id);
  const r = runFuzz({
    level,
    slots: SLOTS,
    seed,
    ticks: TICKS,
    roles,
    removeAtTick: LEAVES_AT,
    ...(dishwork === true && { before: createDishwork() }),
  });
  cache.set(key, r);
  return r;
}

describe.each(CHAPTERS.map((c, i) => ({ chapter: i + 1, levels: c.stages })))(
  "runFuzz on every stage of chapter $chapter",
  ({ levels }) => {
    it.each(levels)(`%s, ${TICKS} ticks: nothing on the floor, no invariant violation`, (id) => {
      for (const cast of CASTS) {
        const r = run(id, cast);
        expect(r.violations, r.replay ?? "").toEqual([]);
        expect(r.refusedInputs).toBe(0);
      }
    });

    it("throws that nothing takes reach a counter, and an absent chef's hands are emptied", () => {
      const sum = (k: keyof FuzzTotals): number =>
        levels.reduce((n, id) => n + CASTS.reduce((m, c) => m + run(id, c).totals[k], 0), 0);
      expect(sum("missesOnCounters")).toBeGreaterThan(0);
      expect(sum("absentPutDowns")).toBeGreaterThan(0);
    }, 60_000); // alone it plays every stage of the chapter

    it("racks are emptied and filled again, and last dishes get food, many times", () => {
      const runs = levels.map((id) => run(id, RUNNERS));
      const sum = (k: keyof FuzzTotals): number => runs.reduce((n, r) => n + r.totals[k], 0);
      expect(runs.reduce((n, r) => n + (r.eventCounts["washDone"] ?? 0), 0)).toBeGreaterThan(30);
      expect(sum("rackTakes")).toBeGreaterThan(30);
      expect(sum("rackEmptied")).toBeGreaterThan(8);
      expect(sum("rackReturns")).toBeGreaterThan(20);
      expect(sum("dishesBack")).toBeGreaterThan(25);
      expect(sum("lastDishes")).toBeGreaterThan(8);
      for (const r of runs) {
        for (const k of ["rackTakes", "rackReturns", "dishesBack", "lastDishes"] as const) {
          expect(r.totals[k], k).toBeGreaterThan(0);
        }
      }
    }, 60_000);
  },
);
