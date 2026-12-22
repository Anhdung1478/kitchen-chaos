import {
  COUNTDOWN_SECONDS,
  PLAYER_FLAG,
  TICK_RATE,
  type DifficultyProfile,
  type GameEvent,
  type InputMsg,
  type MatchResult,
  type PlayerSnap,
  type Snapshot,
  type Stars,
} from "@kc/shared";
import type { EngineInfo, EngineMatch, EnginePhase, MatchEngine, MatchPlayerInit } from "./engine";

/** The profile every fake match reports. */
export const FAKE_PROFILE: DifficultyProfile = {
  orderInterval: 20,
  maxActiveOrders: 4,
  recipeWeights: { ramen: 1 },
  deadlineMultiplier: 1,
  starThresholds: [10, 20, 30],
  plateCount: 0,
  bowlCount: 2,
  extraStations: [],
};

const DEFAULT_PLAY_TICKS = 600;
/** contracts.md O-18: createMatch is tick 0, `countdown 3` comes at tick 1, play starts at 181. */
const STARTS_AT_TICK = 1 + COUNTDOWN_SECONDS * TICK_RATE;
const POINTS_PER_PICKUP = 10;

interface FakePlayer {
  readonly init: MatchPlayerInit;
  present: boolean;
  connected: boolean;
  /** Centi-tiles. */
  x: number;
  y: number;
  queue: InputMsg[];
  lastQueuedSeq: number;
  ack: number;
  pickups: number;
}

/**
 * A stand-in simulation with the contract's tick numbering (G13), for tests before Task 20.
 * With `record: true` (tests only) it keeps every created match in `created` and every call in
 * each match's `calls`; by default it keeps nothing, so a running server does not grow.
 */
export class FakeEngine implements MatchEngine {
  /** The created matches, in order; always empty unless `record` is on. */
  readonly created: FakeMatch[] = [];
  private readonly playTicks: number;
  private readonly record: boolean;

  constructor(opts: { playTicks?: number; record?: boolean } = {}) {
    this.playTicks = opts.playTicks ?? DEFAULT_PLAY_TICKS;
    this.record = opts.record ?? false;
  }

  createMatch(opts: {
    matchId: string;
    levelId: string;
    players: readonly MatchPlayerInit[];
    seed: number;
  }): FakeMatch {
    const match = new FakeMatch(
      opts.matchId,
      opts.levelId,
      opts.players,
      this.playTicks,
      this.record,
    );
    if (this.record) this.created.push(match);
    return match;
  }
}

export class FakeMatch implements EngineMatch {
  /** Every call, when recording is on; otherwise the lists stay empty. */
  readonly calls: {
    connected: [number, boolean][];
    removed: number[];
    queued: [number, InputMsg][];
    commits: number[];
  } = { connected: [], removed: [], queued: [], commits: [] };

  private readonly players: FakePlayer[];
  private readonly startsAtTick = STARTS_AT_TICK;
  private endsAtTick: number;
  private tickNo = 0;
  private phase: EnginePhase = "countdown";
  private pendingEvents: GameEvent[] = [];

  constructor(
    private readonly matchId: string,
    private readonly levelId: string,
    roster: readonly MatchPlayerInit[],
    private readonly playTicks: number,
    private readonly record = false,
  ) {
    if (roster.length < 1 || roster.length > 4) {
      throw new Error("FakeMatch: a match has 1 to 4 players.");
    }
    if (new Set(roster.map((p) => p.slot)).size !== roster.length) {
      throw new Error("FakeMatch: player slots repeat.");
    }
    this.endsAtTick = STARTS_AT_TICK + playTicks;
    this.players = [...roster]
      .sort((a, b) => a.slot - b.slot)
      .map((init) => ({
        init: { ...init },
        present: true,
        connected: true,
        x: 150 + 100 * init.slot,
        y: 150,
        queue: [],
        lastQueuedSeq: 0,
        ack: 0,
        pickups: 0,
      }));
  }

  /** The chef's position in centi-tiles. */
  positionOf(slot: number): { x: number; y: number } {
    const p = this.player(slot);
    if (!p) throw new Error(`FakeMatch: no player in slot ${slot}.`);
    return { x: p.x, y: p.y };
  }

  /** The next tick ends the match. */
  finishNow(): void {
    this.endsAtTick = this.tickNo + 1;
  }

  queueInput(slot: number, input: InputMsg): void {
    if (this.record) this.calls.queued.push([slot, input]);
    const p = this.player(slot);
    if (this.phase !== "playing" || !p || !p.present || !p.connected) return;
    if (![input.seq, input.mx, input.my].every(Number.isFinite)) return;
    if (input.seq <= p.lastQueuedSeq) return;
    p.lastQueuedSeq = input.seq;
    p.queue.push(input);
  }

