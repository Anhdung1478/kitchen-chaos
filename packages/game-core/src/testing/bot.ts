// A scripted chef that cooks and serves one whole recipe by inputs only, through the input driver, on
// any level (core Task 27). It reads the state only to choose targets and to wait; every change to the
// match is an input. Game data comes from content() only. Never imported by non-test source.
import type { ContainerKind, CookwareDef, CookwareId, RecipeComponent } from "@kc/game-content";
import { content, ticks, transitionFor, tuning } from "../content";
import { contentsOf, heldItem, stationItem, type Item } from "../items";
import { homeStack, stackKind, type StationInstance } from "../level";
import type { MatchState, Slot } from "../match";
import type { Driver } from "./driver";
import {
  burntOnHeat,
  mindTheFires,
  nearestStation,
  restingPlace,
  waitCarefully,
} from "./firefighter";
import {
  cheapest,
  createDistances,
  placeable,
  routeOf,
  stationById,
  withCleanDish,
} from "./kitchenMap";
import { fightTicks, maxPathWait, press, stepLimit, targets, WALK_TICKS } from "./moves";

/** Every wait for cooking, chopping or washing allows the content's time plus this many ticks. */
const WAIT_MARGIN = 600;
/** The limit for the tries at one dish. */
const MAX_DISHES = 6;
/** How often a chef sets out for a station again after fire closed the way or lit the station. */
const MAX_TRIES = 20;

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
  counter: number;
  hatch: number; // the serving-window station
  asIs: Part[];
  grilled: { part: Part; grill: number }[];
  groups: CookGroup[];
}

function fail(recipeId: string, what: string, state: MatchState): never {
  throw new Error(`cookAndServe(${recipeId}) on ${state.level.def.id}: ${what}`);
}

function cookwareOn(state: MatchState, s: StationInstance): CookwareDef | null {
  const item = stationItem(state, s.id);
  return item?.kind === "cookware" ? content().cookware(item.def as CookwareId) : null;
}

/** The station the chef gets its next clean dish from. */
function cleanDish(state: MatchState, kind: ContainerKind): StationInstance {
  const [s] = withCleanDish(state, kind);
  if (s === undefined) throw new Error(`no clean ${kind} on ${state.level.def.id}`);
  return s;
}

/**
 * Which stations the dish goes over. A careful chef weighs the waits at roads and planks, and puts the
 * container where all the trips to it are shortest together, so that no pot crosses a plank twice; any
 * other chef puts it beside the serving hatch.
 */
function planRecipe(state: MatchState, recipeId: string, careful: boolean): Plan {
  const recipe = content().recipe(recipeId);
  const stations = state.level.stations;
  const dist = createDistances(state, careful);
  const ofType = (type: string) => stations.filter((s) => s.type === type);

  const clean = cleanDish(state, recipe.container);

  const windows = ofType("serving-window");
  const used = new Set<number>();
  const freeCounters = () =>
    ofType("counter").filter((s) => s.itemId === null && !used.has(s.id) && placeable(state, s));
  const toWindow = (s: StationInstance) =>
    Math.min(Infinity, ...windows.map((w) => dist(s.id, w.id)));
  /** The ways to a counter of everything that goes into the container, and of the container itself. */
  const trips = (s: StationInstance): number => {
    const from = (list: StationInstance[]) => Math.min(...list.map((x) => dist(x.id, s.id)));
    let sum = dist(clean.id, s.id) + toWindow(s);
    for (const c of recipe.components) {
      const { method } = c;
      if (c.state !== "cooked") {
        const { chop } = routeOf(recipeId, c, state);
        sum += from(
          chop
            ? ofType("board")
            : ofType("crate").filter((x) => x.crateIngredient === c.ingredient),
        );
      } else if (method === "grill") sum += from(ofType("grill"));
      else {
        // There with the food, and back to the stove with the empty vessel.
        sum += 2 * from(ofType("stove").filter((x) => cookwareOn(state, x)?.method === method));
      }
    }
    return sum;
  };
  const counter = cheapest(freeCounters(), careful ? trips : toWindow);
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

  return { counter: counter.id, hatch: hatch.id, asIs, grilled, groups };
}

// ---- moves -------------------------------------------------------------------------------------

/**
 * Walks to the station (waiting for a gangplank to extend when no path exists yet, and re-planning
 * after a push-off, both through the driver's navigator) and faces it. A careful chef sees to the fires
 * first, and again when one closes the way. Throws, naming `step`.
 */
