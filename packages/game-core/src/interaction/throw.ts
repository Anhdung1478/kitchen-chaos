// Throwing and catching (contracts §3.9, §5.7, O-19, G6, G8): Q launches a held ingredient, and every
// tick each flying item moves one step and then, in this order, is caught by a chef, lands on (or in)
// a station on its tile, stops at a wall, or reaches its range over water or floor.
import type { GameEvent } from "@kc/shared";
import { TICK_RATE } from "@kc/shared";
import { tuning } from "../content";
import {
  contentsOf,
  findFreeFloorTile,
  getItem,
  heldItem,
  isFreeFloorTile,
  loseToWater,
  moveItem,
  playerOf,
  stationItem,
  type Item,
  type ItemLocation,
} from "../items";
import { isWalkableTile, stationAt, type TilePos } from "../level";
import type { MatchState, Slot } from "../match";
import { facingVector } from "../physics";
import { canChop, canGrill, cookwareRejects } from "../processing";
import { addIngredientToCookware } from "./apply";

type Flight = Extract<ItemLocation, { kind: "flying" }>;

/** Tolerance of the catch cone test (`cos ≥ cos(limit) − 1e-9`), as in targeting. */
const CONE_EPS = 1e-9;
const SLOTS: readonly Slot[] = [0, 1, 2, 3];

/** cos of an angle in degrees as a Taylor series (only + - * /): identical on every engine. */
function cosOfDegrees(deg: number): number {
  const x = (deg * Math.PI) / 180;
  const x2 = x * x;
  let term = 1;
  let sum = 1;
  for (let k = 1; k <= 16; k++) {
    term = (-term * x2) / ((2 * k - 1) * (2 * k));
    sum += term;
  }
  return sum;
}

/** Q for one input: starts a flight or emits interactRejected("not_throwable"). */
export function resolveThrow(state: MatchState, slot: Slot, events: GameEvent[]): void {
  const p = playerOf(state, slot);
  const item = heldItem(state, slot);
  if (p === null || item === null || item.kind !== "ingredient") {
    events.push({ e: "interactRejected", slot, reason: "not_throwable" });
    return;
  }
  const tx = Math.floor(p.body.x);
  const ty = Math.floor(p.body.y);
  const dir = facingVector(p.body.facing);
  moveItem(state, item.id, {
    kind: "flying",
    x: p.body.x,
    y: p.body.y,
    dirX: dir.x,
    dirY: dir.y,
    travelled: 0,
    thrower: slot,
    lastFreeTile: isFreeFloorTile(state, tx, ty) ? { x: tx, y: ty } : null,
  });
  item.lastHandler = slot;
  events.push({ e: "throw", slot, itemId: item.id });
  p.stats.itemsThrown += 1;
}

/** Can this station receive a thrown ingredient (empty counter/crate top, board/grill that accepts it, cookware on it that accepts it, not burning)? */
// Mirrors the E rules 9 (an empty station that holds items) and 10 (an ingredient into cookware) in
// rules.ts, with one deliberate difference: a container (plate, bowl) on a station never receives a
// thrown ingredient (O-19), although E can add an ingredient to it.
export function canReceiveThrown(
  state: MatchState,
  stationId: number,
  ingredientId: number,
): boolean {
  const station = state.level.stations[stationId - 1];
  if (station === undefined || station.id !== stationId || station.fire !== null) return false;
  const ingredient = getItem(state, ingredientId);
  const top = stationItem(state, stationId);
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
  return (
    top.kind === "cookware" && cookwareRejects(top, contentsOf(state, top), ingredient) === null
  );
}

/**
 * The first present, connected chef in slot order, not the thrower, with empty hands, within
 * catchRadius, facing the item within targetHalfAngleDeg, and towards whom the item is still moving.
 */
