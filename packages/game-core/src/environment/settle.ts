// Steps 2–3 of a tile turning solid under chefs (contracts §5.9), shared by the server's mechanic
// tick and the client's prediction (predictEnvStep), so the push-off exists once.
import { isWalkableTile, type LevelRuntime, type TilePos } from "../level";
import { resolveTileCollision, type ChefBody } from "../physics";

function isDynamic(level: LevelRuntime, x: number, y: number): boolean {
  return level.dynamicTiles.some((d) => d.pos.x === x && d.pos.y === y);
}

/**
 * The walkable, non-dynamic tile whose centre is nearest to the centre of (tx, ty). Squared
 * integer distances are exact; ties go to the lower y, then the lower x (row-major scan, strict <).
 */
function nearestDeckTile(level: LevelRuntime, tx: number, ty: number): TilePos | null {
  let best: TilePos | null = null;
  let bestD2 = Infinity;
  for (let y = 0; y < level.height; y++) {
    for (let x = 0; x < level.width; x++) {
      if (!isWalkableTile(level, x, y) || isDynamic(level, x, y)) continue;
      const d2 = (x - tx) * (x - tx) + (y - ty) * (y - ty);
      if (d2 < bestD2) {
        bestD2 = d2;
        best = { x, y };
      }
    }
  }
  return best;
}

function onTiles(tiles: readonly TilePos[], x: number, y: number): boolean {
  return tiles.some((t) => t.x === x && t.y === y);
}

/**
 * Call right after `tiles` became solid in level.world. Each body whose centre tile is one of
 * `tiles` moves to the centre of the nearest walkable, non-dynamic tile (as above) with v = 0
 * (left in place when there is none); then resolveTileCollision runs for every body, in order.
 * A solid tile under a chef's centre is never left by resolveTileCollision alone (no free edge is
 * guaranteed), which is why the relocation comes first.
 */
export function settleChefsOffTiles(
  level: LevelRuntime,
  tiles: readonly TilePos[],
  bodies: readonly ChefBody[],
): void {
  for (const b of bodies) {
    const tx = Math.floor(b.x);
    const ty = Math.floor(b.y);
    if (!onTiles(tiles, tx, ty)) continue;
    const to = nearestDeckTile(level, tx, ty);
    if (to === null) continue;
    b.x = to.x + 0.5;
    b.y = to.y + 0.5;
    b.vx = 0;
    b.vy = 0;
  }
  for (const b of bodies) resolveTileCollision(b, level.world);
}
