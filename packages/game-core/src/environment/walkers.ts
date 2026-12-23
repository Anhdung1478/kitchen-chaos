// People who walk along fixed paths and push chefs aside (milestone-12.md §B2). They follow from the
// tick alone, so the snapshot only says when the clock started, and the server's tick and the
// client's prediction push a chef by the same code.
import type { EnvSnap } from "@kc/shared";
import { TICK_RATE } from "@kc/shared";
import type { EnvMechanicDef, WalkerLook, WalkerRoute, WalkersDef } from "@kc/game-content";
import { ticks, tuning } from "../content";
import { isOnRoad } from "../items";
import { isWalkableTile, type LevelRuntime } from "../level";
import { resolveTileCollision, type ChefBody } from "../physics";
import type { EnvMechanic, EnvRuntime, WalkersRuntime } from "./types";

/** A chef closer than this to a walker's centre, in tiles, counts as standing on it. */
const COINCIDENT_D = 1e-9;
/** A distance this little below the edge counts as at the edge: a push that ends there may round to either side. */
const EDGE_EPS = 1e-9;

/** One walker on the field. */
export interface WalkerAt {
  route: number; // index in def.routes
  n: number; // the n-th walker of the route, from 0
  x: number; // the centre, in tiles
  y: number;
  hx: number; // the heading: a unit step along x or y
  hy: number;
  look: WalkerLook;
  walked: number; // tiles since the start of the route
}

/** The place `walked` tiles along a route, from tile centre to tile centre; a corner belongs to the leg it begins. */
function placeOn(route: WalkerRoute, walked: number): Pick<WalkerAt, "x" | "y" | "hx" | "hy"> {
  let place = { x: 0, y: 0, hx: 0, hy: 0 };
  let legStart = 0;
  route.path.forEach((to, i) => {
    const from = route.path[i - 1];
    if (from === undefined || walked < legStart) return;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.abs(dx) + Math.abs(dy); // a leg is straight along x or y
    const along = walked - legStart;
    const hx = dx / length;
    const hy = dy / length;
    place = { x: from.x + 0.5 + hx * along, y: from.y + 0.5 + hy * along, hx, hy };
    legStart += length;
  });
  return place;
}

function lengthOf(route: WalkerRoute): number {
  let length = 0;
  route.path.forEach((to, i) => {
    const from = route.path[i - 1];
    if (from !== undefined) length += Math.abs(to.x - from.x) + Math.abs(to.y - from.y);
  });
  return length;
}

/**
 * The walkers `ticksSinceStart` ticks after play began, by route, then by n. Walker n of a route
 * starts on tick ticks(offsetSeconds + n * everySeconds) and is on the field until it has walked the
 * whole route.
 */
export function walkersAt(
  level: LevelRuntime,
  def: WalkersDef,
  ticksSinceStart: number,
): WalkerAt[] {
  void level; // the path says it all
  const found: WalkerAt[] = [];
  def.routes.forEach((route, index) => {
    const length = lengthOf(route);
    const startOf = (n: number): number => ticks(route.offsetSeconds + n * route.everySeconds);
    // The first walker who can still be on the way, less one for the rounding.
    const oldest = ticksSinceStart / TICK_RATE - length / route.speed - route.offsetSeconds;
    let n = Math.max(0, Math.floor(oldest / route.everySeconds) - 1);
    for (; startOf(n) <= ticksSinceStart; n++) {
      const walked = ((ticksSinceStart - startOf(n)) * route.speed) / TICK_RATE;
      if (walked > length) continue;
      const look = route.looks[n % route.looks.length];
      if (look === undefined) throw new Error(`walkers: route ${index} has no looks`);
      found.push({ route: index, n, ...placeOn(route, walked), look, walked });
    }
  });
  return found;
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/** Does the way from one point's tile to the other's lead from the pavement onto the road? */
function entersRoad(
  level: LevelRuntime,
  from: { x: number; y: number },
  to: { x: number; y: number },
): boolean {
  return isOnRoad(level, to) && !isOnRoad(level, from);
}

/**
 * Where walker `w` wants the chef, who is closer than `reach`: beside or behind the walker straight
 * away from it, ahead of it to the side, the nearer one first. Null when neither side is free: the
 * walker squeezes past.
 */
function goalFor(
  level: LevelRuntime,
  w: WalkerAt,
  body: ChefBody,
  reach: number,
): { x: number; y: number } | null {
  const dx = body.x - w.x;
  const dy = body.y - w.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < COINCIDENT_D) return { x: w.x - w.hx * reach, y: w.y - w.hy * reach };
  const ahead = dx * w.hx + dy * w.hy;
  if (ahead <= 0) return { x: w.x + (dx / d) * reach, y: w.y + (dy / d) * reach };

  const sideX = 0 - w.hy;
  const sideY = w.hx;
  const nearer = dx * sideX + dy * sideY < 0 ? -1 : 1;
  for (const sign of [nearer, -nearer]) {
    const next = { x: Math.floor(body.x) + sideX * sign, y: Math.floor(body.y) + sideY * sign };
    if (!isWalkableTile(level, next.x, next.y) || entersRoad(level, body, next)) continue;
    const aside = sign * Math.sqrt(reach * reach - ahead * ahead);
    return { x: w.x + w.hx * ahead + sideX * aside, y: w.y + w.hy * ahead + sideY * aside };
  }
  return null;
}

