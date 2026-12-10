import { isSolid } from "../physics";
import type { LevelRuntime, StationInstance } from "./types";

/** The station on tile (x, y), or null for no station or out of bounds. */
export function stationAt(level: LevelRuntime, x: number, y: number): StationInstance | null {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  if (x < 0 || y < 0 || x >= level.width || y >= level.height) return null;
  const id = level.stationIdAt[y * level.width + x];
  if (id === undefined || id === 0) return null;
  return level.stations[id - 1] ?? null;
}

/** In bounds and not solid in level.world (floor, spawn, or a dynamic tile currently walkable). */
export function isWalkableTile(level: LevelRuntime, x: number, y: number): boolean {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
  if (x < 0 || y < 0 || x >= level.width || y >= level.height) return false;
  return !isSolid(level.world, x, y);
}
