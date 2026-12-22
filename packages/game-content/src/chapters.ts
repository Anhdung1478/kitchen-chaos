import { deepFreeze } from "./freeze";
import type { ChapterDef } from "./schema";

/**
 * The campaign: chapters in order, each with its stages in order. A new stage is a level file and
 * its place in a list here (and its names in the client).
 */
export const CHAPTERS: readonly ChapterDef[] = deepFreeze([
  { id: "starter-kitchen", nameKey: "chapter.starter-kitchen", stages: ["starter-kitchen"] },
  { id: "night-market", nameKey: "chapter.night-market", stages: ["night-market"] },
  {
    id: "floating-restaurant",
    nameKey: "chapter.floating-restaurant",
    stages: ["floating-restaurant"],
  },
]);
