// Interpolation buffers for remote chefs and flying items (network-protocol.md §5.3): each entity's
// recent poses, timestamped by server tick, read back at a fractional render tick. No
// extrapolation: past the newest sample the newest is held. Pure and DOM-free. The read path
// (sample) does not allocate: it writes into the caller's object.
import { FACING_STEPS, KEYFRAME_EVERY_TICKS, SNAPSHOT_EVERY_TICKS } from "@kc/shared";

/** A pose on the floor plane, in tiles. */
export interface Pose2D {
  x: number;
  y: number;
  /** Radians. The wire's facing byte converts with facingFromWire (byte × 2π / FACING_STEPS). */
  facing: number;
}

/**
 * Two consecutive samples more than this many tiles apart snap instead of sliding (a respawn).
 * Legal motion between consecutive snapshots (3 ticks) is under 1 tile: a dash, 11 tiles/s, is
 * 0.55 tile. Gaps in the samples are filled on push, so "consecutive" means one snapshot apart.
 */
export const TELEPORT_DIST = 1.5;

/**
 * A tick lower than a buffer's newest by more than this cannot come from the same match (the
 * stream is reliable and ordered, so a match's ticks only grow): it starts a new timeline, and the
 * buffer is cleared. A smaller step back is a duplicate and is ignored. One keyframe interval of
 * slack.
 */
const NEW_TIMELINE_TICKS = KEYFRAME_EVERY_TICKS;

const TWO_PI = 2 * Math.PI;

/** An angle wrapped into [−π, π). */
function wrapAngle(a: number): number {
  return a - TWO_PI * Math.floor((a + Math.PI) / TWO_PI);
}

/** From angle a toward angle b (radians) by t ∈ [0, 1], the short way round; the result is in [−π, π). */
export function lerpAngle(a: number, b: number, t: number): number {
  return wrapAngle(a + wrapAngle(b - a) * t);
}

/** A facing byte from the wire (0 … FACING_STEPS − 1 for 0 … 360°) in radians, in [−π, π). */
export function facingFromWire(byte: number): number {
  return wrapAngle((byte * TWO_PI) / FACING_STEPS);
}

/**
 * The recent poses of one entity, by server tick, read back at a fractional tick.
 *
 * Usage: clear() on every `match:start` (a new match or a rejoin). Pushes need not include every
 * snapshot: a gap means "unchanged until the previous snapshot" (delta coding), filled on push.
 */
export class PoseBuffer {
  // A ring of samples, oldest at `head`, in strictly increasing tick order.
  private readonly ticks: Float64Array;
  private readonly xs: Float64Array;
  private readonly ys: Float64Array;
  private readonly facings: Float64Array;
  /** 1 = the entity jumped to this sample: never slide to it. */
  private readonly jumps: Uint8Array;
  private head = 0;
  private count = 0;

  constructor(capacity = 32) {
    this.ticks = new Float64Array(capacity);
    this.xs = new Float64Array(capacity);
    this.ys = new Float64Array(capacity);
    this.facings = new Float64Array(capacity);
    this.jumps = new Uint8Array(capacity);
  }

  /**
   * Adds a sample; `pose.facing` is in radians (see facingFromWire). The same tick as the newest
   * replaces it; a slightly older tick is ignored; a tick more than NEW_TIMELINE_TICKS older starts
   * a new timeline (the buffer is cleared first). A tick more than one snapshot after the newest
   * first gets a copy of the newest pose one snapshot before it, so the entity holds still across
   * the gap and moves only over the last snapshot interval. `jump`: the entity did not move here (a
   * knocked-out chef at the spawn), so the pose before is held until this tick, however near it is.
   */
  push(tick: number, pose: Readonly<Pose2D>, jump = false): void {
    if (this.count > 0) {
      const newest = this.slot(this.count - 1);
      const newestTick = this.ticks[newest]!;
      if (tick === newestTick) {
        const jumped = jump || this.jumps[newest] === 1;
        this.write(newest, tick, pose.x, pose.y, pose.facing, jumped);
        return;
      }
      if (tick < newestTick) {
        if (newestTick - tick <= NEW_TIMELINE_TICKS) return;
        this.clear();
      } else if (tick - newestTick > SNAPSHOT_EVERY_TICKS) {
        const fill = tick - SNAPSHOT_EVERY_TICKS;
        this.append(fill, this.xs[newest]!, this.ys[newest]!, this.facings[newest]!, false);
      }
    }
    this.append(tick, pose.x, pose.y, pose.facing, jump);
  }

