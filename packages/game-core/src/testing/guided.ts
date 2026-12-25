// Guided fuzz chefs: scripted step lists (station, action, wait-until) built from the state when a
// plan starts, run through the same walk/wait/face/act machinery as random play (plans.ts), with
// seeded perturbations. A cook makes fried rice, a washer brings dirty plates through the sink, a
// firefighter puts fires out (a late one only once a fire has spread), a thrower throws ingredients
// at its teammates and at stations, a catcher faces whoever holds an ingredient, and a baker fills
// bread. A dish runner carries dishes between the stacks, the rack and the sink on any level, and puts food
// that lies ready onto the last dish of a stack. They only read the state; every effect goes through their
// inputs.
// Test support for fuzz.ts. Never imported by non-test source.
import type {
  ContainerKind,
  CookMethod,
  CookwareId,
  RecipeComponent,
  StationType,
} from "@kc/game-content";
import { content } from "../content";
import { contentsOf, heldItem, stationItem, type Item } from "../items";
import { stackKind, type StationInstance } from "../level";
import type { MatchState, Slot } from "../match";
import { canChop, canGrill, cookwareRejects, floorFires } from "../processing";
import {
  componentMatches,
  componentOf,
  isBread,
  isExactDish,
  isValidPartial,
  takesFillings,
} from "../recipes";
import { withCleanDish } from "./kitchenMap";
import {
  between,
  busyRandomPlan,
  catchPlan,
  E,
  randomPlan,
  sequencePlan,
  idlePlan,
  taskPlan,
  throwPlan,
  wanderPlan,
  type Aim,
  type FloorSpot,
  type Plan,
  type PlanCtx,
  type Pred,
  type Task,
} from "./plans";

export type Role =
  | "random"
  | "cook"
  | "baker"
  | "washer"
  | "dishRunner"
  | "firefighter"
  | "lateFirefighter"
  | "thrower"
  | "catcher";

/** The dish the cook makes (LEVEL_KITCHEN can cook it). */
const RECIPE = "fried-rice";

// Perturbations, drawn per step when a guided plan is built.
const DROP_STEP = 0.02;
const WANDER_INSERT = 0.03;
const DELAY = 0.08;
const DELAY_MIN = 10;
const DELAY_MAX = 90;
const WRONG_PRESS = 0.02;
const WRONG_SPACE_TICKS = 30;
/** When a vessel is cooked, the cook this often leaves it on the heat and plays at random instead: it burns, then catches fire. */
const FORGET_VESSEL = 0.1;
const FORGET_MIN_TICKS = 900;
const FORGET_MAX_TICKS = 1400;
const IDLE_TICKS = 30;
const CHOP_MAX_TICKS = 400;
const WASH_MAX_TICKS = 1500;
const WASH_MIN_TICKS = 160;
const SPRAY_MAX_TICKS = 400;
const SERVE_WAIT_MAX = 1500;
const PLATE_WAIT_MAX = 900;
/** A washer this often brings a washed dish back to its stack. */
const BACK_TO_STACK = 0.4;
/** A dish runner this often plays at random instead, and this often brings a dish where it is less needed. */
const RUNNER_RANDOM = 0.15;
const RUNNER_OTHER_PLACE = 0.25;
/** A baker this often plays at random for a while, and this often does a wrong thing with what it holds. */
const BAKER_RANDOM = 0.01;
const BAKER_RANDOM_TICKS = 120;
const BAKER_WRONG = 0.06;
/** A baker starts nothing new while this many ingredients lie about: it throws one away. */
const BAKER_CLUTTER = 9;
/** A baker puts its bread on a crate this often, else on a counter. */
const BREAD_ON_CRATE = 0.3;
/** A thrower aims at a teammate this often, else at a random station. */
const AIM_AT_CHEF = 0.6;
const CATCH_MIN_TICKS = 60;
const CATCH_MAX_TICKS = 240;
/** On a level with a dynamic tile, a thrower this often carries equipment or a plate there instead and presses E over it. */
const PRESS_ON_PLANK = 0.25;
/** A late firefighter starts only when this many stations burn: one fire has spread. */
const LATE_FIRE_COUNT = 2;

/** A step of a guided plan: a station task, or a ready-made plan (wander, random play). */
type Step = { task: Task } | { plan: () => Plan };

// ---- reading the state ------------------------------------------------------------------------------

function firstStation(
  s: MatchState,
  pred: (st: StationInstance) => boolean,
): StationInstance | null {
  return s.level.stations.find(pred) ?? null;
}

