// The match runtime (network-protocol.md §4–§6, architecture.md §5): one per match:start (a new
// match, a restart or a rejoin). It owns the fixed 60 Hz input step and sending, the prediction of
// the local chef, the server-tick clock, the interpolation of remote chefs and flying items, the
// entity view, the HUD store writes and the sounds no server event announces. It never navigates
// (RoomPhaseRouter does) and never touches the DOM: time and the socket come in through `opts`.
//
// When inputs go out: only while `playing` (from the first snapshot with tick ≥ startsAtTick),
// connected, and never again after this runtime saw the connection drop (the rejoin's match:start
// builds a new runtime whose seq restarts at its keyframe's ack + 1; a stale runtime must not send
// seqs above that ack meanwhile). No input delay: the server applies inputs on arrival and the
// predictor blends the corrections (owner decision); stats() counts them.
import { getLevel, type LevelDef } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import type {
  GameEvent,
  InputMsg,
  MatchResult,
  MatchStart,
  PlayerSnap,
  Snapshot,
} from "../net/protocol";
import { SnapshotSchema, TICK_RATE } from "../net/protocol";
import { useMatchHud, type HudConnection, type HudState } from "../state/matchHud";
import {
  type LoopName,
  playEvents,
  playSound,
  setFinalTempo,
  setLoop,
  startMatchMusic,
  stopMatchMusic,
} from "./audioBridge";
import { INTERP_DELAY_TICKS, LAG_AFTER_MS, TickClock } from "./clock";
import {
  bodyFromOwnSnap,
  createPredictionWorld,
  isOut,
  type LevelRuntime,
  type PredictionWorld,
} from "./coreAdapter";
import { EntityView, type ApplyResult } from "./entityView";
import { Flights, type FlyingPose } from "./flights";
import { ZERO_INPUT, type InputSampler } from "./inputSampler";
import { facingFromWire, PoseBufferSet } from "./interpolation";
import { Predictor } from "./prediction";
import { FINAL_TEMPO_AT_SECONDS, SoundDeriver } from "./soundDeriver";

/** Steps run at most in one frame; after a longer stall the rest of the time is dropped. */
export const MAX_STEPS_PER_FRAME = 15;
/** One fixed step, in milliseconds. */
export const STEP_MS = 1000 / TICK_RATE;
/** How long "COOK!" (countdown 0) stays on screen. */
export const GO_SHOWN_MS = 800;
/** requestResync is called at most once per this many milliseconds. */
export const RESYNC_MIN_INTERVAL_MS = 1000;
/** Entries kept by eventLog. */
export const EVENT_LOG_SIZE = 200;
/** Absorbs floating-point error in the accumulator (1000 / 60 is not exact). */
const STEP_EPSILON_MS = 1e-6;

export interface ChefFrame {
  slot: number;
  /** Tiles. */
  x: number;
  y: number;
  /** Radians. */
  facing: number;
  flags: number;
  connected: boolean;
  isLocal: boolean;
  /** Tiles per second, measured between drawn frames. */
  speed: number;
}

/** What one frame draws. Reused every frame: read it, do not keep it. */
export interface RenderFrame {
  nowMs: number;
  serverTick: number;
  renderTick: number;
  /** Present chefs, in slot order. */
  chefs: ChefFrame[];
  /** Items drawn in flight, by id (see flights.ts). */
  flying: Map<number, FlyingPose>;
}

export type RuntimePhase = "countdown" | "playing" | "ended";

export interface RuntimeListener {
  onApplied?(r: ApplyResult): void;
  /** Match events, when they are to be seen: those about an item in flight wait until it is there. */
  onEvents?(e: readonly GameEvent[]): void;
}

export interface RuntimeStats {
  /** Snapshots applied. */
  snapshots: number;
  /** Reconciliations that moved the local chef (blended, or snapped when over 1.5 tiles). */
  corrections: { smoothed: number; snapped: number };
  inputsSent: number;
}

export interface MatchRuntimeOptions {
  start: MatchStart;
  myUserId: string;
  sampler: InputSampler;
  send: (m: InputMsg) => void;
  isConnected: () => boolean;
  requestResync: () => void;
  /** A monotonic clock in milliseconds (performance.now in the app). */
  nowMs: () => number;
  /** For tests: a level that getLevel does not know, in place of the one of `start.levelId`. */
  level?: LevelDef;
}

interface SpeedTrack {
  x: number;
  y: number;
  atMs: number;
}

