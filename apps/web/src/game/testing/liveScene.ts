// The real simulation (createMatch, queueInput, tickMatch, buildSnapshot) and a real MatchRuntime,
// joined by links with a delay: what the player holds goes up, snapshots and events come down, one
// drawn frame per tick. Test-only: no production module imports this file.
import type { LevelDef } from "@kc/game-content";
import {
  buildSnapshot,
  commitSnapshot,
  createMatch,
  getPlayer,
  queueInput,
  removePlayer,
  setPlayerConnected,
  TICK_DT,
  tickMatch,
  type ChefBody,
  type MatchState,
  type PlayerState,
} from "@kc/game-core";
import { SNAPSHOT_EVERY_TICKS, TICK_RATE } from "@kc/shared";
import type { InputMsg } from "../../net/protocol";
import { ZERO_INPUT, type InputFrame, type InputSampler } from "../inputSampler";
import type { CorrectionKind } from "../prediction";
import { MatchRuntime } from "../runtime";
import { seeded } from "./matchHarness";
import { makeMatchStart, TEST_CHEF_IDS, TEST_USER_IDS } from "./snapshots";

/** One-way delays in ticks: 0, 100 and 250 ms. */
export const DELAYS = [0, 6, 15] as const;

const MS_PER_TICK = 1000 / TICK_RATE;

export interface LiveOptions {
  level: LevelDef;
  /** One-way delay in ticks, both ways (an input needs at least one tick). */
  delay: number;
  /** Up to this many ticks more, at random, both ways and in order. */
  jitter?: number;
  /** This share of the messages comes `ticks` later than the rest, both ways and in order. */
  stalls?: { share: number; ticks: number };
  /** Of the jitter and the stalls (default 11). */
  jitterSeed?: number;
  /** The chefs' places in tiles, by slot; a slot left out stays at its spawn. */
  at?: { [slot: number]: { x: number; y: number } };
  /** What the local player (slot 0) holds, by the server tick at which the input is processed. */
  drive?: (tick: number) => Partial<InputFrame>;
  /** What the other player (slot 1) sends at a server tick; without it slot 1 has left the match. */
  remote?: (tick: number) => Partial<InputMsg>;
}

/** One reconciliation of the local chef. */
export interface Correction {
  /** The snapshot's tick. */
  tick: number;
  ack: number;
  kind: CorrectionKind;
  /** Tiles. */
  error: number;
}

/** What one client tick drew. */
export interface Drawn {
  /** The server's tick at that moment. */
  tick: number;
  me: { x: number; y: number };
  other: { x: number; y: number } | null;
  /** MatchRuntime.lookTick. */
  lookTick: number;
}

export class LiveScene {
  readonly state: MatchState;
  readonly corrections: Correction[] = [];
  readonly drawn: Drawn[] = [];
  /** The local chef's body on the server after each tick. */
  readonly server = new Map<number, Readonly<ChefBody>>();
  /** How many inputs of the local chef each tick took. */
  readonly inputs = new Map<number, number>();
  /** Per tick that took inputs: tiles between where the client stood after the last of them and the server's body. */
  readonly drift = new Map<number, number>();
  private readonly predicted = new Map<number, { x: number; y: number }>();
  /** The tab is in the background: messages arrive, but no frame is drawn and no input is sent. */
  hidden = false;
  private readonly opts: LiveOptions;
  private readonly random: () => number;
  private live: MatchRuntime | null = null;
  private up: { at: number; msg: InputMsg }[] = [];
  private down: { at: number; run: () => void }[] = [];
  private remoteSeq = 0;
  private now = 1000;

  /** The match has begun and the client is in it. */
  constructor(opts: LiveOptions) {
    this.opts = opts;
    this.random = seeded(opts.jitterSeed ?? 11);
    this.state = createMatch({
      matchId: "00000000-0000-4000-8000-0000000000aa",
      level: opts.level,
      seed: 5,
      players: ([0, 1] as const).map((slot) => ({
        slot,
        userId: TEST_USER_IDS[slot],
        chefId: TEST_CHEF_IDS[slot],
        displayName: `Chef ${slot + 1}`,
      })),
    });
    for (const slot of [0, 1] as const) Object.assign(this.player(slot).body, opts.at?.[slot]);
    if (opts.remote === undefined) removePlayer(this.state, 1);
    while (this.state.phase === "countdown") tickMatch(this.state, TICK_DT);
    this.join();
    while (this.live === null) this.tick();
  }

  get runtime(): MatchRuntime {
    if (this.live === null) throw new Error("the keyframe is still on its way");
    return this.live;
  }

  player(slot: 0 | 1): PlayerState {
    const p = getPlayer(this.state, slot);
    if (p === null) throw new Error(`no chef in slot ${slot}`);
    return p;
  }

