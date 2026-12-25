// Throwing and catching (contracts §3.9, §5.7, O-19, G6, G8): Q launches a held ingredient, and every
// tick each flying item moves one step (flight.ts) until a chef or a station takes it. What nothing
// takes goes to a free counter on the side where it ended, never onto the floor.
import type { StationType } from "@kc/game-content";
import { TICK_RATE, type GameEvent } from "@kc/shared";
import { tuning } from "../content";
import {
  contentsOf,
  getItem,
  heldItem,
  moveItem,
  playerOf,
  putOnNearestCounter,
  stationItem,
  type Item,
  type ItemLocation,
  type Way,
} from "../items";
import { isFirmFloor, isWalkableTile, walkFrom, type TilePos } from "../level";
import type { MatchState, Slot } from "../match";
import { facingVector } from "../physics";
import { canChop, canGrill, cookwareRejects } from "../processing";
import { addIngredientToCookware } from "./apply";
import { advanceFlight, flightEnd, type Catcher } from "./flight";

type Flight = Extract<ItemLocation, { kind: "flying" }>;

const SLOTS: readonly Slot[] = [0, 1, 2, 3];

/** Q for one input: starts a flight or emits interactRejected("not_throwable"). */
export function resolveThrow(state: MatchState, slot: Slot, events: GameEvent[]): void {
  const p = playerOf(state, slot);
  const item = heldItem(state, slot);
  if (p === null || item === null || item.kind !== "ingredient" || item.contents.length > 0) {
    events.push({ e: "interactRejected", slot, reason: "not_throwable" });
    return;
  }
  const dir = facingVector(p.body.facing);
  moveItem(state, item.id, {
    kind: "flying",
    x: p.body.x,
    y: p.body.y,
    dirX: dir.x,
    dirY: dir.y,
    travelled: 0,
    thrower: slot,
  });
  item.lastHandler = slot;
  events.push({ e: "throw", slot, itemId: item.id });
  p.stats.itemsThrown += 1;
}

/** What a throw needs to know of a station; the prompt fills it from the snapshot. */
export interface ReceivingStation {
  type: StationType;
  onFire: boolean;
  item: (Pick<Item, "kind" | "def"> & { contents: readonly Pick<Item, "state">[] }) | null;
}

/** Does this station take a thrown ingredient (empty counter/crate top, board/grill that accepts it, cookware on it that accepts it, not burning)? */
// Mirrors the E rules 9 (an empty station that holds items) and 10 (an ingredient into cookware) in
// rules.ts, with one deliberate difference: a container (plate, bowl) on a station never receives a
// thrown ingredient (O-19), although E can add an ingredient to it.
export function receivesThrown(
  station: ReceivingStation,
  ingredient: Pick<Item, "kind" | "def" | "state">,
): boolean {
  if (station.onFire) return false;
  const top = station.item;
  if (top === null) {
    switch (station.type) {
      case "counter":
      case "crate":
        return true;
      case "board":
        return canChop(ingredient);
      case "grill":
        return canGrill(ingredient);
      default:
        return false;
    }
  }
  return top.kind === "cookware" && cookwareRejects(top, top.contents, ingredient) === null;
}

/** receivesThrown for a station and an item of the match. */
export function canReceiveThrown(
  state: MatchState,
  stationId: number,
  ingredientId: number,
): boolean {
  const s = state.level.stations[stationId - 1];
  if (s === undefined || s.id !== stationId) return false;
  const top = stationItem(state, stationId);
  const item =
    top === null ? null : { kind: top.kind, def: top.def, contents: contentsOf(state, top) };
  return receivesThrown(
    { type: s.type, onFire: s.fire !== null, item },
    getItem(state, ingredientId),
  );
}

/** The chefs who could catch what `thrower` threw. */
function catchersOf(state: MatchState, thrower: Slot): Catcher[] {
  const out: Catcher[] = [];
  for (const slot of SLOTS) {
    if (slot === thrower) continue;
    const p = playerOf(state, slot);
    if (p === null || !p.present || !p.connected || p.heldItemId !== null) continue;
    if (p.outUntilTick !== null) continue;
    out.push({ slot, x: p.body.x, y: p.body.y, facing: p.body.facing });
  }
  return out;
}

/** The last tile the flight passed that `accepts`, or null. */
function lastTile(flight: Flight, accepts: (x: number, y: number) => boolean): TilePos | null {
  const step = tuning().throwSpeed / TICK_RATE;
  const passed = Math.ceil(flight.travelled / step);
  for (let i = 0; i <= passed; i++) {
    const back = Math.min(flight.travelled, i * step);
    const x = Math.floor(flight.x - flight.dirX * back);
    const y = Math.floor(flight.y - flight.dirY * back);
    if (accepts(x, y)) return { x, y };
  }
  return null;
}

/**
 * A miss does not cross water, sky or a road: it goes to the counter with the shortest walk from the last
 * floor its flight passed over (else from the thrower), on that side. When none is free there, to the one
 * a chef could walk to from there as the kitchen is now, over a plank or a road.
 */
function* waysOfMiss(state: MatchState, flight: Flight): Generator<Way> {
  const { level } = state;
  const body = playerOf(state, flight.thrower)?.body;
  const chef = body === undefined ? null : { x: Math.floor(body.x), y: Math.floor(body.y) };
  const isFirm = (x: number, y: number): boolean => isFirmFloor(level, x, y);
  const isOpen = (x: number, y: number): boolean => isWalkableTile(level, x, y);
  const floor = lastTile(flight, isFirm) ?? (chef !== null && isFirm(chef.x, chef.y) ? chef : null);
  if (floor !== null) yield walkFrom(level, floor, isFirm);
  const open = lastTile(flight, isOpen) ?? chef;
  if (open !== null) yield walkFrom(level, open, isOpen);
}

/** One tick of one flying item (§5.7). */
function stepFlight(state: MatchState, item: Item, prev: Flight, events: GameEvent[]): void {
  const flight: Flight = { ...prev, ...advanceFlight(prev) };
  item.loc = flight; // a flight has no index entry; the item stays where it is in the store
  const end = flightEnd(prev, flight, {
    level: state.level,
    catchers: catchersOf(state, flight.thrower),
    receives: (stationId) => canReceiveThrown(state, stationId, item.id),
  });
  if (end === null) return;
  switch (end.by) {
    case "chef":
      moveItem(state, item.id, { kind: "held", slot: end.slot });
      item.lastHandler = end.slot;
      events.push({ e: "catch", slot: end.slot, itemId: item.id });
      return;
    case "station": {
      const top = stationItem(state, end.stationId);
      if (top !== null) {
        addIngredientToCookware(state, item.id, top.id, flight.thrower);
      } else {
        moveItem(state, item.id, { kind: "onStation", stationId: end.stationId });
        item.lastHandler = flight.thrower;
      }
      events.push({ e: "place", slot: flight.thrower, itemId: item.id });
      return;
    }
    case "miss":
      putOnNearestCounter(
        state,
        item.id,
        flight,
        flight.thrower,
        events,
        waysOfMiss(state, flight),
      );
  }
}

/** Advances every flying item one tick (§5.7), in item id order. */
export function stepFlights(state: MatchState, events: GameEvent[]): void {
  const ids: number[] = [];
  for (const item of state.items.values()) if (item.loc.kind === "flying") ids.push(item.id);
  ids.sort((a, b) => a - b);
  for (const id of ids) {
    const item = state.items.get(id);
    if (item === undefined || item.loc.kind !== "flying") continue;
    stepFlight(state, item, item.loc, events);
  }
}