export class MatchRuntime {
  readonly start: MatchStart;
  readonly level: LevelRuntime;
  /** My slot, or −1 when this user plays no slot in the match (nothing is predicted or sent). */
  readonly mySlot: number;
  readonly view: EntityView;
  readonly clock: TickClock;
  /** The local chef's prediction; null when this user has no chef in the match. */
  readonly predictor: Predictor | null;
  readonly world: PredictionWorld;

  private phaseValue: RuntimePhase;
  private readonly opts: MatchRuntimeOptions;
  private readonly remoteChefs = new PoseBufferSet<number>();
  /** The other chefs who are knocked out in the newest snapshot. */
  private readonly remoteOut = new Set<number>();
  private readonly flights = new Flights();
  private readonly deriver = new SoundDeriver();
  private readonly activeLoops = new Set<string>();
  private readonly listeners = new Set<RuntimeListener>();
  private readonly log: { index: number; event: GameEvent }[] = [];
  private nextLogIndex = 0;
  private readonly statsValue: RuntimeStats = {
    snapshots: 0,
    corrections: { smoothed: 0, snapped: 0 },
    inputsSent: 0,
  };

  private acc = 0;
  private lastFrameMs: number;
  /** Set by the first onConnectionChange(false): this runtime never sends again. */
  private linkLost = false;
  private disconnected = false;
  private lastResyncMs = -Infinity;
  private musicStarted = false;
  private goShownAtMs: number | null = null;
  private disposed = false;
  private readonly unsubscribeFocus: () => void;
  private lookTickValue = 0;

  private readonly frameOut: RenderFrame;
  private readonly chefFrames = new Map<number, ChefFrame>();
  private readonly speedTracks = new Map<number, SpeedTrack>();

  constructor(opts: MatchRuntimeOptions) {
    this.opts = opts;
    const { start } = opts;
    this.start = start;
    this.level = loadLevel(opts.level ?? getLevel(start.levelId), start.playerCount);
    this.world = createPredictionWorld(this.level);
    this.mySlot = start.players.find((p) => p.userId === opts.myUserId)?.slot ?? -1;
    this.view = new EntityView(this.level.stations, this.level);
    this.clock = new TickClock();

    const now = opts.nowMs();
    this.lastFrameMs = now;
    const keyframe = start.keyframe;
    this.view.apply(keyframe);
    this.clock.onSnapshot(keyframe.tick, now);
    this.pushInterpolation(keyframe.tick, true);

    const own = this.ownSnap();
    this.predictor =
      own === null
        ? null
        : new Predictor({
            world: this.world,
            initial: bodyFromOwnSnap(own),
            firstSeq: keyframe.ack + 1,
            snapshotTick: keyframe.tick,
            out: isOut(own),
          });
    this.predictor?.setEnv([...this.view.env.values()]);

    this.phaseValue = keyframe.tick >= start.startsAtTick ? "playing" : "countdown";
    this.frameOut = { nowMs: now, serverTick: 0, renderTick: 0, chefs: [], flying: new Map() };

    useMatchHud.getState().set({
      phase: this.phaseValue,
      score: this.view.score,
      combo: this.view.combo,
      timerSeconds: Math.ceil(this.view.timeLeft),
      orders: this.view.orders,
      connection: "good",
    });
    if (this.phaseValue === "playing") {
      // A rejoin mid-match: no countdown event will come, so the music starts now.
      this.musicStarted = true;
      const final = this.view.timeLeft <= FINAL_TEMPO_AT_SECONDS;
      if (final) this.deriver.markFinalTempoDone();
      startMatchMusic(final ? "final" : "normal");
    }

    this.unsubscribeFocus = opts.sampler.onFocusLost(() => this.onFocusLost());
  }

  get phase(): RuntimePhase {
    return this.phaseValue;
  }

  /**
   * The server tick at which the last drawn frame shows walkers, cars, planks and embers:
   * fractional, and the same moment as the drawn local chef, so that a walker who pushes it touches
   * it on the screen. It goes on between snapshots. Not renderTick, which is in the past.
   */
  get lookTick(): number {
    return this.lookTickValue;
  }

