// The only file in apps/web that imports movement code from @kc/game-core (contracts §3.4): the
// client predicts its own chef with exactly the server's functions, never a copy of them.
import {
  bodyFromSnap,
  stepMovement,
  TICK_DT,
  toMoveInput,
  type ChefBody,
  type CollisionWorld,
  type LevelRuntime,
} from "@kc/game-core";
import { FACING_STEPS } from "@kc/shared";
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
