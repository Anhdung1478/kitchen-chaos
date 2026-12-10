import type { EnvSnap, GameEvent } from "@kc/shared";
import type { EnvMechanicDef, EnvMechanicId } from "@kc/game-content";
import type { LevelRuntime, TilePos } from "../level";
import type { MatchState } from "../match";

export interface EnvRuntime {
  id: EnvMechanicId;
  def: EnvMechanicDef;
  phase: number; // as in EnvSnap.phase
  sinceTick: number; // as in EnvSnap.since
  tiles: TilePos[]; // the dynamic tiles this mechanic controls (from LevelRuntime.dynamicTiles)
}

/** A new mechanic = one EnvMechanicDef union member in content + one object implementing this + one entry in ENV_MECHANICS. */
export interface EnvMechanic {
  id: EnvMechanicId;
  init(def: EnvMechanicDef, level: LevelRuntime, startsAtTick: number): EnvRuntime;
  /** Server, once per playing tick, before inputs. May set tiles solid or walkable, move chefs and send floor items to water. */
  tick(env: EnvRuntime, state: MatchState, events: GameEvent[]): void;
  /** Pure: is tile (x, y) of env.tiles walkable at atTick? Extrapolates the phase cycle from phase/sinceTick. */
  isWalkableAt(env: EnvRuntime, x: number, y: number, atTick: number): boolean;
  toSnap(env: EnvRuntime): EnvSnap;
  fromSnap(snap: EnvSnap, level: LevelRuntime): EnvRuntime;
}