function findCatcher(state: MatchState, flight: Flight): Slot | null {
  const radius = tuning().catchRadius;
  const cosLimit = cosOfDegrees(tuning().targetHalfAngleDeg);
  for (const slot of SLOTS) {
    if (slot === flight.thrower) continue;
    const p = playerOf(state, slot);
    if (p === null || !p.present || !p.connected || p.heldItemId !== null) continue;
    const dx = flight.x - p.body.x;
    const dy = flight.y - p.body.y;
    // The item must still be approaching the chef (ruling, fix round 1). This also skips d = 0.
    if (flight.dirX * dx + flight.dirY * dy >= 0) continue;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > radius) continue;
    const f = facingVector(p.body.facing);
    const cos = (f.x * dx + f.y * dy) / d;
    if (cos >= cosLimit - CONE_EPS) return slot;
  }
  return null;
}

/**
 * Land (§5.7 step 5): onto lastFreeTile if it is still free; else onto findFreeFloorTile from the
 * current tile; else from lastFreeTile (G8); else lost to the water. A floor landing emits no event.
 */
function land(
  state: MatchState,
  item: Item,
  tx: number,
  ty: number,
  lastFree: TilePos | null,
): void {
  let tile: TilePos | null = null;
  if (lastFree !== null && isFreeFloorTile(state, lastFree.x, lastFree.y)) tile = lastFree;
  tile ??= findFreeFloorTile(state, tx, ty);
  if (tile === null && lastFree !== null) tile = findFreeFloorTile(state, lastFree.x, lastFree.y);
  if (tile === null) {
    loseToWater(state, item.id);
    return;
  }
  moveItem(state, item.id, { kind: "onFloor", tx: tile.x, ty: tile.y });
}

/** One tick of one flying item (§5.7). */
function stepFlight(state: MatchState, item: Item, prev: Flight, events: GameEvent[]): void {
  const { throwSpeed, throwRange } = tuning();
  const d = Math.min(throwSpeed / TICK_RATE, throwRange - prev.travelled);
  const flight: Flight = {
    ...prev,
    x: prev.x + prev.dirX * d,
    y: prev.y + prev.dirY * d,
    travelled: prev.travelled + d,
    lastFreeTile: prev.lastFreeTile === null ? null : { ...prev.lastFreeTile },
  };
  item.loc = flight; // a flight has no index entry; the item stays where it is in the store
  const tx = Math.floor(flight.x);
  const ty = Math.floor(flight.y);

  // 1. Catch.
  const catcher = findCatcher(state, flight);
  if (catcher !== null) {
    moveItem(state, item.id, { kind: "held", slot: catcher });
    item.lastHandler = catcher;
    events.push({ e: "catch", slot: catcher, itemId: item.id });
    return;
  }

  // 2. A station on the current tile.
  const level = state.level;
  const station = stationAt(level, tx, ty);
  if (station !== null) {
    if (canReceiveThrown(state, station.id, item.id)) {
      const top = stationItem(state, station.id);
      if (top !== null) {
        addIngredientToCookware(state, item.id, top.id, flight.thrower);
      } else {
        moveItem(state, item.id, { kind: "onStation", stationId: station.id });
        item.lastHandler = flight.thrower;
      }
      events.push({ e: "place", slot: flight.thrower, itemId: item.id });
    } else {
      land(state, item, tx, ty, flight.lastFreeTile);
    }
    return;
  }

  // 3. A wall, or out of bounds.
  const inBounds = tx >= 0 && ty >= 0 && tx < level.width && ty < level.height;
  if (!inBounds || level.tiles[ty * level.width + tx] === "wall") {
    land(state, item, tx, ty, flight.lastFreeTile);
    return;
  }

  // 4. Free floor becomes lastFreeTile; at range, water (or a retracted gangplank) takes it.
  if (isFreeFloorTile(state, tx, ty)) flight.lastFreeTile = { x: tx, y: ty };
  if (flight.travelled >= throwRange) {
    if (!isWalkableTile(level, tx, ty)) loseToWater(state, item.id);
    else land(state, item, tx, ty, flight.lastFreeTile);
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
