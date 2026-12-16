// The renderer's LevelLayout from the game-core level the runtime loaded: station ids, tiles and
// crate contents come from loadLevel (1-based ids, contracts §2.2), never from the ASCII grid.
import type { LevelRuntime } from "@kc/game-core";
import {
  LEVEL_IDS,
  type IngredientId,
  type LevelId,
  type LevelLayout,
  type StationType,
} from "@kc/game-renderer";

/** A level id the renderer has no theme for is drawn in the starter kitchen's theme. */
const FALLBACK_THEME: LevelId = "starter-kitchen";

function isLevelId(id: string): id is LevelId {
  return (LEVEL_IDS as readonly string[]).includes(id);
}

export function levelLayoutFrom(level: LevelRuntime, levelId: string): LevelLayout {
  return {
    levelId: isLevelId(levelId) ? levelId : FALLBACK_THEME,
    width: level.width,
    height: level.height,
    tiles: level.tiles,
    stations: level.stations.map((s) => ({
      id: s.id,
      type: s.type as StationType,
      x: s.x,
      y: s.y,
      ingredient: (s.crateIngredient ?? undefined) as IngredientId | undefined,
    })),
  };
}
