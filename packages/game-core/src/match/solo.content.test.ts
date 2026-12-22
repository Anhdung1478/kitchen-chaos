// Single player (milestone 9.1): the real levels, unchanged, are playable by one chef. A scripted chef
// (testing/bot.ts) plays through the real engine with the inputs a player has: walking, E and Space.
// The profile, the menu, the weights and the deadlines are those of one player; the driver checks
// every invariant after every tick, and this file checks that the chef never moves faster than it
// can walk (but for the push off the gangplank in the tick it retracts, a rule of the game).
import { CHAPTERS, listLevels, type ContainerKind, type LevelDef } from "@kc/game-content";
import type { GameEvent } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { content, tuning } from "../content";
import { isWalkableTile } from "../level";
import { TICK_DT } from "../physics";
import { cookAndServe, washReturned } from "../testing/bot";
import { createDriver, type Driver } from "../testing/driver";
import { newMatch } from "../testing/match";
import { startPlaying } from "../testing/run";
import { buildResult } from "./result";
import type { MatchState } from "./types";

const LEVELS = listLevels();
/**
 * The scripted chef makes no mistakes, but makes one dish at a time and stands idle while it cooks.
 * It may use at most this share of a deadline, so that a slower human still has room.
 */
const MAX_DEADLINE_SHARE = 0.5;

/** A one-player match on the unchanged level at the start of play. */
function soloMatch(level: LevelDef, seed: number): MatchState {
  const state = newMatch({ level, slots: [0], seed });
  startPlaying(state);
  return state;
}

/** The first seed whose first order asks for the dish, so the level's own weights stay in force. */
function seedFor(level: LevelDef, recipeId: string): number {
  for (let seed = 1; seed <= 500; seed++) {
    if (soloMatch(level, seed).orders[0]?.recipeId === recipeId) return seed;
  }
  throw new Error(`no seed starts ${level.id} with ${recipeId}`);
}

interface Solo {
  d: Driver;
  /** The longest step of the chef in one tick, in tiles, but for the ticks the gangplank retracts in. */
  longestStep: () => number;
  /** The longest step in a tick the gangplank retracts in: a chef on or against it is pushed off. */
  longestPush: () => number;
  /** Times the chef went from one deck to the other. */
  crossings: () => number;
}

/** Ends the script of a whole match; any other error is a failure of the test. */
class MatchOver extends Error {}

/** Whether the script ended with MatchOver: the bot wraps errors to name its step, keeping the cause. */
function endedByMatch(e: unknown): boolean {
  let error = e;
  while (error instanceof Error && !(error instanceof MatchOver)) error = error.cause;
  return error instanceof MatchOver;
}

/** Drives the chef; with stopAtEnd the tick that finishes the match throws MatchOver. */
function drive(state: MatchState, stopAtEnd = false): Solo {
  const chef = state.players[0];
  if (chef === undefined) throw new Error("no chef");
  const plankX = state.level.dynamicTiles[0]?.pos.x ?? null;
  const plankOut = () =>
    state.level.dynamicTiles.every(({ pos }) => isWalkableTile(state.level, pos.x, pos.y));
  const sideOf = (x: number) => (plankX === null ? 0 : Math.sign(Math.floor(x) - plankX));
  let { x, y } = chef.body;
  let side = sideOf(x);
  let wasOut = plankOut();
  let longest = 0;
  let push = 0;
  let crossings = 0;
  const d = createDriver(state, {
    onTick: (s) => {
      const step = Math.hypot(chef.body.x - x, chef.body.y - y);
      if (wasOut && !plankOut()) push = Math.max(push, step);
      else longest = Math.max(longest, step);
      wasOut = plankOut();
      ({ x, y } = chef.body);
      const now = sideOf(x);
      if (now !== 0 && now !== side) {
        crossings += 1;
        side = now;
      }
      if (stopAtEnd && s.phase === "finished") throw new MatchOver();
    },
  });
  return { d, longestStep: () => longest, longestPush: () => push, crossings: () => crossings };
}

function ofKind<K extends GameEvent["e"]>(d: Driver, e: K): Extract<GameEvent, { e: K }>[] {
  return d.events.filter((x): x is Extract<GameEvent, { e: K }> => x.e === e);
}

/** Nothing the chef did was refused, burnt or faster than walking. */
function expectCleanPlay({ d, longestStep, longestPush }: Solo): void {
  expect(ofKind(d, "interactRejected")).toEqual([]);
  expect(ofKind(d, "dishRejected")).toEqual([]);
  expect(ofKind(d, "burnt")).toEqual([]);
  expect(d.refused).toEqual([]);
  expect(longestStep()).toBeLessThanOrEqual(tuning().walkSpeed * TICK_DT + 1e-9);
  expect(longestPush()).toBeLessThan(1);
}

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
    // The crates and the hatch are on different decks: food crosses only with the chef.
    if (level.environment.length > 0) expect(solo.crossings()).toBeGreaterThan(0);
  });
});

/** Serves the oldest order again and again, washing when a container has come back, until the end. */
function playToTheEnd(solo: Solo): void {
  const { state } = solo.d;
  const count = (kind: ContainerKind, type: string) =>
    state.level.stations
      .filter((s) => s.type === type)
      .reduce((n, s) => {
        if (type !== "dirty-return") return n + s.clean;
        return n + (kind === "plate" ? s.dirtyPlates : s.dirtyBowls);
      }, 0);
  try {
    for (;;) {
      const recipeId = state.orders[0]?.recipeId;
      if (recipeId === undefined) {
        solo.d.idle(1);
        continue;
      }
      const kind = content().recipe(recipeId).container;
      if (count(kind, `${kind}-stack`) === 0 || count(kind, "dirty-return") > 0) {
        washReturned(solo.d, 0, kind);
      }
      cookAndServe(solo.d, 0, recipeId);
    }
  } catch (e) {
    if (!endedByMatch(e)) throw e;
  }
}

describe("one chef keeps up for a whole match, one dish at a time", () => {
  const MATCHES = LEVELS.flatMap((level) =>
    [1, 2, 3].map((seed) => ({ id: level.id, seed, level })),
  );

  /**
   * 1 star wins a stage. 2 and 3 stars are for teams and are not promised to one chef, but the first
   * chapter has no obstacles, so there the chef earns 2: far less would be a regression.
   */
  const starsAsked = (level: LevelDef) => (level.theme === CHAPTERS[0]?.id ? 2 : 1);

  it.each(MATCHES)("$id, seed $seed: no order expires and the stage is won", ({ level, seed }) => {
    const state = soloMatch(level, seed);
    const solo = drive(state, true);
    playToTheEnd(solo);
    expect(state.phase).toBe("finished");
    expectCleanPlay(solo);
    const result = buildResult(state);
    expect(result.playerCount).toBe(1);
    expect(result.players).toHaveLength(1);
    expect(result.ordersFailed).toBe(0);
    expect(result.stars).toBeGreaterThanOrEqual(starsAsked(level));
  });
});
