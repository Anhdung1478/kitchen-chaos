// Single player (milestone 9.1): the real levels of chapters 1 to 3, unchanged, are playable by one chef
// (chapters 4 to 6: solo-new.content.test.ts). A scripted chef (testing/bot.ts, testing/solo.ts) plays
// through the real engine with the inputs a player has: walking, E and Space. The profile, the menu, the
// weights and the deadlines are those of one player; the driver checks every invariant after every tick,
// and this file checks that the chef never moves faster than it can walk (but for the push off the
// gangplank in the tick it retracts, a rule of the game).
//
// The seeds here are examples, not a rate. Measured once, not by this file, on 2026-12-25 on seeds 1001
// to 1080: no star in night-market 11, dinner-rush 10, floating-restaurant 9, slow-simmer 4,
// starter-kitchen 1 of 80 matches, and in none on the other stages of these chapters.
import { CHAPTERS, getLevel, type LevelDef } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { content } from "../content";
import { cookAndServe, washReturned } from "../testing/bot";
import { chapterGroups } from "../testing/chapterGroups";
import { cleanDishes } from "../testing/kitchenMap";
import {
  drive,
  expectCleanPlay,
  expectFiresInBounds,
  expectSafePlay,
  ofKind,
  playToTheEnd,
  seedFor,
  soloMatch,
} from "../testing/solo";
import { buildResult } from "./result";

const LEVELS = chapterGroups(CHAPTERS, getLevel).earlier;
/**
 * The scripted chef makes no mistakes, but makes one dish at a time and stands idle while it cooks.
 * It may use at most this share of a deadline: orders wait about as long as one chef needs for one dish
 * or two, and a dish made alone still has 15 % to spare.
 */
const MAX_DEADLINE_SHARE = 0.85;

const DISHES = LEVELS.flatMap((level) => level.menu.map((dish) => ({ id: level.id, dish, level })));

describe("one chef cooks, serves and washes up every dish of every level inside its deadline", () => {
  it.each(DISHES)("$id: $dish", ({ level, dish }) => {
    const state = soloMatch(level, seedFor(level, dish));
    expect(state.players).toHaveLength(1);
    expect(state.profile).toBe(level.profiles["1"]);
    const order = state.orders[0];
    if (order === undefined) throw new Error("no order at the start of play");
    const start = state.tick;
    const { id, durationTicks, expiresAtTick } = order;
    const { container } = content().recipe(dish);
    const { all } = cleanDishes(state, container);
    const solo = drive(state);

    cookAndServe(solo.d, 0, dish);
    expect(ofKind(solo.d, "orderServed")).toEqual([expect.objectContaining({ id, slot: 0 })]);
    expect(state.tick).toBeLessThan(expiresAtTick);
    const share = (state.tick - start) / durationTicks;
    expect(share, `${(share * 100).toFixed(0)}% of the deadline`).toBeLessThanOrEqual(
      MAX_DEADLINE_SHARE,
    );

    washReturned(solo.d, 0, container);
    expect(ofKind(solo.d, "washDone")).toHaveLength(1);
    expect(cleanDishes(state, container)).toEqual({ all, racked: 1 });
    expect(ofKind(solo.d, "orderExpired")).toEqual([]);
    expectCleanPlay(solo, "dish");
    // The crates and the hatch are on different decks: food crosses only with the chef.
    if (level.environment.length > 0) expect(solo.crossings()).toBeGreaterThan(0);
  });
});

describe("one chef keeps up for a whole match, one dish at a time", () => {
  const MATCHES = LEVELS.flatMap((level) =>
    [1, 2, 3].map((seed) => ({ id: level.id, seed, level })),
  );

  /**
   * 1 star wins a stage; 2 and 3 are for teams and are not promised to one chef. The first chapter has no
   * obstacles and its orders wait long enough, so there one chef also keeps up: it serves 5 dishes, where
   * the first star asks for the points of about 2, and no order runs out. Counted in dishes, not in
   * stars, so that this still proves it when the scores for the stars move.
   */
  const DISHES_IN_CHAPTER_1 = 5;
  const isInChapter1 = (level: LevelDef) => level.theme === CHAPTERS[0]?.id;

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
      expect(result.players).toHaveLength(1);
      expect(ofKind(solo.d, "dishRejected").length).toBeLessThanOrEqual(result.ordersFailed);
      expect(result.stars).toBeGreaterThanOrEqual(1);
      if (isInChapter1(level)) {
        expect(result.ordersCompleted).toBeGreaterThanOrEqual(DISHES_IN_CHAPTER_1);
        expect(result.ordersFailed).toBe(0);
      }
    },
    60_000,
  );
});
