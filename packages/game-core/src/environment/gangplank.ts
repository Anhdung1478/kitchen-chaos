// The Floating Restaurant's gangplank (contracts §3.11, §5.9): phase 0 = extended for
// extendedSeconds, phase 1 = retracted for retractedSeconds, repeating from startsAtTick.
// The phase is a pure function of (phase, sinceTick, atTick) and the level's def, so the client's
// prediction (isWalkableAt via applyEnvSnaps) sees the plank exactly as the server's tick sets it.
import type { EnvSnap, GameEvent } from "@kc/shared";
import type { EnvMechanicDef, GangplankDef } from "@kc/game-content";
import { ticks } from "../content";
import { floorItemAt, loseToWater } from "../items";
import { isWalkableTile, type LevelRuntime, type TilePos } from "../level";
import type { MatchState } from "../match";
import { resolveTileCollision, setTileSolid, type ChefBody } from "../physics";
import type { EnvMechanic, EnvRuntime } from "./types";

const EXTENDED = 0;
const RETRACTED = 1;

function asGangplank(def: EnvMechanicDef): GangplankDef {
  if (def.id !== "gangplank") {
    throw new Error(
      `gangplank: expected a gangplank def, got ${String((def as { id: unknown }).id)}`,
    );
  }
  return def;
}

/** Ticks a phase lasts. Throws if the def's seconds round to less than one tick. */
function duration(def: GangplankDef, phase: number): number {
  const d = ticks(phase === EXTENDED ? def.extendedSeconds : def.retractedSeconds);
  if (d < 1) throw new Error(`gangplank: phase ${phase} lasts ${d} ticks (rule: at least 1)`);
  return d;
}

function plankTiles(level: LevelRuntime): TilePos[] {
  return level.dynamicTiles
    .filter((d) => d.mechanic === "gangplank")
    .map((d) => ({ x: d.pos.x, y: d.pos.y }));
}

function levelDef(level: LevelRuntime): GangplankDef {
  const def = level.def.environment.find((m) => m.id === "gangplank");
  if (def === undefined) throw new Error(`gangplank: level ${level.def.id} has no gangplank`);
  return asGangplank(def);
}

/** The phase at atTick, extrapolated from env.phase/env.sinceTick. A negative elapsed keeps the phase. */
function phaseAt(env: EnvRuntime, atTick: number): number {
  const def = asGangplank(env.def);
  let phase = env.phase;
  let elapsed = atTick - env.sinceTick;
  if (elapsed <= 0) return phase;
  const cycle = duration(def, EXTENDED) + duration(def, RETRACTED);
  elapsed -= Math.floor(elapsed / cycle) * cycle; // whole cycles end in the same phase
  let d = duration(def, phase);
  while (elapsed >= d) {
    elapsed -= d;
    phase = phase === EXTENDED ? RETRACTED : EXTENDED;
    d = duration(def, phase);
  }
  return phase;
}

function isDynamic(level: LevelRuntime, x: number, y: number): boolean {
  return level.dynamicTiles.some((d) => d.pos.x === x && d.pos.y === y);
}

/**
 * The walkable, non-dynamic tile whose centre is nearest to the centre of (tx, ty). Squared
 * integer distances are exact; ties go to the lower y, then the lower x (row-major scan, strict <).
 */
function nearestDeckTile(level: LevelRuntime, tx: number, ty: number): TilePos | null {
  let best: TilePos | null = null;
  let bestD2 = Infinity;
  for (let y = 0; y < level.height; y++) {
    for (let x = 0; x < level.width; x++) {
      if (!isWalkableTile(level, x, y) || isDynamic(level, x, y)) continue;
      const d2 = (x - tx) * (x - tx) + (y - ty) * (y - ty);
      if (d2 < bestD2) {
        bestD2 = d2;
        best = { x, y };
      }
    }
  }
  return best;
}

function onTiles(tiles: readonly TilePos[], x: number, y: number): boolean {
  return tiles.some((t) => t.x === x && t.y === y);
}

function retract(env: EnvRuntime, state: MatchState): void {
  const { level } = state;
  for (const t of env.tiles) setTileSolid(level.world, t.x, t.y, true);
  const bodies: ChefBody[] = [];
  for (const p of state.players) {
    if (!p.present) continue;
    bodies.push(p.body);
    const b = p.body;
    if (!onTiles(env.tiles, Math.floor(b.x), Math.floor(b.y))) continue;
    // A solid tile under a chef's centre is never left by resolveTileCollision alone (no free edge
    // is guaranteed), so the chef is relocated explicitly first.
    const to = nearestDeckTile(level, Math.floor(b.x), Math.floor(b.y));
    if (to === null) continue;
    b.x = to.x + 0.5;
    b.y = to.y + 0.5;
    b.vx = 0;
    b.vy = 0;
  }
  for (const b of bodies) resolveTileCollision(b, level.world);
  for (const t of env.tiles) {
    const item = floorItemAt(state, t.x, t.y);
    if (item !== null) loseToWater(state, item.id);
  }
}

function extend(env: EnvRuntime, state: MatchState): void {
  for (const t of env.tiles) setTileSolid(state.level.world, t.x, t.y, false);
}

/** phase 0 = extended for extendedSeconds, phase 1 = retracted for retractedSeconds, repeating; the clock starts at startsAtTick. */
export const gangplank: EnvMechanic = Object.freeze({
  id: "gangplank",

  init(def: EnvMechanicDef, level: LevelRuntime, startsAtTick: number): EnvRuntime {
    const g = asGangplank(def);
    return {
      id: "gangplank",
      def: g,
      phase: g.startsExtended ? EXTENDED : RETRACTED,
      sinceTick: startsAtTick,
      tiles: plankTiles(level),
    };
  },

  tick(env: EnvRuntime, state: MatchState, events: GameEvent[]): void {
    void events; // the gangplank emits no events; the phase change reaches clients in Snapshot.env
    const t = state.tick;
    if (t - env.sinceTick < duration(asGangplank(env.def), env.phase)) return;
    env.phase = env.phase === EXTENDED ? RETRACTED : EXTENDED;
    env.sinceTick = t;
    if (env.phase === RETRACTED) retract(env, state);
    else extend(env, state);
  },

  isWalkableAt(env: EnvRuntime, x: number, y: number, atTick: number): boolean {
    void x; // every plank tile shares the phase
    void y;
    return phaseAt(env, atTick) === EXTENDED;
  },

  toSnap(env: EnvRuntime): EnvSnap {
    return { id: env.id, phase: env.phase, since: env.sinceTick };
  },

  fromSnap(snap: EnvSnap, level: LevelRuntime): EnvRuntime {
    if (snap.phase !== EXTENDED && snap.phase !== RETRACTED) {
      throw new Error(`gangplank: snapshot phase ${snap.phase} (rule: 0 or 1)`);
    }
    return {
      id: "gangplank",
      def: levelDef(level),
      phase: snap.phase,
      sinceTick: snap.since,
      tiles: plankTiles(level),
    };
  },
});
