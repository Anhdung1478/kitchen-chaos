// Test-only: a real MatchRuntime on the starter kitchen whose keyframe puts my chef (slot 0) where
// the test says. Pork's crate is at tile (3, 1); facing bytes: 0 = +x, 64 = +y, 192 = −y.
import { getLevel, type LevelDef } from "@kc/game-content";
import { DEFAULT_BINDINGS } from "../../game/bindings";
import { InputSampler } from "../../game/inputSampler";
import { MatchRuntime } from "../../game/runtime";
import {
  makeKeyframe,
  makeMatchStart,
  makePlayerSnap,
  TEST_USER_IDS,
} from "../../game/testing/snapshots";
import type { EnvSnap, ItemSnap, StationSnap } from "../../net/protocol";

export const FACING_UP = 192;

export interface RuntimeAtOptions {
  x: number;
  y: number;
  facing: number;
  startsAtTick?: number;
  user?: string;
  items?: ItemSnap[];
  stations?: StationSnap[];
  env?: EnvSnap[];
  /** In place of the starter kitchen, also one that getLevel does not know. */
  level?: LevelDef;
}

export function runtimeAt(opts: RuntimeAtOptions): { runtime: MatchRuntime; dispose(): void } {
  const level = opts.level ?? getLevel("starter-kitchen");
  const keyframe = makeKeyframe(200, {
    timeLeft: level.durationSeconds,
    players: [
      makePlayerSnap(0, { x: opts.x * 100, y: opts.y * 100, facing: opts.facing }),
      makePlayerSnap(1, { x: 1050, y: 650 }),
    ],
    items: opts.items ?? [],
    stations: opts.stations ?? [],
    env: opts.env ?? [],
  });
  const sampler = new InputSampler({ target: window, doc: document, bindings: DEFAULT_BINDINGS });
  const runtime = new MatchRuntime({
    start: makeMatchStart({ level, keyframe, startsAtTick: opts.startsAtTick ?? 181 }),
    myUserId: opts.user ?? TEST_USER_IDS[0],
    sampler,
    send: () => undefined,
    isConnected: () => true,
    requestResync: () => undefined,
    nowMs: () => 1000,
    level,
  });
  return {
    runtime,
    dispose() {
      runtime.dispose();
      sampler.detach();
    },
  };
}

/** The id of the station at tile (x, y) of the runtime's level. */
export function stationIdAt(runtime: MatchRuntime, x: number, y: number): number {
  const s = runtime.level.stations.find((st) => st.x === x && st.y === y);
  if (s === undefined) throw new Error(`no station at (${x}, ${y})`);
  return s.id;
}
