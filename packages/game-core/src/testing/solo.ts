// One scripted chef alone on a real level (milestone 9.1 and milestone-12.md §B10, 12.13): the match,
// the chef's drive with what it must never do, and the script of a whole match. For the solo tests.
// Never imported by non-test source.
import type { ContainerKind, LevelDef } from "@kc/game-content";
import type { GameEvent } from "@kc/shared";
import { expect } from "vitest";
import { content, tuning } from "../content";
import { isWalkableTile } from "../level";
import type { MatchState } from "../match";
import { TICK_DT } from "../physics";
import { cookAndServe, washReturned } from "./bot";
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

/**
 * Nothing the chef did was refused, burnt or faster than walking, and no car hit it. Only on a volcano may
 * food burn: a chef who has to fight a fire loses the pot that was on the stove, and cooks it again.
 */
export function expectCleanPlay({ d, longestStep, longestPush }: Solo): void {
  expect(ofKind(d, "interactRejected")).toEqual([]);
  expect(ofKind(d, "dishRejected")).toEqual([]);
  if (!d.state.env.some((e) => e.id === "eruption")) expect(ofKind(d, "burnt")).toEqual([]);
  expect(ofKind(d, "knockedOut")).toEqual([]);
  expect(d.refused).toEqual([]);
  const { walkSpeed, walkerPushMax } = tuning();
  // Where two streams of people cross, two walkers may push in one tick.
  const shove = d.state.env.some((e) => e.id === "walkers") ? 2 * walkerPushMax : 0;
  expect(longestStep()).toBeLessThanOrEqual(walkSpeed * TICK_DT + shove + 1e-9);
  expect(longestPush()).toBeLessThan(pushLimit(d.state));
}

/** Whether the chef has to go over a road or a plank on this level: the crates and the hatch are apart. */
export function isParted(state: MatchState): boolean {
  const { level } = state;
  return level.tiles.includes("road") || level.dynamicTiles.length > 0;
}

/** Serves the oldest order again and again, washing when a container has come back, until the end. */
export function playToTheEnd(solo: Solo): void {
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
