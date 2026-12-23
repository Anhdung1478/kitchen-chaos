// Client-side prediction and reconciliation of the local chef (network-protocol.md §4, §5.1–§5.2;
// contracts §1.5, §3.4, §5.3). Every input is applied at once with the server's own movement code
// and kept until the server acknowledges it; each snapshot resets a scratch body to the server's
// state and replays the inputs still unacknowledged on top. One threshold decides what shows.
//
// Pure: no clock, timer or randomness inside; the caller passes the time. The steady state
// allocates only the InputMsg that step returns (it is sent and kept in the ring) and, 20 times a
// second, the body bodyFromOwnSnap builds. The pending inputs live in a fixed ring.
//
// Not predicted: chef-to-chef pushes (contracts §3.4: resolveChefPushes is server only). The
// server's pushes reach the local chef through reconciliation; small ones (≤ RECONCILE_EPS) stay
// invisible, larger ones are blended out over SMOOTH_MS.
//
// For the match runtime, which owns the frame loop, the clock and the socket:
// - Build a NEW Predictor on every match start, restart and rejoin, from that keyframe's own
//   PlayerSnap (bodyFromOwnSnap) with firstSeq = keyframe.ack + 1. Never carry one across them.
// - Start stepping on the first snapshot whose tick ≥ startsAtTick; one step per fixed 60 Hz tick,
//   and send every message returned. Stop stepping when the match ends, then reconcile the last
//   snapshot with ack = nextSeq() − 1 to settle on the server's final position.
// - Reconcile snapshots in tick order only: drop any snapshot whose tick is not above the last one
//   reconciled (an older snapshot with the same ack cannot be recognised here).
// - Use ONE monotonic clock for reconcile(…, nowMs) and renderPose(…, nowMs).
// - Cap the steps run in one frame after a stall (a frozen tab, a long GC): do not replay seconds
//   of missed ticks as a burst of inputs; drop the excess time instead.
// - Dynamic tiles (the gangplank): pass the latest env to setEnv before reconciling, and the
//   snapshot's tick to reconcile. Before each body step the tiles are set for the tick at which
//   that input will be processed: replay k after a snapshot at T uses T + k, a live step uses
//   T + the inputs sent since the snapshot's ack (the ring's size does not cap it). After the step
//   the walkers of that tick push the chef, as on the server after each input. What is left for the
//   reconciliation: an input that is processed on another tick meets the walkers elsewhere, and in
//   a tick without an input the server pushes the chef too, which the next snapshot tells. With no
//   env nothing is called.
// - A knocked-out own chef (PLAYER_FLAG.out, milestone-12.md B3): the hit itself is not predicted.
//   From the first snapshot with the flag to the first without it the chef stands where the
//   snapshot says; step goes on numbering inputs, so keep stepping and sending: the server
//   acknowledges them. Both changes show at once, without a blend.
// - Never buffer inputs across a disconnect: while the socket is down, do not step; on reconnect
//   the rejoin keyframe starts a new Predictor.
import type { EnvSnap } from "@kc/shared";
import type { InputMsg, PlayerSnap } from "../net/protocol";
import {
  afterMoveInWorld,
  applyEnvToWorld,
  bodyFromOwnSnap,
  copyBody,
  facingRadians,
  isOut,
  stepBody,
  type ChefBody,
  type PredictionWorld,
} from "./coreAdapter";
import type { InputFrame } from "./inputSampler";
import { lerpAngle } from "./interpolation";

/** Tiles: the one threshold (network-protocol §5, contracts O-17); within it the local prediction is kept. */
export const RECONCILE_EPS = 0.05;
/** Tiles: a correction larger than this is adopted at once, not blended. */
export const SNAP_DIST = 1.5;
/** The time over which a blended correction's visual offset decays linearly to 0. */
export const SMOOTH_MS = 100;

/**
 * - none: the replay is within RECONCILE_EPS of the prediction, which is kept as it is;
 * - smoothed: the replay is adopted and the visible jump is blended out over SMOOTH_MS;
 * - snapped: the replay is adopted and shown at once: it is more than SNAP_DIST away, or the chef
 *   was knocked out or came back (then at any distance);
 * - stale: the snapshot acknowledges less than one already reconciled; nothing changed;
 * - waiting: the snapshot's ack lies before inputs the full ring has overwritten, so its replay
 *   would aim at a state the server never reaches; nothing changed until an ack reaches the kept
 *   inputs.
 */
export type CorrectionKind = "none" | "smoothed" | "snapped" | "stale" | "waiting";

export interface Reconciliation {
  kind: CorrectionKind;
  /** Tiles between the replayed server state and the prediction (0 when stale or waiting). */
  error: number;
  /** Inputs replayed on top of the snapshot. */
  replayed: number;
}

