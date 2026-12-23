// The only file in apps/web that imports movement code from @kc/game-core (contracts §3.4): the
// client predicts its own chef with exactly the server's functions, never a copy of them.
import {
  bodyFromSnap,
  predictAfterMove,
  predictEnvStep,
  stepMovement,
  TICK_DT,
  toMoveInput,
  type ChefBody,
  type CollisionWorld,
  type LevelRuntime,
} from "@kc/game-core";
import { FACING_STEPS, PLAYER_FLAG, type EnvSnap } from "@kc/shared";
import type { InputMsg, PlayerSnap } from "../net/protocol";

export type { ChefBody, LevelRuntime } from "@kc/game-core";

/** What the prediction moves the local chef through: the client's own copy of the level. */
export interface PredictionWorld {
  readonly level: LevelRuntime;
  /** level.world: the client's own collision world from loadLevel. */
  readonly world: CollisionWorld;
}

export function createPredictionWorld(level: LevelRuntime): PredictionWorld {
  return { level, world: level.world };
}

/** One tick of the local chef, exactly as the server applies one input (network-protocol §4). */
export function stepBody(body: ChefBody, msg: InputMsg, world: PredictionWorld): void {
  stepMovement(body, toMoveInput(msg), world.world, TICK_DT);
}

/** A dev warning about an EnvSnap: the server is authoritative, the game keeps running. */
export function warnBadEnv(problem: string): void {
  if (import.meta.env.DEV) console.warn(`[kc] ignoring a bad environment snapshot: ${problem}`);
}

const warned = new Set<string>();

/** One warning per distinct problem. */
function warnOnce(problem: string): void {
  if (warned.has(problem)) return;
  warned.add(problem);
  warnBadEnv(problem);
}

/** Runs `step` for each snap; one that throws is skipped (see applyEnvToWorld). */
function forEachGoodSnap(env: readonly EnvSnap[], step: (snap: EnvSnap) => void): void {
  for (const snap of env) {
    try {
      step(snap);
    } catch (e) {
      warnOnce(e instanceof Error ? e.message : String(e));
    }
  }
}

/**
 * Before the input processed at `atTick`: game-core predictEnvStep for each snap (tiles for that
 * tick; on a flip to solid the body is settled exactly as the server's retract does; contracts
 * 5.9). The world must be the level's own (createPredictionWorld). A bad snapshot (unknown
 * mechanic, a phase it does not have, a level without that mechanic, malformed lists) is skipped
 * with one dev warning per distinct problem and never blocks the good ones; the tiles that snap
 * would have set stay as the last good call left them (the level's starting state before any), and
 * the prediction goes on. Never call it for a chef who is knocked out: it moves any body it is given.
 */
export function applyEnvToWorld(
  world: PredictionWorld,
  env: readonly EnvSnap[],
  atTick: number,
  body: ChefBody,
): void {
  forEachGoodSnap(env, (snap) => predictEnvStep(world.level, [snap], atTick, body));
}

/**
 * After the input processed at `atTick` was stepped: game-core predictAfterMove for each snap (a
 * walker's push). `before` is where the body stood after applyEnvToWorld and before that step. Bad
 * snapshots and knocked-out chefs: as applyEnvToWorld.
 */
export function afterMoveInWorld(
  world: PredictionWorld,
  env: readonly EnvSnap[],
  atTick: number,
  before: { x: number; y: number },
  body: ChefBody,
): void {
  forEachGoodSnap(env, (snap) => predictAfterMove(world.level, [snap], atTick, before, body));
}

/** Knocked out by a car: not on the field, and x and y are the chef's spawn (milestone-12.md B3). */
export function isOut(p: { flags: number }): boolean {
  return (p.flags & PLAYER_FLAG.out) !== 0;
}

/** The own PlayerSnap → ChefBody (game-core bodyFromSnap: centi-tiles → tiles, missing → 0). */
export function bodyFromOwnSnap(p: PlayerSnap): ChefBody {
  return bodyFromSnap(p);
}

export function copyBody(from: Readonly<ChefBody>, to: ChefBody): void {
  to.x = from.x;
  to.y = from.y;
  to.vx = from.vx;
  to.vy = from.vy;
  to.facing = from.facing;
  to.dashTicks = from.dashTicks;
  to.dashCooldownTicks = from.dashCooldownTicks;
}

/** A facing byte in radians: byte · 2π / 256, not wrapped (contracts §5.3). */
export function facingRadians(facingByte: number): number {
  return (facingByte * 2 * Math.PI) / FACING_STEPS;
}
