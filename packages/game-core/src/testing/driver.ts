// Drives chefs through the real queueInput + tickMatch loop: BFS navigation over walkable tiles, facing
// a station, E, Q and held Space. For game-core tests (playable kitchen, fuzz). Never imported by
// non-test source.
import type { GameEvent, InputMsg } from "@kc/shared";
import { buildInteractView } from "../interaction";
import { checkInvariants } from "../items";
import { isWalkableTile, type TilePos } from "../level";
import { getPlayer, tickMatch, type MatchState, type PlayerState, type Slot } from "../match";
import { TICK_DT } from "../physics";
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
 * BFS over walkable tiles from `from` (neighbours +x, +y, −x, −y). Returns the path (from `from` to the
 * first dequeued tile with isGoal, both included) or null. `from` itself is visited even if not walkable.
 */
function bfs(
  state: MatchState,
  from: TilePos,
  isGoal: (x: number, y: number) => boolean,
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
export function createNavigator(state: MatchState, slot: Slot, tx: number, ty: number): Navigator {
  const p = playerIn(state, slot);
  const gx = tx + 0.5;
  const gy = ty + 0.5;
  let path: TilePos[] | null = null;
  let index = 0;
  let calls = 0;

  const replan = (): void => {
    path = bfs(state, chefTile(p), (x, y) => x === tx && y === ty);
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
      if (route === null) return "blocked";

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
 * or null. Ties are broken in BFS discovery order: the BFS from the chef's tile expands neighbours in the
 * order +x, +y, −x, −y, and the first access tile it dequeues wins. From spawn (1,2) on LEVEL_KITCHEN,
 * station 12's access tiles (8,2) and (7,3) are both 7 steps away; (8,2) is discovered first.
 */
export function accessTile(state: MatchState, slot: Slot, stationId: number): TilePos | null {
  const station = state.level.stations[stationId - 1];
  if (station?.id !== stationId) throw new Error(`accessTile: no station ${stationId}`);
  const isAccess = (x: number, y: number): boolean =>
    isWalkableTile(state.level, x, y) &&
    STEPS.some(([dx, dy]) => x + dx === station.x && y + dy === station.y);
  const path = bfs(state, chefTile(playerIn(state, slot)), isAccess);
  return path?.[path.length - 1] ?? null;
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
  /** One tick; each listed slot gets one input. */
  step(inputs: Partial<Record<Slot, StepInput>>): void;
  idle(ticks: number): void;
  /** Idles until pred; throws after maxTicks. */
  until(pred: (s: MatchState) => boolean, maxTicks: number): void;
  /** Default maxTicks 900. */
  walkTo(slot: Slot, tx: number, ty: number, maxTicks?: number): void;
  /** To accessTile, then faces the station. */
  walkToStation(slot: Slot, stationId: number, maxTicks?: number): void;
  interact(slot: Slot): void;
  throwItem(slot: Slot): void;
  holdPrep(slot: Slot, ticks: number): void;
}

/**
 * checkInvariants defaults to true: after every tick the driver throws on the first violation, naming the tick.
 * onTick, if given, is called after every tick (after the invariant check) with the state.
 */
export function createDriver(
  state: MatchState,
  opts?: { checkInvariants?: boolean; onTick?: (state: MatchState) => void },
): Driver {
  const check = opts?.checkInvariants ?? true;
  const onTick = opts?.onTick;
  const events: GameEvent[] = [];
  const eventTicks: number[] = [];
  const refused: { tick: number; slot: Slot }[] = [];

  const step = (inputs: Partial<Record<Slot, StepInput>>): void => {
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

  const walkTo = (slot: Slot, tx: number, ty: number, maxTicks = DEFAULT_WALK_TICKS): void => {
    const nav = createNavigator(state, slot, tx, ty);
    for (let n = 0; ; n++) {
      const move = nav.next();
      if (move === "arrived") return;
      if (n >= maxTicks) {
        throw new Error(
          `driver.walkTo: slot ${slot} did not reach (${tx}, ${ty}) within ${maxTicks} ticks (tick ${state.tick})`,
        );
      }
      step(move === "blocked" ? {} : { [slot]: move });
    }
  };

  const press = (slot: Slot, fields: StepInput, ticks: number): void => {
    for (let i = 0; i < ticks; i++) step({ [slot]: fields });
  };

  return {
    state,
    events,
    eventTicks,
    refused,
    step,
    idle: (ticks) => {
      for (let i = 0; i < ticks; i++) step({});
    },
    until,
    walkTo,
    walkToStation(slot, stationId, maxTicks = DEFAULT_WALK_TICKS) {
      const tile = accessTile(state, slot, stationId);
      if (tile === null) throw new Error(`driver.walkToStation: no way to station ${stationId}`);
      walkTo(slot, tile.x, tile.y, maxTicks);
      const station = state.level.stations[stationId - 1];
      if (station === undefined) throw new Error(`driver.walkToStation: no station ${stationId}`);
      const body = playerIn(state, slot).body;
      const dx = station.x + 0.5 - body.x;
      const dy = station.y + 0.5 - body.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      step({ [slot]: { mx: (dx / d) * FACE_NUDGE, my: (dy / d) * FACE_NUDGE } });
      step({ [slot]: {} });
      const target = buildInteractView(state, slot).target;
      if (target?.kind !== "station" || target.station.id !== stationId) {
        throw new Error(
          `driver.walkToStation: slot ${slot} does not target station ${stationId} (tick ${state.tick})`,
        );
      }
    },
    interact: (slot) => press(slot, { interact: true }, 1),
    throwItem: (slot) => press(slot, { throw: true }, 1),
    holdPrep: (slot, ticks) => press(slot, { prep: true }, ticks),
  };
}
