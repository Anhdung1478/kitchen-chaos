import type { ContainerKind } from "@kc/game-content";
import type { GameEvent } from "@kc/shared";
import { content } from "../content";
import type { MatchState, Slot } from "../match";
import { contentsOf, destroyItem, getItem, playerOf } from "../items";
import { scheduleDirtyReturn } from "../processing";
import { componentOf, matchOrder, type Component } from "../recipes";
import { applyServe, tipFor } from "../scoring";

/**
 * Serving the held container of `slot` at a serving window. On a match: score it, destroy the
 * container and its contents, scheduleDirtyReturn, emit orderServed, return true. Otherwise emit
 * dishRejected, change nothing, return false.
 */
export function tryServe(
  state: MatchState,
  slot: Slot,
  containerId: number,
  events: GameEvent[],
): boolean {
  const item = getItem(state, containerId);
  const components: Component[] = [];
  let valid = item.kind === "container";
  for (const part of contentsOf(state, item)) {
    const c = componentOf(part);
    if (c === null) valid = false;
    else components.push(c);
  }
  const kind = item.def as ContainerKind;
  const order = valid ? matchOrder({ container: kind, contents: components }, state.orders) : null;
  if (order === null) {
    events.push({ e: "dishRejected", slot });
    return false;
  }

  const recipe = content().recipe(order.recipeId);
  const wasOldest = order === state.orders[0];
  const tip = tipFor(order.expiresAtTick - state.tick, order.durationTicks);
  const { combo, total } = applyServe(state.scoring, wasOldest, recipe.baseScore, tip);
  state.orders = state.orders.filter((o) => o !== order);
  const player = playerOf(state, slot);
  if (player !== null) player.stats.ordersDelivered += 1;

  events.push({ e: "orderServed", id: order.id, slot, base: recipe.baseScore, tip, combo, total });
  destroyItem(state, containerId);
  scheduleDirtyReturn(state, kind);
  return true;
}
