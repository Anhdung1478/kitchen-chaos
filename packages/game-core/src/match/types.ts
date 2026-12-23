import type { GameEvent, InputMsg, PlayerCount, PlayerMatchStats } from "@kc/shared";
import type { ContainerKind, DifficultyProfile, RecipeDef } from "@kc/game-content";
import type { EnvRuntime } from "../environment";
import type { DirtyCounts, Item } from "../items";
import type { LevelRuntime } from "../level";
import type { Order } from "../orders";
import type { ChefBody } from "../physics";
import type { Rng } from "../rng";
import type { ScoreState } from "../scoring";
import type { SnapshotCache } from "../snapshot";

export type Slot = 0 | 1 | 2 | 3;
export type MatchPhase = "countdown" | "playing" | "finished";

export interface MatchPlayerInit {
  slot: Slot;
  userId: string;
  chefId: string;
  displayName: string;
}

export interface InputQueueState {
  queue: InputMsg[]; // accepted but not yet applied, seq ascending, length ≤ INPUT_QUEUE_MAX
  lastQueuedSeq: number; // highest seq accepted (0 at start)
  ackSeq: number; // highest seq applied = Snapshot.ack (0 at start)
  credits: number; // 0..INPUT_CREDITS_MAX; starts at INPUT_CREDITS_MAX
  lastPrep: boolean; // prep of the last applied input; it goes on while the queue is empty
  ticksSinceReceived: number; // +1 every playing tick, 0 when queueInput accepts an input
}

export interface PlayerState {
  slot: Slot;
  userId: string;
  chefId: string;
  displayName: string;
  spawnIndex: 0 | 1 | 2 | 3; // index among players sorted by slot (O-12)
  body: ChefBody;
  heldItemId: number | null; // index kept by items/; the truth is Item.loc
  tookAtTick: number | null; // tick of the last E that picked up an item or took a clean container
  connected: boolean;
  present: boolean; // false after removePlayer: no body, no collision, not in snapshots
  disconnectedAtTick: number | null;
  /** Knocked out by a car: the tick the chef comes back; null = on the field. The body already stands at the spawn. */
  outUntilTick: number | null;
  input: InputQueueState;
  activity: { chopping: boolean; washing: boolean; spraying: boolean }; // reset every tick
  stats: PlayerMatchStats;
}

export interface PendingReturn {
  kind: ContainerKind;
  atTick: number;
}
export interface PendingRespawn {
  def: string; // CookwareId | ContainerKind | "extinguisher" | "dirty-stack"
  homeStationId: number;
  atTick: number; // earliest tick; retried every tick while home can't take it
  dirty: DirtyCounts | null; // dirty-stack only
}

export interface MatchState {
  matchId: string;
  levelId: string;
  seed: number;
  playerCount: PlayerCount;
  level: LevelRuntime; // owns the stations and the server's CollisionWorld
  profile: DifficultyProfile;
  menu: RecipeDef[]; // level menu order
  rng: Rng;
  tick: number; // last simulated tick; 0 after createMatch
  phase: MatchPhase;
  startsAtTick: number; // 1 + ticks(countdownSeconds) = 181
  endsAtTick: number; // startsAtTick + ticks(durationSeconds)
  players: PlayerState[]; // sorted by slot; removed players stay with present = false
  items: Map<number, Item>; // id → item; insertion order = id order
  nextItemId: number; // starts at 1
  orders: Order[]; // open orders, oldest first
  nextOrderId: number; // starts at 1
  nextOrderTick: number;
  lastRecipeId: string | null;
  scoring: ScoreState;
  pendingReturns: PendingReturn[];
  pendingRespawns: PendingRespawn[];
  env: EnvRuntime[];
  pendingEvents: GameEvent[]; // from setPlayerConnected/removePlayer; returned by the next tickMatch
  snapshot: SnapshotCache;
}