function goTo(d: Driver, slot: Slot, stationId: number, step: string): void {
  try {
    if (d.careful) {
      const station = stationById(d.state, stationId);
      const maxTicks = WALK_TICKS + maxPathWait(d.state);
      for (let tries = 0; tries < MAX_TRIES; tries++) {
        mindTheFires(d, slot, stationId, step);
        if (d.reachStation(slot, stationId, maxTicks) && station.fire === null) return;
      }
      throw new Error(`station ${stationId} cannot be used for fire (tick ${d.state.tick})`);
    }
    d.until(() => d.accessTileFor(slot, stationId) !== null, maxPathWait(d.state));
    d.walkToStation(slot, stationId, WALK_TICKS);
  } catch (e) {
    throw new Error(`${step}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
  }
}

/** Something burnt while the chef was away: the dish is started again (only with a careful chef). */
class Spoiled extends Error {}

function expectFresh(d: Driver, step: string): void {
  if (!d.careful) return;
  const burnt = [...d.state.items.values()].find((i) => i.state === "burnt");
  if (burnt !== undefined) throw new Spoiled(`${step}: ${burnt.def} is burnt (${d.state.tick})`);
}

function isSpoiled(e: unknown): boolean {
  let error = e;
  while (error instanceof Error && !(error instanceof Spoiled)) error = error.cause;
  return error instanceof Spoiled;
}

/** goTo, then presses E. Throws, naming `step`, if the walk fails or the press is rejected. */
export function useStation(d: Driver, slot: Slot, stationId: number, step: string): void {
  goTo(d, slot, stationId, step);
  expectFresh(d, step);
  press(d, slot, stationId, step);
}

/** Holds Space at the station until pred holds; throws, naming `step`, after maxTicks. */
function holdPrepUntil(
  d: Driver,
  slot: Slot,
  stationId: number,
  pred: (s: MatchState) => boolean,
  maxTicks: number,
  step: string,
): void {
  for (let n = 0; !pred(d.state); n++) {
    if (n >= maxTicks) throw new Error(`${step}: not done within ${maxTicks} ticks`);
    if (d.careful && !targets(d.state, slot, stationId)) goTo(d, slot, stationId, step);
    expectFresh(d, step);
    d.holdPrep(slot, 1);
  }
}

/** Waits until pred holds; a careful chef keeps off the embers and uses the time to fight fires. */
function waitUntil(
  d: Driver,
  slot: Slot,
  pred: (s: MatchState) => boolean,
  maxTicks: number,
  step: string,
): void {
  try {
    if (d.careful) {
      const done = (): boolean => {
        if (!pred(d.state)) mindTheFires(d, slot, null, step);
        expectFresh(d, step);
        return pred(d.state);
      };
      waitCarefully(d, slot, done, maxTicks, step);
      return;
    }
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
    board,
    (s) => stationItem(s, board)?.state === "chopped",
    ticks(seconds) + WAIT_MARGIN,
    `${name}: chop on board ${board}`,
  );
  useStation(d, slot, board, `${name}: pick up from board ${board}`);
}

/**
 * Takes a clean dish from a stack or a rack. A rack with both kinds may give the other one first: that one
 * goes onto its own stack, and then the rack gives what the kitchen lacks.
 */
function takeClean(d: Driver, slot: Slot, kind: ContainerKind, recipeId: string): void {
  for (;;) {
    const from = cleanDish(d.state, kind);
    useStation(d, slot, from.id, `${recipeId}: take a clean ${kind}`);
    const got = heldItem(d.state, slot);
    if (got === null || got.def === kind) return;
    const other: ContainerKind = kind === "plate" ? "bowl" : "plate";
    const stack = homeStack(d.state.level, other);
    if (stack === null) throw new Error(`${recipeId}: no stack for a ${other}`);
    useStation(d, slot, stack.id, `${recipeId}: put the ${other} on its stack`);
  }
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

/** The next thing to do to get the kitchen back to how a dish finds it; null when it is. */
function nextToClear(state: MatchState, slot: Slot): { id: number; what: string } | null {
  const find = (ok: (s: StationInstance) => boolean, what: string) => {
    // With every one cut off by fire, any will do: goTo fights its way there.
    const s = nearestStation(state, slot, ok) ?? state.level.stations.find(ok);
    if (s === undefined) throw new Error(`nowhere to ${what}`);
    return { id: s.id, what };
  };
  const hot = burntOnHeat(state);
  const held = heldItem(state, slot);
  if (held === null) {
    if (hot !== null) return { id: hot.id, what: "take it off the heat" };
    const isLeft = (s: StationInstance): boolean => {
      const item = stationItem(state, s.id);
      if (item === null || item.kind === "extinguisher") return false;
      return item.kind !== "cookware" || item.contents.length > 0 || s.type !== "stove";
    };
    return state.level.stations.some(isLeft) ? find(isLeft, "clear it") : null;
  }
  // Off the heat first, before the burnt food there lights the station once more.
  const counter = hot === null ? null : restingPlace(state, slot);
  if (counter !== null) return { id: counter.id, what: "put it aside" };
  const isVessel = held.kind === "cookware" || held.kind === "container";
  if (!isVessel || held.contents.length > 0) return find((s) => s.type === "trash", "bin it");
  if (held.kind === "cookware") {
    return find((s) => s.type === "stove" && s.itemId === null, "put the vessel on a stove");
  }
  return find((s) => stackKind(s.type) === held.def, "put the container back");
}

/** After something burnt or an order ran out: bins all food, and puts every vessel back where a dish starts from. */
export function tidyUp(d: Driver, slot: Slot, step: string): void {
  const limit = stepLimit(d, fightTicks(d.state), step);
  for (;;) {
    limit();
    const next = nextToClear(d.state, slot);
    if (next === null) return;
    goTo(d, slot, next.id, `${step}: ${next.what}`);
    // A fire on the way may have changed what is to be done.
    if (nextToClear(d.state, slot)?.what !== next.what) continue;
    press(d, slot, next.id, `${step}: ${next.what}`);
  }
}

/**
 * Cooks and serves one dish of recipeId with `slot`, by inputs only, through `driver`. Throws a message
 * naming the step that failed. A careful chef whose food burns, because of a fire, bins it all and
 * starts the dish again, as a player would.
 */
export function cookAndServe(driver: Driver, slot: Slot, recipeId: string): void {
  for (let tries = 1; ; tries++) {
    try {
      cookOnce(driver, slot, recipeId);
      return;
    } catch (e) {
      if (!isSpoiled(e) || tries >= MAX_DISHES) throw e;
      tidyUp(driver, slot, `${recipeId}: tidy up`);
    }
  }
}

/**
 * One try at the dish.
 *
 * Order (timing-safe, see the Task 27 report): the container goes on the assembly counter; the parts
 * used as is (raw or chopped) go on it; each grilled part is grilled and added; each cookware is lifted
 * off its stove onto a staging counter and filled there, off the heat; then all of them go back on
 * their stoves together, and each is poured as soon as it is done, earliest first. Nothing waits on
 * the heat for a later ingredient, so nothing burns.
 */
function cookOnce(d: Driver, slot: Slot, recipeId: string): void {
  if (heldItem(d.state, slot) !== null)
    fail(recipeId, `slot ${slot} must start empty-handed`, d.state);
  const plan = planRecipe(d.state, recipeId, d.careful);
  const recipe = content().recipe(recipeId);

  takeClean(d, slot, recipe.container, recipeId);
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
      slot,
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
    waitUntil(
      d,
      slot,
      (s) => pending.some((g) => doneOnStove(s, g)),
      cookLimit,
      `${recipeId}: cook`,
    );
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
  const served = d.events.slice(before).some((e) => e.e === "orderServed" && e.slot === slot);
  if (!served) fail(recipeId, `the dish was not accepted at tick ${d.state.tick}`, d.state);
}

/**
 * Waits for the dirty container to reach the dirty return, takes the stack, loads the nearest sink
 * and washes until the sink is empty and every dish stands on the rack beside it. Throws, naming the step, on failure.
 */
export function washReturned(driver: Driver, slot: Slot, kind: ContainerKind): void {
  const d = driver;
  const t = tuning();
  const returns = d.state.level.stations.filter((s) => s.type === "dirty-return");
  const count = (s: StationInstance) => (kind === "plate" ? s.dirtyPlates : s.dirtyBowls);
  waitUntil(
    d,
    slot,
    () => returns.some((s) => count(s) > 0),
    ticks(t.dirtyReturnSeconds) + WAIT_MARGIN,
    `wash: the dirty ${kind} returns`,
  );
  const ret = returns.find((s) => count(s) > 0);
  if (ret === undefined) throw new Error("wash: no dirty return");
  useStation(d, slot, ret.id, `wash: take the dirty stack at ${ret.id}`);
  const dist = createDistances(d.state, d.careful);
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
    sink.id,
    () => sink.dirtyPlates + sink.dirtyBowls === 0,
    dishes * ticks(t.washSeconds) + WAIT_MARGIN,
    `wash: at sink ${sink.id}`,
  );
}
