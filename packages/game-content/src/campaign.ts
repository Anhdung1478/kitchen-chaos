import { hasLevel } from "./accessors";
import { CHAPTERS } from "./chapters";
import type { ChapterDef, LevelId } from "./schema";

/** A player's best stars per level. A level that is not in it has none. */
export type BestStars = Readonly<Record<LevelId, number>>;

/** Every stage of the campaign, in order. */
export function listStages(chapters: readonly ChapterDef[] = CHAPTERS): LevelId[] {
  return chapters.flatMap((chapter) => [...chapter.stages]);
}

/** "2-3": the chapter and the stage's place in it. Null for a level outside the campaign. */
export function stageNumber(
  levelId: LevelId,
  chapters: readonly ChapterDef[] = CHAPTERS,
): string | null {
  for (const [c, chapter] of chapters.entries()) {
    const s = chapter.stages.indexOf(levelId);
    if (s >= 0) return `${c + 1}-${s + 1}`;
  }
  return null;
}

/** The stages from the first up to the first one not won (1 star wins); all of them with `allOpen`. */
export function openStages(
  bestStars: BestStars,
  allOpen: boolean,
  chapters: readonly ChapterDef[] = CHAPTERS,
): LevelId[] {
  const stages = listStages(chapters);
  if (allOpen) return stages;
  const unwon = stages.findIndex((id) => !((bestStars[id] ?? 0) >= 1));
  return unwon < 0 ? stages : stages.slice(0, unwon + 1);
}

/** The last open stage. */
export function furthestOpenStage(
  bestStars: BestStars,
  allOpen: boolean,
  chapters: readonly ChapterDef[] = CHAPTERS,
): LevelId {
  const last = openStages(bestStars, allOpen, chapters).at(-1);
  if (last === undefined) throw new Error("the campaign has no stages");
  return last;
}

/** Whether the level may be played. A test level belongs to no chapter and is never locked. */
export function isStageOpen(levelId: LevelId, bestStars: BestStars, allOpen: boolean): boolean {
  if (stageNumber(levelId) === null) return hasLevel(levelId);
  return openStages(bestStars, allOpen).includes(levelId);
}

/** The next stage, or null after the last one and for a level outside the campaign. */
export function stageAfter(
  levelId: LevelId,
  chapters: readonly ChapterDef[] = CHAPTERS,
): LevelId | null {
  const stages = listStages(chapters);
  const at = stages.indexOf(levelId);
  return at < 0 ? null : (stages[at + 1] ?? null);
}
