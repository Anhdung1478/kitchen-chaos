import type { Page } from "@playwright/test";
import type { DebugMatch } from "./debug";

// What one page shows of the mechanics of chapters 4 to 6, noted in the page at every frame in which
// it changes: a state that lasts a second or two (a knock-out, a rumble, a spray ring) is then not
// lost between two polls of the test process.

export interface Sight {
  /** The last applied snapshot's tick. */
  tick: number;
  /** This page's own chef is knocked out. */
  out: boolean;
  /** `env.planks`: per turning plank, it rests and joins two baskets. */
  planks: boolean[];
  /** The burning floor tiles, "x,y". */
  fires: string[];
  /** The HUD's eruption warning and "knocked out" message are in the page. */
  eruptionNotice: boolean;
  knockedOutNotice: boolean;
  /** The slots whose name tag is in the page: a chef who is out has none. */
  nameTags: number[];
  /** The tiles with a spray ring, "x,y". */
  fireRings: string[];
  /** The predicted own chef and the server-confirmed places, at the frame of the change (tiles). */
  me: { x: number; y: number };
  players: { slot: number; x: number; y: number }[];
}

interface SightGlobals {
  __kcDebug?: { match(): DebugMatch | null };
  __e2eSights?: Sight[];
  document: {
    querySelectorAll(selector: string): Iterable<{ getAttribute(name: string): string | null }>;
  };
  requestAnimationFrame(callback: () => void): number;
}

/** Starts noting what the page shows; it stops when the page's match goes away. */
export async function watchSights(page: Page): Promise<void> {
  await page.evaluate(() => {
    const g = globalThis as unknown as SightGlobals;
    const sights: Sight[] = [];
    g.__e2eSights = sights;
    const testIds = (prefix: string): string[] =>
      [...g.document.querySelectorAll(`[data-testid^="${prefix}"]`)].map((el) =>
        (el.getAttribute("data-testid") ?? "").slice(prefix.length),
      );
    let last = "";
    const frame = (): void => {
      const match = g.__kcDebug?.match() ?? null;
      if (match === null) return;
      const shown = {
        out: match.env.out,
        planks: match.env.planks,
        fires: match.env.floorFires,
        eruptionNotice: testIds("hud-eruption").length > 0,
        knockedOutNotice: testIds("hud-knocked-out").length > 0,
        nameTags: testIds("nametag-").map(Number),
        fireRings: testIds("fire-ring-"),
      };
      const key = JSON.stringify(shown);
      if (key !== last) {
        last = key;
        sights.push({
          ...shown,
          tick: match.tick,
          me: { x: match.me.x, y: match.me.y },
          players: match.players.map(({ slot, x, y }) => ({ slot, x, y })),
        });
      }
      g.requestAnimationFrame(frame);
    };
    frame();
  });
}

/** Everything noted so far, oldest first. */
export function sightsOf(page: Page): Promise<Sight[]> {
  return page.evaluate(() => (globalThis as unknown as SightGlobals).__e2eSights ?? []);
}

/** Waits until `found` accepts what the page has shown so far. */
export async function waitForSights(
  page: Page,
  what: string,
  found: (sights: readonly Sight[]) => boolean,
  timeout: number,
): Promise<Sight[]> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const sights = await sightsOf(page);
    if (found(sights)) return sights;
    if (Date.now() >= deadline) {
      throw new Error(
        `waited ${timeout} ms for ${what}; the last sights: ${JSON.stringify(sights.slice(-5))}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

export type Tile = readonly [number, number];

/**
 * The corners of the cheapest walk (tiles, and more for each turn) from `from` to a tile beside
 * `target`, over tiles `open` accepts, and that tile; null when there is none. The walk is straight
 * from each corner to the next, as `Chef.walk` needs. `straight`: its last leg leads at the target.
 */
export function routeBeside(
  from: Tile,
  target: Tile,
  open: (x: number, y: number) => boolean,
): { corners: Tile[]; beside: Tile; straight: boolean; cost: number } | null {
  const steps = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;
  // A turn costs as much as a few tiles: it takes the walker longer.
  const TURN = 3;
  interface Path {
    at: Tile;
    dir: number;
    cost: number;
    tiles: Tile[];
  }
  const queue: Path[] = [{ at: from, dir: -1, cost: 0, tiles: [] }];
  const done = new Set<string>();
  let best: { path: Path; straight: boolean; cost: number } | null = null;
  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const path = queue.shift() as Path;
    const [x, y] = path.at;
    const key = `${x},${y},${path.dir}`;
    if (done.has(key)) continue;
    done.add(key);
    if (Math.abs(x - target[0]) + Math.abs(y - target[1]) === 1) {
      const step = steps[path.dir];
      const straight = step !== undefined && x + step[0] === target[0] && y + step[1] === target[1];
      // Ahead, the walk can stop a tile short; from the side the chef has to turn to the target.
      const cost = path.cost + (straight ? -1 : TURN);
      if (best === null || cost < best.cost) best = { path, straight, cost };
    }
    for (const [dir, [dx, dy]] of steps.entries()) {
      const next: Tile = [x + dx, y + dy];
      if (!open(...next)) continue;
      const turn = path.dir === -1 || path.dir === dir ? 0 : TURN;
      queue.push({ at: next, dir, cost: path.cost + 1 + turn, tiles: [...path.tiles, next] });
    }
  }
  if (best === null) return null;
  const { tiles, at } = best.path;
  const corners = tiles.filter((tile, i) => {
    const before = tiles[i - 1] ?? from;
    const after = tiles[i + 1];
    return after === undefined || (after[0] !== before[0] && after[1] !== before[1]);
  });
  return { corners, beside: at, straight: best.straight, cost: best.cost };
}
