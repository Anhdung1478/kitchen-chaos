import { deepFreeze } from "./freeze";
import type { ChapterDef } from "./schema";

/**
 * The campaign: chapters in order, each with its stages in order. A new stage needs its level file,
 * that level in `ALL_LEVELS` (levels/index.ts) in the same place, its id in a list here, and its
 * name and blurb in the client (`level.<id>`, `levelBlurb.<id>`, both languages).
 */
export const CHAPTERS: readonly ChapterDef[] = deepFreeze([
  {
    id: "starter-kitchen",
    nameKey: "chapter.starter-kitchen",
    stages: ["first-grill", "frying-corner", "starter-kitchen"],
  },
  {
    id: "night-market",
    nameKey: "chapter.night-market",
    stages: ["pho-stall", "steam-corner", "narrow-alley", "busy-stalls", "night-market"],
  },
  {
    id: "floating-restaurant",
    nameKey: "chapter.floating-restaurant",
    stages: [
      "twin-decks",
      "moving-plank",
      "boiling-deck",
      "slow-simmer",
      "wide-water",
      "dinner-rush",
      "floating-restaurant",
    ],
  },
  {
    id: "busy-street",
    nameKey: "chapter.busy-street",
    stages: ["street-corner", "crowded-pavement", "zebra-crossing", "two-way-street", "rush-hour"],
  },
  {
    id: "sky-balloons",
    nameKey: "chapter.sky-balloons",
    stages: ["first-flight", "two-planks", "three-baskets", "paper-windmill", "above-the-clouds"],
  },
  {
    id: "volcano-rim",
    nameKey: "chapter.volcano-rim",
    stages: ["warm-ground", "ash-rain", "hot-stones", "lava-river", "crater-kitchen"],
  },
]);
