// Every recipe of the game, cooked and served end to end by inputs only on the real levels, with the
// real @kc/game-content data (no fixture content is installed in this file): Milestone 5 items 5.1 and
// 5.2. A scripted chef (testing/bot.ts) fetches from crates, chops on boards, grills, boils, fries and
// steams in the right cookware, assembles on the right container and serves at the window while the
// matching order is open; the dirty container then comes back and is washed. The driver checks every
// invariant after every tick.
import { listLevels, listRecipes, type LevelDef } from "@kc/game-content";
import type { GameEvent } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { content } from "../content";
import { heldItem, stationItem } from "../items";
import { isWalkableTile, stationAt } from "../level";
import { cookAndServe, useStation, washReturned } from "../testing/bot";
import { stateDigest } from "../testing/digest";
import { createDriver, type Driver } from "../testing/driver";
import { withMenu } from "../testing/fixtures";
import { newMatch } from "../testing/match";
import { startPlaying } from "../testing/run";
import { removePlayer } from "./players";
import type { MatchState, Slot } from "./types";

const LEVELS = listLevels();
const ALL_SLOTS: readonly Slot[] = [0, 1, 2, 3];

interface Run {
  d: Driver;
  /** Times slot 0's chef went from one side of a dynamic tile's column to the other. */
  crossings: () => number;
  /** Clean containers per stack station at the start of play. */
  cleanAtStart: Map<number, number>;
  /** The recipe of every order seen so far, by order id. */
  orders: () => Map<number, string>;
}

/** The column of the level's dynamic tiles (the gangplank), or null without one. */
function dividerOf(state: MatchState): number | null {
  return state.level.dynamicTiles[0]?.pos.x ?? null;
}

/**
 * A match on `level` with `players` chefs and `seed`, driven to the start of play (startPlaying);
 * then every slot but 0 is removed so no idle chef blocks an aisle. The level's profile for that many
 * players applies (createMatch selects it).
 */
function setup(level: LevelDef, players: 2 | 3 | 4, seed: number): Run {
  const state = newMatch({ level, slots: ALL_SLOTS.slice(0, players), seed });
  const opening = startPlaying(state);
  for (const slot of ALL_SLOTS.slice(1, players)) removePlayer(state, slot);
  const divider = dividerOf(state);
  let side = 0;
  let crossings = 0;
  const onTick = (s: MatchState): void => {
    const p = s.players[0];
    if (divider === null || p === undefined) return;
    const tx = Math.floor(p.body.x);
    const now = Math.sign(tx - divider);
    if (now !== 0 && side !== 0 && now !== side) crossings += 1;
    if (now !== 0) side = now;
  };
  onTick(state);
  const cleanAtStart = new Map(
    state.level.stations
      .filter((s) => s.type === "plate-stack" || s.type === "bowl-stack")
      .map((s) => [s.id, s.clean]),
  );
  const d = createDriver(state, { onTick });
  const orders = (): Map<number, string> =>
    new Map(
      [...opening, ...d.events]
        .filter((e): e is Extract<GameEvent, { e: "orderNew" }> => e.e === "orderNew")
        .map((e) => [e.id, e.recipeId]),
    );
  return { d, crossings: () => crossings, cleanAtStart, orders };
}

function ofKind<K extends GameEvent["e"]>(d: Driver, e: K): Extract<GameEvent, { e: K }>[] {
  return d.events.filter((x): x is Extract<GameEvent, { e: K }> => x.e === e);
}

function firstLevelWith(recipeId: string): LevelDef {
  const level = LEVELS.find((l) => l.menu.includes(recipeId));
  if (level === undefined) throw new Error(`no real level has ${recipeId} on its menu`);
  return level;
}

