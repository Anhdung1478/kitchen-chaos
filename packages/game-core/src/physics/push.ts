// Soft chef-to-chef separation (contracts §3.4). Server only.
import { tuning } from "../content";
import { resolveTileCollision } from "./collision";
import type { ChefBody, CollisionWorld } from "./types";

/** Below this centre distance two chefs count as coincident and are separated along (1, 0) (G10). */
const COINCIDENT_D = 1e-9;

/**
 * Safety bound on the push applied to one chef in one tick, in chef radii. It is NOT a tuning value
 * (and deliberately not in the tuning data): tile collision only guarantees that a chef never
 * tunnels through a wall if its displacement per tick stays below the radius, starting from a
 * position that overlaps no solid tile. A single pair moves each chef by at most
 * chefRadius * chefPushFraction (up to a full radius at fraction 1), and a chef touching three
 * others adds up: four coincident chefs at fraction 0.5 give the lowest slot 0.175 + 0.13125 +
 * 0.0984375 = 0.4047, above r / 2. Half the radius keeps a clear margin below the radius and is
 * never reached by one pair at the shipped fraction 0.5, so ordinary pushes are unaffected.
 * The cap scales the displacement vector, so its direction is kept.
 */
export const MAX_PUSH_RADII = 0.5;

/**
 * Separates overlapping chefs softly, then resolves each chef against the tiles.
 * Pairs (i, j) with i < j are visited in array order (i ascending, then j ascending); positions
 * update immediately, so later pairs see them. The caller passes bodies in slot order. Each pair
 * removes chefPushFraction of its overlap, half from each chef, along the line of centres
 * (along +x from the lower index to the higher one when the centres coincide).
 * Velocity, facing and dash fields are never changed here (tile collision may remove a
 * velocity component pointing into a wall, as it always does).
 */
export function resolveChefPushes(bodies: ChefBody[], world: CollisionWorld): void {
  const r = tuning().chefRadius;
  const fraction = tuning().chefPushFraction;
  const startX = bodies.map((b) => b.x);
  const startY = bodies.map((b) => b.y);
  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i];
    if (a === undefined) continue;
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j];
      if (b === undefined) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      const overlap = 2 * r - d;
      if (!(overlap > 0)) continue;
      let nx = 1;
      let ny = 0;
      if (d > COINCIDENT_D) {
        nx = dx / d;
        ny = dy / d;
      }
      const s = (overlap * fraction) / 2;
      a.x -= nx * s;
      a.y -= ny * s;
      b.x += nx * s;
      b.y += ny * s;
    }
  }
  const cap = r * MAX_PUSH_RADII;
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i];
    if (b === undefined) continue;
    const px = b.x - (startX[i] ?? b.x);
    const py = b.y - (startY[i] ?? b.y);
    const len = Math.sqrt(px * px + py * py);
    if (len > cap) {
      const k = cap / len;
      b.x = (startX[i] ?? b.x) + px * k;
      b.y = (startY[i] ?? b.y) + py * k;
    }
    resolveTileCollision(b, world);
  }
}
