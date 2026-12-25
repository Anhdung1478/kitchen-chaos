// What fuzz chefs do, one input per tick: walk to a station, wait, face it and act (a task), wander,
// or play at random. Plans only read the state; every effect goes through the inputs they return.
// Test support for fuzz.ts and guided.ts. Never imported by non-test source.
import type { ItemKind, StationType } from "@kc/game-content";
import type { InputMsg } from "@kc/shared";
import { heldItem, stationItem } from "../items";
import { isWalkableTile, type StationInstance, type TilePos } from "../level";
import type { MatchState, Slot } from "../match";
import { quantizeFacing } from "../physics";
import type { Rng } from "../rng";
import { accessTile, createNavigator } from "./driver";
import { cleanOn } from "./kitchenMap";

export type StepInput = Partial<Omit<InputMsg, "seq">>;

/** Gives one input per call, or null when it is over. */
export type Plan = () => StepInput | null;

export type Pred = (state: MatchState) => boolean;

/** What a task does once it faces its station. Space stops early when `until` holds. */
export type Act =
  { kind: "e" } | { kind: "q" } | { kind: "space"; ticks: number; until?: Pred } | { kind: "none" };

/** Floor tile (x, y), faced from a free side like a station: a burning tile, or a plank to press E over. */
export interface FloorSpot {
  kind: "floor";
  x: number;
  y: number;
}
export type Target = StationInstance | FloorSpot;

export interface Task {
  /** Resolved when the task starts; null ends it as aborted. */
  station: (state: MatchState) => Target | null;
  /** Fixed, or chosen from the state once the chef faces the station. */
  act: Act | ((state: MatchState) => Act);
  /** Idle ticks at the station before waiting and acting. */
  delay?: number;
  /** Stand at the station until this holds; aborted after waitMax ticks. */
  waitUntil?: Pred;
  waitMax?: number;
  /** Checked when the chef faces the station: if false (hands not as the plan expects), the task aborts. */
  requires?: Pred;
}

export interface PlanCtx {
  state: MatchState;
  slot: Slot;
  rng: Rng;
  /** The station id of the chef's latest random visit. */
  visited: Map<Slot, number>;
  /** What each guided chef is doing now (an ingredient, "plate", "serve"), so that cooks share work. */
  claims: Map<Slot, string>;
}

export const E: Act = { kind: "e" };
export const NOTHING: Act = { kind: "none" };

/** A task that has not arrived after this many ticks (a chef in the way) is aborted. */
const WALK_LIMIT = 300;
const DEFAULT_WAIT_MAX = 600;
/** A walk whose distance to the goal has not shrunk by JAM_PROGRESS tiles in JAM_TICKS ticks is jammed. */
const JAM_TICKS = 45;
const JAM_PROGRESS = 0.2;
const SIDESTEP_MIN = 15;
const SIDESTEP_MAX = 40;
/** The facing input towards the station before acting, as the driver's walkToStation. */
const FACE_NUDGE = 0.05;
const DIAGONAL = Math.sqrt(0.5);
/** Eight directions and standing still. */
const DIRECTIONS: readonly (readonly [number, number])[] = [
  [1, 0],
  [DIAGONAL, DIAGONAL],
  [0, 1],
  [-DIAGONAL, DIAGONAL],
  [-1, 0],
  [-DIAGONAL, -DIAGONAL],
  [0, -1],
  [DIAGONAL, -DIAGONAL],
  [0, 0],
];

export function between(rng: Rng, lo: number, hi: number): number {
  return lo + rng.int(hi - lo + 1);
}

const SIDES: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

/** Whether another present chef stands on tile (x, y). */
function occupied(state: MatchState, slot: Slot, x: number, y: number): boolean {
  return state.players.some(
    (p) => p.present && p.slot !== slot && Math.floor(p.body.x) === x && Math.floor(p.body.y) === y,
  );
}

/**
 * For a station, the driver's accessTile unless another chef stands on it; otherwise (and for a
 * floor spot) the first walkable side (+x, +y, −x, −y) nobody stands on. A chef waiting on an
 * access tile would otherwise stall every chef sent there.
 */
function freeAccessTile(state: MatchState, slot: Slot, station: Target): TilePos | null {
  const first = "type" in station ? accessTile(state, slot, station.id) : null;
  if (first !== null && !occupied(state, slot, first.x, first.y)) return first;
  for (const [dx, dy] of SIDES) {
    const x = station.x + dx;
    const y = station.y + dy;
    if (isWalkableTile(state.level, x, y) && !occupied(state, slot, x, y)) return { x, y };
  }
  return first;
}

/**
 * Walk to the station's access tile, idle `delay` ticks, wait for `waitUntil`, face the station, act.
 * `aborted` is called (once) when the station is missing or unreachable, the wait times out,
 * `requires` fails, or a Space with `until` runs out of ticks before it holds.
 */
