// The renderer's LevelLayout from the game-core level the runtime loaded: station ids, tiles and
// crate contents come from loadLevel (1-based ids, contracts §2.2), never from the ASCII grid; the
// look comes from the level's theme.
import type { LevelRuntime } from "@kc/game-core";
import { type IngredientId, type LevelLayout, type StationType } from "@kc/game-renderer";

export function levelLayoutFrom(level: LevelRuntime): LevelLayout {
  return {
    theme: level.def.theme,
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
