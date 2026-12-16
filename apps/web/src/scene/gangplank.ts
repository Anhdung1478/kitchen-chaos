// How the gangplank looks, from the latest EnvSnap alone (contracts: phase 0 = extended for
// extendedSeconds, phase 1 = retracted), so a rejoin shows the right state without events.
import type { GangplankDef } from "@kc/game-content";
import type { EnvSnap } from "../net/protocol";
import { TICK_RATE } from "../net/protocol";

/** The warning shows for the last 1.5 s of the extended phase. */
const WARNING_TICKS = 90;

export function gangplankVisual(
  env: EnvSnap,
  def: GangplankDef,
  tick: number,
): { extension: 0 | 1; warning: boolean } {
  if (env.phase !== 0) return { extension: 0, warning: false };
  const extendedTicks = Math.round(def.extendedSeconds * TICK_RATE);
  return { extension: 1, warning: tick - env.since >= extendedTicks - WARNING_TICKS };
}
