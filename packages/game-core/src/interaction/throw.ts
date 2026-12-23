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
import { cosOfDegrees } from "../physics/angles";
import { canChop, canGrill, cookwareRejects } from "../processing";
import { addIngredientToCookware } from "./apply";

type Flight = Extract<ItemLocation, { kind: "flying" }>;

/**
 * Margin of the catch's approaching test, in tiles: the item must be at least this far before the
 * chef along its direction. It keeps the cone's apex (the item exactly at the chef's centre, where
 * both half-plane tests are 0) from passing on a rounding error. Far above rounding noise (about
 * 1e-15), far below any real distance.
 */
const APPROACH_EPS = 1e-9;
/** A flight step shorter than this, in tiles, is caught by a point test at its start. */
const MIN_STEP = 1e-9;
const SLOTS: readonly Slot[] = [0, 1, 2, 3];

/** Q for one input: starts a flight or emits interactRejected("not_throwable"). */
export function resolveThrow(state: MatchState, slot: Slot, events: GameEvent[]): void {
  const p = playerOf(state, slot);
  const item = heldItem(state, slot);
  if (p === null || item === null || item.kind !== "ingredient" || item.contents.length > 0) {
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

/** a.x·b.y − a.y·b.x */
function cross(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx;
}

/**
 * The smallest t in [0, 1] at which the point from + t·v (this tick's step) can be caught by a chef
 * at c facing f, or null. Every condition is solved exactly, never sampled:
 * - radius: |w(t)| ≤ catchRadius, with w(t) = from + t·v − c, is a quadratic in t: one interval;
 * - cone: the cone of half-angle targetHalfAngleDeg around f is the intersection of the two
 *   half-planes bounded by its edges e± (f turned by ±targetHalfAngleDeg):
 *   cross(e−, w) ≥ 0 and cross(w, e+) ≥ 0, each linear in t. This equals the angle
 *   test only for a half-angle below 90°, which the content TuningSchema enforces;
 * - approaching: dir · w(t) ≤ −APPROACH_EPS. dir · w(t) is linear in t and increases with t
 *   (dir · v = d > 0), so the condition holds somewhere on the set iff it holds at its smallest t.
 * A step shorter than MIN_STEP (a last step of 0 or of rounding size) is a point test at `from`.
 */
function earliestCatch(
  from: { x: number; y: number },
  v: { x: number; y: number },
  dir: { x: number; y: number },
  c: { x: number; y: number },
  f: { x: number; y: number },
  limit: { radius: number; cos: number; sin: number },
): number | null {
  const wx = from.x - c.x;
  const wy = from.y - c.y;
  const { cos, sin } = limit;
  const ep = { x: f.x * cos - f.y * sin, y: f.x * sin + f.y * cos };
  const em = { x: f.x * cos + f.y * sin, y: -f.x * sin + f.y * cos };
  const halfPlanes: readonly (readonly [number, number])[] = [
    [cross(em.x, em.y, wx, wy), cross(em.x, em.y, v.x, v.y)],
    [cross(wx, wy, ep.x, ep.y), cross(v.x, v.y, ep.x, ep.y)],
  ];
  const r2 = limit.radius * limit.radius;
  const a = v.x * v.x + v.y * v.y;
  if (a < MIN_STEP * MIN_STEP) {
    const caught =
      wx * wx + wy * wy <= r2 &&
      halfPlanes.every(([g0]) => g0 >= 0) &&
      dir.x * wx + dir.y * wy <= -APPROACH_EPS;
    return caught ? 0 : null;
  }
  const b = wx * v.x + wy * v.y;
  const disc = b * b - a * (wx * wx + wy * wy - r2);
  if (disc < 0) return null;
  const root = Math.sqrt(disc);
  let lo = Math.max(0, (-b - root) / a);
  let hi = Math.min(1, (-b + root) / a);
  for (const [g0, g1] of halfPlanes) {
    // g0 + t·g1 ≥ 0
    if (g1 === 0) {
      if (g0 < 0) return null;
    } else if (g1 > 0) {
      lo = Math.max(lo, -g0 / g1);
    } else {
      hi = Math.min(hi, -g0 / g1);
    }
  }
  if (lo > hi) return null;
  const approach = dir.x * (wx + lo * v.x) + dir.y * (wy + lo * v.y);
  return approach <= -APPROACH_EPS ? lo : null;
}

/**
 * The catcher for this tick's step from `prev` to `flight` (§5.7 step 1, playtest ruling): among the
 * present, connected chefs who are not knocked out, not the thrower, with empty hands, one for whom
 * some point of the step is within catchRadius, inside the facing cone and still approaching. The
 * chef reached at the smallest t catches; ties go to the lower slot.
 */
function findCatcher(state: MatchState, prev: Flight, flight: Flight): Slot | null {
  const cos = cosOfDegrees(tuning().targetHalfAngleDeg);
  const limit = { radius: tuning().catchRadius, cos, sin: Math.sqrt(1 - cos * cos) };
  const v = { x: flight.x - prev.x, y: flight.y - prev.y };
  const dir = { x: flight.dirX, y: flight.dirY };
  let best: Slot | null = null;
  let bestT = Infinity;
  for (const slot of SLOTS) {
    if (slot === flight.thrower) continue;
    const p = playerOf(state, slot);
    if (p === null || !p.present || !p.connected || p.heldItemId !== null) continue;
    if (p.outUntilTick !== null) continue;
    const t = earliestCatch(prev, v, dir, p.body, facingVector(p.body.facing), limit);
    if (t !== null && t < bestT) {
      best = slot;
      bestT = t;
    }
  }
  return best;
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
  const catcher = findCatcher(state, prev, flight);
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

  // 3. A wall, a gate, or out of bounds.
  const inBounds = tx >= 0 && ty >= 0 && tx < level.width && ty < level.height;
  const tile = level.tiles[ty * level.width + tx];
  if (!inBounds || tile === "wall" || tile === "gate") {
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
