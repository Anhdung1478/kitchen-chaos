import type { DifficultyProfile, LevelDef } from "@kc/game-content";
import type { PlayerCount } from "@kc/shared";

/** def.profiles[`${playerCount}`]: the same object, not a copy. */
export function selectProfile(def: LevelDef, playerCount: PlayerCount): DifficultyProfile {
  return def.profiles[`${playerCount}`];
}
