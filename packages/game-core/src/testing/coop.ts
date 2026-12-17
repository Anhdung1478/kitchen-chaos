// Two scripted chefs in the same ticks (core Task 27): the Floating Restaurant's intended play. A
// supplier on the crate deck takes, chops and passes ingredients over the pass-through counters; a
// cook on the stove deck cooks, assembles and serves; neither crosses the gangplank. A role is a
// generator yielding one input per tick, and runRoles steps every role together through the driver.
// Game data comes from content() only. Never imported by non-test source.
import type { CookwareId, RecipeComponent } from "@kc/game-content";
import type { GameEvent, InputMsg } from "@kc/shared";
import { content, ticks, transitionFor } from "../content";
import { buildInteractView } from "../interaction";
import { contentsOf, heldItem, stationItem, type Item } from "../items";
import type { StationInstance, TilePos } from "../level";
import { getPlayer, type MatchState, type Slot } from "../match";
import { createNavigator, type Driver } from "./driver";
import { accessOnDeck, cheapest, createDistances, deckOf, placeable, routeOf } from "./kitchenMap";

export type StepInput = Partial<Omit<InputMsg, "seq">>;
/** One input per tick; a role reads the live state between ticks. */
export type Role = Generator<StepInput, void, void>;

const WAIT_MARGIN = 600;
const WALK_TICKS = 1200;
/** walkToStation's facing input, as in the driver. */
const FACE_NUDGE = 0.05;

/** Steps every role together, one input each per tick, until all are done. Throws after maxTicks. */
export function runRoles(d: Driver, roles: Partial<Record<Slot, Role>>, maxTicks: number): void {
  const active = new Map<Slot, Role>();
  for (const slot of [0, 1, 2, 3] as const) {
    const role = roles[slot];
    if (role !== undefined) active.set(slot, role);
  }
  for (let n = 0; ; n++) {
    const inputs: Partial<Record<Slot, StepInput>> = {};
    for (const [slot, role] of active) {
      const r = role.next();
      if (r.done === true) active.delete(slot);
      else inputs[slot] = r.value;
    }
    if (active.size === 0) return;
    if (n >= maxTicks)
      throw new Error(`runRoles: not done within ${maxTicks} ticks (tick ${d.state.tick})`);
    d.step(inputs);
  }
}

/** A chef's deck and the stations it can use from there, each with its access tile on that deck. */
interface Deck {
  slot: Slot;
  tiles: ReadonlySet<number>;
  tileFor(s: StationInstance): TilePos | null;
}

function deckFor(state: MatchState, slot: Slot): Deck {
  const p = getPlayer(state, slot);
  if (p === null) throw new Error(`coop: no chef in slot ${slot}`);
  const tiles = deckOf(state, { x: Math.floor(p.body.x), y: Math.floor(p.body.y) });
  return { slot, tiles, tileFor: (s) => accessOnDeck(state, s, tiles) };
}

/** Counters reachable from both decks (and not next to a dynamic tile): where the two chefs hand over. */
export function passCounters(state: MatchState, a: Slot, b: Slot): StationInstance[] {
  const da = deckFor(state, a);
  const db = deckFor(state, b);
  return state.level.stations.filter(
    (s) =>
      s.type === "counter" &&
      s.itemId === null &&
      placeable(state, s) &&
      da.tileFor(s) !== null &&
      db.tileFor(s) !== null,
  );
}

// ---- moves -------------------------------------------------------------------------------------

function* walkTo(d: Driver, slot: Slot, to: TilePos, what: string): Role {
  const nav = createNavigator(d.state, slot, to.x, to.y, { avoidChefs: true });
  for (let n = 0; ; n++) {
    const move = nav.next();
    if (move === "arrived") return;
    if (n >= WALK_TICKS) throw new Error(`${what}: slot ${slot} did not reach (${to.x}, ${to.y})`);
    yield move === "blocked" ? {} : move;
  }
}

