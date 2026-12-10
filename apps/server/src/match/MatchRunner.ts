import {
  KEYFRAME_EVERY_TICKS,
  SNAPSHOT_EVERY_TICKS,
  TICK_RATE,
  type GameEvent,
  type InputMsg,
  type MatchResult,
  type MatchStart,
  type Snapshot,
} from "@kc/shared";
import { LIMITS } from "../config/limits";
import type { Clock, TimerHandle } from "../time/clock";
import type { Logger } from "../util/logger";
import type { EngineInfo, EngineMatch, EnginePhase, MatchEngine, MatchPlayerInit } from "./engine";
import { SlotInputGuard, checkInput, type InputVerdict } from "./inputGate";

export interface MatchInit {
  matchId: string;
  levelId: string;
  players: readonly MatchPlayerInit[];
  seed: number;
}

/** Where the runner delivers what a match produces. */
export interface MatchSink {
  /** Called once per connected, active slot on a broadcast tick. */
  snapshot(slot: number, snap: Snapshot): void;
  /** `onlySlot === null`: for every player; otherwise for that slot only. */
  events(events: GameEvent[], onlySlot: number | null): void;
  /** The first tick of play has run. */
  playing(): void;
  ended(result: MatchResult): void;
}

export interface MatchRunnerDeps {
  engine: MatchEngine;
  clock: Clock;
  sink: MatchSink;
  logger: Logger;
  /** The loop failed (the engine or a sink call threw): the match is stopped and gets no result. */
  onError: (error: unknown) => void;
}

interface SlotState {
  active: boolean;
  connected: boolean;
  readonly guard: SlotInputGuard;
}

interface Started {
  readonly init: MatchInit;
  readonly match: EngineMatch;
  readonly startedAt: Date;
  /** Clock time of createMatch: tick n is due at t0 + n / TICK_RATE s. */
  readonly t0: number;
  /** The engine's info after the last tick that ran. */
  info: EngineInfo;
}

/**
 * Runs one match on a fixed 60 Hz timestep (architecture.md §4): a 4 ms interval wakes the loop,
 * which runs as many ticks as the clock says are due, at most `maxTicksPerWake` per wake. A backlog
 * beyond `maxBacklogTicks` is dropped, so after a long stall the match clock falls behind wall time
 * instead of fast-forwarding through it. Snapshots go out every SNAPSHOT_EVERY_TICKS ticks
 * (contracts.md §3.15): keyframes on ticks divisible by KEYFRAME_EVERY_TICKS and on the final tick.
 */
export class MatchRunner {
  private readonly deps: MatchRunnerDeps;
  private started: Started | null = null;
  private readonly slots = new Map<number, SlotState>();
  private timer: TimerHandle | null = null;
  private ticksRun = 0;
  private droppedTicks = 0;
  private playingSent = false;
  private ended: Date | null = null;
  private failed = false;

  constructor(deps: MatchRunnerDeps) {
    this.deps = deps;
  }

  start(init: MatchInit): void {
    if (this.started) throw new Error("MatchRunner: a runner runs one match only.");
    const match = this.deps.engine.createMatch({
      matchId: init.matchId,
      levelId: init.levelId,
      players: init.players,
      seed: init.seed,
    });
    const now = this.deps.clock.now();
    this.started = { init, match, startedAt: new Date(now), t0: now, info: match.info() };
    for (const p of [...init.players].sort((a, b) => a.slot - b.slot)) {
      this.slots.set(p.slot, { active: true, connected: true, guard: new SlotInputGuard() });
    }
    this.timer = this.deps.clock.setInterval(() => this.wake(), LIMITS.loopIntervalMs);
  }

  /** Stops the loop without a result. Idempotent; the sink gets no call afterwards. */
  stop(): void {
    if (this.timer) this.deps.clock.clearInterval(this.timer);
    this.timer = null;
  }

  get running(): boolean {
    return this.timer !== null;
  }

  get matchId(): string {
    return this.require().init.matchId;
  }

  get startedAt(): Date {
    return this.require().startedAt;
  }

  get endedAt(): Date | null {
    return this.ended;
  }

  /** The phase after the last tick that ran. */
  phase(): EnginePhase {
    return this.require().info.phase;
  }

  /** `match:start` for one player, also for a rejoin: the keyframe is built now and not committed. */
  matchStartFor(slot: number): MatchStart {
    const { init, match } = this.require();
    const info = match.info();
    return {
      matchId: init.matchId,
      levelId: init.levelId,
      seed: init.seed,
      playerCount: toPlayerCount(init.players.length),
      profile: info.profile,
      players: [...init.players]
        .sort((a, b) => a.slot - b.slot)
        .map(({ userId, slot: s, chefId, displayName }) => ({
          userId,
          slot: s,
          chefId,
          displayName,
        })),
      serverTime: this.deps.clock.now(),
      startsAtTick: info.startsAtTick,
      keyframe: match.snapshot(slot, true),
    };
  }

