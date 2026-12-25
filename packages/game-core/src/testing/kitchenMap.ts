// The static map of a level for test planning (core Task 27): floor, road and dynamic tiles counted
// walkable whatever their phase, stations excluded; the tiles to work from, which are never a road or a
// dynamic tile; path lengths between stations; the open tiles; and how a recipe component is reached
// from a crate. Reads game data through content() only. Never imported by
// non-test source.
import type { ContainerKind, RecipeComponent } from "@kc/game-content";
import { content, transitionFor } from "../content";
import { stackKind, type StationInstance, type TilePos } from "../level";
import type { MatchState } from "../match";

/** Neighbour order, as in the driver: +x, +y, −x, −y. */
export const STEPS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];
/** Floor, road or a dynamic tile (counted walkable whatever its phase), and no station: the map for planning. */
export function plannable(state: MatchState, x: number, y: number): boolean {
  const { level } = state;
  if (x < 0 || y < 0 || x >= level.width || y >= level.height) return false;
  const i = y * level.width + x;
  if (level.stationIdAt[i] !== 0) return false;
  const tile = level.tiles[i];
  return tile === "floor" || tile === "gangplank" || tile === "road" || tile === "plank";
}

export function isDynamic(state: MatchState, x: number, y: number): boolean {
  return state.level.dynamicTiles.some((d) => d.pos.x === x && d.pos.y === y);
}

export function isRoad(state: MatchState, x: number, y: number): boolean {
  const { level } = state;
  return x >= 0 && x < level.width && level.tiles[y * level.width + x] === "road";
}

/** A tile to stand and work on: plannable, and neither a road nor a dynamic tile. */
export function isWorkTile(state: MatchState, x: number, y: number): boolean {
  return plannable(state, x, y) && !isDynamic(state, x, y) && !isRoad(state, x, y);
}

export function stationById(state: MatchState, id: number): StationInstance {
  const s = state.level.stations[id - 1];
  if (s?.id !== id) throw new Error(`bot: no station ${id}`);
  return s;
}

/** The 4-neighbours of a station to work from. */
export function accessTiles(state: MatchState, s: StationInstance): TilePos[] {
  return STEPS.map(([dx, dy]) => ({ x: s.x + dx, y: s.y + dy })).filter((t) =>
    isWorkTile(state, t.x, t.y),
  );
}

/** Whether a walker's route leads over tile (x, y). */
export function isOnRoute(state: MatchState, x: number, y: number): boolean {
  return state.level.def.environment.some(
    (m) =>
      m.id === "walkers" &&
      m.routes.some((r) =>
        r.path.some((a, i) => {
          const b = r.path[i + 1];
          if (b === undefined) return false;
          const [x0, x1] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
          const [y0, y1] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
          return x >= x0 && x <= x1 && y >= y0 && y <= y1;
        }),
      ),
  );
}

/** A station the bot may place on: it has a static walkable side and no dynamic tile next to it. */
export function placeable(state: MatchState, s: StationInstance): boolean {
  const nextToDynamic = STEPS.some(([dx, dy]) => isDynamic(state, s.x + dx, s.y + dy));
  return !nextToDynamic && accessTiles(state, s).length > 0;
}

/** What it costs to step onto a road or a plank from beside it, in tiles walked: the wait to expect. */
const WAIT_TILES = { road: 2, plank: 12 } as const;

/**
 * Path lengths between stations on the planning map (from every access tile of the source), in tiles.
 * With `waits`, stepping onto a road or a turning plank costs more, for the time a chef waits there.
 */
export function createDistances(
  state: MatchState,
  waits = false,
): (a: number, b: number) => number {
  const cache = new Map<number, number[]>();
  const { width, height, tiles } = state.level;
  const stepCost = (from: number, to: number): number => {
    const type = tiles[to];
    if (!waits || type === tiles[from] || (type !== "road" && type !== "plank")) return 1;
    return 1 + WAIT_TILES[type];
  };
  const fromStation = (id: number): number[] => {
    const hit = cache.get(id);
    if (hit !== undefined) return hit;
    const dist = new Array<number>(width * height).fill(Infinity);
    // A tile goes back into the queue when a shorter way to it is found; without waits none ever is.
    const queue = accessTiles(state, stationById(state, id));
    for (const t of queue) dist[t.y * width + t.x] = 0;
    for (let head = 0; head < queue.length; head++) {
      const cur = queue[head];
      if (cur === undefined) break;
      const from = cur.y * width + cur.x;
      for (const [dx, dy] of STEPS) {
        const x = cur.x + dx;
        const y = cur.y + dy;
        const to = y * width + x;
        if (!plannable(state, x, y)) continue;
        const cost = (dist[from] ?? Infinity) + stepCost(from, to);
        if (cost >= (dist[to] ?? Infinity)) continue;
        dist[to] = cost;
        queue.push({ x, y });
      }
    }
    cache.set(id, dist);
    return dist;
  };
  return (a, b) => {
    const dist = fromStation(a);
    return Math.min(
      Infinity,
      ...accessTiles(state, stationById(state, b)).map((t) => dist[t.y * width + t.x] ?? Infinity),
    );
  };
}

