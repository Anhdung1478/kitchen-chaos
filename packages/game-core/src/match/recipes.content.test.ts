// Every dish a real kitchen offers, cooked and served end to end by inputs only on the real levels, with the
// real @kc/game-content data (no fixture content is installed in this file): Milestone 5 items 5.1 and
// 5.2. A scripted chef (testing/bot.ts) fetches from crates, chops on boards, grills, boils, fries and
// steams in the right cookware, assembles on the right container and serves at the window while the
// matching order is open; the dirty container then comes back and is washed. Other chefs are either
// removed, present and idle (testing/idlers.ts), or a second scripted role (testing/coop.ts). The
// driver checks every invariant after every tick.
import {
  CHAPTERS,
  getLevel,
  listLevels,
  listRecipes,
  type ContainerKind,
  type LevelDef,
} from "@kc/game-content";
import type { GameEvent, PlayerCount } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { content, tuning } from "../content";
import { heldItem, stationItem } from "../items";
import { isWalkableTile, stationAt, type TilePos } from "../level";
import { cookAndServe, useStation, washReturned } from "../testing/bot";
import { chapterGroups } from "../testing/chapterGroups";
import { cook, passCounters, runRoles, supplier } from "../testing/coop";
import { stateDigest } from "../testing/digest";
import { createDriver, type Driver } from "../testing/driver";
import { ALL_KITCHEN } from "../testing/allKitchen";
import { withMenu } from "../testing/fixtures";
import { idlers } from "../testing/idlers";
import { cleanDishes } from "../testing/kitchenMap";
import { newMatch } from "../testing/match";
import { startPlaying } from "../testing/run";
import { burningWork, expectFiresInBounds } from "../testing/solo";
import { removePlayer } from "./players";
import type { MatchState, Slot } from "./types";

const LEVELS = listLevels();
/** The dishes some real kitchen has on its menu: the only ones a real kitchen is stocked for. */
const ON_MENU = listRecipes()
  .map((r) => r.id)
  .filter((id) => LEVELS.some((l) => l.menu.includes(id)));
const ALL_SLOTS: readonly Slot[] = [0, 1, 2, 3];

/** What the score rules need from the end of a tick. */
interface TickRecord {
  score: number;
  combo: number;
  orders: { id: number; expiresAtTick: number; durationTicks: number }[];
}

interface Run {
  d: Driver;
  /** Times the chef of `slot` went from one side of the dynamic tiles' column to the other. */
  crossings: (slot: Slot) => number;
  /** Ticks the chef of `slot` ended on a dynamic tile. */
  onPlank: (slot: Slot) => number;
  /** Clean containers per stack station at the start of play. */
  cleanAtStart: Record<ContainerKind, number>;
  /** The recipe of every order seen so far, by order id. */
  orders: () => Map<number, string>;
  /** Score, combo and open orders at the end of each tick, by tick. */
  records: Map<number, TickRecord>;
}

function record(s: MatchState): TickRecord {
  return {
    score: s.scoring.score,
    combo: s.scoring.combo,
    orders: s.orders.map((o) => ({
      id: o.id,
      expiresAtTick: o.expiresAtTick,
      durationTicks: o.durationTicks,
    })),
  };
}

interface SetupOptions {
  /** Keep the other chefs present (default: remove them). They idle, stepping aside when in the way. */
  keep?: boolean;
  /** With keep: a tile some kept chef walks to (by inputs) before idling. */
  posts?: Partial<Record<Slot, TilePos>>;
  /** Slots driven by the test itself (kept, not idlers). */
  scripted?: Slot[];
}

/**
 * A match on `level` with `players` chefs and `seed`, driven to the start of play (startPlaying). By
 * default every slot but 0 is then removed; with `keep` they stay present. The level's profile for that
 * many players applies (createMatch selects it).
 */