const DEFAULT_CAPACITY = 256;

/** The wire message for one fixed step: false press flags are omitted, prep is always present. */
export function buildInputMsg(seq: number, f: InputFrame): InputMsg {
  const msg: InputMsg = { seq, mx: f.mx, my: f.my, prep: f.prep };
  if (f.dash) msg.dash = true;
  if (f.interact) msg.interact = true;
  if (f.throw) msg.throw = true;
  return msg;
}

/**
 * The predicted local chef.
 *
 * Usage: see the module comment. Reconcile every snapshot, in tick order, with the own PlayerSnap
 * and the snapshot's `ack`. An ack above the last seq sent is read as the last seq sent. A lower
 * ack than one already reconciled is "stale" and changes nothing. Render with
 * `renderPose(alpha, now)`, alpha being the fraction of a tick since the last step.
 *
 * Full ring: `capacity` (an integer ≥ 1, else the constructor throws) unacknowledged inputs are
 * kept; one more overwrites the oldest. A snapshot whose ack is below the last overwritten seq is
 * "waiting": nothing changes until the acks reach the kept inputs. reconcile never throws.
 */
export class Predictor {
  private readonly world: PredictionWorld;
  private readonly cur: ChefBody;
  private readonly prev: ChefBody;
  /** Pending inputs, oldest at `head`, seq strictly increasing. */
  private readonly ring: (InputMsg | undefined)[];
  private head = 0;
  private count = 0;
  private seq: number;
  private ack: number;
  /** The highest seq the full ring has overwritten (firstSeq − 1 while none). */
  private lostUpTo: number;
  /** The latest EnvSnaps and the tick of the snapshot last reconciled (or the keyframe). */
  private env: readonly EnvSnap[] = [];
  private snapTick: number;
  /** The own chef is knocked out in the last snapshot reconciled (or in the keyframe). */
  private out: boolean;
  /** Scratch: where the body stood before the input being stepped. */
  private readonly before = { x: 0, y: 0 };
  /** The visual offset at `offsetAtMs`, decaying linearly to 0 over SMOOTH_MS. */
  private offsetX = 0;
  private offsetY = 0;
  private offsetAtMs = 0;