/** Walks to the station's access tile on the deck, faces it, presses E; throws on a rejection. */
function* press(d: Driver, deck: Deck, s: StationInstance, what: string): Role {
  const tile = deck.tileFor(s);
  if (tile === null) throw new Error(`${what}: station ${s.id} is not reachable from the deck`);
  yield* walkTo(d, deck.slot, tile, what);
  const p = getPlayer(d.state, deck.slot);
  if (p === null) throw new Error(`${what}: no chef`);
  const dx = s.x + 0.5 - p.body.x;
  const dy = s.y + 0.5 - p.body.y;
  const len = Math.sqrt(dx * dx + dy * dy);
  yield { mx: (dx / len) * FACE_NUDGE, my: (dy / len) * FACE_NUDGE };
  yield {};
  const target = buildInteractView(d.state, deck.slot).target;
  if (target?.kind !== "station" || target.station.id !== s.id) {
    throw new Error(`${what}: slot ${deck.slot} does not target station ${s.id}`);
  }
  const before = d.events.length;
  yield { interact: true };
  const rejected = d.events
    .slice(before)
    .find(
      (e): e is Extract<GameEvent, { e: "interactRejected" }> =>
        e.e === "interactRejected" && e.slot === deck.slot,
    );
  if (rejected !== undefined) {
    throw new Error(
      `${what}: E at station ${s.id} rejected (${rejected.reason}) at tick ${d.state.tick}`,
    );
  }
}

function* waitFor(d: Driver, pred: () => boolean, maxTicks: number, what: string): Role {
  for (let n = 0; !pred(); n++) {
    if (n >= maxTicks)
      throw new Error(`${what}: not done within ${maxTicks} ticks (tick ${d.state.tick})`);
    yield {};
  }
}

function station(state: MatchState, id: number): StationInstance {
  const s = state.level.stations[id - 1];
  if (s?.id !== id) throw new Error(`coop: no station ${id}`);
  return s;
}

// ---- the roles ---------------------------------------------------------------------------------

/**
 * Takes every component of the recipe from its crate on the supplier's deck, chops it on a board there
 * when its route needs it, and puts it on a free pass counter, in recipe order.
 */
export function* supplier(d: Driver, slot: Slot, recipeId: string, pass: readonly number[]): Role {
  const state = d.state;
  const deck = deckFor(state, slot);
  const dist = createDistances(state);
  const first = pass[0];
  if (first === undefined) throw new Error(`supplier: no pass counter`);
  for (const c of content().recipe(recipeId).components) {
    const what = `supplier: ${c.ingredient}`;
    const route = routeOf(recipeId, c, state);
    const crate = cheapest(
      state.level.stations.filter(
        (s) => s.type === "crate" && s.crateIngredient === c.ingredient && deck.tileFor(s) !== null,
      ),
      (s) => dist(s.id, first),
    );
    if (crate === null) throw new Error(`${what}: no crate on the supplier's deck`);
    yield* press(d, deck, crate, `${what}: take`);
    if (route.chop) {
      const board = cheapest(
        state.level.stations.filter(
          (s) => s.type === "board" && s.itemId === null && deck.tileFor(s) !== null,
        ),
        (s) => dist(crate.id, s.id),
      );
      if (board === null) throw new Error(`${what}: no free board on the supplier's deck`);
      yield* press(d, deck, board, `${what}: put on board ${board.id}`);
      const seconds =
        transitionFor(content().ingredient(c.ingredient), "raw", "chop")?.seconds ?? 0;
      for (let n = 0; stationItem(state, board.id)?.state !== "chopped"; n++) {
        if (n >= ticks(seconds) + WAIT_MARGIN) throw new Error(`${what}: chop`);
        yield { prep: true };
      }
      yield* press(d, deck, board, `${what}: pick up from board ${board.id}`);
    }
    yield* waitFor(
      d,
      () => pass.some((id) => stationItem(state, id) === null),
      WAIT_MARGIN * 4,
      `${what}: a free pass counter`,
    );
    const free = pass.find((id) => stationItem(state, id) === null);
    if (free === undefined) throw new Error(`${what}: no free pass counter`);
    yield* press(d, deck, station(state, free), `${what}: pass over counter ${free}`);
  }
}

/** The raw or chopped state a component is passed in. */
function passedState(recipeId: string, c: RecipeComponent, state: MatchState): "raw" | "chopped" {
  return routeOf(recipeId, c, state).chop ? "chopped" : "raw";
}

function doneOn(state: MatchState, vessel: Item, stove: number): boolean {
  if (vessel.loc.kind !== "onStation" || vessel.loc.stationId !== stove) return false;
  const inside = contentsOf(state, vessel);
  return inside.length > 0 && inside.every((i) => i.state === "cooked");
}

/**
 * Takes a clean container to the free counter nearest the serving window on the cook's deck, then takes
 * each passed ingredient off the pass counters: into cookware of the component's method on a stove of
 * its deck (assigned in arrival order up to capacity), or onto the container when used as is. Pours
 * each cookware when it is done, then serves. Grilled components are not handled.
 */