function setup(level: LevelDef, players: PlayerCount, seed: number, opts: SetupOptions = {}): Run {
  const state = newMatch({ level, slots: ALL_SLOTS.slice(0, players), seed });
  const opening = startPlaying(state);
  const others = ALL_SLOTS.slice(1, players);
  if (opts.keep !== true) for (const slot of others) removePlayer(state, slot);
  const divider = state.level.dynamicTiles[0]?.pos.x ?? null;
  const sides = new Map<Slot, number>();
  const crossings = new Map<Slot, number>();
  const onPlank = new Map<Slot, number>();
  const records = new Map<number, TickRecord>([[state.tick, record(state)]]);
  let background: ((s: MatchState) => void) | null = null;
  const onTick = (s: MatchState): void => {
    records.set(s.tick, record(s));
    background?.(s);
    if (divider === null) return;
    for (const p of s.players) {
      const tx = Math.floor(p.body.x);
      const ty = Math.floor(p.body.y);
      if (s.level.dynamicTiles.some((t) => t.pos.x === tx && t.pos.y === ty)) {
        onPlank.set(p.slot, (onPlank.get(p.slot) ?? 0) + 1);
      }
      const now = Math.sign(tx - divider);
      const was = sides.get(p.slot) ?? 0;
      if (now !== 0 && was !== 0 && now !== was) {
        crossings.set(p.slot, (crossings.get(p.slot) ?? 0) + 1);
      }
      if (now !== 0) sides.set(p.slot, now);
    }
  };
  onTick(state);
  const cleanAtStart = {
    plate: cleanDishes(state, "plate").all,
    bowl: cleanDishes(state, "bowl").all,
  };
  const d = createDriver(state, { onTick, avoidChefs: opts.keep === true, careful: true });
  if (opts.keep === true) {
    const idle = others.filter((slot) => opts.scripted?.includes(slot) !== true);
    background = idlers(
      idle.map((slot) => ({ slot, post: opts.posts?.[slot] ?? null })),
      () => d.navStats.chefWaits,
    );
  }
  const orders = (): Map<number, string> =>
    new Map(
      [...opening, ...d.events]
        .filter((e): e is Extract<GameEvent, { e: "orderNew" }> => e.e === "orderNew")
        .map((e) => [e.id, e.recipeId]),
    );
  return {
    d,
    crossings: (slot) => crossings.get(slot) ?? 0,
    onPlank: (slot) => onPlank.get(slot) ?? 0,
    cleanAtStart,
    orders,
    records,
  };
}

function ofKind<K extends GameEvent["e"]>(d: Driver, e: K): Extract<GameEvent, { e: K }>[] {
  return d.events.filter((x): x is Extract<GameEvent, { e: K }> => x.e === e);
}

function firstLevelWith(recipeId: string): LevelDef {
  const level = LEVELS.find((l) => l.menu.includes(recipeId));
  if (level === undefined) throw new Error(`no real level has ${recipeId} on its menu`);
  return level;
}

/**
 * The level with orders that wait twice as long. The orders of a team of 2 to 4 wait about a minute: too
 * short for one cook who does all the work of a dish alone, which is what these tests let one chef do.
 */
function unhurried(level: LevelDef): LevelDef {
  const slower = <P extends { deadlineMultiplier: number }>(p: P): P => ({
    ...p,
    deadlineMultiplier: 2 * p.deadlineMultiplier,
  });
  const { "1": one, "2": two, "3": three, "4": four } = level.profiles;
  const profiles = { "1": slower(one), "2": slower(two), "3": slower(three), "4": slower(four) };
  return { ...level, profiles };
}

function levelById(id: string): LevelDef {
  const level = LEVELS.find((l) => l.id === id);
  if (level === undefined) throw new Error(`no level ${id}`);
  return level;
}

/**
 * The accepted serve, scored by contracts §5.6: base is the recipe's base score; tip is tipFor(time
 * left) against the order as it was open before the serve tick; the multiplier is the combo before
 * the serve if the order was the oldest, else 1; total = base + tip × multiplier; and the match score
 * rose by exactly total in that tick.
 */
