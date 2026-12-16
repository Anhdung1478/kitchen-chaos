import type { Page } from "@playwright/test";
import { chefPosition, debugMatch, waitForTickOrEnd } from "./debug";

/** A player who walks back and forth between two keys. */
export interface Walker {
  page: Page;
  keys: readonly [string, string];
}

/** How far `slot`'s chef is, in `page`'s view, from `from` (tiles); 0 when not seen. */
export async function distanceMoved(page: Page, slot: number, from: { x: number; y: number }) {
  const now = await chefPosition(page, slot);
  return now === null ? 0 : Math.hypot(now.x - from.x, now.y - from.y);
}

/**
 * Every walker holds its first key, `whileFirstLeg` runs (assertions while everyone moves), then
 * the walkers turn around every `legTicks` server ticks (as seen by `clock`) until `totalTicks`
 * have passed or the match leaves `playing`. All keys are released at the end. Returns the ticks
 * walked.
 */
export async function walkInLegs(
  walkers: readonly Walker[],
  clock: Page,
  opts: { totalTicks: number; legTicks: number; whileFirstLeg?: () => Promise<void> },
): Promise<number> {
  const startTick = (await debugMatch(clock))?.tick ?? 0;
  for (const w of walkers) await w.page.keyboard.down(w.keys[0]);
  await opts.whileFirstLeg?.();
  let lastTick = startTick;
  for (let n = 1; lastTick < startTick + opts.totalTicks; n += 1) {
    const reached = await waitForTickOrEnd(clock, startTick + n * opts.legTicks);
    if (reached === null || reached.phase !== "playing") break;
    lastTick = reached.tick;
    for (const w of walkers) {
      await w.page.keyboard.up(w.keys[(n + 1) % 2] ?? w.keys[0]);
      await w.page.keyboard.down(w.keys[n % 2] ?? w.keys[0]);
    }
  }
  for (const w of walkers) for (const key of w.keys) await w.page.keyboard.up(key);
  return lastTick - startTick;
}