/** Cooks, serves and washes recipeId with slot 0; asserts the whole-dish contract. */
function cookServeWash(run: Run, recipeId: string): void {
  const { d } = run;
  cookAndServe(d, 0, recipeId);
  const served = ofKind(d, "orderServed");
  expect(served).toHaveLength(1);
  const [serve] = served;
  if (serve === undefined) throw new Error("not served");
  expect(run.orders().get(serve.id)).toBe(recipeId);
  expect(serve.slot).toBe(0);
  expect(serve.total).toBeGreaterThan(0);
  expect(d.state.scoring.score).toBeGreaterThan(0);
  expect(ofKind(d, "interactRejected").filter((e) => e.slot === 0)).toEqual([]);
  expect(ofKind(d, "dishRejected")).toEqual([]);
  expect(ofKind(d, "burnt")).toEqual([]);
  expect(ofKind(d, "fireStart")).toEqual([]);
  expect(d.refused).toEqual([]);
  expect(heldItem(d.state, 0)).toBeNull();

  // The dirty container comes back, is washed, and its stack is full again.
  washReturned(d, 0, content().recipe(recipeId).container);
  expect(ofKind(d, "washDone")).toHaveLength(1);
  for (const [id, clean] of run.cleanAtStart) {
    expect(d.state.level.stations[id - 1]?.clean, `stack ${id}`).toBe(clean);
  }
  expect(ofKind(d, "interactRejected").filter((e) => e.slot === 0)).toEqual([]);
}

describe("every recipe, by inputs on the first real level whose menu has it (2 players, seed 1)", () => {
  it("covers every recipe and every real level", () => {
    const recipes = listRecipes().map((r) => r.id);
    expect(recipes).toEqual([
      "banh-mi",
      "fried-rice",
      "pho-bo",
      "spring-rolls",
      "ramen",
      "curry-rice",
    ]);
    const levels = new Set(recipes.map((id) => firstLevelWith(id).id));
    expect([...levels]).toEqual(LEVELS.map((l) => l.id));
  });

  it.each(listRecipes().map((r) => r.id))("%s", (recipeId) => {
    const level = firstLevelWith(recipeId);
    const run = setup(withMenu(level, [recipeId]), 2, 1);
    cookServeWash(run, recipeId);
    if (level.environment.some((m) => m.id === "gangplank")) {
      expect(run.crossings()).toBeGreaterThan(0);
    }
  });
});

describe("the real levels unchanged (real menu and weights), with 3 and 4 players", () => {
  const CASES: readonly { levelId: string; players: 3 | 4; seed: number }[] = [
    { levelId: "starter-kitchen", players: 3, seed: 2 },
    { levelId: "starter-kitchen", players: 4, seed: 6 },
    { levelId: "night-market", players: 3, seed: 1 },
    { levelId: "night-market", players: 4, seed: 7 },
    { levelId: "floating-restaurant", players: 3, seed: 2 },
    { levelId: "floating-restaurant", players: 4, seed: 1 },
  ];
  it.each(CASES)("$levelId, $players players, seed $seed: cooks what order 1 asks for", (c) => {
    const level = LEVELS.find((l) => l.id === c.levelId);
    if (level === undefined) throw new Error(`no level ${c.levelId}`);
    const run = setup(level, c.players, c.seed);
    expect(run.d.state.profile).toEqual(level.profiles[String(c.players) as "3" | "4"]);
    const first = run.d.state.orders[0];
    if (first === undefined) throw new Error("no order at the start of play");
    cookServeWash(run, first.recipeId);
    if (level.environment.length > 0) expect(run.crossings()).toBeGreaterThan(0);
  });
});

describe("the gangplank", () => {
  it("ramen started while the plank is retracted: the chef waits for it to extend, then crosses", () => {
    const level = withMenu(firstLevelWith("ramen"), ["ramen"]);
    const run = setup(level, 2, 1);
    const { d } = run;
    const plank = d.state.level.dynamicTiles[0]?.pos;
    if (plank === undefined) throw new Error("no gangplank");
    d.until((s) => !isWalkableTile(s.level, plank.x, plank.y), 1200);
    const retractedAt = d.state.tick;
    d.until((s) => isWalkableTile(s.level, plank.x, plank.y), 1200);
    const extendedAt = d.state.tick;
    d.until((s) => !isWalkableTile(s.level, plank.x, plank.y), 1200);
    const startAt = d.state.tick;
    expect([retractedAt, extendedAt, startAt]).toEqual([781, 1261, 1861]);
    // Slot 0 spawned on the west deck; the bowls are on the east deck.
    cookServeWash(run, "ramen");
    const firstPickup = d.events.findIndex((e) => e.e === "pickup");
    expect(d.eventTicks[firstPickup]).toBeGreaterThan(startAt + 480 - 1);
    expect(run.crossings()).toBeGreaterThan(0);
  });
});