const byId =
  (id: number) =>
  (s: MatchState): StationInstance | null =>
    s.level.stations[id - 1] ?? null;

const ofType =
  (type: StationType) =>
  (s: MatchState): StationInstance | null =>
    firstStation(s, (st) => st.type === type);

/** A station of the type with nothing on top and not burning; `prefer` first when it qualifies. */
const emptyOf =
  (type: StationType, prefer: number | null = null) =>
  (s: MatchState): StationInstance | null => {
    const ok = (st: StationInstance): boolean =>
      st.type === type && st.itemId === null && st.fire === null;
    const preferred = prefer === null ? undefined : s.level.stations[prefer - 1];
    return preferred !== undefined && ok(preferred) ? preferred : firstStation(s, ok);
  };

/** The first station whose top item matches. */
const holding =
  (pred: (item: Item) => boolean) =>
  (s: MatchState): StationInstance | null =>
    firstStation(s, (st) => {
      const item = stationItem(s, st.id);
      return item !== null && pred(item);
    });

const crateFor =
  (ingredient: string) =>
  (s: MatchState): StationInstance | null =>
    firstStation(s, (st) => st.type === "crate" && st.crateIngredient === ingredient);

/**
 * Where a plate stands for food: the counter or plate stack with the fullest plate on it (ties: lowest id),
 * else a plate stack with one plate left, which takes food as it is.
 */
function plateCounter(s: MatchState): StationInstance | null {
  let best: StationInstance | null = null;
  let most = -1;
  for (const st of s.level.stations) {
    const item = st.type === "counter" || st.type === "plate-stack" ? stationItem(s, st.id) : null;
    if (item?.def === "plate" && item.contents.length > most) {
      best = st;
      most = item.contents.length;
    }
  }
  return best ?? firstStation(s, (st) => st.type === "plate-stack" && st.clean === 1);
}

/** Where a clean plate can be taken: from the stack, or washed from a rack. */
const cleanPlates = (s: MatchState): StationInstance | null => withCleanDish(s, "plate")[0] ?? null;

function components(): readonly RecipeComponent[] {
  return content().recipe(RECIPE).components;
}

/** The recipe components not yet matched by the container's contents, or null if a content fits none. */
function missing(s: MatchState, container: Item): RecipeComponent[] | null {
  const left = [...components()];
  for (const child of contentsOf(s, container)) {
    const c = componentOf(child);
    const i = c === null ? -1 : left.findIndex((r) => componentMatches(c, r));
    if (i < 0) return null;
    left.splice(i, 1);
  }
  return left;
}

const orderOpen: Pred = (s) => s.orders.some((o) => o.recipeId === RECIPE);

/** The def of the cookware cooking by `method`, from the items in the match. */
function cookwareFor(s: MatchState, method: CookMethod): string | null {
  for (const item of s.items.values()) {
    if (item.kind !== "cookware") continue;
    if (content().cookware(item.def as CookwareId).method === method) return item.def;
  }
  return null;
}

// ---- building plans ---------------------------------------------------------------------------------

const task = (t: Task): Step => ({ task: t });
type Extra = Omit<Task, "station" | "act" | "requires">;
/** E with empty hands (to take something); the task aborts if the hands are full. */
const take = (slot: Slot, station: Task["station"], extra?: Extra): Step =>
  task({ station, act: E, requires: (s) => heldItem(s, slot) === null, ...extra });
/** E with full hands (to put or pour something); the task aborts if the hands are empty. */
const put = (slot: Slot, station: Task["station"], extra?: Extra): Step =>
  task({ station, act: E, requires: (s) => heldItem(s, slot) !== null, ...extra });

/** Steps that empty the chef's hands, keeping a plate's valid work on a counter. */
function clearHands(s: MatchState, slot: Slot, held: Item): Step[] {
  switch (held.kind) {
    case "ingredient":
      return [put(slot, ofType("trash"))];
    case "container": {
      const keep = held.contents.length === 0 || missing(s, held) !== null;
      return [...(keep ? [] : [put(slot, ofType("trash"))]), put(slot, emptyOf("counter"))];
    }
    case "cookware":
      return [
        ...(held.contents.length > 0 ? [put(slot, ofType("trash"))] : []),
        put(slot, emptyOf("stove", held.home)),
      ];
    case "extinguisher":
      return [put(slot, emptyOf("counter", held.home))];
    case "dirty-stack":
      return [put(slot, ofType("sink"))];
  }
}