export function taskPlan(ctx: PlanCtx, task: Task, aborted: () => void = () => {}): Plan {
  const { state, slot } = ctx;
  const body = state.players.find((p) => p.slot === slot)?.body;
  let station: Target | null | undefined;
  let tile: TilePos | null = null;
  let nav: ReturnType<typeof createNavigator> | null = null;
  // Jam detection: the best distance to the goal so far, ticks since it last improved, sidestep left.
  let best = Infinity;
  let since = 0;
  let side = 0;
  let sideMove: StepInput = {};
  let phase: "walk" | "wait" | "face" | "act" | "over" = "walk";
  let walked = 0;
  let idle = task.delay ?? 0;
  let waited = 0;
  let act: Act = NOTHING;
  let left = 0;
  const abort = (): null => {
    phase = "over";
    aborted();
    return null;
  };
  return () => {
    if (phase === "over") return null;
    if (station === undefined) {
      station = task.station(state);
      tile = station === null ? null : freeAccessTile(state, slot, station);
      if (station === null || tile === null || body === undefined) return abort();
      nav = createNavigator(state, slot, tile.x, tile.y);
    }
    if (station === null || tile === null || body === undefined) return abort();
    if (phase === "walk") {
      if (walked >= WALK_LIMIT) return abort();
      walked += 1;
      if (side > 0) {
        side -= 1;
        if (side === 0) nav = createNavigator(state, slot, tile.x, tile.y);
        return sideMove;
      }
      const move = nav?.next() ?? "blocked";
      if (move === "blocked") return abort();
      if (move !== "arrived") {
        const d = Math.abs(tile.x + 0.5 - body.x) + Math.abs(tile.y + 0.5 - body.y);
        if (d < best - JAM_PROGRESS) [best, since] = [d, 0];
        else if (++since > JAM_TICKS) {
          // Two chefs pushing head-on in a one-tile passage: step aside at random, then walk on.
          const [mx, my] = DIRECTIONS[ctx.rng.int(DIRECTIONS.length)] ?? [0, 0];
          [best, since, side, sideMove] = [
            Infinity,
            0,
            between(ctx.rng, SIDESTEP_MIN, SIDESTEP_MAX),
            { mx, my },
          ];
        }
        return move;
      }
      phase = "wait";
    }
    if (phase === "wait") {
      if (idle > 0) {
        idle -= 1;
        return {};
      }
      if (task.waitUntil !== undefined && !task.waitUntil(state)) {
        waited += 1;
        return waited > (task.waitMax ?? DEFAULT_WAIT_MAX) ? abort() : {};
      }
      phase = "face";
    }
    if (phase === "face") {
      if (task.requires !== undefined && !task.requires(state)) return abort();
      phase = "act";
      act = typeof task.act === "function" ? task.act(state) : task.act;
      left = act.kind === "space" ? act.ticks : act.kind === "none" ? 0 : 1;
      const dx = station.x + 0.5 - body.x;
      const dy = station.y + 0.5 - body.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      return d === 0 ? {} : { mx: (dx / d) * FACE_NUDGE, my: (dy / d) * FACE_NUDGE };
    }
    if (act.kind === "space" && act.until !== undefined && act.until(state)) {
      phase = "over";
      return null;
    }
    if (left <= 0) {
      if (act.kind === "space" && act.until !== undefined) return abort();
      phase = "over";
      return null;
    }
    left -= 1;
    if (act.kind === "e") return { interact: true };
    if (act.kind === "q") return { throw: true };
    return { prep: true };
  };
}

/** Runs the plans one after the other, each made when it is reached; stops at the first abort. */
export function sequencePlan(parts: ((aborted: () => void) => Plan)[]): Plan {
  let index = 0;
  let current: Plan | null = null;
  let stopped = false;
  const stop = (): void => {
    stopped = true;
  };
  return () => {
    for (;;) {
      if (stopped) return null;
      if (current === null) {
        const make = parts[index++];
        if (make === undefined) return null;
        current = make(stop);
      }
      const input = current();
      if (input !== null) return input;
      current = null;
    }
  };
}

/** Walkable tiles with no station beside them: where an idle chef blocks no access tile. */
function idleSpots(state: MatchState): { x: number; y: number }[] {
  const near = new Set<number>();
  for (const st of state.level.stations) {
    for (const [dx, dy] of SIDES) {
      near.add((st.y + dy) * state.level.width + st.x + dx);
    }
  }
  const spots: { x: number; y: number }[] = [];
  for (let y = 0; y < state.level.height; y++) {
    for (let x = 0; x < state.level.width; x++) {
      if (isWalkableTile(state.level, x, y) && !near.has(y * state.level.width + x))
        spots.push({ x, y });
    }
  }
  return spots;
}

