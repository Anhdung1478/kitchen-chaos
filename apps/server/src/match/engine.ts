import type { DifficultyProfile, GameEvent, InputMsg, MatchResult, Snapshot } from "@kc/shared";

// The server's port to the simulation. It mirrors the core functions of contracts.md §3.12–§3.13
// one to one; `MatchPlayerInit` and `EnginePhase` are structurally the same as core's
// `MatchPlayerInit` and `MatchPhase` (the server does not import core types before Task 20).

export interface MatchPlayerInit {
  slot: 0 | 1 | 2 | 3;
  userId: string;
  chefId: string;
  displayName: string;
}

export type EnginePhase = "countdown" | "playing" | "finished";

export interface EngineInfo {
  phase: EnginePhase;
  /** The last simulated tick; 0 right after createMatch. */
  tick: number;
  startsAtTick: number;
  endsAtTick: number;
  profile: DifficultyProfile;
}

export interface EngineMatch {
  /** Accepts or ignores one input (contracts.md §5.2). Never throws on bad input. */
  queueInput(slot: number, input: InputMsg): void;
  /** Simulates one 1/60 s tick and returns its events. */
  tick(): GameEvent[];
  /** Pure: builds a snapshot for one player without changing the match. */
  snapshot(forSlot: number, full: boolean): Snapshot;
  /** Once per broadcast tick, after every player's snapshot has been built. */
  commitSnapshot(): void;
  /** Valid once the phase is `finished`. */
  result(): MatchResult;
  info(): EngineInfo;
  setPlayerConnected(slot: number, connected: boolean): void;
  removePlayer(slot: number): void;
}

export interface MatchEngine {
  createMatch(opts: {
    matchId: string;
    levelId: string;
    players: readonly MatchPlayerInit[];
    seed: number;
  }): EngineMatch;
}
