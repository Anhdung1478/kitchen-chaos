// The walk of a careful chef in the kitchens of chapters 4 to 6 (milestone-12.md §B10, 12.13). It takes
// the way that arrives first, waits beside a road until no car comes near for the whole crossing, waits
// for the plank that comes first, lets walkers pass or goes round them, and goes round burning tiles. It
// steers only through inputs. Test support. Never imported by non-test source.
import type { TilePos } from "../level";
import { getPlayer, type MatchState, type Slot } from "../match";
import type { NavOptions, Navigator } from "./driver";
import { forecastOf, SLICE, walkTicks } from "./forecast";
import { isWorkTile } from "./kitchenMap";
import { crossingsOf, findRoute, isOpen, type Crossing, type Leg } from "./routes";

const WAYPOINT_REACH = 0.2;
const SLOW_RADIUS = 0.6;
const ARRIVE_DISTANCE = 0.08;
const ARRIVE_SPEED = 0.3;
/** A way is worked out anew after this many calls. */
const REPLAN_EVERY = 30;
/** With chefs in the way, a way that was not found is looked for again after this many calls. */
const RETRY_EVERY = 10;
/** As in the driver: how long a walk waits for a chef in the way before it pushes through. */
const CHEF_PATIENCE = 90;

type Move = { mx: number; my: number };

function same(a: TilePos, b: TilePos): boolean {
  return a.x === b.x && a.y === b.y;
}

function gap(ax: number, ay: number, bx: number, by: number): number {
  return Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by));
}

/** Whether the level has something this walk knows how to deal with. */
export function needsCare(state: MatchState): boolean {
  return state.env.some((e) => e.id !== "gangplank");
}

/**
 * Walks one slot to the nearest of `goals()` in time and stands at its centre. "blocked" while there is
 * no way in sight (a fire closes it, or other chefs with avoidChefs, as in createNavigator).
 */