/**
 * The push of one walker on one chef (§B2). `before` is where the chef stood before the input just
 * applied (before the brake in a tick without one). A goal on the road is dropped for a chef who is
 * not on it: the walker squeezes past instead, so no walker ever pushes a chef in front of a car.
 */
function push(
  level: LevelRuntime,
  w: WalkerAt,
  before: { x: number; y: number },
  body: ChefBody,
): void {
  const { chefRadius, walkerRadius, walkerPushMax } = tuning();
  const reach = chefRadius + walkerRadius;
  const moved = distance(body, w);
  if (moved >= reach) return;
  const goal = goalFor(level, w, body, reach);
  if (goal !== null && !entersRoad(level, body, goal)) {
    const d = distance(goal, body);
    const k = d > walkerPushMax ? walkerPushMax / d : 1;
    body.x += (goal.x - body.x) * k;
    body.y += (goal.y - body.y) * k;
    resolveTileCollision(body, level.world);
  }
  // Nobody walks through a walker: a chef whom their own movement and the pushes of earlier walkers
  // brought closer goes back. Closer by this walker's push alone is allowed: that is the way over the
  // walker's line to the other side.
  const was = distance(before, w);
  const now = distance(body, w);
  if (now < reach - EDGE_EPS && now < was && moved < was) {
    body.x = before.x;
    body.y = before.y;
    body.vx = 0;
    body.vy = 0;
  }
}

function runtime(def: WalkersDef, sinceTick: number): WalkersRuntime {
  return { id: "walkers", def, phase: 0, sinceTick, tiles: [] };
}

export const walkers: EnvMechanic = Object.freeze({
  id: "walkers",

  init(def: EnvMechanicDef, level: LevelRuntime, startsAtTick: number): EnvRuntime {
    void level;
    if (def.id !== "walkers") throw new Error(`walkers: expected a walkers def, got ${def.id}`);
    return runtime(def, startsAtTick);
  },

  tick(): void {},

  isWalkableAt(): boolean {
    return true; // it has no tiles
  },

  toSnap(env: EnvRuntime): EnvSnap {
    return { id: env.id, phase: env.phase, since: env.sinceTick };
  },

  fromSnap(snap: EnvSnap, level: LevelRuntime): EnvRuntime {
    if (snap.phase !== 0) throw new Error(`walkers: snapshot phase ${snap.phase} (rule: 0)`);
    const def = level.def.environment.find((m) => m.id === "walkers");
    if (def === undefined) throw new Error(`walkers: level ${level.def.id} has no walkers`);
    return runtime(def, snap.since);
  },

  afterMove(
    env: EnvRuntime,
    level: LevelRuntime,
    atTick: number,
    before: { x: number; y: number },
    body: ChefBody,
  ): void {
    if (env.id !== "walkers") throw new Error(`walkers: expected its own runtime, got ${env.id}`);
    for (const w of walkersAt(level, env.def, atTick - env.sinceTick)) push(level, w, before, body);
  },
});
