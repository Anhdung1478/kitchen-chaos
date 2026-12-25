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
const DRAWS = 200;

export interface SteadyTeam {
  /** The first dish is served after this many seconds, and then one every so many seconds. */
  secondsPerDish: number;
  /**
   * No order is served sooner than this many seconds after it appeared (none by default), but for the one
   * after an order that ran out: what was begun for that goes into the next.
   */
  leastSeconds?: number;
  /** The combo never multiplies a tip by more than this. The engine's own limit by default. */
  mostCombo?: number;
}

export interface SteadyMatch {
  score: number;
  served: number;
  expired: number;
}

export function playSteadyTeam(
  level: LevelDef,
  players: PlayerCount,
  team: SteadyTeam,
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
  const perDish = ticks(team.secondsPerDish);
  const least = ticks(team.leastSeconds ?? 0);
  const mostCombo = team.mostCombo ?? Infinity;
  let nextServe = state.tick + perDish;
  let failedBefore = 0;
  for (;;) {
    const [oldest, ...rest] = state.orders;
    const isFresh = oldest !== undefined && state.scoring.ordersFailed === failedBefore;
    const serveAt = isFresh
      ? Math.max(nextServe, oldest.expiresAtTick - oldest.durationTicks + least)
      : nextServe;
    // Nothing happens between a serve, an expiry and the next scheduled order: go to the first.
    state.tick = Math.min(
      serveAt,
      Math.max(state.nextOrderTick, state.tick + 1),
      ...state.orders.map((o) => o.expiresAtTick),
    );
    if (state.tick >= state.endsAtTick) break;
    if (state.tick === serveAt) {
      nextServe = serveAt + perDish;
      failedBefore = state.scoring.ordersFailed;
      if (oldest !== undefined) {
        const tip = tipFor(oldest.expiresAtTick - state.tick, oldest.durationTicks);
        applyServe(state.scoring, true, content().recipe(oldest.recipeId).baseScore, tip);
        state.scoring.combo = Math.min(state.scoring.combo, mostCombo);
        state.orders = rest;
      }
    }
    tickOrders(state, []);
  }
  const { score, ordersCompleted, ordersFailed } = state.scoring;
  return { score, served: ordersCompleted, expired: ordersFailed };
}

/** One match for each of many draws of orders. */
export function steadyMatches(
  level: LevelDef,
  players: PlayerCount,
  team: SteadyTeam,
): SteadyMatch[] {
  return Array.from({ length: DRAWS }, (_, i) => playSteadyTeam(level, players, team, i + 1));
}

/** The lowest score, the fewest served and the most expired orders over many draws of orders. */
export function worstSteadyMatch(
  level: LevelDef,
  players: PlayerCount,
  team: SteadyTeam,
): SteadyMatch {
  const matches = steadyMatches(level, players, team);
  return {
    score: Math.min(...matches.map((m) => m.score)),
    served: Math.min(...matches.map((m) => m.served)),
    expired: Math.max(...matches.map((m) => m.expired)),
  };
}

/** What the team reaches in half of the draws: its score and the orders served, each on its own. */
export function usualSteadyMatch(
  level: LevelDef,
  players: PlayerCount,
  team: SteadyTeam,
): { score: number; served: number } {
  const matches = steadyMatches(level, players, team);
  const middle = (values: number[]) => values.sort((a, b) => b - a)[DRAWS / 2 - 1] ?? 0;
  return {
    score: middle(matches.map((m) => m.score)),
    served: middle(matches.map((m) => m.served)),
  };
}