export function createCarefulNavigator(
  state: MatchState,
  slot: Slot,
  goals: () => readonly TilePos[],
  opts?: NavOptions,
): Navigator {
  const p = getPlayer(state, slot);
  if (p === null) throw new Error(`careful: no player in slot ${slot}`);
  const { body } = p;
  let legs: Leg[] | null = null;
  let calls = 0;
  let plannedAt = -REPLAN_EVERY;
  let failedAt = -RETRY_EVERY;
  let failure: "chefs" | "none" = "none";
  /** The crossing under way: nobody turns back on it. */
  let crossing: Crossing | null = null;
  let waypoint = 0;
  let waited = 0;
  let pushing = false;
  let detoured = false;
  let holding = 0;

  const here = (): TilePos => ({ x: Math.floor(body.x), y: Math.floor(body.y) });

  const steer = (t: TilePos, last: boolean): Move => {
    const dx = t.x + 0.5 - body.x;
    const dy = t.y + 0.5 - body.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d === 0) return { mx: 0, my: 0 };
    const scale = last ? Math.min(1, d / SLOW_RADIUS) : 1;
    return { mx: (dx / d) * scale, my: (dy / d) * scale };
  };

  const occupied = (): ((x: number, y: number) => boolean) => {
    const others = state.players.filter((q) => q.slot !== slot && q.present);
    return (x, y) => others.some((q) => Math.floor(q.body.x) === x && Math.floor(q.body.y) === y);
  };

  const plan = (from: TilePos): "ok" | "chefs" | "none" => {
    const targets = goals();
    const isGoal = (x: number, y: number): boolean => targets.some((g) => g.x === x && g.y === y);
    const through = (): Leg[] | null =>
      findRoute(state, from, isGoal) ?? findRoute(state, from, isGoal, { ignoreWalkers: true });
    plannedAt = calls;
    if (opts?.avoidChefs !== true || pushing) {
      legs = through();
      return legs === null ? "none" : "ok";
    }
    legs = findRoute(state, from, isGoal, { blocked: occupied() });
    if (legs !== null && detoured) return "ok";
    const free = through();
    if (legs === null) return free === null ? "none" : "chefs";
    if (free !== null && legs.length > free.length) {
      detoured = true;
      if (opts.stats !== undefined) opts.stats.detours += 1;
    }
    return "ok";
  };

  /** The nearer way off a road or a plank for a chef who was pushed there or lost the way on it. */
  const wayOff = (at: TilePos): Crossing | null => {
    let best: Crossing | null = null;
    let bestCost = Infinity;
    for (const c of crossingsOf(state)) {
      const index = c.tiles.findIndex((t) => same(t, at));
      if (index < 0) continue;
      const rest = { ...c, from: at, tiles: c.tiles.slice(index) };
      const need = walkTicks(rest.tiles.length);
      const cost = need + (isOpen(state, rest, state.tick, need) ? 0 : 1000);
      if (cost < bestCost) [best, bestCost] = [rest, cost];
    }
    return best;
  };

  const hold = (at: TilePos): Move => {
    holding += 1;
    const stats = opts?.stats;
    if (stats !== undefined) stats.longestHold = Math.max(stats.longestHold, holding);
    return gap(at.x + 0.5, at.y + 0.5, body.x, body.y) < ARRIVE_DISTANCE
      ? { mx: 0, my: 0 }
      : steer(at, true);
  };

  /** Along the crossing: from tile to tile, to the centre of the far side. */
  const cross = (c: Crossing): Move => {
    const way = [...c.tiles, c.to];
    for (;;) {
      const next = way[waypoint];
      if (next === undefined) return steer(c.to, true);
      const last = waypoint === way.length - 1;
      if (!last && gap(next.x + 0.5, next.y + 0.5, body.x, body.y) < WAYPOINT_REACH) {
        waypoint += 1;
        continue;
      }
      return steer(next, false);
    }
  };

  /** Whether the crossing is open for as long as the chef needs from where it stands before it. */
  const inTime = (c: Crossing): boolean => {
    const first = c.tiles[0] ?? c.to;
    const toRoad = gap(first.x + 0.5, first.y + 0.5, body.x, body.y);
    return isOpen(state, c, state.tick, walkTicks(toRoad + c.tiles.length));
  };

  const enter = (c: Crossing): Move => {
    crossing = c;
    waypoint = 0;
    legs = null;
    holding = 0;
    return cross(c);
  };

  return {
    next() {
      calls += 1;
      const at = here();
      if (crossing !== null) {
        // On the near side the chef may still think better of it, when something held it up.
        const onIt = crossing.tiles.some((t) => same(t, at));
        if (onIt || (same(crossing.from, at) && inTime(crossing))) return cross(crossing);
        crossing = null;
        legs = null;
      }
      if (!isWorkTile(state, at.x, at.y)) {
        const off = wayOff(at);
        return off === null ? "blocked" : enter(off);
      }

      const arrivedAt = goals().find((g) => same(g, at));
      if (arrivedAt !== undefined) {
        legs = null;
        holding = 0;
        const d = gap(at.x + 0.5, at.y + 0.5, body.x, body.y);
        if (d < ARRIVE_DISTANCE && gap(body.vx, body.vy, 0, 0) < ARRIVE_SPEED) return "arrived";
        return steer(at, true);
      }

      // The leg just walked is over once the chef is on its tile; anywhere else the way is lost.
      const reached = legs?.findIndex((l) => same(l.to, at)) ?? -1;
      if (reached >= 0) legs = legs?.slice(reached + 1) ?? null;
      const next = legs?.[0];
      const lost =
        next === undefined ||
        (next.crossing === null
          ? Math.abs(next.to.x - at.x) + Math.abs(next.to.y - at.y) !== 1
          : !same(next.crossing.from, at));
      if (lost || calls - plannedAt >= REPLAN_EVERY) {
        // The search for a way that is not there is the dearest: not again every tick.
        const again = opts?.avoidChefs !== true || calls - failedAt >= RETRY_EVERY;
        const found = again ? plan(at) : failure;
        if (found === "ok") failedAt = -RETRY_EVERY;
        else if (calls - failedAt >= RETRY_EVERY) [failedAt, failure] = [calls, found];
        if (found === "chefs") {
          if (opts?.stats !== undefined) opts.stats.chefWaits += 1;
          waited += 1;
          if (waited >= CHEF_PATIENCE) {
            pushing = true;
            if (opts?.stats !== undefined) opts.stats.pushThroughs += 1;
          }
        }
        if (found !== "ok") return "blocked";
      }

      const leg = legs?.[0];
      if (leg === undefined) return "blocked";
      if (state.tick < leg.notBefore) return hold(at);
      const f = forecastOf(state);
      if (leg.crossing !== null) {
        if (!inTime(leg.crossing)) {
          legs = null; // too late for this one: work it out again next tick
          return hold(at);
        }
        return enter(leg.crossing);
      }
      if (f.burnsFrom(leg.to.x, leg.to.y) <= state.tick + 3 * SLICE) {
        legs = null;
        return hold(at);
      }
      holding = 0;
      // Towards the next tile; from its edge on already towards the one after it.
      const after = legs?.[1];
      const near = gap(leg.to.x + 0.5, leg.to.y + 0.5, body.x, body.y) < WAYPOINT_REACH;
      if (near && after !== undefined && after.crossing === null) return steer(after.to, false);
      return steer(leg.to, legs?.length === 1 || (after?.notBefore ?? 0) > state.tick + SLICE);
    },
  };
}