function expectScored(run: Run, serve: Extract<GameEvent, { e: "orderServed" }>): void {
  const recipeId = run.orders().get(serve.id);
  if (recipeId === undefined) throw new Error(`no orderNew for order ${serve.id}`);
  const t = run.d.eventTicks[run.d.events.indexOf(serve)] ?? -1;
  const before = run.records.get(t - 1);
  const after = run.records.get(t);
  if (before === undefined || after === undefined) throw new Error(`no records around tick ${t}`);
  const order = before.orders.find((o) => o.id === serve.id);
  if (order === undefined) throw new Error(`order ${serve.id} was not open before tick ${t}`);
  const tun = tuning();
  const left = order.expiresAtTick - t;
  const tip =
    left * 3 > order.durationTicks * 2
      ? tun.tipHigh
      : left * 3 > order.durationTicks
        ? tun.tipMid
        : tun.tipLow;
  const multiplier = before.orders[0]?.id === serve.id ? before.combo : 1;
  expect(serve.base).toBe(content().recipe(recipeId).baseScore);
  expect(serve.tip).toBe(tip);
  expect(serve.combo).toBe(multiplier);
  expect(serve.total).toBe(serve.base + serve.tip * serve.combo);
  expect(ofKind(run.d, "orderExpired").filter((_, i) => run.d.eventTicks[i] === t)).toEqual([]);
  expect(after.score - before.score).toBe(serve.total);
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
  expectScored(run, serve);
  expect(ofKind(d, "interactRejected").filter((e) => e.slot === 0)).toEqual([]);
  expect(ofKind(d, "dishRejected")).toEqual([]);
  expectFiresInBounds(d, "dish");
  expect(ofKind(d, "knockedOut")).toEqual([]);
  expect(d.refused).toEqual([]);
  expect(heldItem(d.state, 0)).toBeNull();

  // The dirty container comes back, is washed, and stands on the rack: no dish is missing.
  const { container } = content().recipe(recipeId);
  washReturned(d, 0, container);
  expect(ofKind(d, "washDone")).toHaveLength(1);
  for (const kind of ["plate", "bowl"] as const) {
    const racked = kind === container ? 1 : 0;
    expect(cleanDishes(d.state, kind), kind).toEqual({ all: run.cleanAtStart[kind], racked });
  }
  expect(burningWork(d.state)).toEqual([]);
  expect(ofKind(d, "interactRejected").filter((e) => e.slot === 0)).toEqual([]);
}

describe("every dish on a menu, by inputs on the first real level whose menu has it (2 players, seed 1)", () => {
  // Some stages only repeat dishes, so their own menus are cooked there as well: the last one of the
  // third chapter and all the stages with the mechanics of chapters 4 to 6.
  const repeats = [
    levelById("floating-restaurant"),
    ...chapterGroups(CHAPTERS, getLevel).withNewMechanics,
  ];
  const cases = [
    ...ON_MENU.map((recipeId) => ({ recipeId, level: firstLevelWith(recipeId) })).filter(
      (c) => !repeats.includes(c.level),
    ),
    ...repeats.flatMap((level) => level.menu.map((recipeId) => ({ recipeId, level }))),
  ].map((c) => ({ ...c, id: c.level.id }));

  it("covers every real level", () => {
    expect([...new Set(cases.map((c) => c.id))].sort()).toEqual(LEVELS.map((l) => l.id).sort());
  });

  it.each(cases)("$recipeId in $id", ({ recipeId, level }) => {
    const run = setup(withMenu(level, [recipeId]), 2, 1);
    cookServeWash(run, recipeId);
    if (level.environment.some((m) => m.id === "gangplank")) {
      expect(run.crossings(0)).toBeGreaterThan(0);
    }
  });
});

// The bot reads the same recipe data it cooks from, so this shows that every dish can be made, not
// that it is made of the right things: the table in game-content's recipes.test.ts pins that.
describe("every dish of the game, by inputs in the kitchen that has everything (1 player, seed 1)", () => {
  it.each(listRecipes().map((r) => r.id))("%s", (recipeId) => {
    cookServeWash(setup(withMenu(ALL_KITCHEN, [recipeId]), 1, 1), recipeId);
  });
});

