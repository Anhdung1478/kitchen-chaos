import {
  KEYFRAME_EVERY_TICKS,
  SNAPSHOT_EVERY_TICKS,
  TICK_RATE,
  type GameEvent,
  type InputMsg,
  type MatchResult,
  type MatchStart,
  type PlayerCount,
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

/**
 * Where the runner delivers what a match produces. The callbacks run inside the match loop and
 * MUST NOT throw: a throw is treated as a loop failure and ends the match for every player
 * (`onError`). The owner catches its own per-socket errors (a failed emit to one player) itself.
 */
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
  /**
   * The loop failed (the engine or a sink call threw): the loop is stopped, the error is logged
   * once, and this is called once. If the failure came from `sink.ended`, `ended` has already been
   * called with the result; otherwise the match has no result.
   */
  onError: (error: unknown) => void;
}

interface SlotState {
  active: boolean;
  connected: boolean;
  /**
   * The slot was sent a keyframe built off the broadcast rhythm (after the last commit): its next
   * broadcast snapshot must be full, as a delta against the committed baseline could leave out an
   * entity that changed and changed back since that keyframe.
   */
  nextFull: boolean;
  readonly guard: SlotInputGuard;
}

interface Started {
  /** A copy of the caller's init, taken in start(). */
  readonly init: MatchInit;
  readonly match: EngineMatch;
  readonly startedAt: Date;
  /** Monotonic time of createMatch: tick n is due at t0 + n / TICK_RATE s. */
  readonly t0: number;
  /** The engine's info after the last tick that ran. */
  info: EngineInfo;
}

