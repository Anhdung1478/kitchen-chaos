import { tuning } from "../content";
import type { ScoreState } from "./types";

export function createScoreState(): ScoreState {
  return { score: 0, combo: 1, bestCombo: 1, ordersCompleted: 0, ordersFailed: 0, tipsTotal: 0 };
}

/** tipHigh if ticksLeft·3 > durationTicks·2; tipMid if ticksLeft·3 > durationTicks; else tipLow. */
export function tipFor(ticksLeft: number, durationTicks: number): number {
  const t = tuning();
  if (ticksLeft * 3 > durationTicks * 2) return t.tipHigh;
  if (ticksLeft * 3 > durationTicks) return t.tipMid;
  return t.tipLow;
}

/** Applies a serve. Returns the multiplier used and the points added. */
export function applyServe(
  s: ScoreState,
  wasOldest: boolean,
  base: number,
  tip: number,
): { combo: number; total: number } {
  let multiplier = 1;
  if (wasOldest) {
    multiplier = s.combo;
    s.combo = Math.min(tuning().maxCombo, s.combo + 1);
  } else {
    s.combo = 1;
  }
  const total = base + tip * multiplier;
  s.score += total;
  s.tipsTotal += tip * multiplier;
  s.bestCombo = Math.max(s.bestCombo, multiplier);
  s.ordersCompleted += 1;
  return { combo: multiplier, total };
}

/** Score falls by expiryPenalty (floored at 0), combo = 1, ordersFailed + 1. Returns points removed. */
export function applyExpiry(s: ScoreState): number {
  const removed = Math.min(s.score, tuning().expiryPenalty);
  s.score -= removed;
  s.combo = 1;
  s.ordersFailed += 1;
  return removed;
}

/** The number of thresholds that are ≤ score. */
export function starsFor(
  score: number,
  thresholds: readonly [number, number, number],
): 0 | 1 | 2 | 3 {
  let stars = 0;
  for (const threshold of thresholds) {
    if (threshold <= score) stars += 1;
  }
  return stars as 0 | 1 | 2 | 3;
}
