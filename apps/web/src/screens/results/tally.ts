import type { MatchResult } from "../../net/protocol";

/**
 * The score a moment into its count. The count takes one beat from star to star, so that it reaches
 * the points of each star just as that star lands, and a last one, slowing down, to the score.
 */
export function tallyValue(
  { score, stars, starThresholds }: Pick<MatchResult, "score" | "stars" | "starThresholds">,
  elapsedMs: number,
  beatMs: number,
): number {
  if (elapsedMs <= 0) return 0;
  const leg = Math.floor(elapsedMs / beatMs);
  if (leg > stars) return score;
  /** Where leg `n` starts. */
  const mark = (n: number) => (n === 0 ? 0 : Math.min(score, starThresholds[n - 1] ?? score));
  const from = mark(leg);
  const part = elapsedMs / beatMs - leg;
  if (leg < stars) return from + Math.trunc((mark(leg + 1) - from) * part);
  return from + Math.trunc((score - from) * (1 - (1 - part) * (1 - part)));
}

/** How long the whole count takes. */
export const tallyMs = (stars: number, beatMs: number): number => (stars + 1) * beatMs;