describe("a finished smaller dish can grow into a larger one of the menu", () => {
  const SMALL = "banh-mi-pork";
  const LARGE = "banh-mi-pork-cucumber";

  /** One chef with one order open at a time, which the test chooses. */
  function kitchen() {
    const level = withMenu(ALL_KITCHEN, [SMALL, LARGE]);
    const one = { ...level.profiles["1"], maxActiveOrders: 1, deadlineMultiplier: 10 };
    const state = newMatch({
      level: { ...level, profiles: { ...level.profiles, "1": one } },
      slots: [0],
      seed: 1,
    });
    startPlaying(state);
    const d = createDriver(state);
    const at = (x: number, y: number): number => {
      const found = state.level.stations.find((s) => s.x === x && s.y === y);
      if (found === undefined) throw new Error(`no station at (${x},${y})`);
      return found.id;
    };
    const ofType = (type: string): number => {
      const found = state.level.stations.find((s) => s.type === type);
      if (found === undefined) throw new Error(`no ${type}`);
      return found.id;
    };
    const crate = (ingredient: string): number => {
      const found = state.level.stations.find((s) => s.crateIngredient === ingredient);
      if (found === undefined) throw new Error(`no crate of ${ingredient}`);
      return found.id;
    };
    const press = (station: number): void => useStation(d, 0, station, `station ${station}`);
    const counter = at(7, 4);
    const board = ofType("board");
    const grill = ofType("grill");
    const chop = (ingredient: string): void => {
      press(crate(ingredient));
      press(board);
      while (stationItem(state, board)?.state !== "chopped") d.holdPrep(0, 1);
      press(board);
    };
    const grillOn = (): void => {
      press(grill);
      d.until(() => stationItem(state, grill)?.state === "cooked", 1200);
      press(grill);
    };
    /** Puts a plate with grilled bread and grilled pork on the counter. */
    const porkBanhMi = (): void => {
      press(ofType("plate-stack"));
      press(counter);
      press(crate("bread"));
      grillOn();
      press(counter);
      chop("pork");
      grillOn();
      press(counter);
    };
    const order = (recipeId: string): void => {
      const [open] = state.orders;
      if (open === undefined) throw new Error("no open order");
      open.recipeId = recipeId;
    };
    /** Takes the plate from the counter to the hatch; returns what the window said. */
    const serve = (): GameEvent["e"][] => {
      const from = d.events.length;
      press(ofType("serving-window"));
      return d.events.slice(from).map((e) => e.e);
    };
    return { state, d, press, counter, chop, porkBanhMi, order, serve };
  }

  /** The window turned the plate down: the chef still holds it and nothing was lost. */
  function expectRefused(k: ReturnType<typeof kitchen>): void {
    const plate = heldItem(k.state, 0);
    const score = k.state.scoring.score;
    const events = k.serve();
    expect(events).toContain("dishRejected");
    expect(events).not.toContain("orderServed");
    expect(heldItem(k.state, 0)).toBe(plate);
    expect(plate).not.toBeNull();
    expect(k.state.scoring.score).toBe(score);
  }

  it("serves the small dish to its own order and not to the larger one", () => {
    const k = kitchen();
    k.porkBanhMi();
    k.press(k.counter);
    k.order(LARGE);
    expectRefused(k);
    k.order(SMALL);
    expect(k.serve()).toContain("orderServed");
    expect(heldItem(k.state, 0)).toBeNull();
    expect(ofKind(k.d, "orderExpired")).toEqual([]);
  });

  it("takes the cucumber onto the finished small dish, which then fills only the larger order", () => {
    const k = kitchen();
    k.porkBanhMi();
    k.chop("cucumber");
    k.press(k.counter);
    k.press(k.counter);
    k.order(SMALL);
    expectRefused(k);
    k.order(LARGE);
    expect(k.serve()).toContain("orderServed");
    expect(ofKind(k.d, "interactRejected")).toEqual([]);
    expect(ofKind(k.d, "orderExpired")).toEqual([]);
  });
});