/**
 * Walk to this slot's idle spot (a tile beside no station; none: stay) and stand there `ticks` ticks.
 * A guided chef with nothing to do waits there, out of the way of the access tiles.
 */
export function idlePlan(ctx: PlanCtx, ticks: number): Plan {
  const spots = idleSpots(ctx.state);
  const spot = spots[ctx.slot % Math.max(1, spots.length)];
  const nav = spot === undefined ? null : createNavigator(ctx.state, ctx.slot, spot.x, spot.y);
  let walked = 0;
  let left = ticks;
  return () => {
    if (nav !== null && walked < WALK_LIMIT) {
      const move = nav.next();
      walked += 1;
      if (move !== "arrived" && move !== "blocked") return move;
      walked = WALK_LIMIT;
    }
    return left-- > 0 ? {} : null;
  };
}

// ---- random play (the brief's plans, tuned) -------------------------------------------------------

/**
 * Tuned (the brief allows it): a visit goes back to the slot's previous station this often instead of
 * a random one, so E-then-Space on one board (a chop) and repeated work happen in a 4000-tick run.
 */
const REVISIT_CHANCE = 0.5;
/**
 * Tuned: this often a visit picks among the stations where E can do something: with empty hands, those
 * with something to take (a crate, an item on top, a stack or return with dishes); with full hands,
 * those of the types that can take what it holds. Else any station. Without it a raw ingredient
 * almost never reached a board or a stove in a 4000-tick run.
 */
const FOCUS_CHANCE = 0.85;
const FOCUS_TYPES: Readonly<Record<ItemKind, readonly StationType[]>> = {
  ingredient: ["board", "stove", "grill", "trash", "plate-stack", "bowl-stack"],
  container: ["counter", "stove", "serving-window", "plate-stack", "bowl-stack", "dish-rack"],
  cookware: ["counter", "stove", "trash"],
  extinguisher: ["stove", "grill", "counter"],
  "dirty-stack": ["sink"],
};
const VISIT_CHANCE = 0.7;
/** A visit's action after facing the station: cumulative chances of E, Space, Q (else nothing). */
const VISIT_ACTIONS = { e: 0.6, space: 0.85, q: 0.95 } as const;
/**
 * Tuned: the same with empty hands at a board holding an ingredient or a sink with dirty dishes, where
 * Space does work. With the brief's split a chop was too rare to count on in a 4000-tick run.
 */
const WORK_ACTIONS = { e: 0.2, space: 0.9, q: 0.95 } as const;
const SPACE_MIN_TICKS = 20;
const SPACE_MAX_TICKS = 150;
const WANDER_MIN_TICKS = 10;
const WANDER_MAX_TICKS = 40;
const WANDER_E = 0.05;
const WANDER_Q = 0.01;
const WANDER_DASH = 0.02;
const WANDER_SPACE = 0.3;

/** Whether Space with empty hands does work at the station: a board with an item, a sink with dishes. */
function hasWork(state: MatchState, s: StationInstance): boolean {
  if (s.type === "board") return stationItem(state, s.id) !== null;
  return s.type === "sink" && s.dirtyPlates + s.dirtyBowls > 0;
}

/** Whether E with empty hands can take something at the station. */
function hasSomethingToTake(state: MatchState, s: StationInstance): boolean {
  if (s.type === "crate" || stationItem(state, s.id) !== null) return true;
  if (cleanOn(s, "plate") + cleanOn(s, "bowl") > 0) return true;
  return s.type === "dirty-return" && s.dirtyPlates + s.dirtyBowls > 0;
}

/** Walk to a random station's access tile, face it, then E, hold Space, Q or nothing. */
function visitPlan(ctx: PlanCtx): Plan {
  const { state, slot, rng, visited } = ctx;
  const stations = state.level.stations;
  const previous = visited.get(slot);
  const held = heldItem(state, slot);
  let station: StationInstance | undefined;
  if (previous !== undefined && rng.next() < REVISIT_CHANCE) station = stations[previous - 1];
  else if (rng.next() < FOCUS_CHANCE) {
    const fits = stations.filter((s) =>
      held === null ? hasSomethingToTake(state, s) : FOCUS_TYPES[held.kind].includes(s.type),
    );
    station = fits.length > 0 ? fits[rng.int(fits.length)] : stations[rng.int(stations.length)];
  } else station = stations[rng.int(stations.length)];
  if (station === undefined) return () => null;
  const target = station;
  visited.set(slot, target.id);
  return taskPlan(ctx, {
    station: () => target,
    act: (s) => {
      const work = heldItem(s, slot) === null && hasWork(s, target);
      const split = work ? WORK_ACTIONS : VISIT_ACTIONS;
      const r = rng.next();
      if (r < split.e) return E;
      if (r < split.space) {
        return { kind: "space", ticks: between(rng, SPACE_MIN_TICKS, SPACE_MAX_TICKS) };
      }
      return r < split.q ? { kind: "q" } : NOTHING;
    },
  });
}

