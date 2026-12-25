// One tick of a throw, from plain data (contracts §5.7): the server steps its flights with it, and the
// prompt runs the same flight ahead to say who or what will take the throw, so the two cannot disagree.
import { TICK_RATE } from "@kc/shared";
import { tuning } from "../content";
import { stationAt, type LevelRuntime } from "../level";
import type { Slot } from "../match";
import { facingVector } from "../physics";
import { cosOfDegrees } from "../physics/angles";

/**
 * Margin of the catch's approaching test, in tiles: the item must be at least this far before the
 * chef along its direction. It keeps the cone's apex (the item exactly at the chef's centre, where
 * both half-plane tests are 0) from passing on a rounding error. Far above rounding noise (about
 * 1e-15), far below any real distance.
 */
const APPROACH_EPS = 1e-9;
/** A flight step shorter than this, in tiles, is caught by a point test at its start. */
const MIN_STEP = 1e-9;

/** Where a flight is, and which way it goes. */
export interface FlightPoint {
  x: number; // tiles (float)
  y: number;
  dirX: number; // unit vector
  dirY: number;
  travelled: number; // tiles so far (≤ throwRange)
}

/** A chef who could catch: in the match, connected, not knocked out, not the thrower, with empty hands. */
export interface Catcher {
  slot: Slot;
  x: number;
  y: number;
  facing: number;
}

export interface FlightScene {
  level: LevelRuntime;
  /** In slot order. */
  catchers: readonly Catcher[];
  /** Does this station take the thrown ingredient? */
  receives: (stationId: number) => boolean;
}

/** How a flight ends. "miss": nothing took it, and it goes to a free counter on the side where it ended (throw.ts). */
export type FlightEnd =
  { by: "chef"; slot: Slot } | { by: "station"; stationId: number } | { by: "miss" };

/** a.x·b.y − a.y·b.x */
function cross(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx;
}

/**
 * The smallest t in [0, 1] at which the point from + t·v (this tick's step) can be caught by a chef
 * at c facing f, or null. Every condition is solved exactly, never sampled:
 * - radius: |w(t)| ≤ catchRadius, with w(t) = from + t·v − c, is a quadratic in t: one interval;
 * - cone: the cone of half-angle targetHalfAngleDeg around f is the intersection of the two
 *   half-planes bounded by its edges e± (f turned by ±targetHalfAngleDeg):
 *   cross(e−, w) ≥ 0 and cross(w, e+) ≥ 0, each linear in t. This equals the angle
 *   test only for a half-angle below 90°, which the content TuningSchema enforces;
 * - approaching: dir · w(t) ≤ −APPROACH_EPS. dir · w(t) is linear in t and increases with t
 *   (dir · v = d > 0), so the condition holds somewhere on the set iff it holds at its smallest t.
 * A step shorter than MIN_STEP (a last step of 0 or of rounding size) is a point test at `from`.
 */
function earliestCatch(
  from: { x: number; y: number },
  v: { x: number; y: number },
  dir: { x: number; y: number },
  c: { x: number; y: number },
  f: { x: number; y: number },
  limit: { radius: number; cos: number; sin: number },
): number | null {
  const wx = from.x - c.x;
  const wy = from.y - c.y;
  const { cos, sin } = limit;
  const ep = { x: f.x * cos - f.y * sin, y: f.x * sin + f.y * cos };
  const em = { x: f.x * cos + f.y * sin, y: -f.x * sin + f.y * cos };
  const halfPlanes: readonly (readonly [number, number])[] = [
    [cross(em.x, em.y, wx, wy), cross(em.x, em.y, v.x, v.y)],
    [cross(wx, wy, ep.x, ep.y), cross(v.x, v.y, ep.x, ep.y)],
  ];
  const r2 = limit.radius * limit.radius;
  const a = v.x * v.x + v.y * v.y;
  if (a < MIN_STEP * MIN_STEP) {
    const caught =
      wx * wx + wy * wy <= r2 &&
      halfPlanes.every(([g0]) => g0 >= 0) &&
      dir.x * wx + dir.y * wy <= -APPROACH_EPS;
    return caught ? 0 : null;
  }
  const b = wx * v.x + wy * v.y;
  const disc = b * b - a * (wx * wx + wy * wy - r2);
  if (disc < 0) return null;
  const root = Math.sqrt(disc);
  let lo = Math.max(0, (-b - root) / a);
  let hi = Math.min(1, (-b + root) / a);
  for (const [g0, g1] of halfPlanes) {
    // g0 + t·g1 ≥ 0
    if (g1 === 0) {
      if (g0 < 0) return null;
    } else if (g1 > 0) {
      lo = Math.max(lo, -g0 / g1);
    } else {
      hi = Math.min(hi, -g0 / g1);
    }
  }
  if (lo > hi) return null;
  const approach = dir.x * (wx + lo * v.x) + dir.y * (wy + lo * v.y);
  return approach <= -APPROACH_EPS ? lo : null;
}

/**
 * The catcher of this tick's step from `prev` to `next` (§5.7 step 1): the chef for whom some point of
 * the step is within catchRadius, inside the facing cone and still approaching. The chef reached at the
 * smallest t catches; ties go to the lower slot.
 */
function findCatcher(
  catchers: readonly Catcher[],
  prev: FlightPoint,
  next: FlightPoint,
): Slot | null {
  const cos = cosOfDegrees(tuning().targetHalfAngleDeg);
  const limit = { radius: tuning().catchRadius, cos, sin: Math.sqrt(1 - cos * cos) };
  const v = { x: next.x - prev.x, y: next.y - prev.y };
  const dir = { x: next.dirX, y: next.dirY };
  let best: Slot | null = null;
  let bestT = Infinity;
  for (const c of catchers) {
    const t = earliestCatch(prev, v, dir, c, facingVector(c.facing), limit);
    if (t !== null && t < bestT) {
      best = c.slot;
      bestT = t;
    }
  }
  return best;
}

/** The point one tick on: throwSpeed / TICK_RATE further, or less to end exactly at throwRange. */
export function advanceFlight(prev: FlightPoint): FlightPoint {
  const { throwSpeed, throwRange } = tuning();
  const d = Math.min(throwSpeed / TICK_RATE, throwRange - prev.travelled);
  return {
    x: prev.x + prev.dirX * d,
    y: prev.y + prev.dirY * d,
    dirX: prev.dirX,
    dirY: prev.dirY,
    travelled: prev.travelled + d,
  };
}

/**
 * What ends the flight in the step from `prev` to `next`, or null while it flies on. In this order: a
 * chef catches it; the station on its tile takes it, or turns it away; a wall, a gate or the edge of the
 * map stops it; its range is over.
 */
export function flightEnd(
  prev: FlightPoint,
  next: FlightPoint,
  scene: FlightScene,
): FlightEnd | null {
  const slot = findCatcher(scene.catchers, prev, next);
  if (slot !== null) return { by: "chef", slot };

  const { level } = scene;
  const tx = Math.floor(next.x);
  const ty = Math.floor(next.y);
  const station = stationAt(level, tx, ty);
  if (station !== null) {
    return scene.receives(station.id) ? { by: "station", stationId: station.id } : { by: "miss" };
  }
  const inBounds = tx >= 0 && ty >= 0 && tx < level.width && ty < level.height;
  const tile = level.tiles[ty * level.width + tx];
  if (!inBounds || tile === "wall" || tile === "gate") return { by: "miss" };
  return next.travelled >= tuning().throwRange ? { by: "miss" } : null;
}
