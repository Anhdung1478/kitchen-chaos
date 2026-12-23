import type { ContainerKind } from "@kc/game-content";
import { content, tuning, ticks, transitionFor } from "../content";
import { playerOf, stationItem, stationOf } from "../items";
import type { MatchState, Slot } from "../match";
import type { GameEvent } from "@kc/shared";
import { endFloorFire, floorFires } from "./fire";
import { canChop } from "./predicates";

/** One tick of chopping at a board by `slot` (Space). Returns true if work was done. */
export function workChop(
  state: MatchState,
  slot: Slot,
  stationId: number,
  events: GameEvent[],
): boolean {
  const station = stationOf(state, stationId);
  if (station.type !== "board" || station.fire !== null) return false;
  const item = stationItem(state, stationId);
  // canChop already implies a state; the null check only narrows the type for transitionFor.
  if (item === null || !canChop(item) || item.state === null) return false;
  const transition = transitionFor(content().ingredient(item.def), item.state, "chop");
  if (transition === undefined) return false;
  if (item.progressVia !== "chop") {
    item.progressVia = "chop";
    item.progressTicks = 0;
  }
  item.progressTicks += 1;
  if (item.progressTicks >= ticks(transition.seconds)) {
    item.state = transition.to;
    item.progressTicks = 0;
    item.progressVia = null;
    events.push({ e: "chopDone", itemId: item.id });
    const player = playerOf(state, slot);
    if (player !== null) player.stats.itemsChopped += 1;
  }
  return true;
}

/** The lowest-id stack station of `kind`; throws if the level has none. */
function lowestStack(state: MatchState, kind: ContainerKind) {
  const type = kind === "plate" ? "plate-stack" : "bowl-stack";
  for (const s of state.level.stations) if (s.type === type) return s;
  throw new Error(`workWash: no ${type} to receive the clean ${kind}`);
}

/** One tick of washing at a sink by `slot` (Space). Returns true if work was done. */
export function workWash(
  state: MatchState,
  slot: Slot,
  stationId: number,
  events: GameEvent[],
): boolean {
  const sink = stationOf(state, stationId);
  if (sink.type !== "sink" || sink.dirtyPlates + sink.dirtyBowls <= 0) return false;
  sink.workTicks += 1;
  if (sink.workTicks >= ticks(tuning().washSeconds)) {
    const kind: ContainerKind = sink.dirtyPlates > 0 ? "plate" : "bowl";
    const stack = lowestStack(state, kind);
    if (kind === "plate") sink.dirtyPlates -= 1;
    else sink.dirtyBowls -= 1;
    stack.clean += 1;
    sink.workTicks = 0;
    events.push({ e: "washDone", stationId });
    const player = playerOf(state, slot);
    if (player !== null) player.stats.dishesWashed += 1;
  }
  return true;
}

/** One tick of spraying at a burning station by `slot` (Space). Returns true if work was done. */
export function workSpray(
  state: MatchState,
  _slot: Slot,
  stationId: number,
  events: GameEvent[],
): boolean {
  const station = stationOf(state, stationId);
  const fire = station.fire;
  if (fire === null) return false;
  fire.sprayTicks += 1;
  if (fire.sprayTicks >= ticks(tuning().extinguishSeconds)) {
    station.fire = null;
    events.push({ e: "fireOut", stationId });
    const vessel = stationItem(state, stationId);
    if (vessel !== null && (vessel.kind === "cookware" || vessel.kind === "ingredient")) {
      vessel.burnTicks = Math.min(vessel.burnTicks, ticks(tuning().burnSeconds));
    }
  }
  return true;
}

/** One tick of spraying at the burning floor tile (x, y) (Space). Returns true if work was done. */
export function workSprayTile(
  state: MatchState,
  x: number,
  y: number,
  events: GameEvent[],
): boolean {
  const fire = floorFires(state).find((f) => f.x === x && f.y === y);
  if (fire === undefined) return false;
  fire.sprayTicks += 1;
  if (fire.sprayTicks >= ticks(tuning().extinguishSeconds)) endFloorFire(state, x, y, true, events);
  return true;
}
