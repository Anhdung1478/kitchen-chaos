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
  /** Clean dishes on a stack and on a dish rack, dirty ones in the return and the sink. */
  plates: number;
  bowls: number;
}

export interface DebugMatch {
  matchId: string;
  levelId: string;
  mySlot: number;
  phase: string;
  tick: number;
  timeLeft: number;
  score: number;
  orders: { id: number; recipeId: string; timeLeft: number }[];
  players: DebugPlayer[];
  /** The predicted local chef (tiles). */
  me: { x: number; y: number; facing: number; seq: number };
  items: DebugItem[];
  stations: DebugStation[];
  /** Environment mechanics; gangplank is null and the lists are empty when the level has none. */
  env: {
    gangplank: "extended" | "retracted" | null;
    /** Per turning plank: it rests and joins two baskets. */
    planks: boolean[];
    /** The burning floor tiles, "x,y". */
    floorFires: string[];
    /** This page's own chef is knocked out. */
    out: boolean;
  };
}

export interface DebugResult {
  matchId: string;
  levelId: string;
  score: number;
  stars: number;
  ordersCompleted: number;
  ordersFailed: number;
  players: { userId: string; slot: number; chefId: string }[];
}

export interface DebugRoomPlayer {
  userId: string;
  slot: number;
  chefId: string;
  ready: boolean;
  connected: boolean;
}

export interface DebugRoom {
  code: string;
  phase: string;
  levelId: string;
  players: DebugRoomPlayer[];
}

export interface DebugStats {
  snapshots: number;
  corrections: { smoothed: number; snapped: number };
  inputsSent: number;
}

/** What the live game canvas was made with (apps/web graphicsInfo.ts ActiveGraphics). */
export interface DebugCanvasGraphics {
  quality: string;
  antialias: boolean;
  shadows: boolean;
  maxPixelRatio: number;
}

/** The quality setting, and the live canvas's graphics, or null without a game canvas. */
export interface DebugGraphics {
  quality: string;
  canvas: DebugCanvasGraphics | null;
  /** `blockout`: a placeholder model is in the scene right now. */
  scene: { blockout: boolean };
  /**
   * `warmedUp`: the match scene's shaders were precompiled (never while one failed); `programs`:
   * compiled so far; `failed`: of those, the ones whose link failed.
   */
  render: { warmedUp: boolean; reducedMotion: boolean; programs: number; failed: number };
}

/** The signed-in user as the page's session store has it. */
export interface DebugSession {
  userId: string;
  username: string;
  displayName: string;
}

interface KcDebugView {
  route(): string;
  session(): DebugSession | null;
  connection(): string;
  room(): DebugRoom | null;
  match(): DebugMatch | null;
  result(): DebugResult | null;
  stats(): DebugStats;
  graphics(): DebugGraphics;
}

type DebugQuery =
  "route" | "session" | "connection" | "room" | "match" | "result" | "stats" | "graphics";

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
export const debugSession = (page: Page) => query<DebugSession>(page, "session");
export const debugRoom = (page: Page) => query<DebugRoom>(page, "room");
export const debugResult = (page: Page) => query<DebugResult>(page, "result");
export const debugGraphics = (page: Page) => query<DebugGraphics>(page, "graphics");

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

/**
 * Waits until the page's match scene is built and drawn: warmed up with compiled shader programs.
 * A failed program link (which keeps `warmedUp` false) fails at once with the count: the console
 * names the program. Returns how long the wait took, in milliseconds.
 */
export async function waitForWarmScene(page: Page, timeoutMs = 20_000): Promise<number> {
  const started = Date.now();
  let last = "no graphics";
  while (Date.now() - started < timeoutMs) {
    const render = (await debugGraphics(page))?.render;
    if (render !== undefined) {
      if (render.failed > 0) {
        throw new Error(`${render.failed} shader program(s) failed to link (see the console)`);
      }
      if (render.warmedUp && render.programs > 0) return Date.now() - started;
      last = `warmedUp ${render.warmedUp}, programs ${render.programs}`;
    }
    await page.waitForTimeout(100);
  }
  throw new Error(`the match scene was not warmed up within ${timeoutMs} ms (${last})`);
}
