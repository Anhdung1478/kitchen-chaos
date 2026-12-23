// The volcano kitchen: the fixture level of the eruption mechanic (milestone-12.md §B5), with helpers
// that burn a chosen tile. Never imported by non-test source.
import type { DifficultyProfile, EruptionDef, LevelDef } from "@kc/game-content";
import type { GameEvent } from "@kc/shared";
import type { EruptionRuntime, FloorFire } from "../environment";
import type { MatchState } from "../match";
import { LEVEL_KITCHEN, withLevel } from "./fixtures";
import { runTicks } from "./run";

const bare = (p: DifficultyProfile): DifficultyProfile => ({ ...p, extraStations: [] });

/**
 * Station ids: 1 r (1,1), 2 e (2,1), 3 c (3,1), 4 o (4,1), 5 k (5,1), 6 O (6,1), 7 P (7,1), 8 W (8,1),
 * 9 u (9,1), 10 X (5,3), 11 C (2,4), 12 B (5,5), 13 C (1,7), 14 K (2,7), 15 D (3,7), 16 T (4,7),
 * 17 U (5,7), 18 F (6,7), 19 M (7,7), 20 G (8,7), 21 b (9,7). Items: 1 extinguisher, 2 pot, 3 pan,
 * 4 steamer. Spawns (1,2), (9,2), (1,6), (9,6). 40 floor tiles without a station, 32 of them embers
 * may hit. Eruptions begin 900, 3060, 5220, … ticks after play begins.
 */
export const LEVEL_VOLCANO: LevelDef = withLevel(LEVEL_KITCHEN, {
  id: "fx-volcano",
  nameKey: "level.fx-volcano",
  grid: [
    "###########", // y 0
    "#recokOPWu#", // y 1
    "#1.......2#", // y 2
    "#....X.~..#", // y 3
    "#.C....~..#", // y 4
    "#....B....#", // y 5
    "#3.......4#", // y 6
    "#CKDTUFMGb#", // y 7
    "###########", // y 8
  ],
  profiles: {
    "1": bare(LEVEL_KITCHEN.profiles["1"]),
    "2": bare(LEVEL_KITCHEN.profiles["2"]),
    "3": bare(LEVEL_KITCHEN.profiles["3"]),
    "4": bare(LEVEL_KITCHEN.profiles["4"]),
  },
  environment: [{ id: "eruption", firstSeconds: 15, everySeconds: 36, embers: [2, 3, 4, 5] }],
});

/** LEVEL_VOLCANO with other times of the eruption. */
export function withEruption(patch: Partial<EruptionDef>, level: Partial<LevelDef> = {}): LevelDef {
  const [def] = LEVEL_VOLCANO.environment;
  if (def?.id !== "eruption") throw new Error("LEVEL_VOLCANO has no eruption");
  return withLevel(LEVEL_VOLCANO, { ...level, environment: [{ ...def, ...patch }] });
}

/** The same kitchen on a volcano that never erupts by itself: its first eruption is too near the end. */
export const LEVEL_QUIET_VOLCANO: LevelDef = withEruption({ firstSeconds: 235 });

export function eruptionOf(state: MatchState): EruptionRuntime {
  const env = state.env.find((e) => e.id === "eruption");
  if (env?.id !== "eruption") throw new Error("the level has no eruption");
  return env;
}

export function fireAt(state: MatchState, x: number, y: number): FloorFire | null {
  return eruptionOf(state).fires.find((f) => f.x === x && f.y === y) ?? null;
}

/** One tick in which an ember lands on each of the tiles; returns the events of the tick. */
export function dropEmbers(state: MatchState, ...tiles: [number, number][]): GameEvent[] {
  const env = eruptionOf(state);
  env.phase = 2;
  env.sinceTick = state.tick;
  env.embers = tiles.map(([x, y]) => ({ x, y, landTick: state.tick + 1 }));
  return runTicks(state, 1);
}
