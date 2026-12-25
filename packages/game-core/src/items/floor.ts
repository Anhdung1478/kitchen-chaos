// The road, and items lost to the water (contracts §3.6, §5.8, O-21, G1).
import { ticks, tuning } from "../content";
import type { LevelRuntime } from "../level";
import type { MatchState, PendingRespawn } from "../match";
import { destroyItem, getItem } from "./store";

/**
 * Is the tile under this point road? The one road test of the cars' hit and the walkers' push:
 * "the pavement is always safe" holds only while both agree.
 */
export function isOnRoad(level: LevelRuntime, point: { x: number; y: number }): boolean {
  return level.tiles[Math.floor(point.y) * level.width + Math.floor(point.x)] === "road";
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