  /** The only per-frame entry point: steps and sends inputs, then fills the reused RenderFrame. */
  frame(nowMs: number): RenderFrame {
    const out = this.frameOut;
    if (this.disposed) return out;
    const elapsed = nowMs - this.lastFrameMs;
    this.lastFrameMs = nowMs;

    let dashSent = false;
    const predictor = this.predictor;
    if (predictor !== null && this.canSend()) {
      this.acc += Math.max(0, elapsed);
      let steps = Math.floor((this.acc + STEP_EPSILON_MS) / STEP_MS);
      if (steps > MAX_STEPS_PER_FRAME) {
        steps = MAX_STEPS_PER_FRAME;
        this.acc = 0; // a stall: drop the backlog instead of replaying it as a burst
      } else {
        this.acc = Math.max(0, this.acc - steps * STEP_MS);
      }
      for (let i = 0; i < steps; i++) {
        const msg = predictor.step(this.opts.sampler.sample());
        if (msg.throw === true) {
          const { x, y, facing } = predictor.current;
          this.flights.press(this.mySlot, msg.seq, { x, y, facing: facingFromWire(facing) });
        }
        this.sendInput(msg);
        if (msg.dash === true) dashSent = true;
      }
    } else {
      this.acc = 0;
    }

    this.fillFrame(nowMs);
    this.updateConnection(nowMs);

    if (this.goShownAtMs !== null && nowMs - this.goShownAtMs >= GO_SHOWN_MS) {
      this.goShownAtMs = null;
      if (useMatchHud.getState().countdown === 0) useMatchHud.getState().set({ countdown: null });
    }

    if (this.phaseValue !== "ended") this.deriveSounds(nowMs, dashSent);
    return out;
  }

  onSnapshot(raw: Snapshot): void {
    if (this.disposed) return;
    const now = this.opts.nowMs();
    const parsed = SnapshotSchema.safeParse(raw);
    if (!parsed.success) {
      this.resync(now);
      return;
    }
    const s = parsed.data;
    // In order only: an older snapshot (or a delta repeating the last tick) would carry an ack
    // already reconciled. A keyframe for the same tick (a resync answer) is still applied.
    if (s.tick < this.view.tick || (s.tick === this.view.tick && !s.full)) return;

    this.clock.onSnapshot(s.tick, now);
    const r = this.view.apply(s);
    if (!r.applied) return;
    this.statsValue.snapshots += 1;
    if (r.inconsistent !== null) {
      this.resync(now);
      return;
    }

    const over = this.pushInterpolation(s.tick, false);
    this.flights.answered(s.ack);

    if (this.phaseValue === "countdown" && s.tick >= this.start.startsAtTick) {
      this.phaseValue = "playing";
      this.acc = 0;
      this.lastFrameMs = now;
      useMatchHud.getState().set({ phase: "playing" });
    }

    const predictor = this.predictor;
    const own = this.ownSnap();
    if (predictor !== null && own !== null && this.phaseValue !== "countdown") {
      const ack = this.phaseValue === "ended" ? predictor.nextSeq() - 1 : s.ack;
      predictor.setEnv([...this.view.env.values()]);
      this.countCorrection(predictor.reconcile(own, ack, now, s.tick).kind);
    }

    this.writeHud(r);
    this.updateConnection(now);
    for (const l of [...this.listeners]) l.onApplied?.(r);
    this.deliver(over);
  }

  onEvents(events: readonly GameEvent[]): void {
    if (this.disposed) return;
    for (const e of events) {
      if (e.e !== "countdown") continue;
      useMatchHud.getState().set({ countdown: e.n });
      if (e.n === 0) {
        this.goShownAtMs = this.opts.nowMs();
        if (!this.musicStarted) {
          this.musicStarted = true;
          startMatchMusic();
        }
      }
    }
    for (const event of events) {
      this.log.push({ index: this.nextLogIndex++, event });
      if (this.log.length > EVENT_LOG_SIZE) this.log.shift();
    }
    const tick = this.clock.serverTick(this.opts.nowMs());
    this.deliver(events.filter((e) => !this.flights.hold(e, tick, this.view)));
  }

  /** The item is drawn by its flight, not yet at its place in the view. */
  inFlight(itemId: number): boolean {
    return this.flights.has(itemId);
  }

  /** The chef of `slot` is drawn with something in the hands. */
  carrying(slot: number): boolean {
    return this.flights.carrying(slot, this.view);
  }

