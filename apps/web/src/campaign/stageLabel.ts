import { CHAPTERS, stageNumber, type ChapterDef } from "@kc/game-content";
import type { T } from "../i18n/types";

/** The level's name, or its id when the catalogue has none. */
export function stageName(t: T, levelId: string): string {
  const key = `level.${levelId}`;
  return t.has(key) ? t(key) : levelId;
}

/** "1-2 Frying Corner"; a level outside the campaign has no number. */
export function stageLabel(
  t: T,
  levelId: string,
  chapters: readonly ChapterDef[] = CHAPTERS,
): string {
  const number = stageNumber(levelId, chapters);
  const name = stageName(t, levelId);
  return number === null ? name : `${number} ${name}`;
}
