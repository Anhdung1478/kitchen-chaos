import type { DifficultyProfile, LevelDef } from "@kc/game-content";

/** def.profiles[String(playerCount)]: the same object, not a copy. */
export function selectProfile(def: LevelDef, playerCount: 2 | 3 | 4): DifficultyProfile {
  return def.profiles[String(playerCount) as "2" | "3" | "4"];
}
