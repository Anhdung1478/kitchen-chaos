// The volcano: rumble, falling embers and burning floor tiles (milestone-12.md §B5). The wire form is
// complete; the rest is a stub until task 12.4: it stays calm, and nothing burns.
import type { EnvSnap } from "@kc/shared";
import type { EnvMechanicDef, EruptionDef } from "@kc/game-content";
import { ticks, tuning } from "../content";
import type { LevelRuntime } from "../level";
import type { EnvMechanic, EnvRuntime, EruptionRuntime } from "./types";

const CALM = 0;
const FALLING = 2;

function asEruption(env: EnvRuntime): EruptionRuntime {
  if (env.id !== "eruption") throw new Error(`eruption: expected an eruption, got ${env.id}`);
  return env;
}

function runtime(def: EruptionDef, phase: number, sinceTick: number): EruptionRuntime {
  return { id: "eruption", def, phase, sinceTick, tiles: [], embers: [], fires: [] };
}

export const eruption: EnvMechanic = Object.freeze({
  id: "eruption",

  init(def: EnvMechanicDef, level: LevelRuntime, startsAtTick: number): EnvRuntime {
    void level;
    if (def.id !== "eruption") throw new Error(`eruption: expected an eruption def, got ${def.id}`);
    return runtime(def, CALM, startsAtTick);
  },

  tick(): void {},

  isWalkableAt(): boolean {
    return true;
  },

  /** `embers` and `fires` are left out when there are none. */
  toSnap(env: EnvRuntime): EnvSnap {
    const { phase, sinceTick, embers, fires } = asEruption(env);
    const snap: EnvSnap = { id: "eruption", phase, since: sinceTick };
    if (embers.length > 0) snap.embers = embers.map((e) => [e.x, e.y, e.landTick]);
    if (fires.length > 0) {
      const needed = ticks(tuning().extinguishSeconds);
      snap.fires = fires.map((f) => [
        f.x,
        f.y,
        Math.min(100, Math.floor((100 * f.sprayTicks) / needed)),
      ]);
    }
    return snap;
  },

  /** The wire says where it burns, not since when nor how far the spraying is in ticks: those are 0. */
  fromSnap(snap: EnvSnap, level: LevelRuntime): EnvRuntime {
    if (!Number.isInteger(snap.phase) || snap.phase < CALM || snap.phase > FALLING) {
      throw new Error(`eruption: snapshot phase ${snap.phase} (rule: 0, 1 or 2)`);
    }
    const def = level.def.environment.find((m) => m.id === "eruption");
    if (def === undefined) throw new Error(`eruption: level ${level.def.id} has no eruption`);
    const env = runtime(def, snap.phase, snap.since);
    env.embers = (snap.embers ?? []).map(([x, y, landTick]) => ({ x, y, landTick }));
    env.fires = (snap.fires ?? []).map(([x, y]) => ({
      x,
      y,
      sinceTick: 0,
      spreadTicks: 0,
      sprayTicks: 0,
    }));
    return env;
  },
});