/** 10–40 ticks in one of 8 directions or standing; E, Q and dash at random; Space held or not throughout. */
export function wanderPlan(rng: Rng): Plan {
  let left = between(rng, WANDER_MIN_TICKS, WANDER_MAX_TICKS);
  const [mx, my] = DIRECTIONS[rng.int(DIRECTIONS.length)] ?? [0, 0];
  const prep = rng.next() < WANDER_SPACE;
  return () => {
    if (left <= 0) return null;
    left -= 1;
    const input: StepInput = { mx, my, prep };
    if (rng.next() < WANDER_E) input.interact = true;
    if (rng.next() < WANDER_Q) input.throw = true;
    if (rng.next() < WANDER_DASH) input.dash = true;
    return input;
  };
}

/** The brief's random chef: visit (70%) or wander (30%). */
export function randomPlan(ctx: PlanCtx): Plan {
  return ctx.rng.next() < VISIT_CHANCE ? visitPlan(ctx) : wanderPlan(ctx.rng);
}

/** Random plans, one after another, for `ticks` ticks. */
export function busyRandomPlan(ctx: PlanCtx, ticks: number): Plan {
  let left = ticks;
  let current: Plan | null = null;
  return () => {
    for (let tries = 0; left > 0 && tries < 4; tries++) {
      current ??= randomPlan(ctx);
      const input = current();
      if (input !== null) {
        left -= 1;
        return input;
      }
      current = null;
    }
    return null;
  };
}

// ---- throwing and catching (Milestone 5) -----------------------------------------------------------

/** The point a throw or a catch aims at, read from the state when the chef turns. */
export type Aim = (state: MatchState) => { x: number; y: number } | null;

/** A random walkable tile (any: deck, plank while extended), or null. */
function randomWalkable(state: MatchState, rng: Rng): TilePos | null {
  const tiles: TilePos[] = [];
  for (let y = 0; y < state.level.height; y++) {
    for (let x = 0; x < state.level.width; x++) {
      if (isWalkableTile(state.level, x, y)) tiles.push({ x, y });
    }
  }
  return tiles[rng.int(Math.max(1, tiles.length))] ?? null;
}

/** A small input towards (x, y) that turns the chef, or null when it already faces that way. */
function turnTowards(state: MatchState, slot: Slot, x: number, y: number): StepInput | null {
  const body = state.players.find((p) => p.slot === slot)?.body;
  if (body === undefined) return null;
  const dx = x - body.x;
  const dy = y - body.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d === 0 || quantizeFacing(dx, dy) === body.facing) return null;
  return { mx: (dx / d) * FACE_NUDGE, my: (dy / d) * FACE_NUDGE };
}

/** Walk to a random walkable tile (aborted after WALK_LIMIT ticks or when blocked: it throws from there). */
function walkSomewhere(ctx: PlanCtx): Plan {
  const spot = randomWalkable(ctx.state, ctx.rng);
  const nav = spot === null ? null : createNavigator(ctx.state, ctx.slot, spot.x, spot.y);
  let walked = 0;
  return () => {
    if (nav === null || walked >= WALK_LIMIT) return null;
    walked += 1;
    const move = nav.next();
    return move === "arrived" || move === "blocked" ? null : move;
  };
}

/** Walk to a random walkable tile, turn towards `aim` and press Q (whatever the hands hold). */
export function throwPlan(ctx: PlanCtx, aim: Aim): Plan {
  const walk = walkSomewhere(ctx);
  let phase: "walk" | "turn" | "throw" | "over" = "walk";
  return () => {
    if (phase === "walk") {
      const move = walk();
      if (move !== null) return move;
      phase = "turn";
    }
    if (phase === "turn") {
      phase = "throw";
      const at = aim(ctx.state);
      const turn = at === null ? null : turnTowards(ctx.state, ctx.slot, at.x, at.y);
      if (turn !== null) return turn;
    }
    if (phase === "throw") {
      phase = "over";
      return { throw: true };
    }
    return null;
  };
}

/** Walk to a random walkable tile, then for `ticks` ticks keep facing `aim` (where a catch comes from). */
export function catchPlan(ctx: PlanCtx, aim: Aim, ticks: number): Plan {
  const walk = walkSomewhere(ctx);
  let walking = true;
  let left = ticks;
  return () => {
    if (walking) {
      const move = walk();
      if (move !== null) return move;
      walking = false;
    }
    if (left-- <= 0) return null;
    const at = aim(ctx.state);
    return (at === null ? null : turnTowards(ctx.state, ctx.slot, at.x, at.y)) ?? {};
  };
}
