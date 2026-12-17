// The item defs that are cookware (pot, pan, steamer), for the scene's liquid and cook rules.
import type { CookwareId } from "@kc/game-content";

export const COOKWARE_DEFS: ReadonlySet<string> = new Set<CookwareId>(["pot", "pan", "steamer"]);

export function isCookwareDef(def: string): def is CookwareId {
  return COOKWARE_DEFS.has(def);
}