  /** A new connection of the local player: a new runtime from the keyframe of this tick. */
  join(): void {
    this.dispose();
    this.up = [];
    this.down = [];
    setPlayerConnected(this.state, 0, true);
    const start = makeMatchStart({
      level: this.opts.level,
      startsAtTick: this.state.startsAtTick,
      keyframe: buildSnapshot(this.state, 0, true),
    });
    commitSnapshot(this.state);
    this.later(() => this.enter(start));
    this.deliver();
  }

  /** `n` ticks of the server, each with its messages and one drawn frame. */
  tick(n = 1): void {
    for (let i = 0; i < n; i++) this.oneTick();
  }

  /** Runs until the server is at `tick`. */
  until(tick: number): void {
    while (this.state.tick < tick) this.oneTick();
  }

  dispose(): void {
    this.live?.dispose();
    this.live = null;
  }

  private oneTick(): void {
    const { state } = this;
    const t = state.tick + 1;
    while (this.up[0] !== undefined && this.up[0].at <= t) {
      queueInput(state, 0, this.up.shift()!.msg);
    }
    if (this.opts.remote !== undefined) {
      this.remoteSeq += 1;
      const seq = this.remoteSeq;
      queueInput(state, 1, { seq, mx: 0, my: 0, prep: false, ...this.opts.remote(t) });
    }
    const { input, body } = this.player(0);
    const ackBefore = input.ackSeq;
    const events = tickMatch(state, TICK_DT);
    this.server.set(state.tick, { ...body });
    this.inputs.set(state.tick, input.ackSeq - ackBefore);
    const then = this.predicted.get(input.ackSeq);
    if (input.ackSeq !== ackBefore && then !== undefined) {
      this.drift.set(state.tick, Math.hypot(then.x - body.x, then.y - body.y));
    }
    if (events.length > 0) this.later(() => this.live?.onEvents(events));
    if (state.tick % SNAPSHOT_EVERY_TICKS === 0) {
      const snap = buildSnapshot(state, 0, false);
      commitSnapshot(state);
      this.later(() => this.live?.onSnapshot(structuredClone(snap)));
    }
    this.now += MS_PER_TICK;
    this.deliver();
    if (this.live === null || this.hidden) return;
    const { chefs } = this.live.frame(this.now);
    const drawnAt = (slot: number) => {
      const chef = chefs.find((c) => c.slot === slot);
      return chef === undefined ? null : { x: chef.x, y: chef.y };
    };
    this.drawn.push({
      tick: state.tick,
      me: drawnAt(0)!,
      other: drawnAt(1),
      lookTick: this.live.lookTick,
    });
  }

  private extra(): number {
    const { jitter = 0, stalls } = this.opts;
    const extra = Math.floor(this.random() * (jitter + 1));
    return stalls !== undefined && this.random() < stalls.share ? extra + stalls.ticks : extra;
  }

  private later(run: () => void): void {
    const at = this.state.tick + this.opts.delay + this.extra();
    this.down.push({ at: Math.max(at, this.down.at(-1)?.at ?? 0), run });
  }

  private deliver(): void {
    while (this.down[0] !== undefined && this.down[0].at <= this.state.tick) {
      this.down.shift()!.run();
    }
  }

  private enter(start: ReturnType<typeof makeMatchStart>): void {
    const upDelay = Math.max(1, this.opts.delay);
    const sampler = {
      sample: () => ({ ...ZERO_INPUT, ...this.opts.drive?.(this.state.tick + upDelay) }),
      onFocusLost: () => () => undefined,
    } as unknown as InputSampler;
    this.live = new MatchRuntime({
      start: structuredClone(start),
      myUserId: TEST_USER_IDS[0],
      level: this.opts.level,
      sampler,
      send: (msg) => {
        const at = this.state.tick + upDelay + this.extra();
        this.up.push({ at: Math.max(at, this.up.at(-1)?.at ?? 0), msg });
        const { x, y } = this.runtime.predictor!.current;
        this.predicted.set(msg.seq, { x, y });
      },
      isConnected: () => true,
      requestResync: () => {
        throw new Error("the view asked for a resync");
      },
      nowMs: () => this.now,
    });
    const predictor = this.live.predictor!;
    const reconcile = predictor.reconcile.bind(predictor);
    predictor.reconcile = (own, ack, nowMs, tick) => {
      const result = reconcile(own, ack, nowMs, tick);
      this.corrections.push({ tick, ack, kind: result.kind, error: result.error });
      return result;
    };
  }
}

/** The largest error of the corrections, in tiles. */
export function largestError(corrections: readonly Correction[]): number {
  return corrections.reduce((most, c) => Math.max(most, c.error), 0);
}

/** The corrections that moved the chef on the screen. */
export function shown(corrections: readonly Correction[]): CorrectionKind[] {
  return corrections.map((c) => c.kind).filter((kind) => kind !== "none");
}
