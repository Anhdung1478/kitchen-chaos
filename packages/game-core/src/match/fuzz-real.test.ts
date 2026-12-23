// The fuzz on a real level: the Floating Restaurant from @kc/game-content, with the real content
// (no fixtures are installed in this file), its gangplank at 10 s extended / 8 s retracted, random
// chefs, throwers, catchers and a late firefighter; and the last stages of chapters 4 to 6
// (milestone-12.md, 12.13) with four random chefs. Every invariant is checked after every tick.
import { getLevel, UPCOMING_LEVELS, type LevelDef } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { ticks, tuning } from "../content";
import { isWalkableTile } from "../level";
import { runFuzz, type FuzzResult, type FuzzTotals, type Role } from "../testing/fuzz";
import type { MatchState, Slot } from "./types";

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
  }, 60_000);

  it("is deterministic: a run twice gives equal digests and event logs", () => {
    const g = RUNS[3];
    if (g === undefined) throw new Error("no run");
    const b = runFuzz(options(g));
    expect(b.digest).toBe(run(g).digest);
    expect(b.eventLog).toBe(run(g).eventLog);
  });
});

describe("runFuzz on the last stages of chapters 4 to 6 (real content), four chefs", () => {
  const RANDOM: Role[] = ["random", "random", "random", "random"];
  /** A random chef never holds Space at one burning tile for long enough, so one run has a firefighter. */
  const STAGES: readonly { id: string; seeds: number[]; roles: Role[] }[] = [
    { id: "rush-hour", seeds: [1, 2, 4], roles: RANDOM },
    { id: "above-the-clouds", seeds: [1, 3, 5], roles: RANDOM },
    { id: "crater-kitchen", seeds: [4, 5, 6], roles: RANDOM },
    { id: "crater-kitchen", seeds: [1], roles: ["random", "random", "random", "firefighter"] },
  ];
  const STAGE_RUNS = STAGES.flatMap(({ id, seeds, roles }) =>
    seeds.map((seed) => ({ id, seed, roles })),
  );
  const results = new Map<string, FuzzResult>();

  /** Nobody on the field stands in a solid tile, and nobody is out for longer than a knock-out lasts. */
  function strandedChefs(s: MatchState): string[] {
    const outTicks = ticks(tuning().knockoutSeconds);
    return s.players.flatMap((p) => {
      if (!p.present) return [];
      if (p.outUntilTick !== null) {
        const left = p.outUntilTick - s.tick;
        return left > 0 && left <= outTicks ? [] : [`slot ${p.slot} is out for ${left} ticks more`];
      }
      const { x, y } = p.body;
      if (isWalkableTile(s.level, Math.floor(x), Math.floor(y))) return [];
      return [`slot ${p.slot} stands in a solid tile at (${x}, ${y})`];
    });
  }

  function fuzzStage({ id, seed, roles }: (typeof STAGE_RUNS)[number]): FuzzResult {
    return runFuzz({
      level: levelById(id),
      slots: [...ALL_SLOTS],
      seed,
      ticks: TICKS,
      roles,
      check: strandedChefs,
    });
  }

  function levelById(id: string): LevelDef {
    const level = UPCOMING_LEVELS.find((l) => l.id === id);
    if (level === undefined) throw new Error(`no level ${id}`);
    return level;
  }

  function runStage(g: (typeof STAGE_RUNS)[number]): FuzzResult {
    const key = `${g.id} ${g.seed} ${g.roles.join()}`;
    const hit = results.get(key);
    if (hit !== undefined) return hit;
    const r = fuzzStage(g);
    results.set(key, r);
    return r;
  }

  it.each(STAGE_RUNS)(
    `$id, seed $seed, $roles, ${TICKS} ticks: no invariant violation, nobody stranded`,
    (g) => {
      const r = runStage(g);
      expect(r.violations, r.replay ?? "").toEqual([]);
      expect(r.refusedInputs).toBe(0);
    },
    60_000,
  );

  it("knock-outs, pushes, closed planks, items lost to the sky, embers on chefs and sprayed tiles all occur", () => {
    const sum = (id: string, k: keyof FuzzTotals): number =>
      STAGE_RUNS.filter((g) => g.id === id).reduce((n, g) => n + runStage(g).totals[k], 0);
    for (const [id, k] of [
      ["rush-hour", "knockOuts"],
      ["rush-hour", "walkerPushes"],
      ["above-the-clouds", "closedPlanks"],
      ["above-the-clouds", "crossings"],
      ["above-the-clouds", "lostToWater"],
      ["crater-kitchen", "embersOnChefs"],
      ["crater-kitchen", "sprayedTiles"],
      ["crater-kitchen", "fireSpreads"],
    ] as const) {
      expect(sum(id, k), `${k} on ${id}`).toBeGreaterThan(0);
    }
    // The embers draw the match rng as well: they are no spreads.
    for (const { totals } of STAGE_RUNS.map(runStage)) {
      expect(totals.fireSpreads).toBeGreaterThanOrEqual(0);
      expect(totals.fireSpreads).toBeLessThanOrEqual(totals.fireStarts);
    }
  }, 60_000); // run alone it computes all ten runs

  it("is deterministic: a run twice gives equal digests and event logs", () => {
    const g = STAGE_RUNS.at(-1);
    if (g === undefined) throw new Error("no run");
    const b = fuzzStage(g);
    expect(b.digest).toBe(runStage(g).digest);
    expect(b.eventLog).toBe(runStage(g).eventLog);
  });
});
