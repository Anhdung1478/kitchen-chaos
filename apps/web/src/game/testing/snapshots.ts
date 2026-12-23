// Builders for test snapshots and MatchStarts. Test-only: no production module imports this file.
import { getLevel, type LevelDef } from "@kc/game-content";
import { PLAYER_FLAG } from "../../net/protocol";
import type {
  ItemLoc,
  ItemSnap,
  MatchStart,
  MatchStartPlayer,
  OrderSnap,
  PlayerCount,
  PlayerSnap,
  Snapshot,
  StationSnap,
} from "../../net/protocol";

/** One user id per slot. */
export const TEST_USER_IDS = [
  "00000000-0000-4000-8000-000000000001",
  "00000000-0000-4000-8000-000000000002",
  "00000000-0000-4000-8000-000000000003",
  "00000000-0000-4000-8000-000000000004",
] as const;

/** One chef per slot. */
export const TEST_CHEF_IDS = ["tomato", "basil", "blueberry", "mango"] as const;

export const TEST_MATCH_ID = "00000000-0000-4000-8000-0000000000aa";

/** Static station data for an EntityView built without a level: ids 1…count along row 1. */
export function makeStations(count = 12): { id: number; type: string; x: number; y: number }[] {
  return Array.from({ length: count }, (_, i) => ({ id: i + 1, type: "counter", x: i, y: 1 }));
}

/** A connected player standing at tile (1.5 + slot, 2.5). */
export function makePlayerSnap(slot: number, over: Partial<PlayerSnap> = {}): PlayerSnap {
  return { slot, x: 150 + slot * 100, y: 250, facing: 0, flags: PLAYER_FLAG.connected, ...over };
}

/** A raw tomato at `loc` unless `over` says otherwise. */
export function makeItemSnap(
  id: number,
  loc: ItemLoc,
  over: Partial<Omit<ItemSnap, "id" | "loc">> = {},
): ItemSnap {
  return { id, def: "tomato", ...over, loc };
}

export function makeStationSnap(
  id: number,
  over: Partial<Omit<StationSnap, "id">> = {},
): StationSnap {
  return { id, ...over };
}

export function makeOrderSnap(id: number, over: Partial<Omit<OrderSnap, "id">> = {}): OrderSnap {
  return { id, recipeId: "banh-mi", timeLeft: 60, duration: 60, ...over };
}

/** A keyframe with players 0 and 1 and nothing else, unless `over` says otherwise. */
export function makeKeyframe(
  tick: number,
  over: Partial<Omit<Snapshot, "tick" | "full">> = {},
): Snapshot {
  return {
    tick,
    full: true,
    ack: 0,
    timeLeft: 240,
    score: 0,
    combo: 1,
    players: [makePlayerSnap(0), makePlayerSnap(1)],
    items: [],
    stations: [],
    orders: [],
    env: [],
    ...over,
  };
}

/** A delta with players 0 and 1 and no entity changes, unless `over` says otherwise. */
export function makeDelta(
  tick: number,
  over: Partial<Omit<Snapshot, "tick" | "full">> = {},
): Snapshot {
  return {
    tick,
    full: false,
    ack: 0,
    timeLeft: 240,
    score: 0,
    combo: 1,
    players: [makePlayerSnap(0), makePlayerSnap(1)],
    ...over,
  };
}

export interface MatchStartOptions {
  levelId?: string;
  /** A level that getLevel does not know, in place of `levelId` (pass it to the runtime too). */
  level?: LevelDef;
  playerCount?: PlayerCount;
  seed?: number;
  serverTime?: number;
  startsAtTick?: number;
  /** Stations the default keyframe lists (pass `LevelRuntime.stations`); none by default. */
  stations?: readonly { id: number }[];
  /** Replaces the default keyframe (tick 0, every player present, the level's full time left). */
  keyframe?: Snapshot;
}

/** A MatchStart on the starter kitchen for 2 players unless `opts` says otherwise; the profile is the level's own. */
export function makeMatchStart(opts: MatchStartOptions = {}): MatchStart {
  const playerCount = opts.playerCount ?? 2;
  const level = opts.level ?? getLevel(opts.levelId ?? "starter-kitchen");
  const levelId = level.id;
  const players: MatchStartPlayer[] = [];
  for (let slot = 0; slot < playerCount; slot++) {
    players.push({
      userId: TEST_USER_IDS[slot] ?? TEST_USER_IDS[0],
      slot,
      chefId: TEST_CHEF_IDS[slot] ?? TEST_CHEF_IDS[0],
      displayName: `Chef ${slot + 1}`,
    });
  }
  const keyframe =
    opts.keyframe ??
    makeKeyframe(0, {
      timeLeft: level.durationSeconds,
      players: players.map((p) => makePlayerSnap(p.slot)),
      stations: (opts.stations ?? []).map((s) => makeStationSnap(s.id)),
    });
  return {
    matchId: TEST_MATCH_ID,
    levelId,
    seed: opts.seed ?? 12345,
    playerCount,
    profile: level.profiles[`${playerCount}`],
    players,
    serverTime: opts.serverTime ?? 1_000_000,
    startsAtTick: opts.startsAtTick ?? 181,
    keyframe,
  };
}
