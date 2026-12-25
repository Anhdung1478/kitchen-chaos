// A team, whatever its size, that serves its first dish after so many seconds and then one every so
// many seconds: always the oldest open order. The draw of the orders, their spawning and expiry, tips,
// combo and penalties are the engine's.
import type { LevelDef } from "@kc/game-content";
import type { PlayerCount } from "@kc/shared";
import { content, ticks } from "../../src/content";
import { createMatch, tickMatch, type Slot } from "../../src/match";
import { tickOrders } from "../../src/orders";
import { TICK_DT } from "../../src/physics";
import { applyServe, tipFor } from "../../src/scoring";

const SLOTS: readonly Slot[] = [0, 1, 2, 3];
/** The draws of orders a team is judged on. */
const SEEDS = 200;

export interface SteadyMatch {
  score: number;
  served: number;
  expired: number;
}

export function playSteadyTeam(
  level: LevelDef,
  players: PlayerCount,
  secondsPerDish: number,
  seed: number,
): SteadyMatch {
  const state = createMatch({
    matchId: "steady-team",
    level,
    players: SLOTS.slice(0, players).map((slot) => ({
      slot,
      userId: `u${slot}`,
      chefId: "tomato",
      displayName: `P${slot}`,
    })),
    seed,
  });
  while (state.phase === "countdown") tickMatch(state, TICK_DT);
  const perDish = ticks(secondsPerDish);
  let nextServe = state.tick + perDish;
  for (;;) {
    // Nothing happens between a serve, an expiry and the next scheduled order: go to the first.
    state.tick = Math.min(
      nextServe,
      Math.max(state.nextOrderTick, state.tick + 1),
      ...state.orders.map((o) => o.expiresAtTick),
    );
    if (state.tick >= state.endsAtTick) break;
    if (state.tick === nextServe) {
      nextServe += perDish;
      const [oldest, ...rest] = state.orders;
      if (oldest !== undefined) {
        const tip = tipFor(oldest.expiresAtTick - state.tick, oldest.durationTicks);
        applyServe(state.scoring, true, content().recipe(oldest.recipeId).baseScore, tip);
        state.orders = rest;
      }
    }
    tickOrders(state, []);
  }
  const { score, ordersCompleted, ordersFailed } = state.scoring;
  return { score, served: ordersCompleted, expired: ordersFailed };
}

/** The lowest score, the fewest served and the most expired orders over many draws of orders. */
export function worstSteadyMatch(
  level: LevelDef,
  players: PlayerCount,
  secondsPerDish: number,
): SteadyMatch {
  let score = Infinity;
  let served = Infinity;
  let expired = 0;
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const match = playSteadyTeam(level, players, secondsPerDish, seed);
    score = Math.min(score, match.score);
    served = Math.min(served, match.served);
    expired = Math.max(expired, match.expired);
  }
  return { score, served, expired };
}
