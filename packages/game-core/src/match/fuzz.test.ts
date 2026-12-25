// The standing fuzz guard (milestone 4.2, 4.6, 4.7, 5): chefs play long matches on the fixture kitchen
// through queueInput + tickMatch only, and every invariant must hold after every tick. Random chefs
// (the brief's plans) and guided chefs (cook, washer, firefighter, with perturbations) are mixed, so
// the plate cycle (serve, dirty return, wash) and fires (burn, ignite, spray out) are fuzzed too.
// Since Milestone 5 throwers and catchers play too, and a late firefighter (or none) lets fires
// spread. A failure names the seed, the tick and the last inputs (FuzzResult.replay); runFuzz with
// the same options replays it exactly. The gangplank level is fuzzed in fuzz-world.test.ts.
import type { PlayerCount } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { useFixtureContent } from "../testing/content";
import { LEVEL_KITCHEN, withMenu } from "../testing/fixtures";
import { runFuzz, type FuzzResult, type Role } from "../testing/fuzz";
import type { Slot } from "./types";

useFixtureContent();

const TICKS = 4000;
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
/** The 1- and 2-player random runs use fewer seeds, to pay for the guided runs. */
const SEEDS_FEW = [1, 2, 3, 4];
const ALL_SLOTS: readonly Slot[] = [0, 1, 2, 3];

/**
 * The event kinds random play must reach, summed over the 4-player runs (the brief's list). Burns
 * and fires occur too, but only 3 times each: the guided runs below assert those.
 */
const MUST_REACH = ["pickup", "place", "chopDone", "cookDone", "trash", "interactRejected"];

const cache = new Map<string, FuzzResult>();

function cached(key: string, make: () => FuzzResult): FuzzResult {
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const r = make();
  cache.set(key, r);
  return r;
}

/** One run of `players` random chefs on LEVEL_KITCHEN, computed once per file. */
function run(players: PlayerCount, seed: number): FuzzResult {
  return cached(`random/${players}/${seed}`, () =>
    runFuzz({ level: LEVEL_KITCHEN, slots: ALL_SLOTS.slice(0, players), seed, ticks: TICKS }),
  );
}

/** Fried rice (the dish the guided cook makes) and banh mi (which nobody makes, so it expires). */
const GUIDED_LEVEL = withMenu(LEVEL_KITCHEN, ["fried-rice", "banh-mi"], {
  "fried-rice": 3,
  "banh-mi": 1,
});
const GUIDED_TICKS = 12000;
/** Seeds and roles of the guided runs; guided and random chefs share some matches. */
const GUIDED: readonly { seed: number; roles: Role[] }[] = [
  { seed: 1, roles: ["cook", "cook", "washer", "firefighter"] },
  { seed: 2, roles: ["cook", "cook", "washer", "firefighter"] },
  { seed: 3, roles: ["cook", "cook", "washer", "firefighter"] },
  { seed: 4, roles: ["cook", "washer", "firefighter", "random"] },
  { seed: 5, roles: ["cook", "washer", "firefighter", "random"] },
  { seed: 6, roles: ["cook", "washer", "firefighter", "random"] },
  { seed: 7, roles: ["cook", "washer", "firefighter"] },
  { seed: 8, roles: ["cook", "washer", "firefighter"] },
];

/**
 * Milestone 5: throwers and catchers, and fires that spread: a late firefighter starts only once two
 * stations burn, and seed 11 has no firefighter at all (a spread fire then never goes out).
 */
const SPREAD: readonly { seed: number; roles: Role[] }[] = [
  { seed: 9, roles: ["cook", "washer", "lateFirefighter", "thrower"] },
  { seed: 10, roles: ["cook", "lateFirefighter", "thrower", "catcher"] },
  { seed: 11, roles: ["cook", "thrower", "catcher"] },
  { seed: 12, roles: ["cook", "lateFirefighter", "thrower", "catcher"] },
];

function guided(seed: number, roles: Role[], ticks = GUIDED_TICKS): FuzzResult {
  return cached(`guided/${seed}/${ticks}`, () =>
    runFuzz({
      level: GUIDED_LEVEL,
      slots: ALL_SLOTS.slice(0, roles.length),
      seed,
      ticks,
      roles,
    }),
  );
}

function sum(results: FuzzResult[]): Record<string, number> {
  const total: Record<string, number> = {};
  for (const r of results) {
    for (const [e, n] of Object.entries(r.eventCounts)) total[e] = (total[e] ?? 0) + n;
  }
  return total;
}

