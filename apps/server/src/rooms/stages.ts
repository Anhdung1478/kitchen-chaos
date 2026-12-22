import type { BestStars } from "@kc/game-content";

/** What decides which stages a player may host: their best stars, and whether all are open. */
export interface StageProgress {
  bestStars: BestStars;
  /** Set by the account's flag or by the server's UNLOCK_ALL_STAGES. Stars stay as played. */
  allOpen: boolean;
}

/** Nothing won: only the first stage is open. */
export const NO_PROGRESS: StageProgress = Object.freeze({ bestStars: {}, allOpen: false });
