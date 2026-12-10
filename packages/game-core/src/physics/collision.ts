// Circle (radius chefRadius) against the solid tile grid (contracts §3.4).
//
// No tunnelling: stepMovement requires dashSpeed × dt < chefRadius < 0.5, so a chef that starts a
// tick clear of every solid tile moves less than its radius and its centre never enters a tile;
// every push then goes back out on the side it came from. Not repaired: a body with NaN
// coordinates (no tile is visited), or one far outside the map (outside the grid is solid, so it
// has no open edge to leave by). Whatever makes a tile solid under a chef must relocate the chef
// itself (contracts §5.9 does so on a gangplank retract).
import { tuning } from "../content";
import type { ChefBody, CollisionWorld } from "./types";
import { isSolid } from "./world";

const MAX_PASSES = 4;
/** A squared distance at or below this means the centre is inside the tile. */
const INSIDE_D2 = 1e-12;

interface Contact {
  tx: number;
  ty: number;
  d2: number;
  order: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Squared distance from (x, y) to tile (tx, ty); 0 inside. */
function tileD2(x: number, y: number, tx: number, ty: number): number {
  const dx = x - clamp(x, tx, tx + 1);
  const dy = y - clamp(y, ty, ty + 1);
  return dx * dx + dy * dy;
}

/**
 * Pushes the circle out of every solid tile and removes the velocity component pointing into the contact.
 * Up to 4 passes; each pass resolves the solid tiles under the circle's bounding box nearest first
 * (ties row-major), so the tile beside the centre is resolved before the corner of its neighbour
 * along a wall, and walls made of many tiles have no seams. A pass that changes no field of the body
 * (a push below an ulp of the position, with no velocity into the contact) ends the loop: the next
 * pass would compute exactly the same nothing.
 */
export function resolveTileCollision(body: ChefBody, world: CollisionWorld): void {
  const r = tuning().chefRadius;
  const r2 = r * r;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const contacts: Contact[] = [];
    const y1 = Math.floor(body.y + r);
    const x1 = Math.floor(body.x + r);
    for (let ty = Math.floor(body.y - r); ty <= y1; ty++) {
      for (let tx = Math.floor(body.x - r); tx <= x1; tx++) {
        if (isSolid(world, tx, ty)) {
          contacts.push({ tx, ty, d2: tileD2(body.x, body.y, tx, ty), order: contacts.length });
        }
      }
    }
    contacts.sort((a, b) => a.d2 - b.d2 || a.order - b.order);
    let pushed = false;
    for (const c of contacts) {
      if (pushTile(body, world, c.tx, c.ty, r, r2)) pushed = true;
    }
    if (!pushed) return;
  }
}

/** Resolves one solid tile against the body's current position. Returns whether any field changed. */
function pushTile(
  body: ChefBody,
  world: CollisionWorld,
  tx: number,
  ty: number,
  r: number,
  r2: number,
): boolean {
  const dx = body.x - clamp(body.x, tx, tx + 1);
  const dy = body.y - clamp(body.y, ty, ty + 1);
  const d2 = dx * dx + dy * dy;
  if (d2 >= r2) return false;
  let nx: number;
  let ny: number;
  let push: number;
  if (d2 > INSIDE_D2) {
    const d = Math.sqrt(d2);
    nx = dx / d;
    ny = dy / d;
    push = r - d;
  } else {
    // The centre is inside: leave across the nearest edge (ties −x, +x, −y, +y), preferring an
    // edge whose neighbouring tile is free, so a chef is never pushed into the next solid tile.
    const edges = [
      { nx: -1, ny: 0, dist: body.x - tx, open: !isSolid(world, tx - 1, ty) },
      { nx: 1, ny: 0, dist: tx + 1 - body.x, open: !isSolid(world, tx + 1, ty) },
      { nx: 0, ny: -1, dist: body.y - ty, open: !isSolid(world, tx, ty - 1) },
      { nx: 0, ny: 1, dist: ty + 1 - body.y, open: !isSolid(world, tx, ty + 1) },
    ];
    const anyOpen = edges.some((e) => e.open);
    let best: (typeof edges)[number] | undefined;
    for (const e of edges) {
      if (anyOpen && !e.open) continue;
      if (best === undefined || e.dist < best.dist) best = e;
    }
    if (best === undefined) return false;
    nx = best.nx;
    ny = best.ny;
    push = r + best.dist;
  }
  const { x, y, vx, vy } = body;
  body.x += nx * push;
  body.y += ny * push;
  const vn = body.vx * nx + body.vy * ny;
  if (vn < 0) {
    body.vx -= vn * nx;
    body.vy -= vn * ny;
  }
  return (
    !Object.is(body.x, x) ||
    !Object.is(body.y, y) ||
    !Object.is(body.vx, vx) ||
    !Object.is(body.vy, vy)
  );
}
