// Drives chefs through the real queueInput + tickMatch loop: BFS navigation over walkable tiles, facing
// a station, E, Q and held Space. For game-core tests (playable kitchen, fuzz). Never imported by
// non-test source.
import type { GameEvent, InputMsg } from "@kc/shared";
import { buildInteractView } from "../interaction";
import { checkInvariants } from "../items";
import { isWalkableTile, type TilePos } from "../level";
import { getPlayer, tickMatch, type MatchState, type PlayerState, type Slot } from "../match";
import { TICK_DT } from "../physics";
import { createCarefulNavigator, needsCare } from "./careful";
import { forecastOf } from "./forecast";
import { accessTiles, isOnRoute, isWorkTile, stationById } from "./kitchenMap";
import { mayReach, wayTo } from "./routes";
import { feed } from "./run";

/** Neighbour order for every BFS here: +x, +y, −x, −y. */
const STEPS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];
/** A waypoint counts as reached when the chef's centre is this close to it (tiles). */
const WAYPOINT_REACH = 0.2;
/** On the last waypoint the move is scaled by min(1, d / SLOW_RADIUS). */
const SLOW_RADIUS = 0.6;
/** "arrived": within this distance of the goal centre… */
const ARRIVE_DISTANCE = 0.08;
/** …and slower than this (tiles/s). */
const ARRIVE_SPEED = 0.3;
/** The path is recomputed every this many next() calls. */
const REPLAN_EVERY = 60;
/** With avoidChefs, a walk blocked only by chefs waits this many next() calls, then walks through them. */
const CHEF_PATIENCE = 90;
/** A chef who steers for this many ticks and gets no further than STUCK_DISTANCE (tiles) is stuck. */
const STUCK_TICKS = 180;
const STUCK_DISTANCE = 0.1;
/** The most times a chef who was moved off its tile turns to the station again. */
const MAX_TURNS = 20;
/** walkToStation's facing input: this long, towards the station's tile centre. */
const FACE_NUDGE = 0.05;
const DEFAULT_WALK_TICKS = 900;

function playerIn(state: MatchState, slot: Slot): PlayerState {
  const p = getPlayer(state, slot);
  if (p === null) throw new Error(`driver: no player in slot ${slot}`);
  return p;
}

function distance(ax: number, ay: number, bx: number, by: number): number {
  return Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by));
}

function chefTile(p: PlayerState): TilePos {
  return { x: Math.floor(p.body.x), y: Math.floor(p.body.y) };
}

/**
 * Navigation options. avoidChefs: a tile holding the centre of another present chef counts as blocked
 * (looked up when a path is planned); when only chefs block the way the walk waits CHEF_PATIENCE calls,
 * then takes the path through them (the push between chefs moves them aside). stats, if given, counts
 * the detours, the waits and the walks through chefs.
 */
export interface NavOptions {
  avoidChefs?: boolean;
  stats?: NavStats;
}

export interface NavStats {
  /** Walks whose path round the other chefs was longer than the path through them. */
  detours: number;
  /** next() calls that returned "blocked" although a path through the other chefs existed. */
  chefWaits: number;
  /** Walks that took the path through other chefs after waiting CHEF_PATIENCE calls. */
  pushThroughs: number;
  /** The most next() calls in a row a careful walk stood still for a road, a plank or a walker. */
  longestHold: number;
}

/** The tiles holding the centre of a present chef other than `slot`'s. */
function chefTiles(state: MatchState, slot: Slot): (x: number, y: number) => boolean {
  const taken = new Set<number>();
  for (const p of state.players) {
    if (p.slot === slot || !p.present) continue;
    const t = chefTile(p);
    taken.add(t.y * state.level.width + t.x);
  }
  return (x, y) => taken.has(y * state.level.width + x);
}

/**
 * BFS over walkable tiles from `from` (neighbours +x, +y, −x, −y), skipping tiles where `blocked` holds.
 * Returns the path (from `from` to the first dequeued tile with isGoal, both included) or null. `from`
 * itself is visited even if not walkable.
 */
