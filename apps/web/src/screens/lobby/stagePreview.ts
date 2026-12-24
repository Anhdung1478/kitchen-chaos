import { CHAPTERS, type ChapterDef } from "@kc/game-content";
import { useState } from "react";

/** The tab of the levels that belong to no chapter. */
export const OTHERS = "others";

/** The tab a level is in. */
export function tabOf(levelId: string, chapters: readonly ChapterDef[] = CHAPTERS): string {
  return chapters.find((c) => c.stages.includes(levelId))?.id ?? OTHERS;
}

/**
 * The tab looked at instead of the chosen stage's; null for the chosen stage's own. Every new choice
 * brings its own tab up and forgets it, so that a choice that comes back does not bring it back too.
 */
export function useLookedAt(chosen: string): [string | null, (tab: string | null) => void] {
  const [looking, setLooking] = useState<string | null>(null);
  const [last, setLast] = useState(chosen);
  if (last !== chosen) {
    setLast(chosen);
    setLooking(null);
    return [null, setLooking];
  }
  return [looking, setLooking];
}

export interface StagePreview {
  readonly chapter: ChapterDef["id"] | null;
  /** The stage whose floor plan shows. */
  readonly levelId: string;
  /** Not one stage of the chapter is open. */
  readonly locked: boolean;
}

/**
 * What the preview shows: the chosen stage, or, while the player looks through another tab, the
 * first stage of it that can be played.
 */
export function previewOf(
  chosen: string,
  looking: string | null,
  openStages: readonly string[],
  others: readonly string[],
): StagePreview {
  const home = tabOf(chosen);
  const tab = looking ?? home;
  const chapter = CHAPTERS.find((c) => c.id === tab);
  const id = chapter?.id ?? null;
  if (tab === home) return { chapter: id, levelId: chosen, locked: false };
  const stages = chapter?.stages ?? others;
  const open = chapter === undefined ? stages[0] : stages.find((s) => openStages.includes(s));
  return { chapter: id, levelId: open ?? stages[0] ?? chosen, locked: open === undefined };
}
