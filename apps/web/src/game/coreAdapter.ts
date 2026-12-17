// The only file in apps/web that imports movement code from @kc/game-core (contracts §3.4): the
// client predicts its own chef with exactly the server's functions, never a copy of them.
import {
  bodyFromSnap,
  predictEnvStep,
  stepMovement,
  TICK_DT,
  toMoveInput,
  type ChefBody,
  type CollisionWorld,
  type LevelRuntime,
} from "@kc/game-core";
import { FACING_STEPS, type EnvSnap } from "@kc/shared";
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

const warned = new Set<string>();

/** One dev warning per distinct problem: the server is authoritative, the game keeps running. */
function warnOnce(problem: string): void {
  if (warned.has(problem) || !import.meta.env.DEV) return;
  warned.add(problem);
  console.warn(`[kc] ignoring a bad environment snapshot: ${problem}`);
}

/**
 * Before the input processed at `atTick`: game-core predictEnvStep for each snap (tiles for that
 * tick; on a flip to solid the body is settled exactly as the server's retract does; contracts
 * 5.9). The world must be the level's own (createPredictionWorld). A bad snapshot (unknown
 * mechanic, phase other than 0 or 1, a level without that mechanic) is skipped with one dev
 * warning per distinct problem and never blocks the good ones; the tiles that snap would have set
 * stay as the last good call left them (the level's starting state before any), and the
 * prediction goes on.
 */
export function applyEnvToWorld(
  world: PredictionWorld,
  env: readonly EnvSnap[],
  atTick: number,
  body: ChefBody,
): void {
  for (const snap of env) {
    try {
      predictEnvStep(world.level, [snap], atTick, body);
    } catch (e) {
      warnOnce(e instanceof Error ? e.message : String(e));
    }
  }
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