function bfs(
  state: MatchState,
  from: TilePos,
  isGoal: (x: number, y: number) => boolean,
  blocked?: (x: number, y: number) => boolean,
): TilePos[] | null {
  const w = state.level.width;
  const parent = new Map<number, number>([[from.y * w + from.x, -1]]);
  const queue: TilePos[] = [from];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    if (cur === undefined) break;
    if (isGoal(cur.x, cur.y)) {
      const path: TilePos[] = [];
      for (let k = cur.y * w + cur.x; k !== -1; k = parent.get(k) ?? -1) {
        path.push({ x: k % w, y: Math.floor(k / w) });
      }
      return path.reverse();
    }
    for (const [dx, dy] of STEPS) {
      const x = cur.x + dx;
      const y = cur.y + dy;
      const key = y * w + x;
      if (parent.has(key) || !isWalkableTile(state.level, x, y)) continue;
      if (blocked?.(x, y) === true) continue;
      parent.set(key, cur.y * w + cur.x);
      queue.push({ x, y });
    }
  }
  return null;
}

export interface Navigator {
  next(): { mx: number; my: number } | "arrived" | "blocked";
}

/** Walks one slot to the centre of tile (tx, ty) along a BFS path over currently walkable tiles. */
export function createNavigator(
  state: MatchState,
  slot: Slot,
  tx: number,
  ty: number,
  opts?: NavOptions,
): Navigator {
  const p = playerIn(state, slot);
  const gx = tx + 0.5;
  const gy = ty + 0.5;
  let path: TilePos[] | null = null;
  let index = 0;
  let calls = 0;
  let detoured = false;
  /** Whether the last plan found no path only because of other chefs. */
  let waitingForChefs = false;
  let waited = 0;
  let pushing = false;

  const replan = (): void => {
    const isGoal = (x: number, y: number): boolean => x === tx && y === ty;
    path = bfs(state, chefTile(p), isGoal);
    waitingForChefs = false;
    if (opts?.avoidChefs === true && !pushing) {
      const through = path;
      path = bfs(state, chefTile(p), isGoal, chefTiles(state, slot));
      waitingForChefs = path === null && through !== null;
      if (path !== null && through !== null && path.length > through.length && !detoured) {
        detoured = true;
        if (opts.stats !== undefined) opts.stats.detours += 1;
      }
    }
    index = 0;
    // Already past the centre of the own tile towards the next one: do not walk back to it.
    const second = path?.[1];
    if (second !== undefined) {
      if (distance(second.x + 0.5, second.y + 0.5, p.body.x, p.body.y) < 1) index = 1;
    }
  };

  /** Whether the chef's tile is on the rest of the path, counting the waypoint just passed. */
  const onPath = (route: TilePos[]): boolean => {
    const here = chefTile(p);
    for (let i = Math.max(0, index - 1); i < route.length; i++) {
      const wp = route[i];
      if (wp !== undefined && wp.x === here.x && wp.y === here.y) return true;
    }
    return false;
  };

  return {
    next() {
      const { body } = p;
      const dGoal = distance(gx, gy, body.x, body.y);
      const speed = distance(body.vx, body.vy, 0, 0);
      if (dGoal < ARRIVE_DISTANCE && speed < ARRIVE_SPEED) return "arrived";

      if (path === null || calls % REPLAN_EVERY === 0 || !onPath(path)) replan();
      calls += 1;
      const route: TilePos[] | null = path;
      if (route === null) {
        if (!waitingForChefs) return "blocked";
        if (opts?.stats !== undefined) opts.stats.chefWaits += 1;
        waited += 1;
        if (waited >= CHEF_PATIENCE) {
          pushing = true;
          if (opts?.stats !== undefined) opts.stats.pushThroughs += 1;
        }
        return "blocked";
      }

      for (;;) {
        const wp = route[index];
        if (wp === undefined) return "blocked"; // unreachable: the last waypoint is never skipped
        const dx = wp.x + 0.5 - body.x;
        const dy = wp.y + 0.5 - body.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        const last = index === route.length - 1;
        if (!last && d < WAYPOINT_REACH) {
          index += 1;
          continue;
        }
        if (d === 0) return { mx: 0, my: 0 };
        const scale = last ? Math.min(1, d / SLOW_RADIUS) : 1;
        return { mx: (dx / d) * scale, my: (dy / d) * scale };
      }
    },
  };
}

