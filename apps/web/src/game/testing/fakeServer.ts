// A one-player stand-in for the server's movement (network-protocol.md §4, contracts §4.1, §5.2).
// Test-only: no production module imports this file.
import {
  INPUT_CATCHUP_THRESHOLD,
  INPUT_CREDITS_MAX,
  INPUT_MAX_PER_TICK,
  INPUT_QUEUE_MAX,
  INPUT_STALE_TICKS,
} from "@kc/shared";
import type { EnvSnap } from "@kc/shared";
import { PLAYER_FLAG } from "../../net/protocol";
import type { InputMsg, PlayerSnap } from "../../net/protocol";
import { applyEnvToWorld, stepBody, type ChefBody, type PredictionWorld } from "../coreAdapter";

/** The receiving player's own PlayerSnap, quantised as contracts §4.1 (zero optionals omitted). */
export function quantiseOwnSnap(
  slot: number,
  body: Readonly<ChefBody>,
  connected = true,
): PlayerSnap {
  let flags = connected ? PLAYER_FLAG.connected : 0;
  if (Math.hypot(body.vx, body.vy) >= 0.1) flags |= PLAYER_FLAG.moving;
  if (body.dashTicks > 0) flags |= PLAYER_FLAG.dashing;
  const snap: PlayerSnap = {
    slot,
    x: Math.round(body.x * 100),
    y: Math.round(body.y * 100),
    facing: body.facing,
    flags,
  };
  const vx = Math.round(body.vx * 100);
  const vy = Math.round(body.vy * 100);
  if (vx !== 0) snap.vx = vx;
  if (vy !== 0) snap.vy = vy;
  if (body.dashTicks !== 0) snap.dashT = body.dashTicks;
  if (body.dashCooldownTicks !== 0) snap.dashCd = body.dashCooldownTicks;
  return snap;
}

/**
 * The server's handling of one player's inputs and movement: the queue, credits, catch-up and
 * stale rules of §5.2, and one stepMovement per applied input. No other chef, no environment.
 */
export class FakeServer {
  private readonly b: ChefBody;
  private readonly world: PredictionWorld;
  private queue: InputMsg[] = [];
  private lastQueuedSeq = 0;
  private ackSeq = 0;
  private credits = INPUT_CREDITS_MAX;
  private lastMx = 0;
  private lastMy = 0;
  private lastPrep = false;
  private ticksSinceReceived = 0;
  private tickNo = 0;
  private env: readonly EnvSnap[] = [];

  constructor(world: PredictionWorld, initial: ChefBody) {
    this.world = world;
    this.b = { ...initial };
  }

  /** queueInput for this player: in order, within the budget, at most INPUT_QUEUE_MAX waiting. */
  receive(msg: InputMsg): void {
    if (!(msg.seq > this.lastQueuedSeq)) return;
    if (this.credits < 1) return;
    this.credits -= 1;
    this.lastQueuedSeq = msg.seq;
    this.ticksSinceReceived = 0;
    this.queue.push(msg);
    while (this.queue.length > INPUT_QUEUE_MAX) this.queue.shift();
  }

  /** The environment as the server's tick sees it: the snapshots it extrapolates from. */
  setEnv(env: readonly EnvSnap[]): void {
    this.env = env;
  }

  /** One server tick: the budget, then this tick's inputs (tickMatch steps 3 and 5). */
  tick(): void {
    this.tickNo += 1;
    if (this.env.length > 0) applyEnvToWorld(this.world, this.env, this.tickNo, this.b);
    this.credits = Math.min(INPUT_CREDITS_MAX, this.credits + 1);
    this.ticksSinceReceived += 1;
    const waiting = this.queue.length;
    if (waiting === 0) {
      const stale = this.ticksSinceReceived >= INPUT_STALE_TICKS;
      const repeat: InputMsg = {
        seq: this.ackSeq,
        mx: stale ? 0 : this.lastMx,
        my: stale ? 0 : this.lastMy,
        prep: stale ? false : this.lastPrep,
      };
      stepBody(this.b, repeat, this.world);
      return;
    }
    const n = waiting >= INPUT_CATCHUP_THRESHOLD ? Math.min(INPUT_MAX_PER_TICK, waiting) : 1;
    for (const msg of this.queue.splice(0, n)) {
      stepBody(this.b, msg, this.world);
      this.ackSeq = msg.seq;
      this.lastMx = msg.mx;
      this.lastMy = msg.my;
      this.lastPrep = msg.prep;
    }
  }

  body(): Readonly<ChefBody> {
    return this.b;
  }

  ack(): number {
    return this.ackSeq;
  }

  ownSnap(): PlayerSnap {
    return quantiseOwnSnap(0, this.b);
  }

  /** Moves the chef as something outside its inputs would (a push, a test correction). */
  teleport(dx: number, dy: number): void {
    this.b.x += dx;
    this.b.y += dy;
  }
}