/** Seeded perturbations: dropped steps, wander inserts, delays, wrong presses. */
function perturb(ctx: PlanCtx, steps: Step[]): Step[] {
  const { rng } = ctx;
  const out: Step[] = [];
  for (const step of steps) {
    if (!("task" in step)) {
      out.push(step);
      continue;
    }
    const [drop, wander, delay, wrong] = [rng.next(), rng.next(), rng.next(), rng.next()];
    if (drop < DROP_STEP) continue;
    if (wander < WANDER_INSERT) out.push({ plan: () => wanderPlan(rng) });
    const t: Task = { ...step.task };
    if (delay < DELAY) t.delay = between(rng, DELAY_MIN, DELAY_MAX);
    if (wrong < WRONG_PRESS) {
      const act = typeof t.act === "function" ? null : t.act;
      t.act = act?.kind === "e" ? { kind: "space", ticks: WRONG_SPACE_TICKS } : E;
    }
    out.push({ task: t });
  }
  return out;
}

function run(ctx: PlanCtx, steps: Step[]): Plan {
  return sequencePlan(
    perturb(ctx, steps).map((step) =>
      "task" in step ? (aborted) => taskPlan(ctx, step.task, aborted) : () => step.plan(),
    ),
  );
}

/** The plate the cook works on (on a counter) and the components it still lacks (all without a plate). */
function dish(s: MatchState): { counter: StationInstance | null; need: RecipeComponent[] | null } {
  const counter = plateCounter(s);
  const plate = counter === null ? null : stationItem(s, counter.id);
  return { counter, need: plate === null ? [...components()] : missing(s, plate) };
}

/** The station holding the cookware that cooks `comp`, or null (no method, or the cookware is elsewhere). */
function vesselFor(
  s: MatchState,
  comp: RecipeComponent,
): ((st: MatchState) => StationInstance | null) | null {
  const def = comp.method === undefined ? null : cookwareFor(s, comp.method);
  return def === null ? null : holding((i) => i.def === def);
}

/** The vessel's contents, or null when it is not on a station. */
function vesselContents(
  s: MatchState,
  vessel: (st: MatchState) => StationInstance | null,
): Item[] | null {
  const st = vessel(s);
  const item = st === null ? null : stationItem(s, st.id);
  return item === null ? null : contentsOf(s, item);
}

/** Chop `ing` on a board and add it to the plate, from wherever it is now. */
function chopSteps(s: MatchState, slot: Slot, ing: string, inHand: boolean): Step[] {
  const onBoard = holding((i) => i.def === ing && i.kind === "ingredient");
  const board = (st: MatchState): StationInstance | null => {
    const found = onBoard(st);
    return found?.type === "board" ? found : null;
  };
  const chopped: Pred = (st) => {
    const b = board(st);
    return b !== null && stationItem(st, b.id)?.state === "chopped";
  };
  const steps: Step[] = [];
  if (!inHand && board(s) === null) steps.push(take(slot, crateFor(ing)));
  if (inHand || board(s) === null) steps.push(put(slot, emptyOf("board")));
  steps.push(
    task({ station: board, act: { kind: "space", ticks: CHOP_MAX_TICKS, until: chopped } }),
    take(slot, board),
    put(slot, plateCounter),
  );
  return steps;
}

/** Pour the cooked vessel onto the plate and put it back on a stove. */
function pourSteps(
  slot: Slot,
  vessel: (st: MatchState) => StationInstance | null,
  home: number | null,
): Step[] {
  return [take(slot, vessel), put(slot, plateCounter), put(slot, emptyOf("stove", home))];
}

/**
 * Fried rice, one stage per plan, so that several cooks share the work (each claims what it does):
 * get a plate onto a counter; pour a cooked vessel; put a raw ingredient into its vessel; chop an
 * ingredient onto the plate; serve the complete plate. Burnt or wrong food is trashed first.
 */