describe("determinism", () => {
  it("curry-rice cooked twice gives equal digests and event logs", () => {
    const level = withMenu(firstLevelWith("curry-rice"), ["curry-rice"]);
    const a = setup(level, 2, 1);
    const b = setup(level, 2, 1);
    cookAndServe(a.d, 0, "curry-rice");
    cookAndServe(b.d, 0, "curry-rice");
    expect(stateDigest(b.d.state)).toBe(stateDigest(a.d.state));
    expect(b.d.events).toEqual(a.d.events);
    expect(b.d.eventTicks).toEqual(a.d.eventTicks);
  });
});

/** The station id at (x, y) of the running level; throws if there is none. */
function at(d: Driver, x: number, y: number): number {
  const s = stationAt(d.state.level, x, y);
  if (s === null) throw new Error(`no station at (${x}, ${y})`);
  return s.id;
}

/** Walks to the station, faces it and presses E, expecting interactRejected with `reason` for slot 0. */
function expectRejected(d: Driver, stationId: number, reason: string): void {
  d.walkToStation(0, stationId);
  const before = d.events.length;
  d.interact(0);
  expect(d.events.slice(before)).toEqual([{ e: "interactRejected", slot: 0, reason }]);
}

describe("wrong dishes are refused with the contract's reason (starter-kitchen, fried rice)", () => {
  // Stations by their tile on the starter-kitchen grid (2 players).
  const PLATES: [number, number] = [2, 8];
  const COUNTER: [number, number] = [6, 4];
  const CARROT: [number, number] = [1, 3];
  const BOARD: [number, number] = [1, 4];
  const RICE: [number, number] = [9, 1];
  const EGG: [number, number] = [10, 1];
  const POT: [number, number] = [12, 3];
  const WINDOW: [number, number] = [6, 1];
  const TRASH: [number, number] = [1, 7];
  const LEVEL = withMenu(firstLevelWith("fried-rice"), ["fried-rice"]);

  it("raw, incomplete and uncooked are refused; then the right dish is accepted for the same order", () => {
    const { d } = setup(LEVEL, 2, 1);
    const S = (p: [number, number]) => at(d, p[0], p[1]);
    useStation(d, 0, S(PLATES), "take a plate");
    useStation(d, 0, S(COUNTER), "put the plate down");
    // A raw carrot is in no menu recipe: not_in_recipe.
    useStation(d, 0, S(CARROT), "take a carrot");
    expectRejected(d, S(COUNTER), "not_in_recipe");
    useStation(d, 0, S(BOARD), "put the carrot on the board");
    d.holdPrep(0, 200);
    expect(stationItem(d.state, S(BOARD))?.state).toBe("chopped");
    useStation(d, 0, S(BOARD), "take the chopped carrot");
    useStation(d, 0, S(COUNTER), "add the chopped carrot");
    // An incomplete dish at the window, with order 1 open: dishRejected, nothing changes.
    useStation(d, 0, S(COUNTER), "pick up the plate");
    const open = d.state.orders.map((o) => o.id);
    expect(open).toContain(1);
    d.walkToStation(0, S(WINDOW));
    const beforeServe = d.events.length;
    d.interact(0);
    expect(d.events.slice(beforeServe)).toEqual([{ e: "dishRejected", slot: 0 }]);
    expect(d.state.orders.map((o) => o.id)).toEqual(open);
    expect(d.state.scoring.score).toBe(0);
    expect(heldItem(d.state, 0)?.kind).toBe("container");
    useStation(d, 0, S(COUNTER), "put the incomplete plate back");
    // Rice not yet cooked cannot be poured: not_cooked. Then it is trashed.
    useStation(d, 0, S(RICE), "take rice");
    useStation(d, 0, S(POT), "rice into the pot");
    useStation(d, 0, S(POT), "lift the pot");
    expectRejected(d, S(COUNTER), "not_cooked");
    useStation(d, 0, S(TRASH), "trash the raw rice");
    useStation(d, 0, S(POT), "put the empty pot back");
    // The right dish, cooked from scratch, is accepted for order 1, the order that refused the wrong one.
    cookAndServe(d, 0, "fried-rice");
    expect(ofKind(d, "orderServed")).toEqual([expect.objectContaining({ id: 1, slot: 0 })]);
    expect(d.state.scoring.score).toBeGreaterThan(0);
  });

  it("the wrong method (boiled egg) and burnt rice are refused at the plate", () => {
    const { d } = setup(LEVEL, 2, 1);
    const S = (p: [number, number]) => at(d, p[0], p[1]);
    useStation(d, 0, S(PLATES), "take a plate");
    useStation(d, 0, S(COUNTER), "put the plate down");
    // Egg boiled in the pot: fried rice wants it fried, so pouring it is not_in_recipe.
    useStation(d, 0, S(EGG), "take an egg");
    useStation(d, 0, S(POT), "egg into the pot");
    d.until(
      (s) => stationItem(s, S(POT))?.contents.length === 1 && ofKind(d, "cookDone").length === 1,
      1200,
    );
    useStation(d, 0, S(POT), "lift the pot of boiled egg");
    expectRejected(d, S(COUNTER), "not_in_recipe");
    useStation(d, 0, S(TRASH), "trash the boiled egg");
    useStation(d, 0, S(POT), "put the empty pot back");
    // Rice left on the heat burns; burnt contents cannot be poured: burnt.
    useStation(d, 0, S(RICE), "take rice");
    useStation(d, 0, S(POT), "rice into the pot");
    d.until(() => ofKind(d, "burnt").length === 1, 1800);
    useStation(d, 0, S(POT), "lift the burnt pot");
    expectRejected(d, S(COUNTER), "burnt");
    useStation(d, 0, S(TRASH), "trash the burnt rice");
    useStation(d, 0, S(POT), "put the empty pot back");
    expect(ofKind(d, "fireStart")).toEqual([]);
    // Nothing got onto the plate.
    expect(stationItem(d.state, S(COUNTER))?.contents).toEqual([]);
  });
});

