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
import type { InputMsg, PlayerSnap } from "../net/protocol";
import {
  bodyFromOwnSnap,
  copyBody,
  facingRadians,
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
 * - snapped: the replay is adopted and shown at once (more than SNAP_DIST away);
 * - stale: the snapshot acknowledges less than one already reconciled; nothing changed.
 */
export type CorrectionKind = "none" | "smoothed" | "snapped" | "stale";

export interface Reconciliation {
  kind: CorrectionKind;
  /** Tiles between the replayed server state and the prediction (0 when stale). */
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
 * Usage (the match runtime): create one per `match:start` with the keyframe's own PlayerSnap
 * (`bodyFromOwnSnap`) and `firstSeq = keyframe.ack + 1`; start calling `step` once per fixed tick
 * from the first snapshot whose tick ≥ startsAtTick, and stop when the match ends (the server
 * applies no input outside "playing"). Reconcile every snapshot, in arrival order, with the own
 * PlayerSnap and the snapshot's `ack`. A lower ack than one already reconciled is "stale" and
 * changes nothing; a snapshot older than one already reconciled but with the same ack (the server
 * applied no input between them) cannot be told apart here, so the runtime drops snapshots whose
 * tick is not above the last one it reconciled. To settle on the server's final position after the end,
 * reconcile the last snapshot with `ack = nextSeq() − 1` (the inputs still pending will never be
 * applied). Render with `renderPose(alpha, now)`, alpha being the fraction of a tick since the
 * last step.
 *
 * Full ring (capacity ≥ 1): `capacity` unacknowledged inputs are kept; one more overwrites the oldest. A later
 * replay then lacks the overwritten inputs and is corrected like any other error. Never throws.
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
  /** The visual offset at `offsetAtMs`, decaying linearly to 0 over SMOOTH_MS. */
  private offsetX = 0;
  private offsetY = 0;
  private offsetAtMs = 0;

  constructor(opts: {
    world: PredictionWorld;
    initial: ChefBody;
    firstSeq: number;
    capacity?: number /* 256 */;
  }) {
    this.world = opts.world;
    this.cur = { ...opts.initial };
    this.prev = { ...opts.initial };
    this.ring = new Array<InputMsg | undefined>(opts.capacity ?? DEFAULT_CAPACITY).fill(undefined);
    this.seq = opts.firstSeq;
    this.ack = opts.firstSeq - 1;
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

  /** Applies one input at once and keeps it until acknowledged; returns the message to send. */
  step(input: InputFrame): InputMsg {
    const msg = buildInputMsg(this.seq, input);
    this.seq += 1;
    copyBody(this.cur, this.prev);
    stepBody(this.cur, msg, this.world);
    const cap = this.ring.length;
    if (this.count < cap) {
      this.ring[(this.head + this.count) % cap] = msg;
      this.count += 1;
    } else {
      this.ring[this.head] = msg; // full: the oldest is overwritten
      this.head = (this.head + 1) % cap;
    }
    return msg;
  }

  /** Resets to the server's state for `ack` and replays the inputs after it (module comment). */
  reconcile(own: PlayerSnap, ack: number, nowMs: number): Reconciliation {
    if (ack < this.ack) return { kind: "stale", error: 0, replayed: 0 };
    this.ack = ack;
    const cap = this.ring.length;
    while (this.count > 0 && this.ring[this.head]!.seq <= ack) {
      this.ring[this.head] = undefined;
      this.head = (this.head + 1) % cap;
      this.count -= 1;
    }

    const replay = bodyFromOwnSnap(own);
    for (let i = 0; i < this.count; i++)
      stepBody(replay, this.ring[(this.head + i) % cap]!, this.world);

    const dx = replay.x - this.cur.x;
    const dy = replay.y - this.cur.y;
    const error = Math.sqrt(dx * dx + dy * dy);
    const replayed = this.count;
    if (error <= RECONCILE_EPS) return { kind: "none", error, replayed };

    if (error <= SNAP_DIST) {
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

  /** Inputs sent and not yet acknowledged (at most the ring's capacity). */
  pendingCount(): number {
    return this.count;
  }

  /** The share of the offset still shown at `nowMs`: 1 at the correction, 0 from SMOOTH_MS on. */
  private offsetShare(nowMs: number): number {
    const t = (nowMs - this.offsetAtMs) / SMOOTH_MS;
    return t <= 0 ? 1 : t >= 1 ? 0 : 1 - t;
  }
}