describe("the real levels but for longer deadlines, one cook, the other chefs removed", () => {
  const CASES: readonly { levelId: string; players: PlayerCount; seed: number }[] = [
    { levelId: "starter-kitchen", players: 2, seed: 1 },
    { levelId: "starter-kitchen", players: 3, seed: 2 },
    { levelId: "starter-kitchen", players: 4, seed: 6 },
    { levelId: "night-market", players: 2, seed: 1 },
    { levelId: "night-market", players: 3, seed: 1 },
    { levelId: "night-market", players: 4, seed: 7 },
    { levelId: "floating-restaurant", players: 2, seed: 1 },
    { levelId: "floating-restaurant", players: 3, seed: 2 },
    { levelId: "floating-restaurant", players: 4, seed: 1 },
    ...["rush-hour", "above-the-clouds", "crater-kitchen"].flatMap((levelId) =>
      ([2, 3, 4] as const).map((players) => ({ levelId, players, seed: 1 })),
    ),
  ];
  it.each(CASES)("$levelId, $players players, seed $seed: cooks what order 1 asks for", (c) => {
    const level = unhurried(levelById(c.levelId));
    const run = setup(level, c.players, c.seed);
    expect(run.d.state.profile).toEqual(level.profiles[`${c.players}`]);
    expect(run.d.state.menu.map((r) => r.id)).toEqual(level.menu);
    const first = run.d.state.orders[0];
    if (first === undefined) throw new Error("no order at the start of play");
    cookServeWash(run, first.recipeId);
    if (level.environment.some((m) => m.id === "gangplank")) {
      expect(run.crossings(0)).toBeGreaterThan(0);
    }
  });
});

describe("the real levels but for longer deadlines, with 3 and 4 chefs present (the others idle and step aside)", () => {
  // Floating Restaurant: one idle chef stands on the west landing of the gangplank, the cook's only
  // way between the decks. No spawn tile is the only access of a station any more (spawnAccess.test.ts
  // in game-content), so on the other levels one idle chef walks to the one tile the plate stack
  // (and the trash or the dirty return) is used from: a pocket tile the cook has to wait for.
  const POSTS: Record<string, Partial<Record<Slot, TilePos>>> = {
    "floating-restaurant": { 2: { x: 7, y: 5 } },
    // The tile of the bowls, plates or, at the moving gangplank, the sink.
    "twin-decks": { 2: { x: 14, y: 7 } },
    "moving-plank": { 2: { x: 3, y: 8 } },
    "boiling-deck": { 1: { x: 13, y: 5 } },
    "slow-simmer": { 1: { x: 10, y: 3 } },
    "wide-water": { 2: { x: 3, y: 2 } },
    "dinner-rush": { 2: { x: 9, y: 2 } },
    "first-grill": { 2: { x: 9, y: 2 } },
    "frying-corner": { 2: { x: 8, y: 2 } },
    "starter-kitchen": { 2: { x: 2, y: 7 } },
    // The only tile the bowls are used from.
    "pho-stall": { 2: { x: 10, y: 3 } },
    "steam-corner": { 2: { x: 5, y: 7 } },
    // The middle gap between the lanes. Nobody can step aside here, so the cook goes round by an end.
    "narrow-alley": { 2: { x: 8, y: 3 } },
    "busy-stalls": { 2: { x: 6, y: 2 } },
    // Slot 1, not 2: an idler of slot 2 on (2,8) waits on the cook in the one-tile column-2 corridor (the
    // helper steps aside to the nearest tile with floor on all four sides, which is far from here).
    "night-market": { 1: { x: 2, y: 8 } },
    // Chapters 4 to 6: the tile of the bowls, the plates or the hatch. On the levels without an entry the
    // others are in the cook's way at their spawns.
    "street-corner": { 2: { x: 5, y: 6 } },
    "crowded-pavement": { 2: { x: 11, y: 8 } },
    "rush-hour": { 1: { x: 10, y: 8 } },
    "first-flight": { 2: { x: 13, y: 2 } },
    "two-planks": { 2: { x: 14, y: 5 } },
    "paper-windmill": { 2: { x: 12, y: 4 } },
    "warm-ground": { 2: { x: 5, y: 7 } },
    "hot-stones": { 2: { x: 10, y: 8 } },
    "lava-river": { 2: { x: 10, y: 8 } },
    "crater-kitchen": { 2: { x: 9, y: 8 } },
  };
  // With seed 1 the embers of lava-river for 3 or 4 chefs are more than one cook can put out: no dish at all.
  const seedOf = (id: string): number => (id === "lava-river" ? 2 : 1);
  const CASES: readonly { levelId: string; players: 3 | 4; seed: number }[] = LEVELS.flatMap((l) =>
    ([3, 4] as const).map((players) => ({ levelId: l.id, players, seed: seedOf(l.id) })),
  );
  it.each(CASES)("$levelId, $players players: the cook waits for or walks round them", (c) => {
    const level = unhurried(levelById(c.levelId));
    const run = setup(level, c.players, c.seed, { keep: true, posts: POSTS[c.levelId] ?? {} });
    const first = run.d.state.orders[0];
    if (first === undefined) throw new Error("no order at the start of play");
    cookServeWash(run, first.recipeId);
    const { navStats, state } = run.d;
    expect(state.players.map((p) => p.present)).toEqual(
      ALL_SLOTS.slice(0, c.players).map(() => true),
    );
    expect(navStats.chefWaits + navStats.detours).toBeGreaterThan(0);
    expect(navStats.pushThroughs).toBe(0);
    expect(run.d.refused).toEqual([]);
  });
});

