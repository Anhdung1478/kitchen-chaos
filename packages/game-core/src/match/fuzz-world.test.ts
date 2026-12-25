// The fuzz guard for Milestone 5: random chefs on the gangplank level and the fixture kitchen, with
// throwing, fire spread and the environment wired into the tick. Every invariant is checked after
// every tick (runFuzz), and runs replay exactly from their options.
import { PLAYER_COUNTS } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { useFixtureContent } from "../testing/content";
import { LEVEL_KITCHEN, LEVEL_WATER } from "../testing/fixtures";
import { runFuzz, type FuzzResult, type FuzzTotals, type Role } from "../testing/fuzz";
import type { Slot } from "./types";

useFixtureContent();

const TICKS = 5000;
const SEEDS = [1, 2, 3, 4, 5, 6];
const PLAYERS = PLAYER_COUNTS;
const ALL_SLOTS: readonly Slot[] = [0, 1, 2, 3];
const LEVELS = [
  ["LEVEL_WATER", LEVEL_WATER],
  ["LEVEL_KITCHEN", LEVEL_KITCHEN],
] as const;

const cache = new Map<string, FuzzResult>();

function run(level: (typeof LEVELS)[number], players: number, seed: number): FuzzResult {
  const key = `${level[0]}/${players}/${seed}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const r = runFuzz({ level: level[1], slots: ALL_SLOTS.slice(0, players), seed, ticks: TICKS });
  cache.set(key, r);
  return r;
}

/** Throwers, catchers and random chefs on the gangplank level: throws over water, E over the plank. */
const MIXED: readonly { seed: number; roles: Role[] }[] = [
  { seed: 1, roles: ["thrower", "catcher", "random"] },
  { seed: 2, roles: ["thrower", "catcher", "random"] },
  { seed: 3, roles: ["thrower", "catcher", "random", "random"] },
  { seed: 4, roles: ["thrower", "thrower", "catcher", "random"] },
  { seed: 5, roles: ["thrower", "catcher"] },
  { seed: 6, roles: ["thrower", "catcher", "random", "random"] },
  { seed: 7, roles: ["thrower", "catcher", "random"] },
  { seed: 10, roles: ["thrower", "catcher", "random", "random"] },
];

function mixed(seed: number, roles: Role[]): FuzzResult {
  const key = `mixed/${seed}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const r = runFuzz({
    level: LEVEL_WATER,
    slots: ALL_SLOTS.slice(0, roles.length),
    seed,
    ticks: TICKS,
    roles,
  });
  cache.set(key, r);
  return r;
}

function sumTotals(results: FuzzResult[]): FuzzTotals {
  const total: FuzzTotals = {
    throws: 0,
    catches: 0,
    fireStarts: 0,
    fireSpreads: 0,
    fireOuts: 0,
    missesOnCounters: 0,
    lostToWater: 0,
    absentPutDowns: 0,
    rackTakes: 0,
    rackEmptied: 0,
    rackReturns: 0,
    lastDishes: 0,
    dishesBack: 0,
    respawnsScheduled: 0,
    respawns: 0,
    crossings: 0,
    knockOuts: 0,
    embersOnChefs: 0,
    sprayedTiles: 0,
    walkerPushes: 0,
    closedPlanks: 0,
  };
  for (const r of results) {
    for (const k of Object.keys(total) as (keyof FuzzTotals)[]) total[k] += r.totals[k];
  }
  return total;
}

describe.each(LEVELS.map((l) => [l[0], l] as const))(
  "runFuzz with random chefs on %s",
  (_name, level) => {
    describe.each(PLAYERS)("%i players", (players) => {
      it.each(SEEDS)(`seed %i, ${TICKS} ticks: no invariant violation`, (seed) => {
        const r = run(level, players, seed);
        expect(r.violations, r.replay ?? "").toEqual([]);
        expect(r.replay).toBeNull();
        expect(r.refusedInputs).toBe(0);
      });
    });

    it("two seeds run twice give equal digests and event logs", () => {
      for (const seed of [2, 5]) {
        const a = run(level, 4, seed);
        const b = runFuzz({ level: level[1], slots: [0, 1, 2, 3], seed, ticks: TICKS });
        expect(b.digest).toBe(a.digest);
        expect(b.eventLog).toBe(a.eventLog);
      }
    });
  },
);

describe("what the random runs reach", () => {
  it("random chefs throw on both levels and cross the plank on LEVEL_WATER", () => {
    const water = sumTotals(PLAYERS.flatMap((n) => SEEDS.map((s) => run(LEVELS[0], n, s))));
    const kitchen = sumTotals(PLAYERS.flatMap((n) => SEEDS.map((s) => run(LEVELS[1], n, s))));
    expect(water.throws, JSON.stringify(water)).toBeGreaterThan(0);
    expect(water.crossings, JSON.stringify(water)).toBeGreaterThan(0);
    expect(kitchen.throws, JSON.stringify(kitchen)).toBeGreaterThan(0);
    expect(kitchen.crossings).toBe(0); // no dynamic tile
  }, 60_000); // run alone it computes all 48 runs (~10 s)
});

describe("throwers and catchers on LEVEL_WATER", () => {
  it.each(MIXED)(
    `seed $seed, $roles, ${TICKS} ticks: no invariant violation`,
    ({ seed, roles }) => {
      const r = mixed(seed, roles);
      expect(r.violations, r.replay ?? "").toEqual([]);
      expect(r.refusedInputs).toBe(0);
    },
  );

  it("throws, catches, misses onto a counter and with none free, respawns and crossings all occur", () => {
    const t = sumTotals(MIXED.map(({ seed, roles }) => mixed(seed, roles)));
    const why = JSON.stringify(t);
    for (const k of [
      "throws",
      "catches",
      "missesOnCounters",
      "lostToWater",
      "respawnsScheduled",
      "respawns",
      "crossings",
    ] as const) {
      expect(t[k], `${k} in ${why}`).toBeGreaterThan(0);
    }
  });

  it("is deterministic: a mixed run twice gives the same hash after every tick", () => {
    const g = MIXED[3];
    if (g === undefined) throw new Error("no mixed run");
    const opts = {
      level: LEVEL_WATER,
      slots: ALL_SLOTS.slice(0, g.roles.length),
      seed: g.seed,
      ticks: 1500,
      roles: g.roles,
      traceHashes: true,
    };
    const a = runFuzz(opts);
    const b = runFuzz(opts);
    expect(a.hashes).toHaveLength(1500);
    expect(b.hashes).toEqual(a.hashes);
    expect(b.digest).toBe(a.digest);
  });
});
