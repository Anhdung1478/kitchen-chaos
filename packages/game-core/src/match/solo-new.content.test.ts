// Single player in chapters 4 to 6 (milestone-12.md §B10, 12.13): whole matches on the new stages,
// unchanged, by one chef with the real walkers, cars, turning planks and eruptions. The scripted chef of
// testing/bot.ts plays with the inputs a player has, and the driver checks every invariant after every tick.
//
// What the kept seeds prove: a lone chef can serve every dish it is asked for inside 60 % of its deadline,
// and every stage can be won alone without a lost order. They are examples, not a rate.
//
// How often the scripted chef does not win (0 stars or a lost order), measured once, not by this file:
// - 6-5 crater-kitchen, on 2026-12-23, level at de11bc7, chef at 376c08a: 19 of 160 fresh matches (seeds
//   201 to 360, chosen before anyone had run them) and 10 of 80 (seeds 41 to 120): 29 of 240, about 1 in
//   8. Usually fires get out of hand and an order runs out; now and then no order is lost, but too few are
//   served for a star. Only 201 to 360 is fully fresh: seeds 41, 77 and 92 were looked at while fixing the
//   chef. Seeds 1 to 40 (4 not won) say nothing about the rate: the level's numbers for one player were
//   chosen while looking at them.
// - 6-4 lava-river: 1 of 80 (seed 5 of seeds 1 to 80).
// - Every other stage of chapters 4 to 6: no order lost over seeds 1 to 40. The tests keep seeds 1 to 3.
//
// What it does not say is how a person fares. The scripted chef makes no slip and knows the timetable of
// every walker, car and plank to the tick; an ember it knows no earlier than a player, from the moment its
// shadow shows. On the other hand it never dashes and makes one dish at a time. It was improved while
// looking at seeds 1 to 6 of chapter 6.
import { CHAPTERS, getLevel } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { content } from "../content";
import { cookAndServe, washReturned } from "../testing/bot";
import { chapterGroups } from "../testing/chapterGroups";
import {
  burningWork,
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

const LEVELS = chapterGroups(CHAPTERS, getLevel).withNewMechanics;
/** The scripted chef may use at most this share of a deadline: a slower human still has room. */
const MAX_DEADLINE_SHARE = 0.6;

/** The dishes one player is asked for: a dish of weight 0 in the solo profile never is. */
const DISHES = LEVELS.flatMap((level) =>
  level.menu
    .filter((dish) => (level.profiles["1"].recipeWeights[dish] ?? 0) > 0)
    .map((dish) => ({ id: level.id, dish, level })),
);

it("a lone chef is asked for every dish of every menu", () => {
  // When a stage leaves a dish out for one player on purpose, name it here.
  expect(DISHES).toHaveLength(LEVELS.reduce((n, level) => n + level.menu.length, 0));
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
    expectCleanPlay(solo, "dish");
    expect(burningWork(state)).toEqual([]);
    if (isParted(state)) expect(solo.crossings()).toBeGreaterThan(0);
  });
});

describe("one chef wins every new stage alone, one dish at a time", () => {
  /** The first five matches the chef won on the fresh seeds of 6-5. */
  const FRESH = [201, 202, 203, 205, 206];
  const MATCHES = LEVELS.flatMap((level) =>
    [1, 2, 3, ...(level.id === "crater-kitchen" ? FRESH : [])].map((seed) => ({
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
      expectCleanPlay(solo, "match");
      const result = buildResult(state);
      expect(result.playerCount).toBe(1);
      expect(result.ordersFailed).toBe(0);
      expect(result.stars).toBeGreaterThanOrEqual(1);
    },
    60_000,
  );
});

describe("some matches the scripted chef does not win", () => {
  it.each([
    { id: "lava-river", seed: 5 },
    { id: "crater-kitchen", seed: 13, score: 19 },
    { id: "crater-kitchen", seed: 92 },
    { id: "crater-kitchen", seed: 215 },
    { id: "crater-kitchen", seed: 226 },
    { id: "crater-kitchen", seed: 311 },
  ])(
    "$id, seed $seed: it plays on to the end, without a star",
    ({ id, seed, score }) => {
      const state = soloMatch(getLevel(id), seed);
      const solo = drive(state, true);
      playToTheEnd(solo, true);
      expect(state.phase).toBe("finished");
      expectSafePlay(solo);
      // A better chef may win some of these: then they belong in the test above.
      const result = buildResult(state);
      expect(result.stars).toBe(0);
      // One exact score. When it changes, the chef or the level plays differently: measure the rates in
      // the header of this file again.
      if (score !== undefined) expect(result.score).toBe(score);
    },
    60_000,
  );
});