/**
 * The walkable 4-neighbour of the station with the shortest path from the slot's chef (ties: +x, +y, −x, −y),
 * or null. With avoidChefs it prefers one reached without passing another chef, and falls back to the
 * plain answer (the walk then waits for that chef, see NavOptions). Ties are broken in BFS discovery order: the BFS from the chef's tile expands neighbours in the
 * order +x, +y, −x, −y, and the first access tile it dequeues wins. From spawn (1,2) on LEVEL_KITCHEN,
 * station 12's access tiles (8,2) and (7,3) are both 7 steps away; (8,2) is discovered first.
 */
export function accessTile(
  state: MatchState,
  slot: Slot,
  stationId: number,
  opts?: NavOptions,
): TilePos | null {
  const station = state.level.stations[stationId - 1];
  if (station?.id !== stationId) throw new Error(`accessTile: no station ${stationId}`);
  const blocked = opts?.avoidChefs === true ? chefTiles(state, slot) : undefined;
  const isAccess = (x: number, y: number): boolean =>
    isWalkableTile(state.level, x, y) &&
    blocked?.(x, y) !== true &&
    STEPS.some(([dx, dy]) => x + dx === station.x && y + dy === station.y);
  const path = bfs(state, chefTile(playerIn(state, slot)), isAccess, blocked);
  if (path === null && blocked !== undefined) return accessTile(state, slot, stationId);
  return path?.[path.length - 1] ?? null;
}

/**
 * Where a careful chef works at the station: its tiles that do not burn and are not about to, those off
 * the walkers' routes if there are any.
 */
function workTilesOf(state: MatchState, stationId: number): TilePos[] {
  const tiles = accessTiles(state, stationById(state, stationId)).filter(
    (t) => forecastOf(state).burnsFrom(t.x, t.y) === Infinity,
  );
  const quiet = tiles.filter((t) => !isOnRoute(state, t.x, t.y));
  return quiet.length > 0 ? quiet : tiles;
}

type StepInput = Partial<Omit<InputMsg, "seq">>;

export interface Driver {
  readonly state: MatchState;
  /** Every event since creation. */
  readonly events: GameEvent[];
  /** The tick of each entry of events (same index). */
  readonly eventTicks: number[];
  /**
   * Every input step() fed that queueInput refused (no credit, disconnected or removed slot), with
   * the tick it was fed for: such an input never entered the queue, so no rule saw it.
   */
  readonly refused: { tick: number; slot: Slot }[];
  /** Detours and waits caused by other chefs (counted only with avoidChefs). */
  readonly navStats: NavStats;
  /** accessTile with this driver's navigation options. */
  accessTileFor(slot: Slot, stationId: number): TilePos | null;
  /** The number of step() calls so far: a clock that runs on whatever the match does. */
  readonly steps: number;
  /** One tick; each listed slot gets one input. Throws once the match has finished: nothing happens any more. */
  step(inputs: Partial<Record<Slot, StepInput>>): void;
  idle(ticks: number): void;
  /** Idles until pred; throws after maxTicks. */
  until(pred: (s: MatchState) => boolean, maxTicks: number): void;
  /** Default maxTicks 900. */
  walkTo(slot: Slot, tx: number, ty: number, maxTicks?: number): void;
  /** To accessTile, then faces the station. */
  walkToStation(slot: Slot, stationId: number, maxTicks?: number): void;
  /** Whether the chefs walk carefully here: createDriver's `careful` on a level with something to care about. */
  readonly careful: boolean;
  /** Walks a careful chef to the nearest of the tiles (asked again as it goes); false as soon as fire closes every way. */
  reachTiles(slot: Slot, tiles: () => readonly TilePos[], maxTicks?: number): boolean;
  /** walkToStation for a careful chef; false as soon as burning tiles close every way to the station. */
  reachStation(slot: Slot, stationId: number, maxTicks?: number): boolean;
  interact(slot: Slot): void;
  throwItem(slot: Slot): void;
  holdPrep(slot: Slot, ticks: number): void;
}

