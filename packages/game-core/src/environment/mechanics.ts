// The environment plug-in registry and its drivers (contracts §3.11, §5.9).
import type { EnvSnap, GameEvent } from "@kc/shared";
import type { EnvMechanicId } from "@kc/game-content";
import type { LevelRuntime, TilePos } from "../level";
import type { MatchState } from "../match";
import { setTileSolid, type ChefBody, type CollisionWorld } from "../physics";
import { gangplank } from "./gangplank";
import { settleChefsOffTiles } from "./settle";
import type { EnvMechanic, EnvRuntime } from "./types";

export const ENV_MECHANICS: Readonly<Record<EnvMechanicId, EnvMechanic>> = Object.freeze({
  gangplank,
});

function mechanicFor(id: string): EnvMechanic {
  if (!Object.hasOwn(ENV_MECHANICS, id)) throw new Error(`unknown environment mechanic: ${id}`);
  return ENV_MECHANICS[id as EnvMechanicId];
}

/** One runtime per entry of level.def.environment, in that order, each starting at startsAtTick. */
export function initEnvironment(level: LevelRuntime, startsAtTick: number): EnvRuntime[] {
  return level.def.environment.map((def) => mechanicFor(def.id).init(def, level, startsAtTick));
}

/** Tick step 4: each mechanic's tick, in state.env order. */
export function tickEnvironment(state: MatchState, events: GameEvent[]): void {
  for (const env of state.env) mechanicFor(env.id).tick(env, state, events);
}

/** Client prediction: sets every dynamic tile of `world` to its walkability at atTick, from the latest EnvSnaps (§5.9). */
export function applyEnvSnaps(
  world: CollisionWorld,
  level: LevelRuntime,
  snaps: readonly EnvSnap[],
  atTick: number,
): void {
  for (const snap of snaps) {
    const mechanic = mechanicFor(snap.id);
    const env = mechanic.fromSnap(snap, level);
    for (const t of env.tiles) {
      setTileSolid(world, t.x, t.y, !mechanic.isWalkableAt(env, t.x, t.y, atTick));
    }
  }
}

/**
 * Client prediction, before stepping the input processed at atTick: the same per-snap work as
 * applyEnvSnaps(level.world, level, snaps, atTick), and, for each snap in order, its tiles that are
 * walkable at atTick − 1 and solid at atTick (the flip tick, exactly when the server's mechanic
 * turns them solid) get settleChefsOffTiles(level, thoseTiles, [body]). On any other tick the body
 * is left to tile collision, as on the server. Exact for atTick > snap.since (always true when
 * atTick = snapshot.tick + k, k ≥ 1). Throws on an unknown mechanic id or a bad snap.
 */
export function predictEnvStep(
  level: LevelRuntime,
  snaps: readonly EnvSnap[],
  atTick: number,
  body: ChefBody,
): void {
  for (const snap of snaps) {
    const mechanic = mechanicFor(snap.id);
    const env = mechanic.fromSnap(snap, level);
    const flipped: TilePos[] = [];
    for (const t of env.tiles) {
      const walkable = mechanic.isWalkableAt(env, t.x, t.y, atTick);
      setTileSolid(level.world, t.x, t.y, !walkable);
      if (!walkable && mechanic.isWalkableAt(env, t.x, t.y, atTick - 1)) flipped.push(t);
    }
    if (flipped.length > 0) settleChefsOffTiles(level, flipped, [body]);
  }
}
