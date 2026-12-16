// The standing fuzz guard (milestone 4.2, 4.6, 4.7): random chefs play long matches on the fixture
// kitchen through queueInput + tickMatch only, and every invariant must hold after every tick. A
// failure names the seed, the tick and the last inputs (FuzzResult.replay); runFuzz with the same
// options replays it exactly.
import { describe, expect, it, vi } from "vitest";
import type * as Items from "../items";
import { useFixtureContent } from "../testing/content";
import { LEVEL_KITCHEN } from "../testing/fixtures";
import { runFuzz, type FuzzResult } from "../testing/fuzz";
import type { MatchState, Slot } from "./types";

useFixtureContent();

/** The harness's own failure path: from tick `fromTick` on, checkInvariants also reports INJECTED. */
const INJECTED = "injected: a violation for the harness test";
const inject = vi.hoisted(() => ({ fromTick: Infinity }));
vi.mock("../items", async (importOriginal) => {
  const real = await importOriginal<typeof Items>();
  return {
    ...real,
    checkInvariants: (state: MatchState): string[] => {
      const found = real.checkInvariants(state);
      return state.tick >= inject.fromTick ? [...found, INJECTED] : found;
    },
  };
});

const TICKS = 4000;
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const ALL_SLOTS: readonly Slot[] = [0, 1, 2, 3];

/** The event kinds random play must reach, summed over the 4-player runs. */
const MUST_REACH = ["pickup", "place", "chopDone", "cookDone", "trash", "interactRejected"];

const cache = new Map<string, FuzzResult>();

/** One run of `players` chefs on LEVEL_KITCHEN, computed once per file. */
function run(players: 2 | 3 | 4, seed: number): FuzzResult {
  const key = `${players}/${seed}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const r = runFuzz({
    level: LEVEL_KITCHEN,
    slots: ALL_SLOTS.slice(0, players),
    seed,
    ticks: TICKS,
  });
  cache.set(key, r);
  return r;
}

describe("runFuzz on LEVEL_KITCHEN", () => {
  describe.each([2, 3, 4] as const)("%i players", (players) => {
    it.each(SEEDS)(`seed %i, ${TICKS} ticks: no invariant violation`, (seed) => {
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

  it("is deterministic: the same seed gives the same digest after every tick, and the same events", () => {
    for (const seed of [2, 5, 7]) {
      const opts = { level: LEVEL_KITCHEN, slots: [0, 1, 2, 3] as Slot[], seed, ticks: 2000 };
      const a = runFuzz({ ...opts, traceHashes: true });
      const b = runFuzz({ ...opts, traceHashes: true });
      expect(a.hashes).toHaveLength(2000);
      const firstDiff = a.hashes.findIndex((h, i) => b.hashes[i] !== h);
      expect(firstDiff, `seed ${seed}: digests differ from fuzz tick ${firstDiff}`).toBe(-1);
      expect(b.digest).toBe(a.digest);
      expect(b.eventLog).toBe(a.eventLog);
      expect(b.eventCounts).toEqual(a.eventCounts);
    }
  });

  it("reports a broken invariant: 'tick N: message', at most 20, and a replay line with the seed, tick and inputs", () => {
    inject.fromTick = 190;
    try {
      const r = runFuzz({ level: LEVEL_KITCHEN, slots: [0, 1], seed: 9, ticks: 30 });
      expect(r.violations).toHaveLength(20);
      expect(r.violations[0]).toBe(`tick 190: ${INJECTED}`);
      expect(r.violations[19]).toBe(`tick 209: ${INJECTED}`);
      expect(r.replay).toMatch(
        /^runFuzz\(\{ level: "fx-kitchen", slots: \[0, 1\], seed: 9, ticks: 30, removeAtTick: none \}\): first failure at tick 190 \(fuzz tick 8\); inputs fed for it: \{"0":\{.*\},"1":\{.*\}\}$/,
      );
    } finally {
      inject.fromTick = Infinity;
    }
  });

  it("different seeds play differently", () => {
    expect(run(4, 1).digest).not.toBe(run(4, 2).digest);
  });

  it("reaches real interactions: summed over the 4-player runs, every required event kind occurs", () => {
    const sum: Record<string, number> = {};
    for (const seed of SEEDS) {
      for (const [e, n] of Object.entries(run(4, seed).eventCounts)) sum[e] = (sum[e] ?? 0) + n;
    }
    for (const e of MUST_REACH) {
      expect(sum[e] ?? 0, `${e} in ${JSON.stringify(sum)}`).toBeGreaterThanOrEqual(1);
    }
  });
});