  /** A keyframe for `room:resync`, not committed. */
  keyframeFor(slot: number): Snapshot {
    return this.require().match.snapshot(slot, true);
  }

  submitInput(slot: number, input: InputMsg): InputVerdict {
    const state = this.slots.get(slot);
    if (!this.started || !state) return "not_in_match";
    if (!this.running) return state.active ? "wrong_phase" : "not_in_match";
    const checked = checkInput(input, this.phase(), state.active);
    if (checked.verdict !== "accepted") return checked.verdict;
    const admitted = state.guard.admit(checked.input.seq, this.seqCeiling());
    if (admitted !== "accepted") return admitted;
    this.started.match.queueInput(slot, checked.input);
    return "accepted";
  }

  setConnected(slot: number, connected: boolean): void {
    const state = this.slots.get(slot);
    if (!this.started || !state) return;
    if (state.connected !== connected) state.guard.reset();
    state.connected = connected;
    if (this.running) this.started.match.setPlayerConnected(slot, connected);
  }

  removePlayer(slot: number): void {
    const state = this.slots.get(slot);
    if (!this.started || !state) return;
    state.active = false;
    state.guard.reset();
    if (this.running) this.started.match.removePlayer(slot);
  }

  private require(): Started {
    if (!this.started) throw new Error("MatchRunner: the match has not been started.");
    return this.started;
  }

  /**
   * The highest seq an honest client can have sent by now: it sends at most one input per tick of
   * wall time from the start of play, starting at the keyframe's ack + 1. One second of slack.
   */
  private seqCeiling(): number {
    return this.wallTicks() + TICK_RATE;
  }

  /** Ticks of wall-clock time since the match was created, without float drift. */
  private wallTicks(): number {
    const elapsed = this.deps.clock.now() - this.require().t0;
    return Math.floor((elapsed * TICK_RATE) / 1000);
  }

  private wake(): void {
    if (!this.running) return;
    try {
      const due = this.wallTicks() - this.droppedTicks;
      let behind = due - this.ticksRun;
      if (behind > LIMITS.maxBacklogTicks) {
        this.droppedTicks += behind - LIMITS.maxBacklogTicks;
        behind = LIMITS.maxBacklogTicks;
      }
      const count = Math.min(behind, LIMITS.maxTicksPerWake);
      for (let i = 0; i < count && this.running; i += 1) this.runTick();
    } catch (error) {
      this.fail(error);
    }
  }

  /** One tick; returns early as soon as the runner stops (also when a sink call stops it). */
  private runTick(): void {
    const started = this.require();
    const { match } = started;
    const { sink } = this.deps;
    const events = match.tick();
    this.ticksRun += 1;
    for (const state of this.slots.values()) state.guard.nextTick();

    const forAll: GameEvent[] = [];
    const rejections: (GameEvent & { e: "interactRejected" })[] = [];
    for (const event of events) {
      if (event.e === "interactRejected") rejections.push(event);
      else forAll.push(event);
    }
    if (forAll.length > 0) sink.events(forAll, null);
    for (const event of rejections) {
      if (!this.running) return;
      sink.events([event], event.slot);
    }
    if (!this.running) return;

    const info = match.info();
    started.info = info;
    if (!this.playingSent && info.phase === "playing") {
      this.playingSent = true;
      sink.playing();
      if (!this.running) return;
    }

    const finishing = info.phase === "finished";
    if (info.tick % SNAPSHOT_EVERY_TICKS === 0 || finishing) {
      const full = info.tick % KEYFRAME_EVERY_TICKS === 0 || finishing;
      for (const [slot, state] of this.slots) {
        if (!state.active || !state.connected) continue;
        sink.snapshot(slot, match.snapshot(slot, full));
        if (!this.running) return;
      }
      match.commitSnapshot();
    }

    if (finishing) {
      const result = match.result();
      this.stop();
      this.ended = new Date(this.deps.clock.now());
      sink.ended(result);
    }
  }

  private fail(error: unknown): void {
    this.stop();
    if (this.failed) return;
    this.failed = true;
    const fields = { matchId: this.started?.init.matchId, tick: this.started?.info.tick, error };
    this.deps.logger.error("Match loop failed; the match was stopped", fields);
    try {
      this.deps.onError(error);
    } catch {
      // The owner's handler failed as well; the loop has already stopped and logged.
    }
  }
}

function toPlayerCount(n: number): 2 | 3 | 4 {
  if (n === 2 || n === 3 || n === 4) return n;
  throw new Error(`MatchRunner: a match has 2 to 4 players, not ${n}.`);
}