  tick(): GameEvent[] {
    if (this.phase === "finished") return [];
    this.tickNo += 1;
    const t = this.tickNo;
    const events = this.pendingEvents;
    this.pendingEvents = [];

    for (const n of [3, 2, 1] as const) {
      if (t === this.startsAtTick - TICK_RATE * n) events.push({ e: "countdown", n });
    }
    if (t === this.startsAtTick) {
      this.phase = "playing";
      events.push({ e: "countdown", n: 0 });
    }
    if (t === this.endsAtTick) {
      this.phase = "finished";
      return events;
    }
    if (this.phase === "countdown") return events;

    this.stepPlayers(events);
    return events;
  }

  snapshot(forSlot: number, full: boolean): Snapshot {
    return {
      tick: this.tickNo,
      full,
      ack: this.player(forSlot)?.ack ?? 0,
      timeLeft: this.timeLeft(),
      score: this.score(),
      combo: 1,
      players: this.players.filter((p) => p.present).map((p) => this.playerSnap(p, forSlot)),
    };
  }

  commitSnapshot(): void {
    if (this.record) this.calls.commits.push(this.tickNo);
  }

  result(): MatchResult {
    if (this.phase !== "finished") {
      throw new Error("FakeMatch: result() is valid only once the match has finished.");
    }
    const score = this.score();
    return {
      matchId: this.matchId,
      levelId: this.levelId,
      playerCount: this.players.length,
      score,
      stars: starsFor(score, FAKE_PROFILE.starThresholds),
      starThresholds: [...FAKE_PROFILE.starThresholds],
      ordersCompleted: this.players.reduce((sum, p) => sum + p.pickups, 0),
      ordersFailed: 0,
      tipsTotal: 0,
      bestCombo: 1,
      players: this.players.map((p) => ({
        userId: p.init.userId,
        slot: p.init.slot,
        chefId: p.init.chefId,
        displayName: p.init.displayName,
        stats: {
          ordersDelivered: p.pickups,
          itemsChopped: 0,
          itemsCooked: 0,
          dishesWashed: 0,
          itemsThrown: 0,
        },
      })),
    };
  }

  info(): EngineInfo {
    return {
      phase: this.phase,
      tick: this.tickNo,
      startsAtTick: this.startsAtTick,
      endsAtTick: this.endsAtTick,
      profile: FAKE_PROFILE,
    };
  }

  setPlayerConnected(slot: number, connected: boolean): void {
    if (this.record) this.calls.connected.push([slot, connected]);
    const p = this.player(slot);
    if (!p || !p.present || (!connected && !p.connected)) return;
    p.queue = [];
    p.lastQueuedSeq = p.ack;
    if (p.connected === connected) return;
    p.connected = connected;
    if (connected) {
      this.pendingEvents.push({ e: "playerBack", slot: p.init.slot });
    } else {
      this.pendingEvents.push({ e: "playerLeft", slot: p.init.slot });
    }
  }

  removePlayer(slot: number): void {
    if (this.record) this.calls.removed.push(slot);
    const p = this.player(slot);
    if (!p || !p.present) return;
    p.present = false;
    p.queue = [];
    if (p.connected) this.pendingEvents.push({ e: "playerLeft", slot: p.init.slot });
  }

  private stepPlayers(events: GameEvent[]): void {
    const interacted: number[] = [];
    for (const p of this.players) {
      if (!p.present || !p.connected) continue;
      const input = p.queue.shift();
      if (!input) continue;
      p.x += Math.round(input.mx * 10);
      p.y += Math.round(input.my * 10);
      p.ack = input.seq;
      if (input.interact) interacted.push(p.init.slot);
    }
    const [winner, ...losers] = interacted;
    if (winner === undefined) return;
    const p = this.player(winner);
    if (p) p.pickups += 1;
    events.push({ e: "pickup", slot: winner, itemId: 1 });
    for (const slot of losers) events.push({ e: "interactRejected", slot, reason: "taken" });
  }

  private playerSnap(p: FakePlayer, forSlot: number): PlayerSnap {
    const snap: PlayerSnap = {
      slot: p.init.slot,
      x: p.x,
      y: p.y,
      facing: 64,
      flags: p.connected ? PLAYER_FLAG.connected : 0,
    };
    if (p.init.slot === forSlot) {
      snap.vx = 0;
      snap.vy = 0;
      snap.dashT = 0;
      snap.dashCd = 0;
    }
    return snap;
  }

  private timeLeft(): number {
    const seconds =
      this.phase === "countdown"
        ? this.playTicks / TICK_RATE
        : this.phase === "playing"
          ? (this.endsAtTick - this.tickNo) / TICK_RATE
          : 0;
    return Math.round(seconds * 10) / 10;
  }

  private score(): number {
    return POINTS_PER_PICKUP * this.players.reduce((sum, p) => sum + p.pickups, 0);
  }

  private player(slot: number): FakePlayer | undefined {
    return this.players.find((p) => p.init.slot === slot);
  }
}

function starsFor(score: number, thresholds: readonly [number, number, number]): Stars {
  if (score >= thresholds[2]) return 3;
  if (score >= thresholds[1]) return 2;
  if (score >= thresholds[0]) return 1;
  return 0;
}