function cookPlan(ctx: PlanCtx): Plan {
  const { state: s, slot, rng, claims } = ctx;
  claims.delete(slot);
  const claimedByOthers = (what: string): boolean =>
    [...claims].some(([other, c]) => other !== slot && c === what);
  const claim = (what: string): void => {
    claims.set(slot, what);
  };
  const { counter, need } = dish(s);
  const held = heldItem(s, slot);

  if (held !== null) {
    if (held.def === "plate" && missing(s, held)?.length === 0) {
      return run(ctx, [
        put(slot, ofType("serving-window"), { waitUntil: orderOpen, waitMax: SERVE_WAIT_MAX }),
      ]);
    }
    const comp = need?.find((c) => componentOf(held)?.ingredient === c.ingredient);
    if (held.kind === "ingredient" && comp !== undefined && counter !== null) {
      claim(comp.ingredient);
      if (
        componentMatches(
          { ingredient: held.def, state: held.state ?? "raw", method: held.method },
          comp,
        )
      ) {
        return run(ctx, [put(slot, plateCounter)]);
      }
      if (held.state === "raw" && comp.state === "chopped")
        return run(ctx, chopSteps(s, slot, comp.ingredient, true));
      const vessel = vesselFor(s, comp);
      if (held.state === "raw" && vessel !== null) return run(ctx, [put(slot, vessel)]);
    }
    if (held.kind === "cookware" && counter !== null && need !== null) {
      const inside = contentsOf(s, held);
      const fits = inside.length > 0 && inside.every((i) => i.state === "cooked");
      if (fits) return run(ctx, [put(slot, plateCounter), put(slot, emptyOf("stove", held.home))]);
    }
    return run(ctx, clearHands(s, slot, held));
  }

  if (counter === null) {
    const hasClean: Pred = (st) => cleanPlates(st) !== null;
    if (claimedByOthers("plate")) return idlePlan(ctx, IDLE_TICKS);
    claim("plate");
    return run(ctx, [
      // Resolved when the plan starts: without a clean plate it is the stack, where the chef waits for one.
      take(slot, (st) => cleanPlates(st) ?? ofType("plate-stack")(st), {
        waitUntil: hasClean,
        waitMax: PLATE_WAIT_MAX,
      }),
      put(slot, emptyOf("counter")),
    ]);
  }
  if (need === null) {
    // Someone put a wrong ingredient on it: empty it.
    return run(ctx, [
      take(slot, byId(counter.id)),
      put(slot, ofType("trash")),
      put(slot, emptyOf("counter")),
    ]);
  }
  if (need.length === 0) {
    if (claimedByOthers("serve")) return idlePlan(ctx, IDLE_TICKS);
    claim("serve");
    return run(ctx, [
      take(slot, byId(counter.id)),
      put(slot, ofType("serving-window"), { waitUntil: orderOpen, waitMax: SERVE_WAIT_MAX }),
    ]);
  }

  // Vessels: trash burnt or wrong food, pour cooked food, fill an empty one.
  for (const comp of need) {
    const vessel = vesselFor(s, comp);
    const inside = vessel === null ? null : vesselContents(s, vessel);
    // Not on a station: in someone's hands, or on its way home. Wait.
    if (vessel === null || inside === null || claimedByOthers(comp.ingredient)) continue;
    const home = vessel(s)?.id ?? null;
    if (vessel(s)?.type !== "stove") {
      // Someone left it off the heat: back onto a stove (food and all).
      claim(comp.ingredient);
      return run(ctx, [take(slot, vessel), put(slot, emptyOf("stove"))]);
    }
    const wrong =
      inside.some((i) => i.def !== comp.ingredient || i.state === "burnt") || inside.length > 1;
    if (wrong) {
      claim(comp.ingredient);
      return run(ctx, [
        take(slot, vessel),
        put(slot, ofType("trash")),
        put(slot, emptyOf("stove", home)),
      ]);
    }
    if (inside.length === 1 && inside.every((i) => i.state === "cooked")) {
      claim(comp.ingredient);
      if (rng.next() < FORGET_VESSEL) {
        // Leaves it on the heat: it burns and, later, catches fire.
        return busyRandomPlan(ctx, between(rng, FORGET_MIN_TICKS, FORGET_MAX_TICKS));
      }
      return run(ctx, pourSteps(slot, vessel, home));
    }
    if (inside.length === 0) {
      claim(comp.ingredient);
      return run(ctx, [take(slot, crateFor(comp.ingredient)), put(slot, vessel)]);
    }
  }
  for (const comp of need) {
    if (comp.state !== "chopped" || claimedByOthers(comp.ingredient)) continue;
    claim(comp.ingredient);
    return run(ctx, chopSteps(s, slot, comp.ingredient, false));
  }
  return idlePlan(ctx, IDLE_TICKS); // waiting for the vessels
}

/** The station an item lies on; null when it is held, flying or inside something. */
const placeOf =
  (id: number) =>
  (s: MatchState): StationInstance | null => {
    const loc = s.items.get(id)?.loc;
    return loc?.kind === "onStation" ? byId(loc.stationId)(s) : null;
  };

