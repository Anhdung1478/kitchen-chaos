import {
  CHAPTERS,
  furthestOpenStage,
  listLevels,
  listStages,
  stageNumber,
  type BestStars,
  type ChapterDef,
} from "@kc/game-content";
import type { LevelProgressDto } from "../net/protocol";

const MAX_STARS = 3;

export interface CampaignSummary {
  /** The number of the first stage not won ("2-3"); null when every stage is won. */
  stage: string | null;
  stars: number;
  total: number;
}

/** The profile's progress list as best stars by level. */
export function bestStarsOf(progress: readonly LevelProgressDto[]): BestStars {
  return Object.fromEntries(progress.map((p) => [p.levelId, p.bestStars]));
}

/** The stars a player has on these stages, out of 3 each. */
export function starCount(
  stars: BestStars,
  stages: readonly string[],
): { stars: number; total: number } {
  return {
    stars: stages.reduce((sum, id) => sum + (stars[id] ?? 0), 0),
    total: stages.length * MAX_STARS,
  };
}

/** How far a player is, by what they won (an account with every stage open is no exception). */
export function campaignSummary(
  stars: BestStars,
  chapters: readonly ChapterDef[] = CHAPTERS,
): CampaignSummary {
  const furthest = furthestOpenStage(stars, false, chapters);
  const won = (stars[furthest] ?? 0) >= 1;
  return {
    stage: won ? null : stageNumber(furthest, chapters),
    ...starCount(stars, listStages(chapters)),
  };
}

/**
 * The number of the stage to win for a locked one to open: the closest one before it that is not
 * won yet. `hostStars` is null when they are not known (a guest): then the one just before it.
 * Null when the level is open or outside the campaign.
 */
export function stageThatOpens(
  levelId: string,
  openStages: readonly string[],
  hostStars: BestStars | null,
  chapters: readonly ChapterDef[] = CHAPTERS,
): string | null {
  const stages = listStages(chapters);
  const at = stages.indexOf(levelId);
  if (at <= 0 || openStages.includes(levelId)) return null;
  const before = stages.slice(0, at);
  const id = before.findLast((s) => !((hostStars?.[s] ?? 0) >= 1)) ?? before.at(-1);
  return id === undefined ? null : stageNumber(id, chapters);
}

/** Levels outside the campaign that the picker offers: test levels in test mode, and the room's own level. */
export function otherLevels(
  mode: string,
  current: string | null,
  chapters: readonly ChapterDef[] = CHAPTERS,
): string[] {
  const ids = listLevels({ includeTest: mode === "test" }).map((l) => l.id);
  if (current !== null && !ids.includes(current)) ids.push(current);
  const stages = new Set(listStages(chapters));
  return ids.filter((id) => !stages.has(id));
}
