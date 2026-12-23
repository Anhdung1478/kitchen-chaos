// Ways through a kitchen with roads, turning planks, walkers and floor fires (milestone-12.md §B10,
// 12.13): the crossings of a level, when one is open, and the way that arrives first, waits included.
// Test support for the scripted chef. Never imported by non-test source.
import { ticks } from "../content";
import type { LevelRuntime, TilePos } from "../level";
import type { MatchState } from "../match";
import {
  forecastOf,
  longestWait,
  PLANK_MARGIN_SECONDS,
  ROAD_MARGIN_SECONDS,
  SLICE,
  walkTicks,
} from "./forecast";
import { isRoad, isWorkTile, STEPS } from "./kitchenMap";

/** Straight over a road, or over a plank that rests between two baskets; nobody stops on the way. */
export interface Crossing {
  kind: "road" | "plank";
  from: TilePos;
  /** The road or plank tiles, in walking order. */
  tiles: TilePos[];
  to: TilePos;
}

/** One step to the next tile (crossing null), or a whole crossing; not begun before tick notBefore. */
export interface Leg {
  to: TilePos;
  crossing: Crossing | null;
  notBefore: number;
}

/** A step from tile to tile counts as this many slices: 15 ticks, and a chef needs 14.3. */
const STEP_SLICES = 3;
/** A way is looked for within this many ticks on top of the longest waits. */
const LOOK_AHEAD = 1200;

function roadCrossings(state: MatchState): Crossing[] {
  const { width, height } = state.level;
  const found: Crossing[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isWorkTile(state, x, y)) continue;
      for (const [dx, dy] of STEPS) {
        const tiles: TilePos[] = [];
        let at = { x: x + dx, y: y + dy };
        while (isRoad(state, at.x, at.y)) {
          tiles.push(at);
          at = { x: at.x + dx, y: at.y + dy };
        }
        if (tiles.length > 0 && isWorkTile(state, at.x, at.y)) {
          found.push({ kind: "road", from: { x, y }, tiles, to: at });
        }
      }
    }
  }
  return found;
}

function plankCrossings(state: MatchState): Crossing[] {
  const found: Crossing[] = [];
  for (const plank of state.level.planks) {
    for (const tiles of plank.joins) {
      const [first, second] = tiles ?? [];
      const last = tiles?.at(-1);
      if (tiles === null || first === undefined || second === undefined || last === undefined) {
        continue;
      }
      const end = { x: last.x + second.x - first.x, y: last.y + second.y - first.y };
      for (const [dx, dy] of STEPS) {
        const near = { x: first.x + dx, y: first.y + dy };
        if (!isWorkTile(state, near.x, near.y)) continue;
        found.push({ kind: "plank", from: near, tiles, to: end });
        found.push({ kind: "plank", from: end, tiles: [...tiles].reverse(), to: near });
      }
    }
  }
  return found;
}

const crossingsOfLevel = new WeakMap<LevelRuntime, Crossing[]>();

/** Every crossing of the level, in both directions. */
export function crossingsOf(state: MatchState): readonly Crossing[] {
  let list = crossingsOfLevel.get(state.level);
  if (list === undefined) {
    list = [...roadCrossings(state), ...plankCrossings(state)];
    crossingsOfLevel.set(state.level, list);
  }
  return list;
}

/**
 * Whether a chef may begin the crossing at `tick` when it takes `need` ticks: no car comes near any of
 * the road's tiles, or the plank rests, all that time and the margin after it.
 */
export function isOpen(state: MatchState, c: Crossing, tick: number, need: number): boolean {
  const f = forecastOf(state);
  if (c.kind === "road") {
    const until = tick + need + ticks(ROAD_MARGIN_SECONDS);
    return !c.tiles.some((t) => f.carNear(t.x, t.y, tick, until));
  }
  const until = tick + need + ticks(PLANK_MARGIN_SECONDS);
  return c.tiles.every((t) => f.plankRests(t.x, t.y, tick, until));
}

const same = (a: TilePos, b: TilePos): boolean => a.x === b.x && a.y === b.y;

export interface RouteOptions {
  /** Tiles nobody may walk on now, such as those of other chefs. */
  blocked?: (x: number, y: number) => boolean;
  /** Walk as if there were no walkers. */
  ignoreWalkers?: boolean;
}

/**
 * The way from `from` that reaches a goal first, waits included, for a chef who starts now; null when
 * there is none in sight. A burning tile, and one on which an ember in the air will have landed, is no
 * way. The chef waits only where no walker comes too near, and never on a road or a plank.
 */