describe("two chefs working together on the Floating Restaurant (2 players, real profile)", () => {
  it.each(["ramen", "curry-rice", "spring-rolls"])(
    "%s: the supplier passes over the middle counters, the cook cooks and serves; nobody crosses",
    (recipeId) => {
      const level = withMenu(levelById("floating-restaurant"), [recipeId]);
      const run = setup(level, 2, 1, { keep: true, scripted: [1] });
      const { d } = run;
      const pass = passCounters(d.state, 0, 1);
      expect(pass.length).toBeGreaterThan(0);
      const ids = pass.map((s) => s.id);
      runRoles(d, { 0: supplier(d, 0, recipeId, ids), 1: cook(d, 1, recipeId, ids) }, 6000);
      const served = ofKind(d, "orderServed");
      expect(served).toEqual([expect.objectContaining({ slot: 1 })]);
      const [serve] = served;
      if (serve === undefined) throw new Error("not served");
      expect(run.orders().get(serve.id)).toBe(recipeId);
      expectScored(run, serve);
      expect(ofKind(d, "interactRejected")).toEqual([]);
      expect(ofKind(d, "burnt")).toEqual([]);
      // Every component reached the cook from the supplier's hands (over a pass counter).
      const pickups = d.events.flatMap((e) => (e.e === "pickup" ? [e] : []));
      const supplied = new Set(pickups.filter((e) => e.slot === 0).map((e) => e.itemId));
      const handedOver = pickups.filter((e) => e.slot === 1 && supplied.has(e.itemId));
      expect(handedOver).toHaveLength(content().recipe(recipeId).components.length);
      expect([run.crossings(0), run.crossings(1), run.onPlank(0), run.onPlank(1)]).toEqual([
        0, 0, 0, 0,
      ]);
      expect(d.refused).toEqual([]);
    },
  );
});