/** The bread takes `from` (an ingredient, or cookware with cooked contents) by the menu. */
function fillsBread(s: MatchState, bread: Item, from: Item): boolean {
  if (!takesFillings(bread) || isBread(from) || from.kind === "container") return false;
  const added = from.kind === "cookware" ? contentsOf(s, from) : [from];
  const all = [bread, ...contentsOf(s, bread), ...added].map(componentOf);
  return (
    added.length > 0 &&
    isValidPartial(
      all.flatMap((c) => c ?? []),
      "plate",
      s.menu,
    )
  );
}

/** The menu's dish on this plate, or null. */
function dishOn(s: MatchState, plate: Item): string | null {
  const all = contentsOf(s, plate).flatMap((i) => componentOf(i) ?? []);
  if (plate.def !== "plate") return null;
  return s.menu.find((r) => isExactDish({ container: "plate", contents: all }, r))?.id ?? null;
}

/** What a baker does with what it holds: on with the work, or once in a while something wrong. */
function bakerHeldSteps(ctx: PlanCtx, held: Item, lying: Item[]): Step[] {
  const { state: s, slot, rng } = ctx;
  const pick = <T>(list: readonly T[]): T | undefined => list[rng.int(Math.max(1, list.length))];
  const onto = (item: Item | undefined): Step[] =>
    item === undefined ? [] : [put(slot, placeOf(item.id))];
  if (rng.next() < BAKER_WRONG) {
    const any = pick(s.level.stations);
    return any === undefined ? [] : [put(slot, byId(any.id))];
  }
  if (held.kind === "container") {
    const dish = dishOn(s, held);
    if (dish !== null) {
      const waitUntil: Pred = (st) => st.orders.some((o) => o.recipeId === dish);
      return [put(slot, ofType("serving-window"), { waitUntil, waitMax: SERVE_WAIT_MAX })];
    }
    const breads = lying.filter((i) => takesFillings(i) && i.contents.length > 0);
    return breads.length > 0 ? onto(pick(breads)) : [put(slot, emptyOf("counter"))];
  }
  if (held.kind === "cookware") {
    const bread = pick(lying.filter((i) => fillsBread(s, i, held)));
    return bread === undefined
      ? clearHands(s, slot, held)
      : [...onto(bread), put(slot, emptyOf("stove", held.home))];
  }
  if (held.kind !== "ingredient") return clearHands(s, slot, held);
  if (held.state === "burnt") return [put(slot, ofType("trash"))];
  if (takesFillings(held)) {
    const fillings = lying.filter((i) => fillsBread(s, held, i));
    if (fillings.length > 0) return onto(pick(fillings));
    const plate = pick(lying.filter((i) => i.def === "plate"));
    if (held.contents.length > 0 && plate !== undefined) return onto(plate);
    return [put(slot, emptyOf(rng.next() < BREAD_ON_CRATE ? "crate" : "counter"))];
  }
  const breads = lying.filter((i) => fillsBread(s, i, held));
  if (breads.length > 0) return onto(pick(breads));
  if (canGrill(held)) return [put(slot, emptyOf("grill"))];
  if (canChop(held)) return [put(slot, emptyOf("board"))];
  const vessel = lying.find(
    (i) => i.def === "pan" && cookwareRejects(i, contentsOf(s, i), held) === null,
  );
  return vessel === undefined ? [put(slot, emptyOf("counter"))] : onto(vessel);
}

/**
 * Banh mi without a plate until the end: grills bread, prepares fillings, puts them into bread that lies on a counter
 * or a crate or that it holds, then brings bread and plate together and serves. Each plan is one errand,
 * chosen at random among those that make sense now (food in work first), so bakers share the work without claims.
 */
