// One tick of chef movement (contracts §3.4). The server and the client's prediction run this same
// code, so it reads only its arguments and tuning(), and uses only + − × ÷ and Math.sqrt.
import type { InputMsg, PlayerSnap } from "@kc/shared";
import { TICK_RATE } from "@kc/shared";
import { ticks, tuning } from "../content";
import { resolveTileCollision } from "./collision";
import { facingVector, quantizeFacing } from "./facing";
import type { ChefBody, CollisionWorld, MoveInput } from "./types";

export const TICK_DT = 1 / TICK_RATE;

/**
 * A dash speed at or below this (tiles/s) counts as |v| = 0 for G9. The facing table's cos/sin
 * leave ~1e-16 on the other axis (facing 64 is (6e-17, 1)), so a wall that stops a dash head-on
 * leaves ~1e-15 tiles/s, which normalising would turn into a full-speed sideways dash.
 */
const DASH_STALL_SPEED = 1e-9;

function finiteOrZero(v: number): number {
  return Number.isFinite(v) ? v : 0;
}

/** InputMsg → MoveInput. A non-finite value becomes 0, and a vector longer than 1 is scaled to length 1. */
export function toMoveInput(msg: Pick<InputMsg, "mx" | "my" | "dash">): MoveInput {
  let mx = finiteOrZero(msg.mx);
  let my = finiteOrZero(msg.my);
  let len = Math.sqrt(mx * mx + my * my);
  if (len === Infinity) {
    // mx² + my² overflowed: bring the larger axis to 1 first so the length is computable.
    const m = Math.max(Math.abs(mx), Math.abs(my));
    mx = mx / m;
    my = my / m;
    len = Math.sqrt(mx * mx + my * my);
  }
  if (len > 1) {
    mx = mx / len;
    my = my / len;
  }
  return { mx, my, dash: msg.dash === true };
}

/** One tick of movement for one chef: contracts §3.4 steps 1–5. dt must be TICK_DT. */
export function stepMovement(
  body: ChefBody,
  input: MoveInput,
  world: CollisionWorld,
  dt: number,
): void {
  if (dt !== TICK_DT) throw new Error(`stepMovement: dt must be TICK_DT, got ${dt}`);
  const t = tuning();
  const { mx, my } = input;
  const moveLen = Math.sqrt(mx * mx + my * my);

  // 1. Dash start.
  if (input.dash && body.dashTicks === 0 && body.dashCooldownTicks === 0) {
    body.dashTicks = ticks(t.dashSeconds);
    body.dashCooldownTicks = ticks(t.dashCooldownSeconds);
    // A move too small to square (moveLen underflows to 0) cannot be normalised: use the facing.
    const dir = moveLen > 0 ? { x: mx / moveLen, y: my / moveLen } : facingVector(body.facing);
    body.vx = dir.x * t.dashSpeed;
    body.vy = dir.y * t.dashSpeed;
  }

  // 2. Facing.
  if (mx !== 0 || my !== 0) body.facing = quantizeFacing(mx, my);

  // 3. Velocity.
  if (body.dashTicks > 0) {
    const speed = Math.sqrt(body.vx * body.vx + body.vy * body.vy);
    if (speed > DASH_STALL_SPEED) {
      body.vx = (body.vx / speed) * t.dashSpeed;
      body.vy = (body.vy / speed) * t.dashSpeed;
    } else {
      // G9: a head-on wall stopped the dash; it carries on along the facing.
      const f = facingVector(body.facing);
      body.vx = f.x * t.dashSpeed;
      body.vy = f.y * t.dashSpeed;
    }
    body.dashTicks -= 1;
  } else {
    const dx = mx * t.walkSpeed - body.vx;
    const dy = my * t.walkSpeed - body.vy;
    const dLen = Math.sqrt(dx * dx + dy * dy);
    if (dLen <= t.acceleration * dt) {
      body.vx = mx * t.walkSpeed;
      body.vy = my * t.walkSpeed;
    } else {
      body.vx += (dx / dLen) * t.acceleration * dt;
      body.vy += (dy / dLen) * t.acceleration * dt;
    }
  }

  // 4. Cooldown.
  if (body.dashCooldownTicks > 0) body.dashCooldownTicks -= 1;

  // 5. Integrate, then collide.
  body.x += body.vx * dt;
  body.y += body.vy * dt;
  resolveTileCollision(body, world);
}

/** Client reconciliation: the own PlayerSnap → ChefBody (centi-tiles → tiles; missing fields → 0). */
export function bodyFromSnap(snap: PlayerSnap): ChefBody {
  return {
    x: snap.x / 100,
    y: snap.y / 100,
    vx: (snap.vx ?? 0) / 100,
    vy: (snap.vy ?? 0) / 100,
    facing: snap.facing,
    dashTicks: snap.dashT ?? 0,
    dashCooldownTicks: snap.dashCd ?? 0,
  };
}
