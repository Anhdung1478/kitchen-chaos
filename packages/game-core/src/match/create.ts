// The initial MatchState from a level and a roster (contracts §3.12, O-12, O-18).
import type { LevelDef } from "@kc/game-content";
import { INPUT_CREDITS_MAX, MAX_PLAYERS, MIN_PLAYERS, type PlayerCount } from "@kc/shared";
import { content, ticks, tuning } from "../content";
import { selectProfile } from "../difficulty";
import { initEnvironment } from "../environment";
import { createItem } from "../items";
import { loadLevel, type StationInstance, type TilePos } from "../level";
import type { ChefBody } from "../physics";
import { createRng } from "../rng";
import { createScoreState } from "../scoring";
import type { MatchPlayerInit, MatchState, PlayerState } from "./types";

/** Facing byte of a chef at spawn: 64 = down, toward the camera (contracts §5.3). */
const SPAWN_FACING = 64;

/** A tile (x, y) covers [x, x+1) × [y, y+1); a chef starts at its centre (contracts §5.3). */
function tileCentre(tile: TilePos): { x: number; y: number } {
  return { x: tile.x + 0.5, y: tile.y + 0.5 };
}

function fail(reason: string): never {
  throw new Error(`createMatch: ${reason}`);
}

/** Throws unless there are MIN_PLAYERS–MAX_PLAYERS players with distinct integer slots 0–3. */
function checkRoster(players: readonly MatchPlayerInit[]): void {
  if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) {
    fail(`${players.length} players (rule: ${MIN_PLAYERS}–${MAX_PLAYERS})`);
  }
  const seen = new Set<number>();
  for (const { slot } of players) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= MAX_PLAYERS) {
      fail(`slot ${String(slot)} (rule: an integer 0–${MAX_PLAYERS - 1})`);
    }
    if (seen.has(slot)) fail(`slot ${slot} appears twice (rule: slots are distinct)`);
    seen.add(slot);
  }
}

/** Adds `count` clean containers round-robin over `stacks` (station id order). */
function spreadClean(stacks: StationInstance[], count: number, kind: string): void {
  if (count > 0 && stacks.length === 0) {
    fail(`${kind}Count ${count} but the level has no ${kind} stack`);
  }
  for (let i = 0; i < count; i++) {
    const stack = stacks[i % stacks.length];
    if (stack !== undefined) stack.clean += 1;
  }
}

function newPlayer(init: MatchPlayerInit, spawnIndex: 0 | 1 | 2 | 3, spawn: TilePos): PlayerState {
  const { x, y } = tileCentre(spawn);
  const body: ChefBody = {
    x,
    y,
    vx: 0,
    vy: 0,
    facing: SPAWN_FACING,
    dashTicks: 0,
    dashCooldownTicks: 0,
  };
  return {
    slot: init.slot,
    userId: init.userId,
    chefId: init.chefId,
    displayName: init.displayName,
    spawnIndex,
    body,
    heldItemId: null,
    tookAtTick: null,
    connected: true,
    present: true,
    disconnectedAtTick: null,
    input: {
      queue: [],
      lastQueuedSeq: 0,
      ackSeq: 0,
      credits: INPUT_CREDITS_MAX,
      lastMx: 0,
      lastMy: 0,
      lastPrep: false,
      ticksSinceReceived: 0,
    },
    activity: { chopping: false, washing: false, spraying: false },
    stats: { ordersDelivered: 0, itemsChopped: 0, itemsCooked: 0, dishesWashed: 0, itemsThrown: 0 },
  };
}

/**
 * Builds the level (loadLevel), profile (selectProfile), rng (createRng(seed)), then the players,
 * sorted by slot, each at the centre of spawns[spawnIndex], facing 64, at rest. Clean plates and
 * bowls are spread round-robin over their stacks in id order. phase "countdown", tick 0.
 * Then one cookware or extinguisher item per level.initialEquipment entry, in station id order, on
 * its station with home = that station (ids 1, 2, …).
 * Throws if players.length is not 1–4, a slot is not an integer 0–3, or slots repeat.
 * The environment (initEnvironment, level.def.environment order) is built before the initial items;
 * its clock starts at startsAtTick, and loadLevel already put its tiles in their starting state.
 */
export function createMatch(opts: {
  matchId: string;
  level: LevelDef;
  players: MatchPlayerInit[];
  seed: number;
}): MatchState {
  const def = opts.level;
  checkRoster(opts.players);
  const playerCount = opts.players.length as PlayerCount;
  const level = loadLevel(def, playerCount);
  const profile = selectProfile(def, playerCount);
  const t = tuning();
  const startsAtTick = 1 + ticks(t.countdownSeconds);

  const sorted = [...opts.players].sort((a, b) => a.slot - b.slot);
  const players = sorted.map((init, i) => {
    const spawnIndex = i as 0 | 1 | 2 | 3;
    const spawn = level.spawns[spawnIndex];
    if (spawn === undefined) fail(`level ${def.id} has no spawn ${spawnIndex + 1}`);
    return newPlayer(init, spawnIndex, spawn);
  });

  spreadClean(
    level.stations.filter((s) => s.type === "plate-stack"),
    profile.plateCount,
    "plate",
  );
  spreadClean(
    level.stations.filter((s) => s.type === "bowl-stack"),
    profile.bowlCount,
    "bowl",
  );

  const state: MatchState = {
    matchId: opts.matchId,
    levelId: def.id,
    seed: opts.seed,
    playerCount,
    level,
    profile,
    menu: def.menu.map((id) => content().recipe(id)),
    rng: createRng(opts.seed),
    tick: 0,
    phase: "countdown",
    startsAtTick,
    endsAtTick: startsAtTick + ticks(def.durationSeconds),
    players,
    items: new Map(),
    nextItemId: 1,
    orders: [],
    nextOrderId: 1,
    nextOrderTick: startsAtTick,
    lastRecipeId: null,
    scoring: createScoreState(),
    pendingReturns: [],
    pendingRespawns: [],
    env: initEnvironment(level, startsAtTick), // contracts §3.12: before the initial items
    pendingEvents: [],
    snapshot: { items: new Map(), stations: new Map(), orderIds: "", env: "", removedItems: [] },
  };
  for (const { stationId, def: equipment } of level.initialEquipment) {
    createItem(state, {
      kind: equipment === "extinguisher" ? "extinguisher" : "cookware",
      def: equipment,
      loc: { kind: "onStation", stationId },
      home: stationId,
    });
  }
  return state;
}