  onEnd(r: MatchResult): void {
    if (this.disposed) return;
    this.phaseValue = "ended";
    this.acc = 0;
    // Settle on the server's final position: every input sent counts as processed.
    const predictor = this.predictor;
    const own = this.ownSnap();
    if (predictor !== null && own !== null) {
      this.countCorrection(
        predictor.reconcile(own, predictor.nextSeq() - 1, this.opts.nowMs(), this.view.tick).kind,
      );
    }
    useMatchHud.getState().set({ phase: "ended", result: r });
    stopMatchMusic();
    this.stopDerivedLoops();
  }

  onConnectionChange(connected: boolean): void {
    if (this.disposed) return;
    this.disconnected = !connected;
    if (!connected) {
      this.linkLost = true;
      this.acc = 0;
    }
    this.updateConnection(this.opts.nowMs());
  }

  subscribe(l: RuntimeListener): () => void {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  }

  /** The last EVENT_LOG_SIZE events, oldest first; with `sinceIndex`, only those at or after it. */
  eventLog(sinceIndex?: number): readonly { index: number; event: GameEvent }[] {
    if (sinceIndex === undefined) return this.log.slice();
    return this.log.filter((entry) => entry.index >= sinceIndex);
  }

  stats(): RuntimeStats {
    const s = this.statsValue;
    return {
      snapshots: s.snapshots,
      corrections: { smoothed: s.corrections.smoothed, snapped: s.corrections.snapped },
      inputsSent: s.inputsSent,
    };
  }

  /** Stops listening and sending and silences this runtime's derived loops. Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribeFocus();
    this.listeners.clear();
    this.stopDerivedLoops();
  }

  // ---------------------------------------------------------------- internals

  /** Sounds and listeners for events that are seen now. */
  private deliver(events: readonly GameEvent[]): void {
    if (events.length === 0 || this.disposed) return;
    playEvents(events, this.mySlot);
    for (const l of [...this.listeners]) l.onEvents?.(events);
  }

  private ownSnap(): PlayerSnap | null {
    return this.mySlot < 0 ? null : this.view.ownSnap(this.mySlot);
  }

  private canSend(): boolean {
    return (
      this.phaseValue === "playing" &&
      !this.linkLost &&
      this.opts.isConnected() &&
      this.ownSnap() !== null
    );
  }

  private sendInput(msg: InputMsg): void {
    this.opts.send(msg);
    this.statsValue.inputsSent += 1;
  }

  /** Window blur or a hidden page: one zero input at once, so the chef stops (protocol §4). */
  private onFocusLost(): void {
    if (this.disposed || this.predictor === null || !this.canSend()) return;
    this.sendInput(this.predictor.step(ZERO_INPUT));
  }

  private resync(now: number): void {
    if (now - this.lastResyncMs < RESYNC_MIN_INTERVAL_MS) return;
    this.lastResyncMs = now;
    this.opts.requestResync();
  }

  private countCorrection(kind: string): void {
    if (kind === "smoothed") this.statsValue.corrections.smoothed += 1;
    else if (kind === "snapped") this.statsValue.corrections.snapped += 1;
    // "none" changes nothing visible; "stale" and "waiting" are ignored (nothing changed).
  }

  /**
   * Remote chefs and flying items at `tick`, from the view just applied (`first`: the runtime's
   * own keyframe). Returns the events whose waiting is over (Flights.onSnapshot).
   */
  private pushInterpolation(tick: number, first: boolean): GameEvent[] {
    const players = this.view.players;
    for (const p of players.values()) {
      if (p.slot === this.mySlot) continue;
      const pose = { x: p.x, y: p.y, facing: facingFromWire(p.facing) };
      const out = isOut(p);
      // Knocked out, or back: it did not walk between the road and the spawn.
      this.remoteChefs.push(p.slot, tick, pose, out !== this.remoteOut.has(p.slot));
      if (out) this.remoteOut.add(p.slot);
      else this.remoteOut.delete(p.slot);
    }
    for (const slot of [...this.remoteChefs.keys()]) {
      if (players.has(slot)) continue;
      this.remoteChefs.delete(slot);
      this.remoteOut.delete(slot);
    }

    return this.flights.onSnapshot(this.view, tick, first);
  }

