// The server's E view (contracts §3.9): what a chef holds, and what it is aiming at, built from MatchState for selectInteractRule. The client builds the same view from snapshots (prompt.ts).
import type { ContainerKind } from "@kc/game-content";
import { stackKind, type StationInstance } from "../level";
import type { MatchState, Slot } from "../match";
import { contentsOf, getItem, playerOf, stationOf, type Item } from "../items";
import { floorFires } from "../processing";
import { orderedOn, rackGives, type DishNeeds } from "./rack";
import { SECOND_PRESS_TICKS } from "./rules";
import { findTarget } from "./targeting";
import type { InteractView, ItemView, StationView } from "./types";

function itemViewOf(state: MatchState, item: Item): ItemView {
  return {
    id: item.id,
    kind: item.kind,
    def: item.def,
    state: item.state,
    method: item.method,
    contents: contentsOf(state, item).map((child) => itemViewOf(state, child)),
  };
}

/** What decides which dish a rack gives (rack.ts), counted from the match. */
function dishNeeds(state: MatchState): DishNeeds {
  const about: Record<ContainerKind, number> = { plate: 0, bowl: 0 };
  for (const s of state.level.stations) {
    const kind = stackKind(s.type);
    if (kind !== null) about[kind] += s.clean;
  }
  for (const { def } of state.items.values())
    if (def === "plate" || def === "bowl") about[def] += 1;
  return { ordered: orderedOn(state.orders, state.menu), about };
}

function stationViewOf(state: MatchState, s: StationInstance): StationView {
  let count = 0;
  let gives: ContainerKind | null = null;
  const stack = stackKind(s.type);
  if (stack !== null) {
    count = s.clean;
    if (count > 0) gives = stack;
  } else if (s.type === "dish-rack") {
    count = s.rackPlates + s.rackBowls;
    gives = rackGives(s.rackPlates, s.rackBowls, dishNeeds(state));
  } else if (s.type === "sink" || s.type === "dirty-return") count = s.dirtyPlates + s.dirtyBowls;
  return {
    id: s.id,
    type: s.type,
    onFire: s.fire !== null,
    item: s.itemId === null ? null : itemViewOf(state, getItem(state, s.itemId)),
    count,
    gives,
    crateIngredient: s.crateIngredient,
  };
}

/** Floor-item candidates: only items lying on the floor, in id order, and none that lies in a fire. */
function floorCandidates(state: MatchState): { id: number; tx: number; ty: number }[] {
  const out: { id: number; tx: number; ty: number }[] = [];
  const fires = floorFires(state);
  for (const { id, loc } of state.items.values()) {
    if (loc.kind !== "onFloor" || fires.some((f) => f.x === loc.tx && f.y === loc.ty)) continue;
    out.push({ id, tx: loc.tx, ty: loc.ty });
  }
  return out;
}

/** The E view of `slot` from the full-precision server state. Throws for a slot that was never in the match. */
export function buildInteractView(state: MatchState, slot: Slot): InteractView {
  const player = playerOf(state, slot);
  if (player === null) throw new Error(`buildInteractView: no player in slot ${slot}`);
  const body = player.body;
  const held = player.heldItemId === null ? null : getItem(state, player.heldItemId);
  // Every station is a candidate (G14); StationInstance already has the { id, x, y } shape.
  const target = findTarget(body, {
    stations: state.level.stations,
    floorItems: floorCandidates(state),
  });

  let targetView: InteractView["target"] = null;
  if (target?.kind === "station") {
    targetView = {
      kind: "station",
      station: stationViewOf(state, stationOf(state, target.stationId)),
    };
  } else if (target?.kind === "floorItem") {
    targetView = { kind: "floorItem", item: itemViewOf(state, getItem(state, target.itemId)) };
  }

  return {
    held: held === null ? null : itemViewOf(state, held),
    target: targetView,
    menu: state.menu,
    justTook: player.tookAtTick !== null && state.tick - player.tookAtTick < SECOND_PRESS_TICKS,
  };
}
