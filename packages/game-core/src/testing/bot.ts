// A scripted chef that cooks and serves one whole recipe by inputs only, through the input driver, on
// any level (core Task 27). It reads the state only to choose targets and to wait; every change to the
// match is an input. Game data comes from content() only. Never imported by non-test source.
import type { ContainerKind, CookwareId, RecipeComponent } from "@kc/game-content";
import type { GameEvent } from "@kc/shared";
import { content, ticks, transitionFor, tuning } from "../content";
import { contentsOf, heldItem, stationItem, type Item } from "../items";
import type { StationInstance, TilePos } from "../level";
import type { MatchState, Slot } from "../match";
import { accessTile, type Driver } from "./driver";

/** Neighbour order, as in the driver: +x, +y, −x, −y. */
const STEPS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];
/** Every wait for cooking, chopping or washing allows the content's time plus this many ticks. */
const WAIT_MARGIN = 600;
/** Upper bound for one walk to a station, a gangplank wait included. */
const WALK_TICKS = 2400;

// ---- the static map ----------------------------------------------------------------------------

/** Floor or a dynamic tile (counted walkable whatever its phase), and no station: the map for planning. */
function plannable(state: MatchState, x: number, y: number): boolean {
  const { level } = state;
  if (x < 0 || y < 0 || x >= level.width || y >= level.height) return false;
  const i = y * level.width + x;
  if (level.stationIdAt[i] !== 0) return false;
  const tile = level.tiles[i];
  return tile === "floor" || tile === "gangplank";
}

function isDynamic(state: MatchState, x: number, y: number): boolean {
  return state.level.dynamicTiles.some((d) => d.pos.x === x && d.pos.y === y);
}

function stationById(state: MatchState, id: number): StationInstance {
  const s = state.level.stations[id - 1];
  if (s?.id !== id) throw new Error(`bot: no station ${id}`);
  return s;
}

/** The plannable 4-neighbours of a station that are not dynamic tiles. */
function accessTiles(state: MatchState, s: StationInstance): TilePos[] {
  return STEPS.map(([dx, dy]) => ({ x: s.x + dx, y: s.y + dy })).filter(
    (t) => plannable(state, t.x, t.y) && !isDynamic(state, t.x, t.y),
  );
}

/** A station the bot may place on: it has a static walkable side and no dynamic tile next to it. */
function placeable(state: MatchState, s: StationInstance): boolean {
  const nextToDynamic = STEPS.some(([dx, dy]) => isDynamic(state, s.x + dx, s.y + dy));
  return !nextToDynamic && accessTiles(state, s).length > 0;
}

/** Path lengths between stations on the planning map (BFS from every access tile of the source). */
function createDistances(state: MatchState): (a: number, b: number) => number {
  const cache = new Map<number, number[]>();
  const fromStation = (id: number): number[] => {
    const hit = cache.get(id);
    if (hit !== undefined) return hit;
    const { width, height } = state.level;
    const dist = new Array<number>(width * height).fill(Infinity);
    const queue = accessTiles(state, stationById(state, id));
    for (const t of queue) dist[t.y * width + t.x] = 0;
    for (let head = 0; head < queue.length; head++) {
      const cur = queue[head];
      if (cur === undefined) break;
      const base = dist[cur.y * width + cur.x] ?? Infinity;
      for (const [dx, dy] of STEPS) {
        const x = cur.x + dx;
        const y = cur.y + dy;
        if (!plannable(state, x, y) || dist[y * width + x] !== Infinity) continue;
        dist[y * width + x] = base + 1;
        queue.push({ x, y });
      }
    }
    cache.set(id, dist);
    return dist;
  };
  return (a, b) => {
    const dist = fromStation(a);
    const w = state.level.width;
    return Math.min(
      Infinity,
      ...accessTiles(state, stationById(state, b)).map((t) => dist[t.y * w + t.x] ?? Infinity),
    );
  };
}