/**
 * checkInvariants defaults to true: after every tick the driver throws on the first violation, naming the tick.
 * onTick, if given, is called after every tick (after the invariant check) with the state.
 * avoidChefs (default false): walks plan round the other present chefs, and wait when only chefs block the way.
 * A step after the end of the match throws, so no wait can go on for ever on a match that stands still.
 * To stop at the end instead, throw from onTick in the tick that finishes the match (solo.ts).
 * careful (default false): walks mind cars, walkers, turning planks and floor fires (careful.ts). On a
 * level with none of these it changes nothing.
 */
export function createDriver(
  state: MatchState,
  opts?: {
    checkInvariants?: boolean;
    onTick?: (state: MatchState) => void;
    avoidChefs?: boolean;
    careful?: boolean;
  },
): Driver {
  const check = opts?.checkInvariants ?? true;
  const onTick = opts?.onTick;
  const careful = opts?.careful === true && needsCare(state);
  const navStats: NavStats = { detours: 0, chefWaits: 0, pushThroughs: 0, longestHold: 0 };
  const nav: NavOptions = { avoidChefs: opts?.avoidChefs ?? false, stats: navStats };
  const accessTileFor = (slot: Slot, stationId: number): TilePos | null =>
    accessTile(state, slot, stationId, nav);
  const events: GameEvent[] = [];
  const eventTicks: number[] = [];
  const refused: { tick: number; slot: Slot }[] = [];
  let steps = 0;

  const step = (inputs: Partial<Record<Slot, StepInput>>): void => {
    if (state.phase === "finished") {
      throw new Error(`driver: the match has finished (tick ${state.tick})`);
    }
    steps += 1;
    for (const slot of [0, 1, 2, 3] as const) {
      const fields = inputs[slot];
      if (fields === undefined) continue;
      const msg = feed(state, slot, fields);
      if (playerIn(state, slot).input.lastQueuedSeq !== msg.seq) {
        refused.push({ tick: state.tick + 1, slot });
      }
    }
    for (const e of tickMatch(state, TICK_DT)) {
      events.push(e);
      eventTicks.push(state.tick);
    }
    if (check) {
      const violations = checkInvariants(state);
      if (violations.length > 0) {
        throw new Error(
          `driver: invariants broken after tick ${state.tick}: ${violations.join("; ")}`,
        );
      }
    }
    onTick?.(state);
  };

  const until = (pred: (s: MatchState) => boolean, maxTicks: number): void => {
    for (let n = 0; !pred(state); n++) {
      if (n >= maxTicks) {
        throw new Error(`driver.until: not reached within ${maxTicks} ticks (tick ${state.tick})`);
      }
      step({});
    }
  };

  /**
   * Steps the walker until it has arrived (true) or `cutOff` holds while it is blocked (false). Throws
   * after maxTicks, and when the chef steers but stays where it is.
   */
  const walk = (
    slot: Slot,
    walker: Navigator,
    maxTicks: number,
    goal: string,
    cutOff: () => boolean = () => false,
  ): boolean => {
    const { body } = playerIn(state, slot);
    let from = { x: body.x, y: body.y };
    let steered = 0;
    for (let n = 0; ; n++) {
      const move = walker.next();
      if (move === "arrived") return true;
      if (move === "blocked" && cutOff()) return false;
      const steers = move !== "blocked" && move.mx * move.mx + move.my * move.my > 0.25;
      if (!steers || distance(from.x, from.y, body.x, body.y) > STUCK_DISTANCE) {
        from = { x: body.x, y: body.y };
        steered = 0;
      } else if (++steered > STUCK_TICKS) {
        throw new Error(
          `driver.walkTo: slot ${slot} is stuck at (${body.x}, ${body.y}) on the way to ${goal} (tick ${state.tick})`,
        );
      }
      if (n >= maxTicks) {
        throw new Error(
          `driver.walkTo: slot ${slot} did not reach ${goal} within ${maxTicks} ticks (tick ${state.tick})`,
        );
      }
      step(move === "blocked" ? {} : { [slot]: move });
    }
  };

  const walkTo = (slot: Slot, tx: number, ty: number, maxTicks = DEFAULT_WALK_TICKS): void => {
    const walker = careful
      ? createCarefulNavigator(state, slot, () => [{ x: tx, y: ty }], nav)
      : createNavigator(state, slot, tx, ty, nav);
    walk(slot, walker, maxTicks, `(${tx}, ${ty})`);
  };

  /** Turns to the station from a tile beside it; whether it is the chef's target then. */
  const face = (slot: Slot, stationId: number): boolean => {
    const station = state.level.stations[stationId - 1];
    if (station === undefined) throw new Error(`driver.walkToStation: no station ${stationId}`);
    const body = playerIn(state, slot).body;
    const dx = station.x + 0.5 - body.x;
    const dy = station.y + 0.5 - body.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    step({ [slot]: { mx: (dx / d) * FACE_NUDGE, my: (dy / d) * FACE_NUDGE } });
    step({ [slot]: {} });
    const target = buildInteractView(state, slot).target;
    return target?.kind === "station" && target.station.id === stationId;
  };

  const reachTiles = (
    slot: Slot,
    tiles: () => readonly TilePos[],
    maxTicks = DEFAULT_WALK_TICKS,
    goal = "any of the tiles",
  ): boolean => {
    const goalsNow = (): ((x: number, y: number) => boolean) => {
      const goals = tiles();
      return (x, y) => goals.some((g) => g.x === x && g.y === y);
    };
    const here = chefTile(playerIn(state, slot));
    const cutOff = (): boolean =>
      wayTo(state, chefTile(playerIn(state, slot)), goalsNow()) === null;
    // Closed in by fire: whoever waits for a way asks every tick, and the walker would look for one each time.
    if (isWorkTile(state, here.x, here.y) && !mayReach(state, here, goalsNow())) return false;
    return walk(slot, createCarefulNavigator(state, slot, tiles, nav), maxTicks, goal, cutOff);
  };

  const reachStation = (slot: Slot, stationId: number, maxTicks = DEFAULT_WALK_TICKS): boolean => {
    const until = steps + maxTicks;
    // A walker or an ember may move the chef between the last step and the turn: then again.
    for (let turns = 0; turns < MAX_TURNS && steps < until; turns++) {
      const tiles = (): TilePos[] => workTilesOf(state, stationId);
      if (!reachTiles(slot, tiles, maxTicks, `station ${stationId}`)) return false;
      if (face(slot, stationId)) return true;
    }
    throw new Error(`driver.reachStation: slot ${slot} cannot stay at station ${stationId}`);
  };

  const press = (slot: Slot, fields: StepInput, ticks: number): void => {
    for (let i = 0; i < ticks; i++) step({ [slot]: fields });
  };

  return {
    state,
    events,
    eventTicks,
    refused,
    navStats,
    accessTileFor,
    get steps() {
      return steps;
    },
    step,
    idle: (ticks) => {
      for (let i = 0; i < ticks; i++) step({});
    },
    until,
    walkTo,
    careful,
    reachTiles: (slot, tiles, maxTicks) => reachTiles(slot, tiles, maxTicks),
    reachStation,
    walkToStation(slot, stationId, maxTicks = DEFAULT_WALK_TICKS) {
      if (careful) {
        if (reachStation(slot, stationId, maxTicks)) return;
        throw new Error(`driver.walkToStation: fire closes every way to station ${stationId}`);
      }
      const tile = accessTileFor(slot, stationId);
      if (tile === null) throw new Error(`driver.walkToStation: no way to station ${stationId}`);
      walkTo(slot, tile.x, tile.y, maxTicks);
      if (face(slot, stationId)) return;
      throw new Error(
        `driver.walkToStation: slot ${slot} does not target station ${stationId} (tick ${state.tick})`,
      );
    },
    interact: (slot) => press(slot, { interact: true }, 1),
    throwItem: (slot) => press(slot, { throw: true }, 1),
    holdPrep: (slot, ticks) => press(slot, { prep: true }, ticks),
  };
}
