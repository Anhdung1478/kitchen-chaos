import type { ChapterDef } from "@kc/game-content";

const stages = (chapter: number, count: number): string[] =>
  Array.from({ length: count }, (_, i) => `s${chapter}-${i + 1}`);

/** Test fixture: the finished campaign's shape, 3, 5 and 7 stages. The ids are not real levels. */
export const FULL_CAMPAIGN: readonly ChapterDef[] = [
  { id: "starter-kitchen", nameKey: "chapter.starter-kitchen", stages: stages(1, 3) },
  { id: "night-market", nameKey: "chapter.night-market", stages: stages(2, 5) },
  { id: "floating-restaurant", nameKey: "chapter.floating-restaurant", stages: stages(3, 7) },
];