export function findRoute(
  state: MatchState,
  from: TilePos,
  isGoal: (x: number, y: number) => boolean,
  opts: RouteOptions = {},
): Leg[] | null {
  const { width, height } = state.level;
  const f = forecastOf(state);
  const now = state.tick;
  const size = width * height;
  const slices = Math.ceil((LOOK_AHEAD + 2 * longestWait(state.level)) / SLICE);
  const parent = new Int32Array(size * (slices + 1)).fill(-1);
  const layers: number[][] = Array.from({ length: slices + 1 }, () => []);
  const crossings = crossingsOf(state);
  const walkers = opts.ignoreWalkers !== true;

  const add = (x: number, y: number, slice: number, before: number): void => {
    if (slice > slices) return;
    const node = slice * size + y * width + x;
    if (parent[node] !== -1) return;
    parent[node] = before;
    layers[slice]?.push(y * width + x);
  };
  /** Whether the chef can be on the tile from tick a to tick b. */
  const free = (x: number, y: number, a: number, b: number): boolean =>
    opts.blocked?.(x, y) !== true &&
    f.burnsFrom(x, y) > b &&
    !(walkers && f.walkerNear(x, y, a, b));

  const start = from.y * width + from.x;
  parent[start] = -2;
  layers[0]?.push(start);
  for (let slice = 0; slice <= slices; slice++) {
    const tick = now + slice * SLICE;
    for (const key of layers[slice] ?? []) {
      const x = key % width;
      const y = (key - x) / width;
      const node = slice * size + key;
      if (isGoal(x, y)) return legsTo(state, parent, node, size, now);
      for (const [dx, dy] of STEPS) {
        const nx = x + dx;
        const ny = y + dy;
        if (!isWorkTile(state, nx, ny)) continue;
        const arrive = tick + STEP_SLICES * SLICE;
        if (free(nx, ny, tick + SLICE, arrive + SLICE)) add(nx, ny, slice + STEP_SLICES, node);
      }
      for (const c of crossings) {
        if (c.from.x !== x || c.from.y !== y) continue;
        const need = walkTicks(c.tiles.length + 1);
        if (!isOpen(state, c, tick, need)) continue;
        const way = [...c.tiles, c.to].every((t, i) => {
          const at = tick + walkTicks(i + 1);
          return free(t.x, t.y, at - 2 * SLICE, at + 2 * SLICE);
        });
        if (way) add(c.to.x, c.to.y, slice + Math.ceil(need / SLICE), node);
      }
      if (free(x, y, tick, tick + SLICE)) add(x, y, slice + 1, node);
    }
  }
  return null;
}

/**
 * Whether fire leaves any way to a goal for a chef who starts now and never has to wait: false means that
 * findRoute finds none either. It costs next to nothing, while a findRoute in vain looks through every tile
 * at every moment of the next minute. A tile an ember is about to hit is open for who passes in time.
 */
export function mayReach(
  state: MatchState,
  from: TilePos,
  isGoal: (x: number, y: number) => boolean,
): boolean {
  const { width } = state.level;
  const f = forecastOf(state);
  const seen = new Set([from.y * width + from.x]);
  let ring: TilePos[] = [from];
  for (let steps = 1; ring.length > 0; steps++) {
    if (ring.some((t) => isGoal(t.x, t.y))) return true;
    const arrive = state.tick + steps * STEP_SLICES * SLICE;
    const next: TilePos[] = [];
    const add = (t: TilePos): void => {
      const key = t.y * width + t.x;
      if (seen.has(key) || f.burnsFrom(t.x, t.y) <= arrive) return;
      seen.add(key);
      next.push(t);
    };
    for (const at of ring) {
      for (const [dx, dy] of STEPS) {
        const t = { x: at.x + dx, y: at.y + dy };
        if (isWorkTile(state, t.x, t.y)) add(t);
      }
      for (const c of crossingsOf(state)) if (same(c.from, at)) add(c.to);
    }
    ring = next;
  }
  return false;
}

/** The legs of the way that ends in `node`; the waits on a tile go into the start of the next leg. */
function legsTo(
  state: MatchState,
  parent: Int32Array,
  node: number,
  size: number,
  now: number,
): Leg[] {
  const { width } = state.level;
  const tileOf = (n: number): TilePos => ({
    x: (n % size) % width,
    y: Math.floor((n % size) / width),
  });
  const legs: Leg[] = [];
  let at = node;
  for (;;) {
    const before = parent[at] ?? -2;
    if (before < 0) break;
    const from = tileOf(before);
    const to = tileOf(at);
    if (!same(from, to)) {
      const step = Math.abs(from.x - to.x) + Math.abs(from.y - to.y) === 1;
      const crossing = step
        ? null
        : (crossingsOf(state).find((c) => same(c.from, from) && same(c.to, to)) ?? null);
      legs.push({ to, crossing, notBefore: now + Math.floor(before / size) * SLICE });
    }
    at = before;
  }
  return legs.reverse();
}

/**
 * A way to a goal whatever the clock says: roads and planks count as open, walkers as away. Burning
 * tiles, and those an ember is about to hit, are closed unless `throughFire`. The tiles in walking
 * order, both ends included, or null.
 */
export function wayTo(
  state: MatchState,
  from: TilePos,
  isGoal: (x: number, y: number) => boolean,
  throughFire = false,
): TilePos[] | null {
  const { width } = state.level;
  const f = forecastOf(state);
  const parent = new Map<number, number>([[from.y * width + from.x, -1]]);
  const queue: TilePos[] = [from];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    if (cur === undefined) break;
    const key = cur.y * width + cur.x;
    if (isGoal(cur.x, cur.y)) {
      const way: TilePos[] = [];
      for (let k = key; k !== -1; k = parent.get(k) ?? -1) {
        way.push({ x: k % width, y: Math.floor(k / width) });
      }
      return way.reverse();
    }
    const next = STEPS.map(([dx, dy]) => ({ x: cur.x + dx, y: cur.y + dy })).filter((t) =>
      isWorkTile(state, t.x, t.y),
    );
    for (const c of crossingsOf(state)) if (same(c.from, cur)) next.push(c.to);
    for (const t of next) {
      const k = t.y * width + t.x;
      if (parent.has(k) || (!throughFire && f.burnsFrom(t.x, t.y) !== Infinity)) continue;
      parent.set(k, key);
      queue.push(t);
    }
  }
  return null;
}
