// The fuzz on a real level: the Floating Restaurant from @kc/game-content, with the real content
// (no fixtures are installed in this file), its gangplank at 10 s extended / 8 s retracted, random
// chefs, throwers, catchers and a late firefighter. Every invariant is checked after every tick.
import { getLevel } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { runFuzz, type FuzzResult, type FuzzTotals, type Role } from "../testing/fuzz";
import type { Slot } from "./types";

const LEVEL = getLevel("floating-restaurant");
const TICKS = 8000;
const ALL_SLOTS: readonly Slot[] = [0, 1, 2, 3];
const RUNS: readonly { seed: number; roles: Role[] }[] = [
  { seed: 1, roles: ["random", "random"] },
  { seed: 2, roles: ["random", "random", "random", "random"] },
  { seed: 3, roles: ["thrower", "catcher", "random", "lateFirefighter"] },
  { seed: 4, roles: ["thrower", "thrower", "catcher", "lateFirefighter"] },
  { seed: 5, roles: ["thrower", "catcher", "random"] },
];

const cache = new Map<number, FuzzResult>();

function options(g: { seed: number; roles: Role[] }) {
  return {
    level: LEVEL,
    slots: ALL_SLOTS.slice(0, g.roles.length),
    seed: g.seed,
    ticks: TICKS,
    roles: g.roles,
  };
}

function run(g: { seed: number; roles: Role[] }): FuzzResult {
  const hit = cache.get(g.seed);
  if (hit !== undefined) return hit;
  const r = runFuzz(options(g));
  cache.set(g.seed, r);
  return r;
}

describe("runFuzz on the Floating Restaurant (real content)", () => {
  it("has the gangplank at 10 s / 8 s, starting extended", () => {
    expect(LEVEL.environment).toEqual([
      { id: "gangplank", extendedSeconds: 10, retractedSeconds: 8, startsExtended: true },
    ]);
  });

  it.each(RUNS)(`seed $seed, $roles, ${TICKS} ticks: no invariant violation`, (g) => {
    const r = run(g);
    expect(r.violations, r.replay ?? "").toEqual([]);
    expect(r.refusedInputs).toBe(0);
  });

  it("crossings, throws, catches, losses to the water, respawns and spreading fires all occur", () => {
    const totals = RUNS.map((g) => run(g).totals);
    const why = JSON.stringify(totals);
    const sum = (k: keyof FuzzTotals): number => totals.reduce((n, t) => n + t[k], 0);
    for (const k of [
      "crossings",
      "throws",
      "catches",
      "lostToWater",
      "respawns",
      "fireStarts",
      "fireSpreads",
    ] as const) {
      expect(sum(k), `${k} in ${why}`).toBeGreaterThan(0);
    }
  });

  it("is deterministic: a run twice gives equal digests and event logs", () => {
    const g = RUNS[3];
    if (g === undefined) throw new Error("no run");
    const b = runFuzz(options(g));
    expect(b.digest).toBe(run(g).digest);
    expect(b.eventLog).toBe(run(g).eventLog);
  });
});