  constructor(opts: {
    world: PredictionWorld;
    initial: ChefBody;
    firstSeq: number;
    capacity?: number /* 256 */;
    /** The tick of the keyframe `initial` comes from. */
    snapshotTick: number;
    /** The keyframe shows the own chef knocked out (default false). */
    out?: boolean;
  }) {
    this.snapTick = opts.snapshotTick;
    this.out = opts.out ?? false;
    this.world = opts.world;
    this.cur = { ...opts.initial };
    this.prev = { ...opts.initial };
    const capacity = opts.capacity ?? DEFAULT_CAPACITY;
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new Error(`Predictor: capacity must be an integer ≥ 1, got ${capacity}`);
    }
    this.ring = new Array<InputMsg | undefined>(capacity).fill(undefined);
    this.seq = opts.firstSeq;
    this.ack = opts.firstSeq - 1;
    this.lostUpTo = opts.firstSeq - 1;
  }

  /** The predicted chef after the last step or correction; updated in place. */
  get current(): Readonly<ChefBody> {
    return this.cur;
  }

  /** The predicted chef one step before `current` (render interpolation); updated in place. */
  get previous(): Readonly<ChefBody> {
    return this.prev;
  }

  /** The highest ack reconciled so far (firstSeq − 1 before any). */
  get lastAck(): number {
    return this.ack;
  }

  /** The seq the next step will use. */
  nextSeq(): number {
    return this.seq;
  }

  /** The latest EnvSnaps (EntityView.env); used by every step and replay from now on. */
  setEnv(env: readonly EnvSnap[]): void {
    this.env = env;
  }

  /**
   * Applies one input at once (not while the chef is knocked out) and keeps it until acknowledged;
   * returns the message to send.
   */
  step(input: InputFrame): InputMsg {
    const msg = buildInputMsg(this.seq, input);
    this.seq += 1;
    copyBody(this.cur, this.prev);
    // seq was just advanced, so unacked() already counts this input
    if (!this.out) this.stepAt(this.cur, msg, this.snapTick + this.unacked());
    const cap = this.ring.length;
    if (this.count < cap) {
      this.ring[(this.head + this.count) % cap] = msg;
      this.count += 1;
    } else {
      this.lostUpTo = this.ring[this.head]!.seq; // full: the oldest is overwritten
      this.ring[this.head] = msg;
      this.head = (this.head + 1) % cap;
    }
    return msg;
  }

  /** Resets to the server's state for `ack` and replays the inputs after it (module comment). */
  reconcile(own: PlayerSnap, rawAck: number, nowMs: number, snapshotTick: number): Reconciliation {
    // The server cannot have applied an input never sent: an ack beyond it would latch lastAck
    // too high and turn every later real ack stale.
    const ack = Math.min(rawAck, this.seq - 1);
    if (ack < this.ack) return { kind: "stale", error: 0, replayed: 0 };
    const out = isOut(own);
    // A knocked-out chef needs no replay, so lost inputs do not matter.
    if (!out && ack < this.lostUpTo) return { kind: "waiting", error: 0, replayed: 0 };
    this.ack = ack;
    this.snapTick = snapshotTick;
    const cap = this.ring.length;
    while (this.count > 0 && this.ring[this.head]!.seq <= ack) {
      this.ring[this.head] = undefined;
      this.head = (this.head + 1) % cap;
      this.count -= 1;
    }

    const replay = bodyFromOwnSnap(own);
    const replayed = out ? 0 : this.count;
    for (let i = 0; i < replayed; i++) {
      this.stepAt(replay, this.ring[(this.head + i) % cap]!, snapshotTick + i + 1);
    }

    const dx = replay.x - this.cur.x;
    const dy = replay.y - this.cur.y;
    const error = Math.sqrt(dx * dx + dy * dy);
    const jumped = out !== this.out; // knocked out, or back
    this.out = out;
    if (!jumped && error <= RECONCILE_EPS) {
      // Positions and velocity stay (nothing visible for so little); the facing and the timers follow
      // the server, so a dash press it never applied leaves no cooldown behind.
      this.cur.facing = replay.facing;
      this.cur.dashTicks = replay.dashTicks;
      this.cur.dashCooldownTicks = replay.dashCooldownTicks;
      return { kind: "none", error, replayed };
    }

    if (!jumped && !out && error <= SNAP_DIST) {
      // Keep the drawn pose where it is: what is left of the old offset, plus old − new.
      const keep = this.offsetShare(nowMs);
      this.offsetX = this.offsetX * keep - dx;
      this.offsetY = this.offsetY * keep - dy;
      this.offsetAtMs = nowMs;
      this.prev.x += dx;
      this.prev.y += dy;
      copyBody(replay, this.cur);
      return { kind: "smoothed", error, replayed };
    }

    copyBody(replay, this.cur);
    copyBody(replay, this.prev);
    this.offsetX = 0;
    this.offsetY = 0;
    return { kind: "snapped", error, replayed };
  }

  /**
   * Writes the pose to draw into `out`: previous → current by `alpha` (0–1) for x and y, the
   * short way round for facing (radians, in [−π, π)), plus what is left at `nowMs` of the offset
   * of a smoothed correction.
   */
  renderPose(alpha: number, nowMs: number, out: { x: number; y: number; facing: number }): void {
    const keep = this.offsetShare(nowMs);
    out.x = this.prev.x * (1 - alpha) + this.cur.x * alpha + this.offsetX * keep;
    out.y = this.prev.y * (1 - alpha) + this.cur.y * alpha + this.offsetY * keep;
    out.facing = lerpAngle(facingRadians(this.prev.facing), facingRadians(this.cur.facing), alpha);
  }

  /**
   * The server tick the newest input is predicted to be processed at: the snapshot's tick plus the
   * inputs sent after its ack. Counted from the seqs, not from the ring, so it keeps advancing
   * (and so do the environment steps) when a full ring has overwritten its oldest inputs: those
   * were still sent, and the server processes each at its own tick.
   */
  predictedTick(): number {
    return this.snapTick + this.unacked();
  }

  /** Inputs sent after the last reconciled ack, kept in the ring or not. */
  private unacked(): number {
    return this.seq - 1 - this.ack;
  }

  /** Inputs sent and not yet acknowledged (at most the ring's capacity). */
  pendingCount(): number {
    return this.count;
  }

  /** One input of `body` as the server's tick `atTick` does it: tiles, movement, the walkers' push. */
  private stepAt(body: ChefBody, msg: InputMsg, atTick: number): void {
    const { env, before, world } = this;
    if (env.length > 0) applyEnvToWorld(world, env, atTick, body);
    before.x = body.x;
    before.y = body.y;
    stepBody(body, msg, world);
    if (env.length > 0) afterMoveInWorld(world, env, atTick, before, body);
  }

  /** The share of the offset still shown at `nowMs`: 1 at the correction, 0 from SMOOTH_MS on. */
  private offsetShare(nowMs: number): number {
    const t = (nowMs - this.offsetAtMs) / SMOOTH_MS;
    return t <= 0 ? 1 : t >= 1 ? 0 : 1 - t;
  }
}
