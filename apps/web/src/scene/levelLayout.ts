// The renderer's LevelLayout from the game-core level the runtime loaded: station ids, tiles and
// crate contents come from loadLevel (1-based ids, contracts §2.2), never from the ASCII grid; the
// look comes from the level's theme; car lanes and turning planks from its environment, in its order
// (the poses of scene/environmentLooks.ts keep that order).
import type { LevelRuntime } from "@kc/game-core";
import { type IngredientId, type LevelLayout, type StationType } from "@kc/game-renderer";

export function levelLayoutFrom(level: LevelRuntime): LevelLayout {
  const { environment } = level.def;
  const cars = environment.find((m) => m.id === "cars");
  const turning = environment.find((m) => m.id === "turning-planks");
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
    ...(cars === undefined
      ? {}
      : {
          lanes: cars.lanes.map(({ axis, at, direction, vehicle }) => ({
            axis,
            at,
            direction,
            vehicle,
          })),
        }),
    ...(turning === undefined
      ? {}
      : { planks: turning.planks.map(({ pivot, length }) => ({ pivot: { ...pivot }, length })) }),
  };
}