function bakerPlan(ctx: PlanCtx): Plan {
  const { state: s, slot, rng } = ctx;
  if (rng.next() < BAKER_RANDOM) return busyRandomPlan(ctx, BAKER_RANDOM_TICKS);
  const lying = [...s.items.values()].filter((i) => placeOf(i.id)(s) !== null);
  const held = heldItem(s, slot);
  if (held !== null) return run(ctx, bakerHeldSteps(ctx, held, lying));

  const food = lying.filter((i) => i.kind === "ingredient");
  const breads = food.filter(takesFillings);
  const filled = breads.some((i) => i.contents.length > 0);
  const get = (item: Item): Step[] => [take(slot, placeOf(item.id))];
  const first: Step[][] = []; // would burn, or is half done
  const then: Step[][] = [];
  for (const item of lying) {
    const on = placeOf(item.id)(s)?.type;
    const inside = contentsOf(s, item);
    if (item.kind === "container") {
      if (dishOn(s, item) !== null) first.push(get(item));
      else if (filled) then.push(get(item));
    } else if (item.kind === "cookware") {
      if (inside.length > 0 && inside.every((i) => i.state === "cooked")) first.push(get(item));
    } else if (item.kind === "ingredient") {
      if (item.state === "burnt") first.push([...get(item), put(slot, ofType("trash"))]);
      else if (on === "board" && canChop(item)) {
        const until: Pred = (st) => st.items.get(item.id)?.state !== "raw";
        const act = { kind: "space", ticks: CHOP_MAX_TICKS, until } as const;
        first.push([task({ station: placeOf(item.id), act }), ...get(item)]);
      } else if (on === "grill") {
        if (item.state === "cooked") first.push(get(item));
      } else if (canChop(item) || canGrill(item)) first.push(get(item));
      else if (breads.some((b) => fillsBread(s, b, item) || fillsBread(s, item, b))) {
        then.push(get(item));
      } else if (food.length >= BAKER_CLUTTER)
        then.push([...get(item), put(slot, ofType("trash"))]);
      if (takesFillings(item) && item.contents.length > 0) then.push(get(item));
    }
  }
  if (food.length < BAKER_CLUTTER) {
    const wanted = new Set(s.menu.flatMap((r) => r.components.map((c) => c.ingredient)));
    for (const item of food) if (!isBread(item) || breads.length === 0) wanted.delete(item.def);
    const next = [...wanted][rng.int(Math.max(1, wanted.size))];
    if (next !== undefined) then.push([take(slot, crateFor(next))]);
  }
  if (!lying.some((i) => i.def === "plate")) {
    then.push([take(slot, cleanPlates), put(slot, emptyOf("counter"))]);
  }
  const errands = first.length > 0 ? first : then;
  const errand = errands[rng.int(Math.max(1, errands.length))];
  return errand === undefined ? idlePlan(ctx, IDLE_TICKS) : run(ctx, errand);
}

/**
 * Dirty return → sink → Space until the sink is empty: every dish stands on the rack then. Now and then the
 * washer brings one from there back to its stack.
 */
function washerPlan(ctx: PlanCtx): Plan {
  const { state: s, slot } = ctx;
  const held = heldItem(s, slot);
  if (held !== null && held.kind !== "dirty-stack") return run(ctx, clearHands(s, slot, held));
  const sink = ofType("sink")(s);
  const ret = firstStation(
    s,
    (st) => st.type === "dirty-return" && st.dirtyPlates + st.dirtyBowls > 0,
  );
  if (
    sink === null ||
    (held === null && ret === null && sink.dirtyPlates + sink.dirtyBowls === 0)
  ) {
    return idlePlan(ctx, IDLE_TICKS);
  }
  const steps: Step[] = [];
  if (held === null && ret !== null) steps.push(take(slot, byId(ret.id)));
  if (held !== null || ret !== null) steps.push(put(slot, byId(sink.id)));
  const washed: Pred = (st) => {
    const k = byId(sink.id)(st);
    return k !== null && k.dirtyPlates + k.dirtyBowls === 0;
  };
  steps.push(
    task({ station: byId(sink.id), act: { kind: "space", ticks: WASH_MAX_TICKS, until: washed } }),
  );
  if (ctx.rng.next() < BACK_TO_STACK) {
    const itsStack = (st: MatchState): StationInstance | null => {
      const dish = heldItem(st, slot)?.def;
      return firstStation(st, (x) => stackKind(x.type) === dish);
    };
    steps.push(take(slot, ofType("dish-rack")), put(slot, itsStack));
  }
  return run(ctx, steps);
}

/** The food may go on an empty dish of that kind: it is part of a dish of the menu as it is. */
function fitsEmpty(s: MatchState, kind: ContainerKind, food: Item): boolean {
  const c = food.contents.length === 0 ? componentOf(food) : null;
  return c !== null && isValidPartial([c], kind, s.menu);
}

/** The stacks with one clean dish left that takes the food as it is. */
function lastDishFor(s: MatchState, food: Item): StationInstance[] {
  return s.level.stations.filter((st) => {
    const kind = stackKind(st.type);
    return kind !== null && st.clean === 1 && st.itemId === null && fitsEmpty(s, kind, food);
  });
}

/**
 * One errand of a dish runner, at random among those that make sense now: food that lies ready onto the last
 * dish of a stack; that dish into the bin and back; dishes from a full stack to the rack and from the rack to
 * a stack that has none; dirty ones into the sink; washing. Works on every level, whatever its menu.
 */