describe("runFuzz with random chefs on LEVEL_KITCHEN", () => {
  describe.each([
    [1, SEEDS_FEW],
    [2, SEEDS_FEW],
    [3, SEEDS],
    [4, SEEDS],
  ] as const)("%i players", (players, seeds) => {
    it.each(seeds)(`seed %i, ${TICKS} ticks: no invariant violation`, (seed) => {
      const r = run(players, seed);
      expect(r.violations, r.replay ?? "").toEqual([]);
      expect(r.replay).toBeNull();
      expect(r.refusedInputs).toBe(0);
    });
  });

  it("removes the highest slot at tick 2000 of a 3-player run with no violation", () => {
    for (const seed of [1, 2, 3]) {
      const r = runFuzz({
        level: LEVEL_KITCHEN,
        slots: [0, 1, 2],
        seed,
        ticks: TICKS,
        removeAtTick: 2000,
      });
      expect(r.violations, r.replay ?? "").toEqual([]);
      expect(r.eventCounts["playerLeft"] ?? 0).toBeGreaterThanOrEqual(1);
    }
  });

  it("different seeds play differently", () => {
    expect(run(4, 1).digest).not.toBe(run(4, 2).digest);
  });

  it("reaches real interactions: summed over the 4-player runs, every required event kind occurs", () => {
    const total = sum(SEEDS.map((seed) => run(4, seed)));
    for (const e of MUST_REACH) {
      expect(total[e] ?? 0, `${e} in ${JSON.stringify(total)}`).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("runFuzz with guided chefs (cook, washer, firefighter) on the fixture kitchen", () => {
  it.each(GUIDED)(
    `seed $seed, $roles, ${GUIDED_TICKS} ticks: no invariant violation`,
    ({ seed, roles }) => {
      const r = guided(seed, roles);
      expect(r.violations, r.replay ?? "").toEqual([]);
      expect(r.refusedInputs).toBe(0);
    },
  );

  it("exercises the plate cycle, fires and expiry: summed over the guided runs", () => {
    const results = GUIDED.map(({ seed, roles }) => guided(seed, roles));
    const total = sum(results);
    const returns = results.reduce((n, r) => n + r.dirtyReturns, 0);
    const why = `${JSON.stringify(total)}, dirty returns ${returns}`;
    for (const e of ["orderServed", "washDone", "fireStart", "fireOut", "orderExpired"]) {
      expect(total[e] ?? 0, `${e} in ${why}`).toBeGreaterThanOrEqual(1);
    }
    expect(returns, why).toBeGreaterThanOrEqual(1);
    // Washed dishes leave the rack, some go back on their stack, and food goes onto the last dish of a stack.
    for (const k of ["rackTakes", "rackReturns", "dishesBack", "lastDishes"] as const) {
      const n = results.reduce((m, r) => m + r.totals[k], 0);
      expect(n, k).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("runFuzz with throwers, catchers and spreading fires on the fixture kitchen", () => {
  it.each(SPREAD)(
    `seed $seed, $roles, ${GUIDED_TICKS} ticks: no invariant violation`,
    ({ seed, roles }) => {
      const r = guided(seed, roles);
      expect(r.violations, r.replay ?? "").toEqual([]);
      expect(r.refusedInputs).toBe(0);
    },
  );

  it("throws, catches, fires that spread and fires put out: summed over these runs", () => {
    const results = SPREAD.map(({ seed, roles }) => guided(seed, roles));
    const t = results.map((r) => r.totals);
    const why = JSON.stringify(t);
    const sum = (k: keyof (typeof t)[number]): number => t.reduce((n, x) => n + x[k], 0);
    for (const k of ["throws", "catches", "fireStarts", "fireSpreads", "fireOuts"] as const) {
      expect(sum(k), `${k} in ${why}`).toBeGreaterThan(0);
    }
    // A spread is an ignition too: never more spreads than fireStart events.
    for (const x of t) expect(x.fireSpreads).toBeLessThanOrEqual(x.fireStarts);
  });
});

describe("runFuzz itself", () => {
  it("is deterministic: the same seed gives the same digest after every tick, and the same events", () => {
    // Per-tick hashes cost ~0.5 ms a tick, so they cover a 1500-tick prefix; the whole guided runs
    // are compared by final digest and event log below.
    const runs = [
      { level: LEVEL_KITCHEN, slots: [0, 1, 2, 3] as Slot[], seed: 2, ticks: 1500 },
      { ...guidedOptions(GUIDED[0]), ticks: 1500 },
      { ...guidedOptions(GUIDED[3]), ticks: 1500 },
    ];
    for (const opts of runs) {
      const a = runFuzz({ ...opts, traceHashes: true });
      const b = runFuzz({ ...opts, traceHashes: true });
      expect(a.hashes).toHaveLength(opts.ticks);
      const firstDiff = a.hashes.findIndex((h, i) => b.hashes[i] !== h);
      expect(firstDiff, `seed ${opts.seed}: digests differ from fuzz tick ${firstDiff}`).toBe(-1);
      expect(b.digest).toBe(a.digest);
      expect(b.eventLog).toBe(a.eventLog);
    }
  }, 30_000); // a hash after each of 9000 ticks: ~5 s alone

  it("is deterministic over whole guided runs: equal final digests and event logs", () => {
    for (const g of [GUIDED[0], GUIDED[3]]) {
      const a = guided(g?.seed ?? 0, g?.roles ?? []);
      const b = runFuzz(guidedOptions(g));
      expect(b.digest).toBe(a.digest);
      expect(b.eventLog).toBe(a.eventLog);
    }
  });

  it("reports a broken check: 'tick N: message', at most 20, and a replay line with the seed, tick and inputs", () => {
    const message = "injected: a violation for the harness test";
    const r = runFuzz({
      level: LEVEL_KITCHEN,
      slots: [0, 1],
      seed: 9,
      ticks: 30,
      check: (state) => (state.tick >= 190 ? [message] : []),
    });
    expect(r.violations).toHaveLength(20);
    expect(r.violations[0]).toBe(`tick 190: ${message}`);
    expect(r.violations[19]).toBe(`tick 209: ${message}`);
    expect(r.replay).toMatch(
      /^runFuzz\(\{ level: "fx-kitchen", slots: \[0, 1\], seed: 9, ticks: 30, removeAtTick: none, roles: \[\] \}\): first failure at tick 190 \(fuzz tick 8\); inputs fed for it: \{"0":\{.*\},"1":\{.*\}\}$/,
    );
  });
});

function guidedOptions(g: { seed: number; roles: Role[] } | undefined) {
  if (g === undefined) throw new Error("no guided run");
  return {
    level: GUIDED_LEVEL,
    slots: ALL_SLOTS.slice(0, g.roles.length),
    seed: g.seed,
    ticks: GUIDED_TICKS,
    roles: g.roles,
  };
}