  /**
   * Writes the pose at fractional `tick` into `out`, facing in [−π, π); returns false (out
   * untouched) when empty. Before the oldest sample: the oldest. After the newest: the newest. At
   * or between a and b: linear in tick for x and y, lerpAngle for facing; but a until b's tick
   * when a and b are more than TELEPORT_DIST apart or b is a jump.
   */
  sample(tick: number, out: Pose2D): boolean {
    if (this.count === 0) return false;
    const oldest = this.head;
    if (tick <= this.ticks[oldest]!) return this.copy(oldest, out);
    const newest = this.slot(this.count - 1);
    if (tick >= this.ticks[newest]!) return this.copy(newest, out);

    // oldest < tick < newest: find a with a.tick ≤ tick < b.tick, searching from the newest end
    // (render ticks sit close behind it).
    let i = this.count - 2;
    while (this.ticks[this.slot(i)]! > tick) i--;
    const a = this.slot(i);
    const b = this.slot(i + 1);
    if (this.jumps[b] === 1) return this.copy(a, out);
    const ax = this.xs[a]!;
    const ay = this.ys[a]!;
    const dx = this.xs[b]! - ax;
    const dy = this.ys[b]! - ay;
    if (dx * dx + dy * dy > TELEPORT_DIST * TELEPORT_DIST) return this.copy(a, out);
    const ta = this.ticks[a]!;
    const t = (tick - ta) / (this.ticks[b]! - ta);
    out.x = ax + dx * t;
    out.y = ay + dy * t;
    out.facing = lerpAngle(this.facings[a]!, this.facings[b]!, t);
    return true;
  }

  latestTick(): number | null {
    return this.count === 0 ? null : this.ticks[this.slot(this.count - 1)]!;
  }

  clear(): void {
    this.head = 0;
    this.count = 0;
  }

  /** Ring index of the i-th sample counted from the oldest. */
  private slot(i: number): number {
    return (this.head + i) % this.ticks.length;
  }

  /** Adds a sample newer than all others, dropping the oldest when full. */
  private append(tick: number, x: number, y: number, facing: number, jump: boolean): void {
    let slot: number;
    if (this.count < this.ticks.length) {
      slot = this.slot(this.count++);
    } else {
      slot = this.head;
      this.head = (this.head + 1) % this.ticks.length;
    }
    this.write(slot, tick, x, y, facing, jump);
  }

  private write(
    slot: number,
    tick: number,
    x: number,
    y: number,
    facing: number,
    jump: boolean,
  ): void {
    this.ticks[slot] = tick;
    this.xs[slot] = x;
    this.ys[slot] = y;
    this.facings[slot] = wrapAngle(facing); // stored wrapped: every read returns [−π, π)
    this.jumps[slot] = jump ? 1 : 0;
  }

  private copy(slot: number, out: Pose2D): true {
    out.x = this.xs[slot]!;
    out.y = this.ys[slot]!;
    out.facing = this.facings[slot]!;
    return true;
  }
}

/**
 * One PoseBuffer per entity key (chef slot, item id).
 *
 * Usage: clear() on every `match:start` (a new match or a rejoin); delete an entity's key when it
 * disappears (a chef leaves, an item lands, leaves flight or is removed).
 */
export class PoseBufferSet<K> {
  private readonly buffers = new Map<K, PoseBuffer>();

  push(key: K, tick: number, pose: Readonly<Pose2D>, jump = false): void {
    let buffer = this.buffers.get(key);
    if (buffer === undefined) {
      buffer = new PoseBuffer();
      this.buffers.set(key, buffer);
    }
    buffer.push(tick, pose, jump);
  }

  /** As PoseBuffer.sample; false for an unknown key. */
  sample(key: K, tick: number, out: Pose2D): boolean {
    const buffer = this.buffers.get(key);
    return buffer !== undefined && buffer.sample(tick, out);
  }

  /** Forgets an entity that has disappeared. */
  delete(key: K): void {
    this.buffers.delete(key);
  }

  keys(): IterableIterator<K> {
    return this.buffers.keys();
  }

  /** Forgets every entity. */
  clear(): void {
    this.buffers.clear();
  }
}
