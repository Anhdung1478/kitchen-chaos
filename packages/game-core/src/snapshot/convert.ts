// Runtime state → wire form, field by field (contracts §4.1). Optional fields are omitted when they
// are 0, false or null; properties are created in the order of the wire interface, so equal wire
// forms serialise to equal JSON (the delta cache compares the JSON).
import type { ItemLoc, ItemSnap, OrderSnap, PlayerSnap, StationSnap } from "@kc/shared";
import { PLAYER_FLAG, POSITION_SCALE, TICK_RATE } from "@kc/shared";
import { content, ticks, transitionFor, tuning } from "../content";
import type { Item } from "../items";
import type { StationInstance } from "../level";
import type { MatchState, PlayerState } from "../match";
import type { Order } from "../orders";

/** |velocity| at or above this many tiles/s sets PLAYER_FLAG.moving (PLAYER_FLAG, contracts §4.1). */
const MOVING_SPEED = 0.1;

/** Seconds rounded to 0.1 (contracts §4.1). build.ts has the same rule for Snapshot.timeLeft. */
function round1(s: number): number {
  return Math.round(s * 10) / 10;
}

/** Tiles → centi-tiles, Math.round; `+ 0` turns -0 into 0 so no wire number is ever -0. */
function centi(v: number): number {
  return Math.round(v * POSITION_SCALE) + 0;
}

/** floor(100 · done / total), clamped to 0–100. */
function percent(done: number, total: number): number {
  return Math.min(100, Math.max(0, Math.floor((100 * done) / total)));
}

export function playerToSnap(state: MatchState, p: PlayerState, own: boolean): PlayerSnap {
  const b = p.body;
  let flags = 0;
  if (Math.sqrt(b.vx * b.vx + b.vy * b.vy) >= MOVING_SPEED) flags |= PLAYER_FLAG.moving;
  if (b.dashTicks > 0) flags |= PLAYER_FLAG.dashing;
  if (p.activity.chopping) flags |= PLAYER_FLAG.chopping;
  if (p.activity.washing) flags |= PLAYER_FLAG.washing;
  if (p.activity.spraying) flags |= PLAYER_FLAG.spraying;
  if (p.connected) flags |= PLAYER_FLAG.connected;
  if (p.outUntilTick !== null) flags |= PLAYER_FLAG.out;
  const snap: PlayerSnap = { slot: p.slot, x: centi(b.x), y: centi(b.y), facing: b.facing, flags };
  if (own) {
    // Unrounded: the client replays its inputs from here, and at a tile corner a hundredth of a
    // tile decides which way a dash goes. `+ 0` as in centi.
    snap.x = b.x * POSITION_SCALE + 0;
    snap.y = b.y * POSITION_SCALE + 0;
    const vx = b.vx * POSITION_SCALE;
    const vy = b.vy * POSITION_SCALE;
    if (vx !== 0) snap.vx = vx;
    if (vy !== 0) snap.vy = vy;
    if (b.dashTicks !== 0) snap.dashT = b.dashTicks;
    if (b.dashCooldownTicks !== 0) snap.dashCd = b.dashCooldownTicks;
  }
  return snap;
}

function locToSnap(state: MatchState, item: Item): ItemLoc {
  const loc = item.loc;
  switch (loc.kind) {
    case "held":
      return { t: "held", slot: loc.slot };
    case "onStation":
      return { t: "station", id: loc.stationId };
    case "inContainer": {
      const parent = state.items.get(loc.containerId);
      const index = parent === undefined ? -1 : parent.contents.indexOf(item.id);
      if (index < 0) {
        throw new Error(
          `itemToSnap: item ${item.id} is not in the contents of its parent ${loc.containerId}`,
        );
      }
      return { t: "in", item: loc.containerId, index };
    }
    case "onFloor":
      return {
        t: "floor",
        x: loc.tx * POSITION_SCALE + POSITION_SCALE / 2,
        y: loc.ty * POSITION_SCALE + POSITION_SCALE / 2,
      };
    case "flying": {
      // dx, dy: centi-tiles per second (contracts §1.6), = Math.round(dir · 800) with throwSpeed 8.
      const speed = tuning().throwSpeed;
      return {
        t: "fly",
        x: centi(loc.x),
        y: centi(loc.y),
        dx: centi(loc.dirX * speed),
        dy: centi(loc.dirY * speed),
      };
    }
  }
}

/** Ingredient progress on its current transition, or 0 when there is none to show. */
function ingredientProgress(item: Item): number {
  if (item.progressTicks <= 0 || item.state === null || item.progressVia === null) return 0;
  const transition = transitionFor(content().ingredient(item.def), item.state, item.progressVia);
  if (transition === undefined) return 0;
  return percent(item.progressTicks, ticks(transition.seconds));
}

export function itemToSnap(state: MatchState, item: Item): ItemSnap {
  const snap: Partial<ItemSnap> & Pick<ItemSnap, "id" | "def"> = { id: item.id, def: item.def };
  if (item.kind === "ingredient") {
    if (item.state !== null) snap.state = item.state;
    if (item.method !== null) snap.method = item.method;
    const progress = ingredientProgress(item);
    if (progress !== 0) snap.progress = progress;
  }
  if (item.burnTicks > 0) {
    const burn = percent(item.burnTicks, ticks(tuning().burnSeconds));
    if (burn !== 0) snap.burn = burn;
  }
  if (item.dirty !== null) snap.stack = { plates: item.dirty.plates, bowls: item.dirty.bowls };
  return { ...snap, loc: locToSnap(state, item) };
}

export function stationToSnap(station: StationInstance): StationSnap {
  const snap: StationSnap = { id: station.id };
  const t = tuning();
  let progress = 0;
  if (station.fire !== null) {
    snap.onFire = true;
    if (station.fire.sprayTicks > 0) {
      progress = percent(station.fire.sprayTicks, ticks(t.extinguishSeconds));
    }
  } else if (station.type === "sink" && station.workTicks > 0) {
    progress = percent(station.workTicks, ticks(t.washSeconds));
  }
  if (progress !== 0) snap.progress = progress;
  let plates = 0;
  let bowls = 0;
  if (station.type === "plate-stack") plates = station.clean;
  else if (station.type === "bowl-stack") bowls = station.clean;
  else if (station.type === "dish-rack") {
    plates = station.rackPlates;
    bowls = station.rackBowls;
  } else if (station.type === "sink" || station.type === "dirty-return") {
    plates = station.dirtyPlates;
    bowls = station.dirtyBowls;
  }
  if (plates !== 0) snap.plates = plates;
  if (bowls !== 0) snap.bowls = bowls;
  return snap;
}

export function orderToSnap(state: MatchState, order: Order): OrderSnap {
  return {
    id: order.id,
    recipeId: order.recipeId,
    timeLeft: round1((order.expiresAtTick - state.tick) / TICK_RATE),
    duration: round1(order.durationTicks / TICK_RATE),
  };
}