describe("a washed container is used again (night-market, pho bo, 2 bowls)", () => {
  it("serves two pho bo, the second in the bowl washed after the first", () => {
    const level = withMenu(firstLevelWith("pho-bo"), ["pho-bo"]);
    const run = setup(level, 2, 1);
    const { d } = run;
    const bowls = at(d, 14, 8);
    expect(d.state.level.stations[bowls - 1]?.clean).toBe(2);
    // Park one bowl on a counter, so the stack runs dry after the first dish.
    useStation(d, 0, bowls, "take a bowl to park");
    useStation(d, 0, at(d, 3, 5), "park the bowl");
    cookAndServe(d, 0, "pho-bo");
    expect(d.state.level.stations[bowls - 1]?.clean).toBe(0);
    washReturned(d, 0, "bowl");
    expect(d.state.level.stations[bowls - 1]?.clean).toBe(1);
    cookAndServe(d, 0, "pho-bo");
    expect(d.state.level.stations[bowls - 1]?.clean).toBe(0);
    expect(ofKind(d, "orderServed")).toHaveLength(2);
    expect(ofKind(d, "interactRejected").filter((e) => e.slot === 0)).toEqual([]);
    expect(ofKind(d, "burnt")).toEqual([]);
    expect(d.state.scoring.score).toBeGreaterThan(0);
  });
});
