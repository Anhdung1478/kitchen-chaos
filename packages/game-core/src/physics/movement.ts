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
 * A dash speed at or below this (tiles/s) counts as |v| = 0 for G9. Removing the normal component
 * of a head-on hit is not exact when the normal is not axis-aligned (a convex tile corner): it
 * leaves ~1e-15 tiles/s, which normalising would turn into a full-speed dash in a noise direction.
 */
const DASH_STALL_SPEED = 1e-9;

/** |v| without Math.abs, so the hot path keeps to + − × ÷ and Math.sqrt. */
function abs(v: number): number {
  return v < 0 ? -v : v;
}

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

/**
 * One tick of movement for one chef: contracts §3.4 steps 1–5, plus the dash-end clamp. dt must be
 * TICK_DT. Throws unless dashSpeed × dt < chefRadius < 0.5, which the no-tunnelling guarantee of
 * resolveTileCollision needs: a chef moves less than its radius per tick, and fits in one tile.
 *
 * Dash end: on the tick whose step 3 brings dashTicks to 0 (the 9th dash tick), after that tick's
 * movement has been integrated at dash speed and collided, a speed above walkSpeed is scaled down to
 * exactly walkSpeed, keeping its direction. Ordinary acceleration applies from the next tick.
 *
 * The body is not repaired: NaN coordinates, or a position far outside the map, stay as they are
 * (outside the grid is solid, so such a chef is not freed). Whatever makes a tile solid under a
 * chef must relocate the chef itself (contracts §5.9).
 */
export function stepMovement(
  body: ChefBody,
  input: MoveInput,
  world: CollisionWorld,
  dt: number,
): void {
  if (dt !== TICK_DT) throw new Error(`stepMovement: dt must be TICK_DT, got ${dt}`);
  const t = tuning();
  if (!(t.dashSpeed * dt < t.chefRadius && t.chefRadius < 0.5)) {
    throw new Error(
      `stepMovement: tuning breaks dashSpeed × dt < chefRadius < 0.5 ` +
        `(dashSpeed ${t.dashSpeed}, chefRadius ${t.chefRadius})`,
    );
  }
  const { mx, my } = input;

  // 1. Dash start.
  if (input.dash && body.dashTicks === 0 && body.dashCooldownTicks === 0) {
    body.dashTicks = ticks(t.dashSeconds);
    body.dashCooldownTicks = ticks(t.dashCooldownSeconds);
    // Normalise the move after dividing by its larger component, so a move too small to square
    // still gives its own direction (the one quantizeFacing gives it in step 2).
    const m = abs(mx) > abs(my) ? abs(mx) : abs(my);
    let dirX: number;
    let dirY: number;
    if (m > 0) {
      const sx = mx / m;
      const sy = my / m;
      const len = Math.sqrt(sx * sx + sy * sy);
      dirX = sx / len;
      dirY = sy / len;
    } else {
      const f = facingVector(body.facing);
      dirX = f.x;
      dirY = f.y;
    }
    body.vx = dirX * t.dashSpeed;
    body.vy = dirY * t.dashSpeed;
  }

  // 2. Facing.
  if (mx !== 0 || my !== 0) body.facing = quantizeFacing(mx, my);

  // 3. Velocity.
  let dashEnds = false;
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
    dashEnds = body.dashTicks === 0;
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

  // Dash end: leave the dash at walking speed at most.
  if (dashEnds) {
    const speed = Math.sqrt(body.vx * body.vx + body.vy * body.vy);
    if (speed > t.walkSpeed) {
      body.vx = (body.vx / speed) * t.walkSpeed;
      body.vy = (body.vy / speed) * t.walkSpeed;
    }
  }
}

/** Client reconciliation: the own PlayerSnap → ChefBody (centi-tiles, unrounded → tiles; missing fields → 0). */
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
