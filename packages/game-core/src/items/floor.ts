// Items on the floor and in the water (contracts §3.6, §5.8, O-21, G1, G6).
import type { GameEvent } from "@kc/shared";
import { ticks, tuning } from "../content";
import { isWalkableTile, type LevelRuntime, type TilePos } from "../level";
import type { MatchState, PendingRespawn, Slot } from "../match";
import { destroyItem, getItem, isFreeFloorTile, moveItem, playerOf } from "./store";

/** BFS neighbour order: +x, +y, −x, −y. */
const STEPS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

/**
 * Is the tile under this point road? The one road test of the cars' hit, the walkers' push and the
 * drop beside the road: "the pavement is always safe" holds only while all three agree.
 */
export function isOnRoad(level: LevelRuntime, point: { x: number; y: number }): boolean {
  return level.tiles[Math.floor(point.y) * level.width + Math.floor(point.x)] === "road";
}

/** avoidRoad: never a road tile. The search still walks over road tiles. */
export interface FloorSearch {
  avoidRoad?: boolean;
}

/**
 * BFS from (tx, ty), which is always visited first even when it is not walkable. Neighbours are
 * visited in the order +x, +y, −x, −y, and only walkable in-bounds tiles are enqueued. Returns the
 * first free floor tile, or null.
 */
export function findFreeFloorTile(
  state: MatchState,
  tx: number,
  ty: number,
  options?: FloorSearch,
): TilePos | null {
  const level = state.level;
  const allowed = (tile: TilePos): boolean => options?.avoidRoad !== true || !isOnRoad(level, tile);
  const seen = new Uint8Array(level.width * level.height);
  const mark = (x: number, y: number): void => {
    if (x >= 0 && y >= 0 && x < level.width && y < level.height) seen[y * level.width + x] = 1;
  };
  const queue: TilePos[] = [{ x: tx, y: ty }];
  mark(tx, ty);
  for (let head = 0; head < queue.length; head++) {
    const tile = queue[head];
    if (tile === undefined) break;
    if (allowed(tile) && isFreeFloorTile(state, tile.x, tile.y)) return tile;
    for (const [dx, dy] of STEPS) {
      const x = tile.x + dx;
      const y = tile.y + dy;
      if (!isWalkableTile(level, x, y) || seen[y * level.width + x] === 1) continue;
      mark(x, y);
      queue.push({ x, y });
    }
  }
  return null;
}

/**
 * Drops the held item of a slot onto findFreeFloorTile(chef tile), sets its lastHandler and emits
 * place {slot, itemId} (G6). With no free tile at all it is lost to the water (O-21). A slot that
 * holds nothing, or is not in the match, is a no-op.
 */
export function dropHeldNearChef(
  state: MatchState,
  slot: Slot,
  events: GameEvent[],
  options?: FloorSearch,
): void {
  const p = playerOf(state, slot);
  if (p === null || p.heldItemId === null) return;
  const itemId = p.heldItemId;
  const tile = findFreeFloorTile(state, Math.floor(p.body.x), Math.floor(p.body.y), options);
  if (tile === null) {
    loseToWater(state, itemId);
    return;
  }
  moveItem(state, itemId, { kind: "onFloor", tx: tile.x, ty: tile.y });
  getItem(state, itemId).lastHandler = slot;
  events.push({ e: "place", slot, itemId });
}

/**
 * An item falls into water. An ingredient is destroyed. Any other kind is destroyed together with
 * its contents and a PendingRespawn is scheduled at its home, equipmentRespawnSeconds later; a dirty
 * stack carries a copy of its counts (G1). Throws, changing nothing, for equipment with no home.
 */
export function loseToWater(state: MatchState, itemId: number): void {
  const item = getItem(state, itemId);
  if (item.kind === "ingredient") {
    destroyItem(state, itemId);
    return;
  }
  if (item.home === null) {
    throw new Error(`loseToWater: item ${itemId} (${item.def}) has no home to respawn at`);
  }
  const respawn: PendingRespawn = {
    def: item.def,
    homeStationId: item.home,
    atTick: state.tick + ticks(tuning().equipmentRespawnSeconds),
    dirty:
      item.kind === "dirty-stack" && item.dirty !== null
        ? { plates: item.dirty.plates, bowls: item.dirty.bowls }
        : null,
  };
  destroyItem(state, itemId); // atomic: throws before anything changes
  state.pendingRespawns.push(respawn);
}