  private fillFrame(nowMs: number): void {
    const out = this.frameOut;
    out.nowMs = nowMs;
    out.serverTick = this.clock.serverTick(nowMs);
    out.renderTick = out.serverTick - INTERP_DELAY_TICKS;
    const renderTick = out.renderTick;
    const alpha = Math.min(1, Math.max(0, this.acc / STEP_MS));
    // renderPose draws the chef between its last two steps.
    const drawnTick = this.predictor === null ? 0 : this.predictor.predictedTick() - 1 + alpha;
    this.lookTickValue = Math.max(this.view.tick, drawnTick);

    out.chefs.length = 0;
    for (const p of this.view.players.values()) {
      let chef = this.chefFrames.get(p.slot);
      if (chef === undefined) {
        chef = {
          slot: p.slot,
          x: p.x,
          y: p.y,
          facing: facingFromWire(p.facing),
          flags: 0,
          connected: true,
          isLocal: false,
          speed: 0,
        };
        this.chefFrames.set(p.slot, chef);
      }
      chef.isLocal = p.slot === this.mySlot;
      chef.flags = p.flags;
      chef.connected = p.connected;
      if (chef.isLocal && this.predictor !== null) {
        this.predictor.renderPose(alpha, nowMs, chef);
      } else if (!this.remoteChefs.sample(p.slot, renderTick, chef)) {
        chef.x = p.x;
        chef.y = p.y;
        chef.facing = facingFromWire(p.facing);
      }
      this.measureSpeed(chef, nowMs);
      out.chefs.push(chef);
    }
    for (const slot of [...this.chefFrames.keys()]) {
      if (!this.view.players.has(slot)) {
        this.chefFrames.delete(slot);
        this.speedTracks.delete(slot);
      }
    }

    this.deliver(this.flights.draw(renderTick, this.view, out.chefs, out.flying));
  }

  private measureSpeed(chef: ChefFrame, nowMs: number): void {
    if (isOut(chef)) {
      // Starts anew after the return: the jumps out and back are not movement.
      this.speedTracks.delete(chef.slot);
      chef.speed = 0;
      return;
    }
    const track = this.speedTracks.get(chef.slot);
    if (track === undefined) {
      this.speedTracks.set(chef.slot, { x: chef.x, y: chef.y, atMs: nowMs });
      chef.speed = 0;
      return;
    }
    const dt = (nowMs - track.atMs) / 1000;
    if (dt > 0) {
      chef.speed = Math.hypot(chef.x - track.x, chef.y - track.y) / dt;
      track.x = chef.x;
      track.y = chef.y;
      track.atMs = nowMs;
    }
  }

  private updateConnection(nowMs: number): void {
    let next: HudConnection = "good";
    if (this.disconnected) next = "lost";
    else if (this.phaseValue !== "ended" && this.clock.msSinceSnapshot(nowMs) > LAG_AFTER_MS)
      next = "lagging";
    const hud = useMatchHud.getState();
    if (hud.connection !== next) hud.set({ connection: next });
  }

  /** Writes only the HUD fields this snapshot changed. */
  private writeHud(r: ApplyResult): void {
    const hud = useMatchHud.getState();
    const patch: Partial<Omit<HudState, "set" | "reset">> = {};
    let any = false;
    if (r.hudChanged) {
      const timerSeconds = Math.ceil(this.view.timeLeft);
      if (hud.score !== this.view.score) {
        patch.score = this.view.score;
        any = true;
      }
      if (hud.combo !== this.view.combo) {
        patch.combo = this.view.combo;
        any = true;
      }
      if (hud.timerSeconds !== timerSeconds) {
        patch.timerSeconds = timerSeconds;
        any = true;
      }
    }
    if (r.ordersChanged && hud.orders !== this.view.orders) {
      patch.orders = this.view.orders;
      any = true;
    }
    if (any) hud.set(patch);
  }

  private deriveSounds(nowMs: number, dashSent: boolean): void {
    const sounds = this.deriver.update({
      nowMs,
      mySlot: this.mySlot,
      chefs: this.frameOut.chefs,
      localDashSent: dashSent,
      timeLeft: this.view.timeLeft,
      playing: this.phaseValue === "playing",
    });
    for (const s of sounds.oneShots) playSound(s.name, s.options);
    for (const loop of sounds.loopsOn) this.startDerivedLoop(loop.key, loop.name);
    for (const key of sounds.loopsOff) {
      this.activeLoops.delete(key);
      setLoop(key, null);
    }
    if (sounds.finalTempo) setFinalTempo();
  }

  private startDerivedLoop(key: string, name: LoopName): void {
    this.activeLoops.add(key);
    setLoop(key, name);
  }

  private stopDerivedLoops(): void {
    for (const key of this.activeLoops) setLoop(key, null);
    this.activeLoops.clear();
    this.deriver.reset();
  }
}