/**
 * Runs one match on a fixed 60 Hz timestep (architecture.md §4): a 4 ms interval wakes the loop,
 * which runs as many ticks as the clock says are due, at most `maxTicksPerWake` per wake. A backlog
 * beyond `maxBacklogTicks` is dropped, so after a long stall (or a forward clock jump) the match
 * clock falls behind wall time instead of fast-forwarding through it. A backwards clock step is
 * absorbed: elapsed time never decreases. Snapshots go out every SNAPSHOT_EVERY_TICKS ticks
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
  /** True once `commitSnapshot` has run: before it, a delta is against an empty baseline. */
  private committed = false;
  private ended: Date | null = null;
  private stoppedByOwner = false;
  private failure = false;
  /** The last clock reading and the total of every backwards step seen so far. */
  private lastReading = 0;
  private backwardsMs = 0;

  constructor(deps: MatchRunnerDeps) {
    this.deps = deps;
  }

  start(init: MatchInit): void {
    if (this.started) throw new Error("MatchRunner: a runner runs one match only.");
    const own: MatchInit = {
      matchId: init.matchId,
      levelId: init.levelId,
      seed: init.seed,
      players: [...init.players].map((p) => ({ ...p })).sort((a, b) => a.slot - b.slot),
    };
    const match = this.deps.engine.createMatch({
      matchId: own.matchId,
      levelId: own.levelId,
      players: own.players,
      seed: own.seed,
    });
    const now = this.deps.clock.now();
    this.lastReading = now;
    this.started = { init: own, match, startedAt: new Date(now), t0: now, info: match.info() };
    for (const p of own.players) {
      this.slots.set(p.slot, {
        active: true,
        connected: true,
        nextFull: false,
        guard: new SlotInputGuard(),
      });
    }
    this.timer = this.deps.clock.setInterval(() => this.wake(), LIMITS.loopIntervalMs);
  }

  /**
   * Stops the loop without a result. Idempotent; the sink gets no call afterwards, also when called
   * from inside a sink callback. After it, `matchStartFor` and `keyframeFor` throw.
   */
  stop(): void {
    this.stoppedByOwner = true;
    this.clearLoop();
  }

  /** True from start() until the match ends, is stopped or fails. */
  get running(): boolean {
    return this.timer !== null;
  }

  /** True once the loop has failed (see `MatchRunnerDeps.onError`). */
  get failed(): boolean {
    return this.failure;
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

  /**
   * The last known phase: the engine's phase after the last tick that ran. After a stop or a
   * failure it stays at the phase the match had then; it never calls the engine.
   */
  phase(): EnginePhase {
    return this.require().info.phase;
  }

  /**
   * `match:start` for one player, also for a rejoin: the keyframe is built now and not committed,
   * so the slot's next broadcast snapshot is full (see `SlotState.nextFull`). Works while running
   * and after a normal end. Throws an Error after `stop()` or a failure.
   */
  matchStartFor(slot: number): MatchStart {
    const { init, match } = this.readable();
    const info = match.info();
    const keyframe = this.offRhythmKeyframe(match, slot);
    return {
      matchId: init.matchId,
      levelId: init.levelId,
      seed: init.seed,
      playerCount: toPlayerCount(init.players.length),
      profile: info.profile,
      players: init.players.map(({ userId, slot: s, chefId, displayName }) => ({
        userId,
        slot: s,
        chefId,
        displayName,
      })),
      serverTime: this.deps.clock.now(),
      startsAtTick: info.startsAtTick,
      keyframe,
    };
  }

  /**
   * A keyframe for `room:resync`, not committed; the slot's next broadcast snapshot is full. Works
   * while running and after a normal end. Throws an Error after `stop()` or a failure.
   */
  keyframeFor(slot: number): Snapshot {
    return this.offRhythmKeyframe(this.readable().match, slot);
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

  /**
   * A keyframe built between broadcasts. Once a baseline has been committed, the slot's next
   * broadcast snapshot is made full. Before the first commit every delta is against an empty
   * baseline, so nothing is needed (the first `match:start`).
   */
  private offRhythmKeyframe(match: EngineMatch, slot: number): Snapshot {
    const keyframe = match.snapshot(slot, true);
    const state = this.slots.get(slot);
    if (state && this.committed) state.nextFull = true;
    return keyframe;
  }

  private require(): Started {
    if (!this.started) throw new Error("MatchRunner: the match has not been started.");
    return this.started;
  }

  private readable(): Started {
    const started = this.require();
    if (this.failure) throw new Error("MatchRunner: the match failed; it has no state to send.");
    if (this.stoppedByOwner) {
      throw new Error("MatchRunner: the match was stopped; it has no state to send.");
    }
    return started;
  }

  private clearLoop(): void {
    if (this.timer) this.deps.clock.clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * The clock made non-decreasing. The system clock can step backwards (a time correction, a VM
   * resume); such a step is absorbed into an offset so elapsed time continues from where it was.
   * A forward jump is left as it is: the loop's backlog rule handles it.
   */
  private monotonicNow(): number {
    const now = this.deps.clock.now();
    if (now < this.lastReading) this.backwardsMs += this.lastReading - now;
    this.lastReading = now;
    return now + this.backwardsMs;
  }

  /** Ticks of elapsed (monotonic) time since the match was created, without float drift. */
  private elapsedTicks(): number {
    const elapsed = this.monotonicNow() - this.require().t0;
    return Math.floor((elapsed * TICK_RATE) / 1000);
  }

  /**
   * The highest seq an honest client can have sent by now: it sends at most one input per 1/60 s
   * from the start of play (tick 181), starting at the keyframe's ack + 1, so its seq stays at
   * least ~3 s of ticks below the elapsed ticks since createMatch. One more second of slack covers
   * a client clock that runs fast (0.1 % fast is 0.6 s over a 10-minute match). The elapsed time
   * is the loop's monotonic one, so a backwards server clock step cannot pull the ceiling below an
   * honest client.
   */
  private seqCeiling(): number {
    return this.elapsedTicks() + TICK_RATE;
  }

  private wake(): void {
    if (!this.running) return;
    try {
      const due = this.elapsedTicks() - this.droppedTicks;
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
        const snap = match.snapshot(slot, full || state.nextFull);
        state.nextFull = false;
        sink.snapshot(slot, snap);
        if (!this.running) return;
      }
      match.commitSnapshot();
      this.committed = true;
    }

    if (finishing) {
      const result = match.result();
      this.clearLoop();
      this.ended = new Date(this.monotonicNow());
      sink.ended(result);
    }
  }

  private fail(error: unknown): void {
    this.clearLoop();
    if (this.failure) return;
    this.failure = true;
    const fields = {
      matchId: this.started?.init.matchId,
      tick: this.started?.info.tick,
      errorClass: error instanceof Error ? error.constructor.name : typeof error,
    };
    this.deps.logger.error("Match loop failed; the match was stopped", fields);
    try {
      this.deps.onError(error);
    } catch {
      // The owner's handler failed as well; the loop has already stopped and logged.
    }
  }
}

function toPlayerCount(n: number): PlayerCount {
  if (n === 1 || n === 2 || n === 3 || n === 4) return n;
  throw new Error(`MatchRunner: a match has 1 to 4 players, not ${n}.`);
}
