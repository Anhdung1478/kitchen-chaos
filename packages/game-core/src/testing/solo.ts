// One scripted chef alone on a real level (milestone 9.1 and milestone-12.md §B10, 12.13): the match,
// the chef's drive with what it must never do, and the script of a whole match. For the solo tests.
// Never imported by non-test source.
import type { ContainerKind, LevelDef } from "@kc/game-content";
import type { GameEvent } from "@kc/shared";
import { expect } from "vitest";
import { content, tuning } from "../content";
import { stationItem } from "../items";
import { isWalkableTile, type StationInstance } from "../level";
import type { MatchState } from "../match";
import { TICK_DT } from "../physics";
import { cookAndServe, tidyUp, washReturned } from "./bot";
import { createDriver, type Driver } from "./driver";
import { isWorkTile } from "./kitchenMap";
import { newMatch } from "./match";
import { startPlaying } from "./run";

/** A one-player match on the unchanged level at the start of play. */
export function soloMatch(level: LevelDef, seed: number): MatchState {
  const state = newMatch({ level, slots: [0], seed });
  startPlaying(state);
  return state;
}

/** The first seed whose first order asks for the dish, so the level's own weights stay in force. */
export function seedFor(level: LevelDef, recipeId: string): number {
  for (let seed = 1; seed <= 500; seed++) {
    if (soloMatch(level, seed).orders[0]?.recipeId === recipeId) return seed;
  }
  throw new Error(`no seed starts ${level.id} with ${recipeId}`);
}

