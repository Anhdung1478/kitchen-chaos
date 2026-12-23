// Planks that turn round a pivot and join two baskets while they rest (milestone-12.md §B4). They
// follow from the tick alone, so the snapshot only says when the clock started. A stub until task
// 12.3: every plank rests in its first direction for good, as loadLevel laid it.
import type { EnvSnap } from "@kc/shared";
import type { Direction, EnvMechanicDef, TurningPlanksDef } from "@kc/game-content";
import type { LevelRuntime } from "../level";
import type { EnvMechanic, EnvRuntime, TurningPlanksRuntime } from "./types";

/** Where one plank points. */
export interface PlankAt {
  index: number; // in def.planks
  from: Direction; // the direction it rests in, or turns away from
  to: Direction; // the direction that comes next
  turned: number; // 0 while it rests, up to 1 while it turns
  joined: boolean; // it rests and joins two baskets
  warning: boolean; // in the last 90 ticks of a rest in a joining direction
}

/** Every plank `ticksSinceStart` ticks after play began, in the order of def.planks. */
export function planksAt(
  level: LevelRuntime,
  def: TurningPlanksDef,
  ticksSinceStart: number,
): PlankAt[] {
  void level;
  void def;
  void ticksSinceStart;
  return [];
}

function runtime(
  def: TurningPlanksDef,
  level: LevelRuntime,
  sinceTick: number,
): TurningPlanksRuntime {
  const tiles = level.dynamicTiles
    .filter((d) => d.mechanic === "turning-planks")
    .map((d) => ({ x: d.pos.x, y: d.pos.y }));
  return { id: "turning-planks", def, phase: 0, sinceTick, tiles, planks: level.planks };
}

export const turningPlanks: EnvMechanic = Object.freeze({
  id: "turning-planks",

  init(def: EnvMechanicDef, level: LevelRuntime, startsAtTick: number): EnvRuntime {
    if (def.id !== "turning-planks") {
      throw new Error(`turning-planks: expected a turning-planks def, got ${def.id}`);
    }
    return runtime(def, level, startsAtTick);
  },

  tick(): void {},

  isWalkableAt(env: EnvRuntime, x: number, y: number): boolean {
    if (env.id !== "turning-planks") return false;
    return env.planks.some((p) => p.joins[0]?.some((t) => t.x === x && t.y === y) === true);
  },

  toSnap(env: EnvRuntime): EnvSnap {
    return { id: env.id, phase: env.phase, since: env.sinceTick };
  },

  fromSnap(snap: EnvSnap, level: LevelRuntime): EnvRuntime {
    if (snap.phase !== 0) throw new Error(`turning-planks: snapshot phase ${snap.phase} (rule: 0)`);
    const def = level.def.environment.find((m) => m.id === "turning-planks");
    if (def === undefined) {
      throw new Error(`turning-planks: level ${level.def.id} has no turning planks`);
    }
    return runtime(def, level, snap.since);
  },
});
