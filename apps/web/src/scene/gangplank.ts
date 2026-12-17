// How the gangplank looks at a tick, extrapolated from the latest EnvSnap with game-core's own
// phase function (contracts 5.9), so a rejoin shows the right state without events and the plank
// is drawn at the tick the local prediction is at, not the tick of the last snapshot.
import { ENV_MECHANICS, type LevelRuntime } from "@kc/game-core";
import type { EnvSnap } from "../net/protocol";

/** The warning shows for the last 1.5 s of the extended phase. */
export const WARNING_TICKS = 90;

export interface GangplankLook {
  extension: 0 | 1;
  warning: boolean;
}

/**
 * A look function for one level: (latest EnvSnap, tick) -> the look at that tick, or the last
 * good look (null before any) when the snapshot cannot be read; that is tried and warned about
 * once per snapshot object, not every frame. One runtime is kept per snapshot object; a call
 * allocates only a small look object.
 */
export function gangplankLook(
  level: LevelRuntime,
): (env: EnvSnap, tick: number) => GangplankLook | null {
  const mechanic = ENV_MECHANICS.gangplank;
  const tile = level.dynamicTiles.find((d) => d.mechanic === "gangplank")?.pos;
  let cachedFor: EnvSnap | null = null;
  let cached: ReturnType<typeof mechanic.fromSnap> | null = null;
  let lastGood: GangplankLook | null = null;
  return (env, tick) => {
    if (tile === undefined) return null;
    if (cachedFor !== env) {
      cachedFor = env;
      try {
        cached = mechanic.fromSnap(env, level);
      } catch (e) {
        cached = null;
        if (import.meta.env.DEV)
          console.warn(`[kc] ignoring a bad gangplank snapshot: ${String(e)}`);
      }
    }
    if (cached === null) return lastGood;
    const runtime = cached;
    const at = (t: number): boolean => mechanic.isWalkableAt(runtime, tile.x, tile.y, t);
    lastGood = at(tick)
      ? { extension: 1, warning: !at(tick + WARNING_TICKS) }
      : { extension: 0, warning: false };
    return lastGood;
  };
}
