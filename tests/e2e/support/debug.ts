import type { Page } from "@playwright/test";

// Read-only views of `window.__kcDebug` (apps/web/src/game/debugHook.ts), which `vite --mode test`
// installs. Only the fields the specs read are typed here; the web types need the DOM library.

export interface DebugPlayer {
  slot: number;
  x: number;
  y: number;
  connected: boolean;
}

export interface DebugMatch {
  matchId: string;
  mySlot: number;
  phase: string;
  tick: number;
  timeLeft: number;
  players: DebugPlayer[];
}

export interface DebugStats {
  snapshots: number;
  corrections: { smoothed: number; snapped: number };
  inputsSent: number;
}

interface KcDebugView {
  route(): string;
  connection(): string;
  match(): DebugMatch | null;
  stats(): DebugStats;
}

type DebugQuery = "route" | "connection" | "match" | "stats";

/**
 * Calls one `__kcDebug` getter. Null while the hook is not installed yet or the page is between
 * documents (a reload), so it can be polled through a navigation.
 */
async function query<T>(page: Page, name: DebugQuery): Promise<T | null> {
  try {
    return (await page.evaluate((getter) => {
      const hook = (globalThis as { __kcDebug?: KcDebugView }).__kcDebug;
      return hook === undefined ? null : (hook[getter]() as unknown);
    }, name)) as T | null;
  } catch {
    return null;
  }
}

export const debugMatch = (page: Page) => query<DebugMatch>(page, "match");
export const debugStats = (page: Page) => query<DebugStats>(page, "stats");
export const debugConnection = (page: Page) => query<string>(page, "connection");
export const debugRoute = (page: Page) => query<string>(page, "route");

/** Where `slot`'s chef is in this page's view, or null. */
export async function chefPosition(
  page: Page,
  slot: number,
): Promise<{ x: number; y: number } | null> {
  const player = (await debugMatch(page))?.players.find((p) => p.slot === slot);
  return player === undefined ? null : { x: player.x, y: player.y };
}

/**
 * Waits, in the page, until its match reaches `tick` or leaves `playing` (the match may end first),
 * and returns the match then.
 */
export async function waitForTickOrEnd(page: Page, tick: number): Promise<DebugMatch | null> {
  await page.waitForFunction(
    (target) => {
      const match = (globalThis as { __kcDebug?: KcDebugView }).__kcDebug?.match() ?? null;
      return match === null || match.phase !== "playing" || match.tick >= target;
    },
    tick,
    { timeout: 20_000 },
  );
  return debugMatch(page);
}
