import type { MatchResult } from "@kc/shared";
import { starsFor } from "../scoring";
import type { MatchState } from "./types";

/** The final summary of a finished match (contracts §3.12). Throws unless phase is "finished". */
export function buildResult(state: MatchState): MatchResult {
  if (state.phase !== "finished") {
    throw new Error(`buildResult: match is ${state.phase}, not finished`);
  }
  const { scoring, profile } = state;
  return {
    matchId: state.matchId,
    levelId: state.levelId,
    playerCount: state.playerCount,
    score: scoring.score,
    stars: starsFor(scoring.score, profile.starThresholds),
    starThresholds: [...profile.starThresholds],
    ordersCompleted: scoring.ordersCompleted,
    ordersFailed: scoring.ordersFailed,
    tipsTotal: scoring.tipsTotal,
    bestCombo: scoring.bestCombo,
    players: state.players.map((p) => ({
      userId: p.userId,
      slot: p.slot,
      chefId: p.chefId,
      displayName: p.displayName,
      stats: { ...p.stats },
    })),
  };
}
