import type { GameEvent } from "@kc/shared";
import { content, ticks } from "../content";
import type { MatchState } from "../match";
import { applyExpiry } from "../scoring";
import { drawRecipe } from "./draw";
import type { Order } from "./types";

/** RNG use (contracts �5.6): exactly one rng.next() per spawned order, none anywhere else here. */
export function spawnOrder(state: MatchState, events: GameEvent[]): Order {
  const recipeId = drawRecipe(
    state.rng,
    state.level.def.menu,
    state.profile.recipeWeights,
    state.lastRecipeId,
  );
  const recipe = content().recipe(recipeId);
  const durationTicks = ticks(recipe.deadlineSeconds * state.profile.deadlineMultiplier);
  const order: Order = {
    id: state.nextOrderId++,
    recipeId,
    spawnTick: state.tick,
    durationTicks,
    expiresAtTick: state.tick + durationTicks,
  };
  state.orders.push(order);
  state.lastRecipeId = recipeId;
  events.push({ e: "orderNew", id: order.id, recipeId });
  return order;
}

/** Expiry (oldest first), then scheduled or empty-queue spawning (§5.6). */
export function tickOrders(state: MatchState, events: GameEvent[]): void {
  const t = state.tick;
  const open: Order[] = [];
  for (const order of state.orders) {
    if (t >= order.expiresAtTick) {
      const penalty = applyExpiry(state.scoring);
      events.push({ e: "orderExpired", id: order.id, penalty });
    } else {
      open.push(order);
    }
  }
  state.orders = open;

  if (state.orders.length === 0) {
    spawnOrder(state, events);
  } else if (t >= state.nextOrderTick) {
    if (state.orders.length < state.profile.maxActiveOrders) spawnOrder(state, events);
    state.nextOrderTick += ticks(state.profile.orderInterval);
  }
}
