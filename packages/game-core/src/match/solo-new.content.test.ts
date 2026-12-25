// Single player in chapters 4 to 6 (milestone-12.md §B10, 12.13): whole matches on the new stages,
// unchanged, by one chef with the real walkers, cars, turning planks and eruptions. The scripted chef of
// testing/bot.ts plays with the inputs a player has, and the driver checks every invariant after every tick.
//
// What the kept seeds prove: a lone chef can serve every dish it is asked for with 15 % of its deadline to
// spare, and every stage can be won alone. They are examples, not a rate.
//
// How often the scripted chef gets no star, measured once, not by this file, on 2026-12-25 with the
// deadlines of the levels as they are now, on seeds 1001 to 1080, which were not used to choose them:
// rush-hour 16, above-the-clouds 14, hot-stones 13, crater-kitchen 10, lava-river 9, warm-ground 4,
// ash-rain 2 of 80 matches; every other stage of chapters 4 to 6 none. Before washed dishes went onto a
// rack beside the sink it was hot-stones 12, lava-river 8, warm-ground 5 and the same elsewhere. With the
// deadlines from before they were halved: hot-stones 1, crater-kitchen 5, and none elsewhere. A few dozen
// seeds say little: on seeds 1 to 80 rush-hour, above-the-clouds and lava-river had 14, 7 and 8 before
// the rack, and crater-kitchen 18 of 160 on seeds 201 to 360.
// An order runs out in many of the matches that are won: with two open orders and one chef who makes one
// dish at a time, the second often waits too long.
//
// What it does not say is how a person fares. The scripted chef makes no slip and knows the timetable of
// every walker, car and plank to the tick; an ember it knows no earlier than a player, from the moment its
// shadow shows. On the other hand it never dashes and makes one dish at a time. It was improved while
// looking at seeds 1 to 6 of chapter 6.
import { CHAPTERS, getLevel, type LevelDef } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { content } from "../content";
import { cookAndServe, washReturned } from "../testing/bot";
import { chapterGroups } from "../testing/chapterGroups";
import { cleanDishes } from "../testing/kitchenMap";
import {
  burningWork,
  drive,
  expectCleanPlay,
  expectFiresInBounds,
  expectSafePlay,
  isParted,
  ofKind,
  playToTheEnd,
  seedFor,
  soloMatch,
} from "../testing/solo";
import { buildResult } from "./result";

const LEVELS = chapterGroups(CHAPTERS, getLevel).withNewMechanics;
/** The scripted chef may use at most this share of a deadline: a dish made alone has 15 % to spare. */
const MAX_DEADLINE_SHARE = 0.85;
/**
 * Where a volcano erupts, an ember in the wrong place can cost a dish all its time, whatever the deadline
 * is. There a dish is cooked in the first three matches that open with it, and the middle one counts.
 */
const TRIES_WITH_EMBERS = 3;

function hasEmbers(level: LevelDef): boolean {
  return level.environment.some((m) => m.id === "eruption");
}

/** The first seeds whose first order asks for the dish. */
function seedsFor(level: LevelDef, dish: string): number[] {
  const seeds: number[] = [];
  const wanted = hasEmbers(level) ? TRIES_WITH_EMBERS : 1;
  for (let seed = seedFor(level, dish); seeds.length < wanted; seed++) {
    if (soloMatch(level, seed).orders[0]?.recipeId === dish) seeds.push(seed);
  }
  return seeds;
}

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
  /** Cooks, serves and washes up the first dish of the match; the share of its deadline that took. */
  function shareOf(level: LevelDef, dish: string, seed: number): number {
    const state = soloMatch(level, seed);
    expect(state.profile).toBe(level.profiles["1"]);
    const order = state.orders[0];
    if (order === undefined) throw new Error("no order at the start of play");
    const start = state.tick;
    const { id, durationTicks, expiresAtTick } = order;
    const { container } = content().recipe(dish);
    const { all } = cleanDishes(state, container);
    const solo = drive(state);

    try {
      cookAndServe(solo.d, 0, dish);
    } catch (e) {
      // The order ran out while the chef fought the fires: that is all of its time, and more.
      if (!hasEmbers(level) || state.tick < expiresAtTick) throw e;
      return Infinity;
    }
    expect(ofKind(solo.d, "orderServed")).toEqual([expect.objectContaining({ id, slot: 0 })]);
    expect(state.tick).toBeLessThan(expiresAtTick);
    const share = (state.tick - start) / durationTicks;

    washReturned(solo.d, 0, container);
    expect(ofKind(solo.d, "washDone")).toHaveLength(1);
    expect(cleanDishes(state, container)).toEqual({ all, racked: 1 });
    expectCleanPlay(solo, "dish");
    expect(burningWork(state)).toEqual([]);
    if (isParted(state)) expect(solo.crossings()).toBeGreaterThan(0);
    return share;
  }

  it.each(DISHES)("$id: $dish", ({ level, dish }) => {
    const shares = seedsFor(level, dish)
      .map((seed) => shareOf(level, dish, seed))
      .sort((a, b) => a - b);
    const share = shares[Math.floor(shares.length / 2)] ?? Infinity;
    expect(share, `${(share * 100).toFixed(0)}% of the deadline`).toBeLessThanOrEqual(
      MAX_DEADLINE_SHARE,
    );
  });
});

describe("one chef wins every new stage alone, one dish at a time", () => {
  /** Matches the chef won on the fresh seeds of 6-5: the first five, and one it lost before the dish rack. */
  const FRESH = [201, 202, 203, 205, 206, 226];
  /** Seeds 1 to 3, but for the match that is among those not won below. */
  const seedsOf = (id: string): number[] => {
    if (id === "warm-ground") return [1, 3, 4];
    return id === "crater-kitchen" ? [1, 2, 3, ...FRESH] : [1, 2, 3];
  };
  const MATCHES = LEVELS.flatMap((level) =>
    seedsOf(level.id).map((seed) => ({ id: level.id, seed, level })),
  );

  it.each(MATCHES)(
    "$id, seed $seed: the stage is won",
    ({ level, seed }) => {
      const state = soloMatch(level, seed);
      const solo = drive(state, true);
      // An order may run out while the chef makes another one: then the hatch turns the dish down.
      playToTheEnd(solo, true);
      expect(state.phase).toBe("finished");
      expectSafePlay(solo);
      expectFiresInBounds(solo.d, "match");
      expect(ofKind(solo.d, "interactRejected")).toEqual([]);
      const result = buildResult(state);
      expect(result.playerCount).toBe(1);
      expect(ofKind(solo.d, "dishRejected").length).toBeLessThanOrEqual(result.ordersFailed);
      expect(result.stars).toBeGreaterThanOrEqual(1);
    },
    60_000,
  );
});

describe("some matches the scripted chef does not win", () => {
  it.each([
    { id: "warm-ground", seed: 2 },
    { id: "lava-river", seed: 9 },
    { id: "crater-kitchen", seed: 13, score: 19 },
    { id: "crater-kitchen", seed: 22 },
    { id: "crater-kitchen", seed: 215 },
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
