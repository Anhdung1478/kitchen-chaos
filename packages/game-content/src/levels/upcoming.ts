import type { ChapterDef, LevelDef } from "../schema";

/**
 * The stages and chapters that are built but not open yet: the checks run over them, the campaign does
 * not know them. They move to `ALL_LEVELS` and `CHAPTERS` when their chapters open.
 */
export const UPCOMING_LEVELS: readonly LevelDef[] = [];
export const UPCOMING_CHAPTERS: readonly ChapterDef[] = [];
