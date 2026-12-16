import type { MatchResult, MatchSaved } from "../../net/protocol";

/** The results phase with no `MatchResult` for this long shows the "missed" fallback. */
export const MISSED_AFTER_MS = 5000;
/** Without `match:saved` for this long the saving line says it is slow. */
export const SAVING_SLOW_AFTER_MS = 10000;

/** An ease-out count from 0 to `target`: an integer that reaches `target` exactly at `durationMs`. */
export function countUpValue(target: number, elapsedMs: number, durationMs = 800): number {
  if (durationMs <= 0 || elapsedMs >= durationMs) return target;
  if (elapsedMs <= 0) return 0;
  const k = elapsedMs / durationMs;
  return Math.min(target, Math.floor(target * (1 - (1 - k) * (1 - k))));
}

export function savingStatus(
  result: MatchResult | null,
  saved: MatchSaved | null,
  msSinceEnd: number,
): "saving" | "saved" | "delayed" {
  if (result !== null && saved !== null && saved.matchId === result.matchId) return "saved";
  return msSinceEnd >= SAVING_SLOW_AFTER_MS ? "delayed" : "saving";
}
