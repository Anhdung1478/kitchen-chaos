import type { EnvSnap, GameEvent } from "@kc/shared";
import type {
  CarsDef,
  EnvMechanicDef,
  EnvMechanicId,
  EruptionDef,
  GangplankDef,
  TurningPlanksDef,
  WalkersDef,
} from "@kc/game-content";
import type { LevelRuntime, PlankRuntime, TilePos } from "../level";
import type { MatchState } from "../match";
import type { ChefBody } from "../physics";

/** What every mechanic's runtime has. */
interface EnvRuntimeOf<D extends EnvMechanicDef> {
  id: D["id"];
  def: D;
  phase: number; // as in EnvSnap.phase
  sinceTick: number; // as in EnvSnap.since
  tiles: TilePos[]; // the tiles whose walkability this mechanic sets
}

export type GangplankRuntime = EnvRuntimeOf<GangplankDef>;
export type WalkersRuntime = EnvRuntimeOf<WalkersDef>;
export type CarsRuntime = EnvRuntimeOf<CarsDef>;
export interface TurningPlanksRuntime extends EnvRuntimeOf<TurningPlanksDef> {
  planks: readonly PlankRuntime[]; // LevelRuntime.planks: isWalkableAt is not given the level
}

/** An ember in the air: the tile it falls on and the tick it lands. */
export interface Ember {
  x: number;
  y: number;
  landTick: number;
}
/** A burning floor tile. */
export interface FloorFire {
  x: number;
  y: number;
  sinceTick: number; // the tick it began
  spreadTicks: number; // ticks since it began or last tried to spread, as FireState
  sprayTicks: number; // extinguisher work on it (kept while not spraying), as FireState
}
export interface EruptionRuntime extends EnvRuntimeOf<EruptionDef> {
  embers: Ember[]; // in landing order
  fires: FloorFire[]; // sorted by y, then x
}

/** One mechanic's state; `id` tells which. */
export type EnvRuntime =
  GangplankRuntime | WalkersRuntime | CarsRuntime | TurningPlanksRuntime | EruptionRuntime;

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
  /** After a chef moved in tick atTick: may move this one body. Pure apart from the body. Used by the server and the prediction. */
  afterMove?(
    env: EnvRuntime,
    level: LevelRuntime,
    atTick: number,
    before: { x: number; y: number },
    body: ChefBody,
  ): void;
}
