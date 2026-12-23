// Planks that turn round a pivot and join two baskets while they rest (milestone-12.md §B4). All
// planks of a level share one clock: a step is a rest of restSeconds and then one quarter turn.
// Everything is a pure function of the tick and the level, so the snapshot only says when the clock
// started, and the client's prediction (isWalkableAt via predictEnvStep) sees the planks exactly as
// the server's tick sets them.
import type { EnvSnap } from "@kc/shared";
import type { Direction, EnvMechanicDef, TurningPlanksDef } from "@kc/game-content";
import { ticks, tuning } from "../content";
import { floorItemAt, loseToWater } from "../items";
import type { LevelRuntime, TilePos } from "../level";
import type { MatchState } from "../match";
import { setTileSolid, type ChefBody } from "../physics";
import { settleChefsOffTiles } from "./settle";
import type { EnvMechanic, EnvRuntime, TurningPlanksRuntime } from "./types";

/** The lamp on a plank blinks for this long before the plank leaves two baskets. */
const WARNING_SECONDS = 1.5;

/** Where one plank points. */
export interface PlankAt {
  index: number; // in def.planks
  from: Direction; // the direction it rests in, or turns away from
  to: Direction; // the direction that comes next
  /**
   * How far the quarter turn from `from` to `to` has gone: 0 while it rests, then rising evenly from 0
   * when the turn begins towards 1, which it reaches as the turn ends. That moment is already the next
   * rest, reported as turned 0 with `from` the new direction: the same angle. Never above 1.
   * At whole ticks it is 0, 1/T … (T−1)/T for the T ticks of a turn, so it is still 0 on the first
   * one: ask half a tick later (turned > 0) to know whether the plank turns during tick t.
   */
  turned: number;
  joined: boolean; // it rests and joins two baskets
  warning: boolean; // in the last 90 ticks of a rest in a joining direction
}

/** Where the common clock of the planks stands. */
interface Clock {
  step: number; // whole steps passed; each plank is at directions[step mod their number]
  turning: boolean;
  turned: number; // as PlankAt.turned
  restLeft: number; // ticks of this rest still to come, this one included; 0 or less while turning
}

/** The clock `elapsed` ticks after play began; before that it stands at the start. */
function clockAt(def: TurningPlanksDef, elapsed: number): Clock {
  const rest = ticks(def.restSeconds);
  const turn = ticks(tuning().plankTurnSeconds);
  if (rest < 1 || turn < 1) {
    throw new Error(`turning-planks: rest ${rest} and turn ${turn} ticks (rule: at least 1 each)`);
  }
  const e = Math.max(0, elapsed);
  const step = Math.floor(e / (rest + turn));
  const into = e - step * (rest + turn);
  const turning = into >= rest;
  return {
    step,
    turning,
    turned: turning ? Math.min(1, (into - rest) / turn) : 0,
    restLeft: rest - into,
  };
}

function directionAt(directions: readonly Direction[], step: number): Direction {
  const direction = directions[step % directions.length];
  if (direction === undefined) throw new Error("turning-planks: a plank has no directions");
  return direction;
}

/** Every plank `ticksSinceStart` ticks after play began, in the order of def.planks. */
export function planksAt(
  level: LevelRuntime,
  def: TurningPlanksDef,
  ticksSinceStart: number,
): PlankAt[] {
  const { step, turning, turned, restLeft } = clockAt(def, ticksSinceStart);
  return def.planks.map((plank, index) => {
    const at = step % plank.directions.length;
    const joined = !turning && (level.planks[index]?.joins[at] ?? null) !== null;
    return {
      index,
      from: directionAt(plank.directions, step),
      to: directionAt(plank.directions, step + 1),
      turned,
      joined,
      warning: joined && restLeft <= ticks(WARNING_SECONDS),
    };
  });
}

/** Is (x, y) under a plank that rests in a joining direction at atTick? */
function walkableAt(env: TurningPlanksRuntime, x: number, y: number, atTick: number): boolean {
  const { step, turning } = clockAt(env.def, atTick - env.sinceTick);
  if (turning) return false;
  return env.planks.some((p) => {
    const tiles = p.joins[step % p.joins.length];
    return tiles?.some((t) => t.x === x && t.y === y) === true;
  });
}

function asPlanks(env: EnvRuntime): TurningPlanksRuntime {
  if (env.id !== "turning-planks") throw new Error(`turning-planks: got the runtime of ${env.id}`);
  return env;
}

/** The planks have just left `tiles`: chefs on them go to a basket, items on them are lost. */
function clear(state: MatchState, tiles: readonly TilePos[]): void {
  const bodies: ChefBody[] = [];
  // A chef who is knocked out is not on the field.
  for (const p of state.players) if (p.present && p.outUntilTick === null) bodies.push(p.body);
  settleChefsOffTiles(state.level, tiles, bodies);
  for (const t of tiles) {
    const item = floorItemAt(state, t.x, t.y);
    if (item !== null) loseToWater(state, item.id);
  }
}

function runtime(
  def: TurningPlanksDef,
  level: LevelRuntime,
  sinceTick: number,
): TurningPlanksRuntime {
  const tiles = level.dynamicTiles
    .filter((d) => d.mechanic === "turning-planks")
    .map((d) => ({ x: d.pos.x, y: d.pos.y }));
  return { id: "turning-planks", def, phase: 0, sinceTick, tiles, planks: level.planks };
}

export const turningPlanks: EnvMechanic = Object.freeze({
  id: "turning-planks",

  init(def: EnvMechanicDef, level: LevelRuntime, startsAtTick: number): EnvRuntime {
    if (def.id !== "turning-planks") {
      throw new Error(`turning-planks: expected a turning-planks def, got ${def.id}`);
    }
    return runtime(def, level, startsAtTick);
  },

  tick(env: EnvRuntime, state: MatchState): void {
    const planks = asPlanks(env);
    const t = state.tick;
    const left: TilePos[] = [];
    // The same comparison with the tick before as predictEnvStep, so both act on the same tick.
    for (const tile of planks.tiles) {
      const walkable = walkableAt(planks, tile.x, tile.y, t);
      if (walkable === walkableAt(planks, tile.x, tile.y, t - 1)) continue;
      setTileSolid(state.level.world, tile.x, tile.y, !walkable);
      if (!walkable) left.push(tile);
    }
    if (left.length > 0) clear(state, left);
  },

  isWalkableAt(env: EnvRuntime, x: number, y: number, atTick: number): boolean {
    return walkableAt(asPlanks(env), x, y, atTick);
  },

  toSnap(env: EnvRuntime): EnvSnap {
    return { id: env.id, phase: env.phase, since: env.sinceTick };
  },

  fromSnap(snap: EnvSnap, level: LevelRuntime): EnvRuntime {
    if (snap.phase !== 0) throw new Error(`turning-planks: snapshot phase ${snap.phase} (rule: 0)`);
    const def = level.def.environment.find((m) => m.id === "turning-planks");
    if (def === undefined) {
      throw new Error(`turning-planks: level ${level.def.id} has no turning planks`);
    }
    return runtime(def, level, snap.since);
  },
});
