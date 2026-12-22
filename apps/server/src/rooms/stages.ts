import type { BestStars } from "@kc/game-content";

/** What decides which stages a player may host: their best stars, and whether all are open. */
export interface StageProgress {
  bestStars: BestStars;
  /** Set by the account's flag or by the server's UNLOCK_ALL_STAGES. Stars stay as played. */
  allOpen: boolean;
}

/** Nothing won: only the first stage is open. */
export const NO_PROGRESS: StageProgress = Object.freeze({ bestStars: {}, allOpen: false });

/** Both together: the best stars per level by maximum, and all stages open if either says so. */
export function mergedProgress(a: StageProgress, b: StageProgress): StageProgress {
  const bestStars = { ...a.bestStars };
  for (const [levelId, stars] of Object.entries(b.bestStars)) {
    bestStars[levelId] = Math.max(bestStars[levelId] ?? 0, stars);
  }
  return { bestStars, allOpen: a.allOpen || b.allOpen };
}
