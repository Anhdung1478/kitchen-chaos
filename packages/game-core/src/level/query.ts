import type { ContainerKind, StationType } from "@kc/game-content";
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

/** The kind of dish a stack station holds, or null for a station that is no stack. */
export function stackKind(type: StationType): ContainerKind | null {
  return type === "plate-stack" ? "plate" : type === "bowl-stack" ? "bowl" : null;
}

/** Where clean dishes of a kind stand at the start and come back to when they are lost: the lowest-id stack of it. */
export function homeStack(level: LevelRuntime, kind: ContainerKind): StationInstance | null {
  return level.stations.find((s) => stackKind(s.type) === kind) ?? null;
}

/** The dish rack beside a sink, where its washed dishes go; the schema of a level sees to it that there is one. */
export function rackBeside(level: LevelRuntime, sink: StationInstance): StationInstance | null {
  const sides = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ] as const;
  for (const [dx, dy] of sides) {
    const s = stationAt(level, sink.x + dx, sink.y + dy);
    if (s?.type === "dish-rack") return s;
  }
  return null;
}