/** The candidate with the lowest cost (ties: lower station id); null if none is finite. */
function cheapest(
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

// ---- the plan ----------------------------------------------------------------------------------

interface Part {
  component: RecipeComponent;
  /** Chopped on a board before use (its state or its cooking route needs "chopped"). */
  chop: boolean;
  crate: number;
  /** The board when chop. */
  board: number | null;
  /** Cooking seconds (0 when used as is). */
  cookSeconds: number;
}

interface CookGroup {
  cookware: number; // item id
  stove: number; // its stove at the start, where it cooks
  staging: number; // the counter where it is filled off the heat
  parts: Part[];
}

interface Plan {
  stack: number;
  counter: number;
  hatch: number; // the serving-window station
  asIs: Part[];
  grilled: { part: Part; grill: number }[];
  groups: CookGroup[];
}

function fail(recipeId: string, what: string, state: MatchState): never {
  throw new Error(`cookAndServe(${recipeId}) on ${state.level.def.id}: ${what}`);
}

/** Chop first? and the cooking seconds, from the ingredient's transitions. */
function routeOf(recipeId: string, c: RecipeComponent, state: MatchState) {
  const def = content().ingredient(c.ingredient);
  const chopT = transitionFor(def, "raw", "chop");
  if (c.state === "raw") return { chop: false, cookSeconds: 0 };
  if (c.state === "chopped") {
    if (chopT === undefined) fail(recipeId, `${c.ingredient} cannot be chopped`, state);
    return { chop: true, cookSeconds: 0 };
  }
  const method = c.method;
  if (method === undefined) fail(recipeId, `cooked ${c.ingredient} has no method`, state);
  const direct = transitionFor(def, "raw", method);
  if (direct !== undefined) return { chop: false, cookSeconds: direct.seconds };
  const afterChop = transitionFor(def, "chopped", method);
  if (afterChop !== undefined && chopT !== undefined) {
    return { chop: true, cookSeconds: afterChop.seconds };
  }
  return fail(recipeId, `no route to ${method} ${c.ingredient}`, state);
}

function planRecipe(state: MatchState, recipeId: string): Plan {
  const recipe = content().recipe(recipeId);
  const stations = state.level.stations;
  const dist = createDistances(state);
  const ofType = (type: string) => stations.filter((s) => s.type === type);

  const stackType = recipe.container === "plate" ? "plate-stack" : "bowl-stack";
  const stack = cheapest(
    ofType(stackType).filter((s) => s.clean > 0),
    () => 0,
  );
  if (stack === null) fail(recipeId, `no ${stackType} with a clean ${recipe.container}`, state);

  const windows = ofType("serving-window");
  const used = new Set<number>();
  const freeCounters = () =>
    ofType("counter").filter((s) => s.itemId === null && !used.has(s.id) && placeable(state, s));
  const toWindow = (s: StationInstance) =>
    Math.min(Infinity, ...windows.map((w) => dist(s.id, w.id)));
  const counter = cheapest(freeCounters(), toWindow);
  if (counter === null) fail(recipeId, "no free counter that reaches a serving hatch", state);
  used.add(counter.id);
  const hatch = cheapest(windows, (w) => dist(counter.id, w.id));
  if (hatch === null) fail(recipeId, "no serving hatch", state);

  const freeBoards = ofType("board").filter((s) => s.itemId === null && placeable(state, s));
  const parts: Part[] = recipe.components.map((component) => {
    const { chop, cookSeconds } = routeOf(recipeId, component, state);
    const crate = cheapest(
      ofType("crate").filter((s) => s.crateIngredient === component.ingredient),
      (s) => dist(s.id, counter.id),
    );
    if (crate === null) fail(recipeId, `no reachable crate of ${component.ingredient}`, state);
    let board: number | null = null;
    if (chop) {
      const b = cheapest(freeBoards, (s) => dist(crate.id, s.id));
      if (b === null) fail(recipeId, `no reachable free board for ${component.ingredient}`, state);
      board = b.id;
    }
    return { component, chop, crate: crate.id, board, cookSeconds };
  });

  const asIs = parts.filter((p) => p.component.state !== "cooked");
  const grillParts = parts.filter((p) => p.component.method === "grill");
  const grilled = grillParts.map((part) => {
    const grill = cheapest(
      ofType("grill").filter((s) => s.itemId === null && placeable(state, s)),
      (s) => dist(s.id, counter.id),
    );
    if (grill === null) fail(recipeId, `no free grill for ${part.component.ingredient}`, state);
    return { part, grill: grill.id };
  });

  // Cookware on stoves, in station id order; components assigned in recipe order up to capacity.
  const vessels: { item: Item; stove: number; room: number; parts: Part[] }[] = [];
  for (const s of ofType("stove")) {
    const item = stationItem(state, s.id);
    if (item?.kind !== "cookware" || item.contents.length > 0 || !placeable(state, s)) continue;
    const capacity = content().cookware(item.def as CookwareId).capacity;
    vessels.push({ item, stove: s.id, room: capacity, parts: [] });
  }
  for (const part of parts) {
    const method = part.component.method;
    if (part.component.state !== "cooked" || method === "grill") continue;
    const v = vessels.find(
      (x) => x.room > 0 && content().cookware(x.item.def as CookwareId).method === method,
    );
    if (v === undefined) {
      fail(recipeId, `no free cookware to ${method} ${part.component.ingredient}`, state);
    }
    v.parts.push(part);
    v.room -= 1;
  }
  const source = (p: Part) => p.board ?? p.crate;
  const groups: CookGroup[] = vessels
    .filter((v) => v.parts.length > 0)
    .map((v) => {
      const staging = cheapest(
        freeCounters(),
        (s) => dist(v.stove, s.id) + v.parts.reduce((n, p) => n + dist(source(p), s.id), 0),
      );
      if (staging === null) fail(recipeId, `no free counter to fill the ${v.item.def}`, state);
      used.add(staging.id);
      return { cookware: v.item.id, stove: v.stove, staging: staging.id, parts: v.parts };
    });

  return { stack: stack.id, counter: counter.id, hatch: hatch.id, asIs, grilled, groups };
}

// ---- moves -------------------------------------------------------------------------------------

/** The longest a chef may wait for a walkable path: one retracted phase of every mechanic, plus a second. */
function maxPathWait(state: MatchState): number {
  return state.level.def.environment.reduce((n, m) => n + ticks(m.retractedSeconds), 0) + 60;
}

function lastEvents(d: Driver, from: number): GameEvent[] {
  return d.events.slice(from);
}

/**
 * Walks to the station (waiting for a gangplank to extend when no path exists yet, and re-planning
 * after a push-off, both through the driver's navigator), faces it, and presses E. Throws, naming
 * `step`, if the walk fails or the press is rejected.
 */
export function useStation(d: Driver, slot: Slot, stationId: number, step: string): void {
  const before = d.events.length;
  try {
    d.until((s) => accessTile(s, slot, stationId) !== null, maxPathWait(d.state));
    d.walkToStation(slot, stationId, WALK_TICKS);
  } catch (e) {
    throw new Error(`${step}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
  }
  d.interact(slot);
  const rejected = lastEvents(d, before).find(
    (e): e is Extract<GameEvent, { e: "interactRejected" }> =>
      e.e === "interactRejected" && e.slot === slot,
  );
  if (rejected !== undefined) {
    throw new Error(
      `${step}: E at station ${stationId} rejected (${rejected.reason}) at tick ${d.state.tick}`,
    );
  }
}

/** Holds Space until pred holds; throws, naming `step`, after maxTicks. */
function holdPrepUntil(
  d: Driver,
  slot: Slot,
  pred: (s: MatchState) => boolean,
  maxTicks: number,
  step: string,
): void {
  for (let n = 0; !pred(d.state); n++) {
    if (n >= maxTicks) throw new Error(`${step}: not done within ${maxTicks} ticks`);
    d.holdPrep(slot, 1);
  }
}

function waitUntil(d: Driver, pred: (s: MatchState) => boolean, maxTicks: number, step: string) {
  try {
    d.until(pred, maxTicks);
  } catch (e) {
    throw new Error(`${step}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
  }
}

/** Takes the ingredient from its crate and, when the part needs it, chops it; ends holding it. */
function prepare(d: Driver, slot: Slot, part: Part, recipeId: string): void {
  const name = `${recipeId}: ${part.component.ingredient}`;
  useStation(d, slot, part.crate, `${name}: take from crate ${part.crate}`);
  if (!part.chop || part.board === null) return;
  const board = part.board;
  useStation(d, slot, board, `${name}: put on board ${board}`);
  const def = content().ingredient(part.component.ingredient);
  const seconds = transitionFor(def, "raw", "chop")?.seconds ?? 0;
  holdPrepUntil(
    d,
    slot,
    (s) => stationItem(s, board)?.state === "chopped",
    ticks(seconds) + WAIT_MARGIN,
    `${name}: chop on board ${board}`,
  );
  useStation(d, slot, board, `${name}: pick up from board ${board}`);
}

function cookwareItem(state: MatchState, id: number): Item {
  const item = state.items.get(id);
  if (item === undefined) throw new Error(`bot: cookware ${id} is gone`);
  return item;
}

/** The cookware is on its stove and everything in it is cooked. */
function doneOnStove(state: MatchState, g: CookGroup): boolean {
  const item = cookwareItem(state, g.cookware);
  if (item.loc.kind !== "onStation" || item.loc.stationId !== g.stove) return false;
  const inside = contentsOf(state, item);
  return inside.length > 0 && inside.every((i) => i.state === "cooked");
}

/**
 * Cooks and serves one dish of recipeId with `slot`, by inputs only, through `driver`. Throws a message
 * naming the step that failed.
 *
 * Order (timing-safe, see the Task 27 report): the container goes on the assembly counter; the parts
 * used as is (raw or chopped) go on it; each grilled part is grilled and added; each cookware is lifted
 * off its stove onto a staging counter and filled there, off the heat; then all of them go back on
 * their stoves together, and each is poured as soon as it is done, earliest first. Nothing waits on
 * the heat for a later ingredient, so nothing burns.
 */
export function cookAndServe(driver: Driver, slot: Slot, recipeId: string): void {
  const d = driver;
  if (heldItem(d.state, slot) !== null)
    fail(recipeId, `slot ${slot} must start empty-handed`, d.state);
  const plan = planRecipe(d.state, recipeId);
  const recipe = content().recipe(recipeId);

  useStation(d, slot, plan.stack, `${recipeId}: take a clean ${recipe.container}`);
  useStation(d, slot, plan.counter, `${recipeId}: put the ${recipe.container} on counter`);

  for (const part of plan.asIs) {
    prepare(d, slot, part, recipeId);
    useStation(d, slot, plan.counter, `${recipeId}: add ${part.component.ingredient}`);
  }

  for (const { part, grill } of plan.grilled) {
    const name = `${recipeId}: ${part.component.ingredient}`;
    prepare(d, slot, part, recipeId);
    useStation(d, slot, grill, `${name}: put on grill ${grill}`);
    waitUntil(
      d,
      (s) => stationItem(s, grill)?.state === "cooked",
      ticks(part.cookSeconds) + WAIT_MARGIN,
      `${name}: grill`,
    );
    useStation(d, slot, grill, `${name}: take from grill ${grill}`);
    useStation(d, slot, plan.counter, `${name}: add`);
  }

  for (const g of plan.groups) {
    const what = `${recipeId}: ${cookwareItem(d.state, g.cookware).def} of stove ${g.stove}`;
    useStation(d, slot, g.stove, `${what}: lift off the stove`);
    useStation(d, slot, g.staging, `${what}: put on counter ${g.staging}`);
    for (const part of g.parts) {
      prepare(d, slot, part, recipeId);
      useStation(d, slot, g.staging, `${what}: add ${part.component.ingredient}`);
    }
  }
  for (const g of plan.groups) {
    const what = `${recipeId}: ${cookwareItem(d.state, g.cookware).def} of stove ${g.stove}`;
    useStation(d, slot, g.staging, `${what}: pick up from counter ${g.staging}`);
    useStation(d, slot, g.stove, `${what}: put on the stove`);
  }

  const pending = [...plan.groups];
  const cookLimit =
    Math.max(0, ...plan.groups.flatMap((g) => g.parts.map((p) => ticks(p.cookSeconds)))) +
    WAIT_MARGIN;
  while (pending.length > 0) {
    waitUntil(d, (s) => pending.some((g) => doneOnStove(s, g)), cookLimit, `${recipeId}: cook`);
    const index = pending.findIndex((g) => doneOnStove(d.state, g));
    const g = pending[index];
    if (g === undefined) throw new Error(`${recipeId}: cook: nothing done`);
    pending.splice(index, 1);
    const what = `${recipeId}: ${cookwareItem(d.state, g.cookware).def} of stove ${g.stove}`;
    useStation(d, slot, g.stove, `${what}: pick up`);
    useStation(d, slot, plan.counter, `${what}: pour`);
    useStation(d, slot, g.stove, `${what}: put back`);
  }

  useStation(d, slot, plan.counter, `${recipeId}: pick up the dish`);
  const before = d.events.length;
  useStation(d, slot, plan.hatch, `${recipeId}: serve at the hatch ${plan.hatch}`);
  const served = lastEvents(d, before).some((e) => e.e === "orderServed" && e.slot === slot);
  if (!served) fail(recipeId, `the dish was not accepted at tick ${d.state.tick}`, d.state);
}

/**
 * Waits for the dirty container to reach the dirty return, takes the stack, loads the nearest sink
 * and washes until the sink is empty. Throws, naming the step, on failure.
 */
export function washReturned(driver: Driver, slot: Slot, kind: ContainerKind): void {
  const d = driver;
  const t = tuning();
  const returns = d.state.level.stations.filter((s) => s.type === "dirty-return");
  const count = (s: StationInstance) => (kind === "plate" ? s.dirtyPlates : s.dirtyBowls);
  waitUntil(
    d,
    () => returns.some((s) => count(s) > 0),
    ticks(t.dirtyReturnSeconds) + WAIT_MARGIN,
    `wash: the dirty ${kind} returns`,
  );
  const ret = returns.find((s) => count(s) > 0);
  if (ret === undefined) throw new Error("wash: no dirty return");
  useStation(d, slot, ret.id, `wash: take the dirty stack at ${ret.id}`);
  const dist = createDistances(d.state);
  const sink = cheapest(
    d.state.level.stations.filter((s) => s.type === "sink"),
    (s) => dist(ret.id, s.id),
  );
  if (sink === null) throw new Error("wash: no reachable sink");
  useStation(d, slot, sink.id, `wash: load sink ${sink.id}`);
  const dishes = sink.dirtyPlates + sink.dirtyBowls;
  holdPrepUntil(
    d,
    slot,
    () => sink.dirtyPlates + sink.dirtyBowls === 0,
    dishes * ticks(t.washSeconds) + WAIT_MARGIN,
    `wash: at sink ${sink.id}`,
  );
}