describe("the gangplank", () => {
  it("ramen started while the plank is retracted: the chef waits for it to extend, then crosses", () => {
    const level = withMenu(levelById("floating-restaurant"), ["ramen"]);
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
    expect(run.crossings(0)).toBeGreaterThan(0);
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

describe("wrong dishes are refused with the contract's reason (starter-kitchen, carrot fried rice)", () => {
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
  const LEVEL = withMenu(firstLevelWith("fried-rice-carrot"), ["fried-rice-carrot"]);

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
    cookAndServe(d, 0, "fried-rice-carrot");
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

  it("a dish burnt by a fire on its counter is refused at the window (dishRejected)", () => {
    const { d } = setup(LEVEL, 2, 1);
    const S = (p: [number, number]) => at(d, p[0], p[1]);
    const BY_THE_POT: [number, number] = [12, 2]; // the counter next to the pot's stove
    useStation(d, 0, S(PLATES), "take a plate");
    useStation(d, 0, S(BY_THE_POT), "put the plate by the pot");
    useStation(d, 0, S(CARROT), "take a carrot");
    useStation(d, 0, S(BOARD), "put the carrot on the board");
    d.holdPrep(0, 200);
    useStation(d, 0, S(BOARD), "take the chopped carrot");
    useStation(d, 0, S(BY_THE_POT), "add the chopped carrot");
    // Rice left in the pot burns, the stove catches fire, and the fire spreads until it reaches the plate.
    useStation(d, 0, S(RICE), "take rice");
    useStation(d, 0, S(POT), "rice into the pot");
    const plate = stationItem(d.state, S(BY_THE_POT));
    if (plate === null) throw new Error("no plate");
    d.until(() => d.state.items.get(plate.contents[0] ?? -1)?.state === "burnt", 6000);
    expect(d.state.level.stations[S(BY_THE_POT) - 1]?.fire).not.toBeNull();
    useStation(d, 0, S(BY_THE_POT), "take the burnt dish off the burning counter");
    const open = d.state.orders.map((o) => o.id);
    d.walkToStation(0, S(WINDOW));
    const before = d.events.length;
    d.interact(0);
    expect(d.events.slice(before)).toEqual([{ e: "dishRejected", slot: 0 }]);
    expect(d.state.orders.map((o) => o.id)).toEqual(open);
    expect(d.state.scoring.score).toBe(0);
  });
});

describe("the wrong vessel is refused (night-market, spring rolls)", () => {
  it("shrimp in the pot and rice noodles in the steamer: cannot_process", () => {
    const { d } = setup(withMenu(firstLevelWith("spring-rolls"), ["spring-rolls"]), 2, 1);
    const POT = at(d, 9, 3);
    const STEAMER = at(d, 11, 3);
    expect(stationItem(d.state, POT)?.def).toBe("pot");
    expect(stationItem(d.state, STEAMER)?.def).toBe("steamer");
    useStation(d, 0, at(d, 1, 5), "take shrimp");
    expectRejected(d, POT, "cannot_process");
    useStation(d, 0, STEAMER, "shrimp into the steamer");
    useStation(d, 0, at(d, 13, 1), "take rice noodles");
    expectRejected(d, STEAMER, "cannot_process");
    useStation(d, 0, POT, "rice noodles into the pot");
    expect(stationItem(d.state, STEAMER)?.contents).toHaveLength(1);
    expect(stationItem(d.state, POT)?.contents).toHaveLength(1);
  });
});

describe("a washed container is used again (night-market, pho bo, 2 bowls)", () => {
  it("serves two pho bo, the second in the bowl washed after the first", () => {
    const level = unhurried(withMenu(levelById("night-market"), ["pho-bo"]));
    const two = { ...level.profiles["2"], bowlCount: 2 };
    const run = setup({ ...level, profiles: { ...level.profiles, "2": two } }, 2, 1);
    const { d } = run;
    const bowls = at(d, 14, 8);
    expect(d.state.level.stations[bowls - 1]?.clean).toBe(2);
    // Park one bowl on a counter, so the stack runs dry after the first dish.
    useStation(d, 0, bowls, "take a bowl to park");
    useStation(d, 0, at(d, 3, 5), "park the bowl");
    cookAndServe(d, 0, "pho-bo");
    expect(d.state.level.stations[bowls - 1]?.clean).toBe(0);
    washReturned(d, 0, "bowl");
    expect(d.state.level.stations[bowls - 1]?.clean).toBe(0);
    expect(cleanDishes(d.state, "bowl")).toEqual({ all: 1, racked: 1 });
    cookAndServe(d, 0, "pho-bo");
    expect(cleanDishes(d.state, "bowl")).toEqual({ all: 0, racked: 0 });
    expect(d.state.level.stations[bowls - 1]?.clean).toBe(0);
    const served = ofKind(d, "orderServed");
    expect(served).toHaveLength(2);
    for (const serve of served) expectScored(run, serve);
    // The second serve was of the oldest order again: the combo multiplier went up to 2.
    expect(served.map((e) => e.combo)).toEqual([1, 2]);
    expect(ofKind(d, "interactRejected").filter((e) => e.slot === 0)).toEqual([]);
    expect(ofKind(d, "burnt")).toEqual([]);
    expect(d.state.scoring.score).toBeGreaterThan(0);
  });
});
