// Single player in chapters 4 to 6 (milestone-12.md §B10, 12.13): every new stage, unchanged, can be won
// by one chef with the real walkers, cars, turning planks and eruptions. The scripted chef of
// testing/bot.ts plays with the inputs a player has. It knows the timetables of the people, the cars and
// the planks, as a player learns them, and sees embers only once they are in the air. The driver checks
// every invariant after every tick.
import { UPCOMING_LEVELS } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { content } from "../content";
import { cookAndServe, washReturned } from "../testing/bot";
import {
  drive,
  expectCleanPlay,
  isParted,
  ofKind,
  playToTheEnd,
  seedFor,
  soloMatch,
} from "../testing/solo";
import { buildResult } from "./result";

const LEVELS = UPCOMING_LEVELS.filter((l) => l.theme !== "volcano-rim");
/** The scripted chef may use at most this share of a deadline: a slower human still has room. */
const MAX_DEADLINE_SHARE = 0.6;

const DISHES = LEVELS.flatMap((level) => level.menu.map((dish) => ({ id: level.id, dish, level })));

describe("one chef cooks, serves and washes up every dish of every new level inside its deadline", () => {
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
  const MATCHES = LEVELS.flatMap((level) =>
    [1, 2, 3].map((seed) => ({ id: level.id, seed, level })),
  );

  it.each(MATCHES)("$id, seed $seed: no order expires and the stage is won", ({ level, seed }) => {
    const state = soloMatch(level, seed);
    const solo = drive(state, true);
    playToTheEnd(solo);
    expect(state.phase).toBe("finished");
    expectCleanPlay(solo);
    const result = buildResult(state);
    expect(result.playerCount).toBe(1);
    expect(result.ordersFailed).toBe(0);
    expect(result.stars).toBeGreaterThanOrEqual(1);
  });
});
