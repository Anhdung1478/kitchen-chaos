// The only file in apps/web that imports movement code from @kc/game-core (contracts §3.4): the
// client predicts its own chef with exactly the server's functions, never a copy of them.
import {
  applyEnvSnaps,
  bodyFromSnap,
  ENV_MECHANICS,
  isWalkableTile,
  resolveTileCollision,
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

/** The deck tile nearest (tile-centre distance; ties to the lower y, then x) to the plank tile. */
function nearestDeckTile(
  level: LevelRuntime,
  tx: number,
  ty: number,
): { x: number; y: number } | null {
  const plank = (x: number, y: number): boolean =>
    level.dynamicTiles.some((d) => d.pos.x === x && d.pos.y === y);
  let best: { x: number; y: number } | null = null;
  let bestD2 = Infinity;
  for (let y = 0; y < level.height; y++) {
    for (let x = 0; x < level.width; x++) {
      if (!isWalkableTile(level, x, y) || plank(x, y)) continue;
      const d2 = (x - tx) * (x - tx) + (y - ty) * (y - ty);
      if (d2 < bestD2) {
        bestD2 = d2;
        best = { x, y };
      }
    }
  }
  return best;
}

/**
 * Sets every dynamic tile to its walkability at `atTick` from the latest EnvSnaps (game-core
 * applyEnvSnaps; contracts �5.9). Call it with the tick at which the next input is processed.
 * With `body`, a chef whose centre is on a tile that is now solid is moved as the server's
 * retract does it: to the nearest deck tile centre, velocity zero, then tile collision.
 * A bad snapshot (unknown mechanic, phase other than 0 or 1, a level without that mechanic) is
 * skipped with one dev warning per distinct problem; the prediction goes on without it.
 */
export function applyEnvToWorld(
  world: PredictionWorld,
  env: readonly EnvSnap[],
  atTick: number,
  body?: ChefBody,
): void {
  for (const snap of env) {
    try {
      applyEnvSnaps(world.world, world.level, [snap], atTick);
      if (body === undefined) continue;
      const mechanic = ENV_MECHANICS[snap.id as keyof typeof ENV_MECHANICS];
      const runtime = mechanic.fromSnap(snap, world.level);
      const bx = Math.floor(body.x);
      const by = Math.floor(body.y);
      const onTile = runtime.tiles.some((t) => t.x === bx && t.y === by);
      if (!onTile || mechanic.isWalkableAt(runtime, bx, by, atTick)) continue;
      const to = nearestDeckTile(world.level, bx, by);
      if (to === null) continue;
      body.x = to.x + 0.5;
      body.y = to.y + 0.5;
      body.vx = 0;
      body.vy = 0;
      resolveTileCollision(body, world.world);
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
