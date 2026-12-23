// People who walk along fixed paths and push chefs aside (milestone-12.md §B2). They follow from the
// tick alone, so the snapshot only says when the clock started. A stub until task 12.2: nobody walks.
import type { EnvSnap } from "@kc/shared";
import type { EnvMechanicDef, WalkerLook, WalkersDef } from "@kc/game-content";
import type { LevelRuntime } from "../level";
import type { ChefBody } from "../physics";
import type { EnvMechanic, EnvRuntime, WalkersRuntime } from "./types";

/** One walker on the field. */
export interface WalkerAt {
  route: number; // index in def.routes
  n: number; // the n-th walker of the route, from 0
  x: number; // the centre, in tiles
  y: number;
  hx: number; // the heading: a unit step along x or y
  hy: number;
  look: WalkerLook;
  walked: number; // tiles since the start of the route
}

/** The walkers `ticksSinceStart` ticks after play began, by route, then by n. */
export function walkersAt(
  level: LevelRuntime,
  def: WalkersDef,
  ticksSinceStart: number,
): WalkerAt[] {
  void level;
  void def;
  void ticksSinceStart;
  return [];
}

function runtime(def: WalkersDef, sinceTick: number): WalkersRuntime {
  return { id: "walkers", def, phase: 0, sinceTick, tiles: [] };
}

export const walkers: EnvMechanic = Object.freeze({
  id: "walkers",

  init(def: EnvMechanicDef, level: LevelRuntime, startsAtTick: number): EnvRuntime {
    void level;
    if (def.id !== "walkers") throw new Error(`walkers: expected a walkers def, got ${def.id}`);
    return runtime(def, startsAtTick);
  },

  tick(): void {},

  isWalkableAt(): boolean {
    return true; // it has no tiles
  },

  toSnap(env: EnvRuntime): EnvSnap {
    return { id: env.id, phase: env.phase, since: env.sinceTick };
  },

  fromSnap(snap: EnvSnap, level: LevelRuntime): EnvRuntime {
    if (snap.phase !== 0) throw new Error(`walkers: snapshot phase ${snap.phase} (rule: 0)`);
    const def = level.def.environment.find((m) => m.id === "walkers");
    if (def === undefined) throw new Error(`walkers: level ${level.def.id} has no walkers`);
    return runtime(def, snap.since);
  },

  afterMove(
    env: EnvRuntime,
    level: LevelRuntime,
    atTick: number,
    before: { x: number; y: number },
    body: ChefBody,
  ): void {
    void env;
    void level;
    void atTick;
    void before;
    void body;
  },
});