function dishRunnerPlan(ctx: PlanCtx): Plan {
  const { state: s, slot, rng } = ctx;
  if (rng.next() < RUNNER_RANDOM) return randomPlan(ctx);
  const pick = <T>(list: readonly T[]): T | undefined => list[rng.int(Math.max(1, list.length))];
  const stations = s.level.stations;
  const held = heldItem(s, slot);
  if (held?.kind === "ingredient") {
    const last = pick(lastDishFor(s, held));
    return run(ctx, [put(slot, last === undefined ? ofType("trash") : byId(last.id))]);
  }
  if (held?.kind === "container") {
    if (held.contents.length > 0) return run(ctx, [put(slot, ofType("trash"))]);
    const stack = stations.find((st) => stackKind(st.type) === held.def);
    // A stack without a dish wants one; else the rack takes it.
    const wants = stack !== undefined && stack.itemId === null && stack.clean === 0;
    const toStack = wants !== rng.next() < RUNNER_OTHER_PLACE;
    return run(ctx, [
      put(slot, toStack && stack !== undefined ? byId(stack.id) : ofType("dish-rack")),
    ]);
  }
  if (held !== null) return run(ctx, clearHands(s, slot, held));

  const errands: Step[] = [];
  for (const st of stations) {
    const food = stationItem(s, st.id);
    const racked = st.rackPlates + st.rackBowls;
    const filled = stackKind(st.type) !== null && food !== null;
    const ready = food?.kind === "ingredient" && lastDishFor(s, food).length > 0;
    const dirtyReturn = st.type === "dirty-return" && st.dirtyPlates + st.dirtyBowls > 0;
    if (filled || ready || racked > 0 || st.clean > 1 || dirtyReturn) {
      errands.push(take(slot, byId(st.id)));
    }
    if (st.type === "sink" && st.dirtyPlates + st.dirtyBowls > 0) {
      const act = { kind: "space", ticks: between(rng, WASH_MIN_TICKS, WASH_MAX_TICKS) } as const;
      const until: Pred = (x) => {
        const sink = byId(st.id)(x);
        return sink === null || sink.dirtyPlates + sink.dirtyBowls === 0;
      };
      errands.push(task({ station: byId(st.id), act: { ...act, until } }));
    }
  }
  const errand = pick(errands);
  return errand === undefined ? randomPlan(ctx) : run(ctx, [errand]);
}

/** The floor tile that has burnt for the shortest time, to be faced like a station; or null. */
function burningTile(s: MatchState): FloorSpot | null {
  const fires = [...floorFires(s)].sort(
    (a, b) => b.sinceTick - a.sinceTick || a.y - b.y || a.x - b.x,
  );
  const [last] = fires;
  return last === undefined ? null : { kind: "floor", x: last.x, y: last.y };
}

/**
 * When a station or, on a volcano, a floor tile burns: take the extinguisher, spray until out, put it
 * back, trash the burnt food.
 */
function firefighterPlan(ctx: PlanCtx): Plan {
  const { state: s, slot } = ctx;
  const held = heldItem(s, slot);
  const tile = burningTile(s);
  const station = firstStation(s, (st) => st.fire !== null);
  if (held !== null && ((tile ?? station) === null || held.kind !== "extinguisher")) {
    return run(ctx, clearHands(s, slot, held));
  }
  if (tile === null && station === null) return idlePlan(ctx, IDLE_TICKS);
  const steps: Step[] = [];
  let home: number | null = held?.home ?? null;
  if (held === null) {
    const ext = holding((i) => i.kind === "extinguisher");
    const where = ext(s);
    if (where === null) return idlePlan(ctx, IDLE_TICKS); // someone holds it, or it is on its way home
    home = stationItem(s, where.id)?.home ?? null;
    steps.push(take(slot, ext));
  }
  const spray = (target: Task["station"], out: Pred): Step =>
    task({ station: target, act: { kind: "space", ticks: SPRAY_MAX_TICKS, until: out } });
  const putBack = put(slot, emptyOf("counter", home));
  if (tile !== null) {
    const isOut: Pred = (st) => !floorFires(st).some((f) => f.x === tile.x && f.y === tile.y);
    return run(ctx, [...steps, spray(() => tile, isOut), putBack]);
  }
  if (station === null) return idlePlan(ctx, IDLE_TICKS); // unreachable: one of the two burns
  const out: Pred = (st) => byId(station.id)(st)?.fire === null;
  steps.push(spray(byId(station.id), out), putBack);
  const food = stationItem(s, station.id);
  if (food !== null) {
    const pickable: Pred = (st) => out(st) && stationItem(st, station.id) !== null;
    steps.push(
      take(slot, byId(station.id), { waitUntil: pickable, waitMax: 30 }),
      put(slot, ofType("trash")),
    );
    if (food.kind === "cookware") steps.push(put(slot, emptyOf("stove", station.id)));
  }
  return run(ctx, steps);
}