export interface Solo {
  d: Driver;
  /** The longest step of the chef in one tick, in tiles, but for the ticks of longestPush. */
  longestStep: () => number;
  /**
   * The longest step in a tick in which a gangplank or a plank leaves, or an ember lands: a chef on or
   * against such a tile is moved off it.
   */
  longestPush: () => number;
  /** Times the chef went over a road or a dynamic tile to its other side. */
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
export function drive(state: MatchState, stopAtEnd = false): Solo {
  const chef = state.players[0];
  if (chef === undefined) throw new Error("no chef");
  const { level } = state;
  const open = () => level.dynamicTiles.map(({ pos }) => isWalkableTile(level, pos.x, pos.y));
  let { x, y } = chef.body;
  let last = { x: Math.floor(x), y: Math.floor(y) }; // the last tile beside the roads and planks
  let wasOpen = open();
  let longest = 0;
  let push = 0;
  let crossings = 0;
  let seen = 0;
  const d: Driver = createDriver(state, {
    careful: true,
    onTick: (s) => {
      const step = Math.sqrt((chef.body.x - x) ** 2 + (chef.body.y - y) ** 2);
      const nowOpen = open();
      const left = wasOpen.some((was, i) => was && nowOpen[i] === false);
      const landed = d.events.slice(seen).some((e) => e.e === "emberLanded");
      seen = d.events.length;
      if (left || landed) push = Math.max(push, step);
      else longest = Math.max(longest, step);
      wasOpen = nowOpen;
      ({ x, y } = chef.body);
      const here = { x: Math.floor(x), y: Math.floor(y) };
      if (isWorkTile(s, here.x, here.y)) {
        // From one side of a road or a plank to the other there is at least one tile between.
        if (Math.abs(here.x - last.x) + Math.abs(here.y - last.y) > 1) crossings += 1;
        last = here;
      }
      if (stopAtEnd && s.phase === "finished") throw new MatchOver();
    },
  });
  return { d, longestStep: () => longest, longestPush: () => push, crossings: () => crossings };
}

export function ofKind<K extends GameEvent["e"]>(d: Driver, e: K): Extract<GameEvent, { e: K }>[] {
  return d.events.filter((x): x is Extract<GameEvent, { e: K }> => x.e === e);
}

/** The furthest a level may move a chef in one tick, in tiles: a gangplank by one, a plank by two. */
function pushLimit(state: MatchState): number {
  return state.env.some((e) => e.id === "gangplank") ? 1 : 2.2;
}

interface Fires {
  burnt: number;
  fireStart: number;
}

/**
 * The most food that burnt and the most station fires of the lone scripted chef on each stage with an
 * eruption: in one whole match, over the matches it won among seeds 1 to 40, and while it cooks, serves
 * and washes up one dish, the first of its match, over the same 40 seeds.
 */
const MEASURED_FIRES: Readonly<Record<string, { match: Fires; dish: Fires }>> = {
  "warm-ground": { match: { burnt: 1, fireStart: 7 }, dish: { burnt: 0, fireStart: 1 } },
  "ash-rain": { match: { burnt: 1, fireStart: 7 }, dish: { burnt: 1, fireStart: 2 } },
  "hot-stones": { match: { burnt: 2, fireStart: 13 }, dish: { burnt: 0, fireStart: 6 } },
  "lava-river": { match: { burnt: 1, fireStart: 16 }, dish: { burnt: 1, fireStart: 6 } },
  "crater-kitchen": { match: { burnt: 1, fireStart: 29 }, dish: { burnt: 1, fireStart: 18 } },
};
/** What a run may have on top of that: one more burnt food, and a quarter more station fires. */
const MORE_BURNT = 1;
const MORE_FIRES = 1.25;

/** Nothing burns before the first ember has landed: on a level without a volcano, nothing at all. */
function expectNoFireBeforeEmbers(d: Driver): void {
  const landed = d.events.findIndex((e) => e.e === "emberLanded");
  const before = landed < 0 ? d.events : d.events.slice(0, landed);
  expect(before.filter((e) => e.e === "burnt" || e.e === "fireStart")).toEqual([]);
}

/**
 * No food burns and no station burns, but for the work of a volcano: there an ember lights stations, and a
 * chef who has to fight a fire loses the pot that was on the stove. Even so nothing burns before the
 * first ember has landed, and no more than MEASURED_FIRES allows for a whole match or for one dish.
 */
export function expectFiresInBounds(d: Driver, scope: "match" | "dish"): void {
  expectNoFireBeforeEmbers(d);
  if (ofKind(d, "emberLanded").length === 0) return;
  const measured = MEASURED_FIRES[d.state.level.def.id]?.[scope];
  if (measured === undefined) throw new Error(`no fires measured on ${d.state.level.def.id}`);
  expect(ofKind(d, "burnt").length).toBeLessThanOrEqual(measured.burnt + MORE_BURNT);
  expect(ofKind(d, "fireStart").length).toBeLessThanOrEqual(
    Math.ceil(measured.fireStart * MORE_FIRES),
  );
}

/** The stations that burn and matter: every board, and whatever has food on it. */
export function burningWork(state: MatchState): string[] {
  const hasFood = (s: StationInstance): boolean => {
    const item = stationItem(state, s.id);
    if (item === null || item.kind === "extinguisher") return false;
    return item.kind === "ingredient" || item.contents.length > 0;
  };
  return state.level.stations
    .filter((s) => s.fire !== null && (s.type === "board" || hasFood(s)))
    .map((s) => `${s.type} at (${s.x}, ${s.y})`);
}

/**
 * A chef that grazes the corner of a station is pushed off it, across its way and a little along it: by
 * the geometry of a step of 0.07 tiles past a corner with a chef of radius 0.35, less than this.
 */
const CORNER_SLIDE = 0.0004;

/** Nothing the chef did was refused, burnt (expectFiresInBounds) or faster than walking, and no car hit it. */
export function expectCleanPlay(solo: Solo, scope: "match" | "dish"): void {
  expect(ofKind(solo.d, "interactRejected")).toEqual([]);
  expect(ofKind(solo.d, "dishRejected")).toEqual([]);
  expectFiresInBounds(solo.d, scope);
  expectSafePlay(solo);
}

/**
 * What holds even in a match the chef does not win: no car hit it, no input was refused, it moved no
 * faster than walking, and nothing burnt before the first ember. Its order may run out, so that the hatch
 * turns the dish down, and fires may get out of hand.
 */
export function expectSafePlay({ d, longestStep, longestPush }: Solo): void {
  expectNoFireBeforeEmbers(d);
  expect(ofKind(d, "knockedOut")).toEqual([]);
  expect(d.refused).toEqual([]);
  const { walkSpeed, walkerPushMax } = tuning();
  // Where two streams of people cross, two walkers may push in one tick.
  const shove = d.state.env.some((e) => e.id === "walkers") ? 2 * walkerPushMax : 0;
  expect(longestStep()).toBeLessThanOrEqual(walkSpeed * TICK_DT + shove + CORNER_SLIDE);
  expect(longestPush()).toBeLessThan(pushLimit(d.state));
}

/** Whether the chef has to go over a road or a plank on this level: the crates and the hatch are apart. */
export function isParted(state: MatchState): boolean {
  const { level } = state;
  return level.tiles.includes("road") || level.dynamicTiles.length > 0;
}

/**
 * Serves the oldest order again and again, washing when a container has come back, until the end. A dish
 * the hatch turns down is an error; with `late` the chef whose order ran out bins the dish and goes on.
 */
export function playToTheEnd(solo: Solo, late = false): void {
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
      const order = state.orders[0];
      if (order === undefined) {
        solo.d.idle(1);
        continue;
      }
      const { id, recipeId } = order;
      const kind = content().recipe(recipeId).container;
      if (count(kind, `${kind}-stack`) === 0 || count(kind, "dirty-return") > 0) {
        washReturned(solo.d, 0, kind);
      }
      const rejected = ofKind(solo.d, "dishRejected").length;
      try {
        cookAndServe(solo.d, 0, recipeId);
      } catch (e) {
        const isLate =
          ofKind(solo.d, "dishRejected").length > rejected &&
          !state.orders.some((o) => o.id === id);
        if (!late || !isLate) throw e;
        tidyUp(solo.d, 0, `${recipeId}: too late`);
      }
    }
  } catch (e) {
    if (!endedByMatch(e)) throw e;
  }
}
