// The fuzz on every stage of the game, with the real content: chefs who press at random, throw at each
// other and at stations, lose their connection for a while and, one of them, leave for good, among each
// stage's own dangers (walkers, cars, turning planks, the gangplank, the eruption). runFuzz checks
// every invariant after every tick, and that nothing ever lies on the floor.
import { CHAPTERS, getLevel } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { runFuzz, type FuzzResult, type FuzzTotals, type Role } from "../testing/fuzz";
import type { Slot } from "./types";

const TICKS = 8000;
const LEAVES_AT = 5000;
const SLOTS: Slot[] = [0, 1, 2, 3];
const CASTS: readonly { seed: number; roles: Role[] }[] = [
  { seed: 1, roles: ["random", "random", "random", "random"] },
  { seed: 2, roles: ["thrower", "catcher", "random", "thrower"] },
];

const cache = new Map<string, FuzzResult>();
function run(id: string, { seed, roles }: (typeof CASTS)[number]): FuzzResult {
  const key = `${id}/${seed}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const level = getLevel(id);
  const r = runFuzz({ level, slots: SLOTS, seed, ticks: TICKS, roles, removeAtTick: LEAVES_AT });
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
  },
);
