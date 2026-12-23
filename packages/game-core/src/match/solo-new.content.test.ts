// Single player in chapters 4 to 6 (milestone-12.md §B10, 12.13): the new stages, unchanged, can be won
// by one chef with the real walkers, cars, turning planks and eruptions. The scripted chef of
// testing/bot.ts plays with the inputs a player has, and the driver checks every invariant after every tick.
//
// What this proves: with the seeds below, every dish a lone chef is asked for is served inside 60 % of its
// deadline, and whole matches are won without a lost order.
// What it does not prove:
// - That every match is won. A seed decides the orders and where the embers fall. In 6-5, 1 of 40 seeds
//   (1 to 40) is not won by the scripted chef: seed 13 loses an order to the fires and ends with 30 points
//   and 0 stars. The other 39 lose none and have at least 1 star; the lowest of them has 68 points, and the
//   first star is at 65. In 6-4 it is 1 of 40 as well: seed 5, 26 points. Those two are in a test of their
//   own, with a weaker claim. In 6-1, 6-2 and 6-3 all 40 are won.
// - That a person wins as easily. The chef makes no mistake and knows the timetables of the people, the cars
//   and the planks to the tick, which a player only learns roughly. Embers it knows no earlier than a
//   player: from the moment their shadow shows.
// - Much about seeds 1 to 3 of chapter 6: they were among the seeds (1 to 6) the bot was improved on. The
//   further seeds of 6-5 were not, and those that lost an order with earlier numbers of the level are there.
import { CHAPTERS, getLevel, type LevelDef } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { content } from "../content";
import { cookAndServe, washReturned } from "../testing/bot";
import {
  drive,
  expectCleanPlay,
  expectSafePlay,
  isParted,
  ofKind,
  playToTheEnd,
  seedFor,
  soloMatch,
} from "../testing/solo";
import { buildResult } from "./result";

/** The stages of chapters 4 to 6 (milestone-12.md): the ones with walkers, cars, planks or eruptions. */
const LEVELS = CHAPTERS.slice(3)
  .flatMap((c) => c.stages)
  .map((id) => getLevel(id));
/** The scripted chef may use at most this share of a deadline: a slower human still has room. */
const MAX_DEADLINE_SHARE = 0.6;

/** The dishes one player is asked for: a dish may have weight 0 in the solo profile, and only there. */
const isOrderedAlone = (level: LevelDef, dish: string): boolean =>
  (level.profiles["1"].recipeWeights[dish] ?? 0) > 0;
const DISHES = LEVELS.flatMap((level) =>
  level.menu
    .filter((dish) => isOrderedAlone(level, dish))
    .map((dish) => ({ id: level.id, dish, level })),
);

it("only the slowest dish of 6-5 is never ordered alone, and it is ordered in every team", () => {
  const left = LEVELS.flatMap((level) =>
    level.menu.filter((dish) => !isOrderedAlone(level, dish)).map((dish) => ({ level, dish })),
  );
  // recipes.content.test.ts cooks every dish of every menu, this one as well.
  expect(left.map(({ level, dish }) => `${level.id}: ${dish}`)).toEqual([
    "crater-kitchen: rice-pork-egg",
  ]);
  for (const { level, dish } of left) {
    for (const n of ["2", "3", "4"] as const) {
      expect(level.profiles[n].recipeWeights[dish]).toBeGreaterThan(0);
    }
  }
});

describe("one chef cooks, serves and washes up every dish it can be asked for of every new level inside its deadline", () => {
  it.each(DISHES)("$id: $dish", ({ level, dish }) => {
    const state = soloMatch(level, seedFor(level, dish));
    expect(state.profile).toBe(level.profiles["1"]);
    const order = state.orders[0];
    if (order === undefined) throw new Error("no order at the start of play");
    const start = state.tick;
    const { id, durationTicks, expiresAtTick } = order;
    const cleanBefore = state.level.stations.map((s) => s.clean);
    const solo = drive(state);

    cookAndServe(solo.d, 0, dish);
    expect(ofKind(solo.d, "orderServed")).toEqual([expect.objectContaining({ id, slot: 0 })]);
    expect(state.tick).toBeLessThan(expiresAtTick);
    const share = (state.tick - start) / durationTicks;
    expect(share, `${(share * 100).toFixed(0)}% of the deadline`).toBeLessThan(MAX_DEADLINE_SHARE);

    washReturned(solo.d, 0, content().recipe(dish).container);
    expect(ofKind(solo.d, "washDone")).toHaveLength(1);
    expect(state.level.stations.map((s) => s.clean)).toEqual(cleanBefore);
    expect(ofKind(solo.d, "orderExpired")).toEqual([]);
    expectCleanPlay(solo);
    if (isParted(state)) expect(solo.crossings()).toBeGreaterThan(0);
  });
});

describe("one chef wins every new stage alone, one dish at a time", () => {
  /** Seeds of 6-5 the bot was never tuned on: the hard ones of earlier versions, and a few others. */
  const UNTUNED = [19, 24, 26, 35, 21, 22, 27, 30, 33, 38, 40];
  const MATCHES = LEVELS.flatMap((level) =>
    [1, 2, 3, ...(level.id === "crater-kitchen" ? UNTUNED : [])].map((seed) => ({
      id: level.id,
      seed,
      level,
    })),
  );

  it.each(MATCHES)(
    "$id, seed $seed: no order expires and the stage is won",
    ({ level, seed }) => {
      const state = soloMatch(level, seed);
      const solo = drive(state, true);
      playToTheEnd(solo);
      expect(state.phase).toBe("finished");
      expectCleanPlay(solo);
      const result = buildResult(state);
      expect(result.playerCount).toBe(1);
      expect(result.ordersFailed).toBe(0);
      expect(result.stars).toBeGreaterThanOrEqual(1);
    },
    60_000,
  );
});

describe("the seeds the scripted chef does not win: fires cost it an order", () => {
  it.each([
    { id: "lava-river", seed: 5 },
    { id: "crater-kitchen", seed: 13 },
  ])(
    "$id, seed $seed: one order runs out, but the chef serves a dish and plays on to the end",
    ({ id, seed }) => {
      const level = LEVELS.find((l) => l.id === id);
      if (level === undefined) throw new Error(`no level ${id}`);
      const state = soloMatch(level, seed);
      const solo = drive(state, true);
      playToTheEnd(solo, true);
      expect(state.phase).toBe("finished");
      expectSafePlay(solo);
      const result = buildResult(state);
      // With a better bot these may pass the test above: then move them there.
      expect(result.ordersFailed).toBe(1);
      expect(result.stars).toBe(0);
      expect(ofKind(solo.d, "orderServed").length).toBeGreaterThanOrEqual(1);
    },
    60_000,
  );
});
