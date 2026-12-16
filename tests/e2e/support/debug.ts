import type { Page } from "@playwright/test";

// Read-only views of `window.__kcDebug` (apps/web/src/game/debugHook.ts), which `vite --mode test`
// installs. Only the fields the specs read are typed here; the web types need the DOM library.

export interface DebugPlayer {
  slot: number;
  /** Tiles. */
  x: number;
  y: number;
  /** Byte: 0 right, 64 down, 128 left, 192 up. */
  facing: number;
  heldItemId: number | null;
  connected: boolean;
}

export type DebugItemLoc =
  | { t: "held"; slot: number }
  | { t: "station"; id: number }
  | { t: "in"; item: number; index: number }
  | { t: "floor"; x: number; y: number }
  | { t: "fly"; x: number; y: number; dx: number; dy: number };

export interface DebugItem {
  id: number;
  def: string;
  state: string | null;
  loc: DebugItemLoc;
}

export interface DebugStation {
  id: number;
  type: string;
  x: number;
  y: number;
}

export interface DebugMatch {
  matchId: string;
  mySlot: number;
  phase: string;
  tick: number;
  timeLeft: number;
  score: number;
  players: DebugPlayer[];
  /** The predicted local chef (tiles). */
  me: { x: number; y: number; facing: number; seq: number };
  items: DebugItem[];
  stations: DebugStation[];
}

export interface DebugResult {
  matchId: string;
  score: number;
}

export interface DebugRoom {
  code: string;
  levelId: string;
}

export interface DebugStats {
  snapshots: number;
  corrections: { smoothed: number; snapped: number };
  inputsSent: number;
}

interface KcDebugView {
  route(): string;
  connection(): string;
  room(): DebugRoom | null;
  match(): DebugMatch | null;
  result(): DebugResult | null;
  stats(): DebugStats;
}

type DebugQuery = "route" | "connection" | "room" | "match" | "result" | "stats";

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
export const debugRoom = (page: Page) => query<DebugRoom>(page, "room");
export const debugResult = (page: Page) => query<DebugResult>(page, "result");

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
