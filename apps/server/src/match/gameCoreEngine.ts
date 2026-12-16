import {
  TICK_DT,
  buildResult,
  buildSnapshot,
  commitSnapshot,
  createMatch,
  queueInput,
  removePlayer,
  setPlayerConnected,
  tickMatch,
  type MatchState,
  type Slot,
} from "@kc/game-core";
import { getLevel } from "@kc/game-content";
import type { GameEvent, InputMsg, MatchResult, Snapshot } from "@kc/shared";
import type { EngineInfo, EngineMatch, MatchEngine, MatchPlayerInit } from "./engine";

/**
 * The server's port to the real simulation (`@kc/game-core`): a thin adapter that calls the core's
 * functions and decides nothing about snapshot timing (the runner does), so it and the fake engine
 * are interchangeable.
 */
export class GameCoreEngine implements MatchEngine {
  private readonly matchSecondsOverride: number | null;

  /** `matchSecondsOverride`: a test-only match length in seconds; null or absent = the level's own. */
  constructor(opts: { matchSecondsOverride?: number | null } = {}) {
    this.matchSecondsOverride = opts.matchSecondsOverride ?? null;
  }

  createMatch(opts: {
    matchId: string;
    levelId: string;
    players: readonly MatchPlayerInit[];
    seed: number;
  }): EngineMatch {
    let level = getLevel(opts.levelId);
    // A shallow copy: the frozen content is not changed.
    if (this.matchSecondsOverride !== null) {
      level = { ...level, durationSeconds: this.matchSecondsOverride };
    }
    const roster = opts.players.map((p) => ({ ...p }));
    const state = createMatch({
      matchId: opts.matchId,
      level,
      players: roster,
      seed: opts.seed,
    });
    return new GameCoreMatch(
      state,
      roster.map((p) => p.slot),
    );
  }
}

class GameCoreMatch implements EngineMatch {
  private readonly slots: ReadonlySet<number>;

  constructor(
    private readonly state: MatchState,
    slots: readonly number[],
  ) {
    this.slots = new Set(slots);
  }

  queueInput(slot: number, input: InputMsg): void {
    queueInput(this.state, slot, input);
  }

  tick(): GameEvent[] {
    return tickMatch(this.state, TICK_DT);
  }

  snapshot(forSlot: number, full: boolean): Snapshot {
    return buildSnapshot(this.state, forSlot, full);
  }

  commitSnapshot(): void {
    commitSnapshot(this.state);
  }

  result(): MatchResult {
    return buildResult(this.state);
  }

  info(): EngineInfo {
    const { phase, tick, startsAtTick, endsAtTick, profile } = this.state;
    return { phase, tick, startsAtTick, endsAtTick, profile };
  }

  setPlayerConnected(slot: number, connected: boolean): void {
    if (this.isSlot(slot)) setPlayerConnected(this.state, slot, connected);
  }

  removePlayer(slot: number): void {
    if (this.isSlot(slot)) removePlayer(this.state, slot);
  }

  private isSlot(slot: number): slot is Slot {
    return this.slots.has(slot);
  }
}