/** How many clean dishes of a kind stand on the station: on its stack, or washed on a dish rack. */
export function cleanOn(s: StationInstance, kind: ContainerKind): number {
  if (s.type === "dish-rack") return kind === "plate" ? s.rackPlates : s.rackBowls;
  return stackKind(s.type) === kind ? s.clean : 0;
}

/** The clean dishes of a kind: all of them, and those of them that stand washed on a dish rack. */
export function cleanDishes(
  state: MatchState,
  kind: ContainerKind,
): { all: number; racked: number } {
  const { stations } = state.level;
  const sum = (list: readonly StationInstance[]) => list.reduce((n, s) => n + cleanOn(s, kind), 0);
  return { all: sum(stations), racked: sum(stations.filter((s) => s.type === "dish-rack")) };
}

/** Where a chef finds a clean dish of a kind: a stack while one has any, else a dish rack. In id order. */
export function withCleanDish(state: MatchState, kind: ContainerKind): StationInstance[] {
  const have = state.level.stations.filter((s) => cleanOn(s, kind) > 0);
  const stacks = have.filter((s) => s.type !== "dish-rack");
  return stacks.length > 0 ? stacks : have;
}

/** The candidate with the lowest cost (ties: lower station id); null if none is finite. */
export function cheapest(
  candidates: readonly StationInstance[],
  cost: (s: StationInstance) => number,
): StationInstance | null {
  let best: StationInstance | null = null;
  let bestCost = Infinity;
  for (const s of candidates) {
    const c = cost(s);
    if (c < bestCost || (c === bestCost && best !== null && s.id < best.id)) {
      best = s;
      bestCost = c;
    }
  }
  return best;
}

/** Chop first? and the cooking seconds, from the ingredient's transitions. */
export function routeOf(
  recipeId: string,
  c: RecipeComponent,
  state: MatchState,
): { chop: boolean; cookSeconds: number } {
  const fail: (what: string) => never = (what) => {
    throw new Error(`${recipeId} on ${state.level.def.id}: ${what}`);
  };
  const def = content().ingredient(c.ingredient);
  const chopT = transitionFor(def, "raw", "chop");
  if (c.state === "raw") return { chop: false, cookSeconds: 0 };
  if (c.state === "chopped") {
    if (chopT === undefined) fail(`${c.ingredient} cannot be chopped`);
    return { chop: true, cookSeconds: 0 };
  }
  const method = c.method;
  if (method === undefined) fail(`cooked ${c.ingredient} has no method`);
  const direct = transitionFor(def, "raw", method);
  if (direct !== undefined) return { chop: false, cookSeconds: direct.seconds };
  const afterChop = transitionFor(def, "chopped", method);
  if (afterChop !== undefined && chopT !== undefined) {
    return { chop: true, cookSeconds: afterChop.seconds };
  }
  return fail(`no route to ${method} ${c.ingredient}`);
}

/** A tile with floor on all four sides: no station is reached from it and nobody needs to stand on it. */
export function isOpenTile(state: MatchState, x: number, y: number): boolean {
  return isWorkTile(state, x, y) && STEPS.every(([dx, dy]) => isWorkTile(state, x + dx, y + dy));
}

/** The tile keys (y × width + x) reachable from `from` on the planning map without stepping on a dynamic tile. */
export function deckOf(state: MatchState, from: TilePos): Set<number> {
  const { width } = state.level;
  const seen = new Set<number>([from.y * width + from.x]);
  const queue: TilePos[] = [from];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    if (cur === undefined) break;
    for (const [dx, dy] of STEPS) {
      const x = cur.x + dx;
      const y = cur.y + dy;
      const key = y * width + x;
      if (seen.has(key) || !plannable(state, x, y) || isDynamic(state, x, y)) continue;
      seen.add(key);
      queue.push({ x, y });
    }
  }
  return seen;
}

/** The first access tile of the station (neighbour order +x, +y, −x, −y) on the given deck, or null. */
export function accessOnDeck(
  state: MatchState,
  s: StationInstance,
  deck: ReadonlySet<number>,
): TilePos | null {
  const w = state.level.width;
  return accessTiles(state, s).find((t) => deck.has(t.y * w + t.x)) ?? null;
}
