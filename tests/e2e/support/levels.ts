// The level data the specs need, read from the content package itself (the same source the server
// and the client build their levels from), so a content change cannot leave a spec behind.
// Content data is imported for layout and timing only, never to derive expected game rules.
import {
  CHAPTERS,
  getLevel,
  listRecipes,
  MAP_SYMBOLS,
  stageNumber,
  type LevelDef,
} from "../../../packages/game-content/src/index";

export { getLevel, listRecipes, stageNumber, type LevelDef };

/** The tab of the stage picker that holds the level: its chapter, or "others" for the test kitchen. */
export function chapterOf(levelId: string): string {
  return CHAPTERS.find((c) => c.stages.includes(levelId))?.id ?? "others";
}

/**
 * Whether a chef can stand on tile (x, y) of the level: floor or a spawn. Walls, water, the
 * gangplank (it retracts under a chef) and stations, crates included (lowercase letters), are not.
 */
export function standableTile(level: LevelDef, x: number, y: number): boolean {
  const symbol = level.grid[y]?.[x];
  if (symbol === undefined) return false;
  const def = MAP_SYMBOLS[symbol];
  if (def === undefined) return false; // a crate letter
  return def.kind === "spawn" || (def.kind === "tile" && def.tile === "floor");
}

/** The gangplank's phases in seconds, or null when the level has none. */
export function gangplankCycle(
  level: LevelDef,
): { extendedSeconds: number; retractedSeconds: number } | null {
  const plank = level.environment.find((e) => e.id === "gangplank");
  return plank === undefined
    ? null
    : { extendedSeconds: plank.extendedSeconds, retractedSeconds: plank.retractedSeconds };
}