export function* cook(d: Driver, slot: Slot, recipeId: string, pass: readonly number[]): Role {
  const state = d.state;
  const recipe = content().recipe(recipeId);
  const deck = deckFor(state, slot);
  const dist = createDistances(state);
  const onDeck = (type: string) =>
    state.level.stations.filter((s) => s.type === type && deck.tileFor(s) !== null);
  const stackType = recipe.container === "plate" ? "plate-stack" : "bowl-stack";
  const stack = onDeck(stackType).find((s) => s.clean > 0);
  if (stack === undefined)
    throw new Error(`cook: no ${stackType} with a clean ${recipe.container}`);
  const hatches = onDeck("serving-window");
  const counter = cheapest(
    onDeck("counter").filter(
      (s) => s.itemId === null && placeable(state, s) && !pass.includes(s.id),
    ),
    (s) => Math.min(Infinity, ...hatches.map((h) => dist(s.id, h.id))),
  );
  if (counter === null) throw new Error("cook: no free counter on the cook's deck");
  const hatch = cheapest(hatches, (h) => dist(counter.id, h.id));
  if (hatch === null) throw new Error("cook: no serving hatch on the cook's deck");

  yield* press(d, deck, stack, `cook: take a ${recipe.container}`);
  yield* press(d, deck, counter, `cook: put the ${recipe.container} down`);

  const remaining = [...recipe.components];
  const used: { vessel: Item; stove: number }[] = [];
  let longest = 0;
  for (let k = 0; k < recipe.components.length; k++) {
    yield* waitFor(
      d,
      () => pass.some((id) => stationItem(state, id) !== null),
      WAIT_MARGIN * 4,
      "cook: an ingredient on a pass counter",
    );
    const from = pass.find((id) => stationItem(state, id) !== null);
    if (from === undefined) throw new Error("cook: nothing passed");
    yield* press(d, deck, station(state, from), `cook: take from pass counter ${from}`);
    const held = heldItem(state, slot);
    const index = remaining.findIndex(
      (c) => c.ingredient === held?.def && passedState(recipeId, c, state) === held.state,
    );
    const c = remaining[index];
    if (held === null || c === undefined)
      throw new Error(`cook: ${held?.def ?? "nothing"} fits no component`);
    remaining.splice(index, 1);
    const what = `cook: ${c.ingredient}`;
    if (c.state !== "cooked") {
      yield* press(d, deck, counter, `${what}: add`);
      continue;
    }
    if (c.method === "grill") throw new Error(`${what}: grilling is not handled by the coop cook`);
    longest = Math.max(longest, ticks(routeOf(recipeId, c, state).cookSeconds));
    const stove = onDeck("stove").find((s) => {
      const v = stationItem(state, s.id);
      if (v?.kind !== "cookware") return false;
      const def = content().cookware(v.def as CookwareId);
      return def.method === c.method && v.contents.length < def.capacity;
    });
    const vessel = stove === undefined ? null : stationItem(state, stove.id);
    if (stove === undefined || vessel === null)
      throw new Error(`${what}: no cookware to ${c.method} in`);
    yield* press(d, deck, stove, `${what}: into the ${vessel.def} on stove ${stove.id}`);
    if (!used.some((u) => u.vessel === vessel)) used.push({ vessel, stove: stove.id });
  }

  while (used.length > 0) {
    yield* waitFor(
      d,
      () => used.some((u) => doneOn(state, u.vessel, u.stove)),
      longest + WAIT_MARGIN,
      "cook: cooking",
    );
    const index = used.findIndex((u) => doneOn(state, u.vessel, u.stove));
    const u = used[index];
    if (u === undefined) throw new Error("cook: nothing done");
    used.splice(index, 1);
    const s = station(state, u.stove);
    yield* press(d, deck, s, `cook: pick up the ${u.vessel.def}`);
    yield* press(d, deck, counter, `cook: pour the ${u.vessel.def}`);
    yield* press(d, deck, s, `cook: put the ${u.vessel.def} back`);
  }
  yield* press(d, deck, counter, "cook: pick up the dish");
  const before = d.events.length;
  yield* press(d, deck, hatch, "cook: serve");
  if (!d.events.slice(before).some((e) => e.e === "orderServed" && e.slot === slot)) {
    throw new Error(`cook: the ${recipeId} was not accepted (tick ${d.state.tick})`);
  }
}