/** The centre of the nearest other present chef (lowest slot on a tie) for which `pred` holds, or null. */
function nearestChef(
  s: MatchState,
  slot: Slot,
  pred: (other: Slot) => boolean,
): { x: number; y: number } | null {
  const me = s.players.find((p) => p.slot === slot)?.body;
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (const p of s.players) {
    if (!p.present || p.slot === slot || me === undefined || !pred(p.slot)) continue;
    const d = (p.body.x - me.x) ** 2 + (p.body.y - me.y) ** 2;
    if (d < bestD) [best, bestD] = [{ x: p.body.x, y: p.body.y }, d];
  }
  return best;
}

/**
 * Takes an ingredient from a random crate, then throws it from a random tile at a teammate or a
 * station. On a level with a dynamic tile it sometimes carries cookware, the extinguisher or a plate
 * there instead and presses E over that tile, which must leave the item in its hands.
 */
function throwerPlan(ctx: PlanCtx): Plan {
  const { state: s, slot, rng } = ctx;
  const held = heldItem(s, slot);
  if (held !== null && held.kind !== "ingredient") return run(ctx, clearHands(s, slot, held));
  const plank = s.level.dynamicTiles[0];
  if (held === null && plank !== undefined && rng.next() < PRESS_ON_PLANK) {
    const spot: FloorSpot = { kind: "floor", x: plank.pos.x, y: plank.pos.y };
    const source =
      rng.next() < 0.5
        ? holding((i) => i.kind === "cookware" || i.kind === "extinguisher")
        : cleanPlates;
    return run(ctx, [take(slot, source), put(slot, () => spot)]);
  }
  if (held === null) {
    const crates = s.level.stations.filter((st) => st.type === "crate");
    const crate = crates[rng.int(Math.max(1, crates.length))];
    if (crate === undefined) return idlePlan(ctx, IDLE_TICKS);
    return run(ctx, [take(slot, byId(crate.id))]);
  }
  const stations = s.level.stations;
  const station = stations[rng.int(Math.max(1, stations.length))];
  const aim: Aim =
    rng.next() < AIM_AT_CHEF
      ? (st) => nearestChef(st, slot, () => true)
      : () => (station === undefined ? null : { x: station.x + 0.5, y: station.y + 0.5 });
  return throwPlan(ctx, aim);
}

/** Empty hands: stand somewhere facing the nearest chef holding an ingredient. Full hands: clear them. */
function catcherPlan(ctx: PlanCtx): Plan {
  const { state: s, slot, rng } = ctx;
  const held = heldItem(s, slot);
  if (held !== null) return run(ctx, clearHands(s, slot, held));
  const aim: Aim = (st) =>
    nearestChef(st, slot, (other) => heldItem(st, other)?.kind === "ingredient");
  return catchPlan(ctx, aim, between(rng, CATCH_MIN_TICKS, CATCH_MAX_TICKS));
}

/** A firefighter who lets a fire spread first: idle until two stations burn (or while holding the extinguisher). */
function lateFirefighterPlan(ctx: PlanCtx): Plan {
  const { state: s, slot } = ctx;
  const burning = s.level.stations.filter((st) => st.fire !== null).length;
  if (heldItem(s, slot)?.kind !== "extinguisher" && burning < LATE_FIRE_COUNT) {
    const held = heldItem(s, slot);
    return held === null ? idlePlan(ctx, IDLE_TICKS) : run(ctx, clearHands(s, slot, held));
  }
  return firefighterPlan(ctx);
}

/** The next plan of a chef with this role. */
export function rolePlan(role: Role, ctx: PlanCtx): Plan {
  switch (role) {
    case "random":
      return randomPlan(ctx);
    case "cook":
      return cookPlan(ctx);
    case "baker":
      return bakerPlan(ctx);
    case "washer":
      return washerPlan(ctx);
    case "dishRunner":
      return dishRunnerPlan(ctx);
    case "firefighter":
      return firefighterPlan(ctx);
    case "lateFirefighter":
      return lateFirefighterPlan(ctx);
    case "thrower":
      return throwerPlan(ctx);
    case "catcher":
      return catcherPlan(ctx);
  }
}
