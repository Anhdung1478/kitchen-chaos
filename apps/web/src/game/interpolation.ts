// Interpolation buffers for remote chefs and flying items (network-protocol.md §5.3): each entity's
// recent poses, timestamped by server tick, read back at a fractional render tick. No
// extrapolation: past the newest sample the newest is held. Pure and DOM-free. The read path
// (sample) does not allocate: it writes into the caller's object.

/** A pose on the floor plane, in tiles; facing in radians. */
export interface Pose2D {
  x: number;
  y: number;
  facing: number;
}

/**
 * Two consecutive samples further apart than this many tiles per tick between them snap instead
 * of sliding (a respawn). The fastest legal motion, a dash at 11 tiles/s, is 0.18 tile per tick.
 */
export const TELEPORT_DIST = 1.5;

const TWO_PI = 2 * Math.PI;

/** An angle wrapped into [−π, π). */
function wrapAngle(a: number): number {
  return a - TWO_PI * Math.floor((a + Math.PI) / TWO_PI);
}

/** From angle a toward angle b (radians) by t ∈ [0, 1], the short way round; the result is in [−π, π). */
export function lerpAngle(a: number, b: number, t: number): number {
  return wrapAngle(a + wrapAngle(b - a) * t);
}

export class PoseBuffer {
  // A ring of samples, oldest at `head`, in strictly increasing tick order.
  private readonly ticks: Float64Array;
  private readonly xs: Float64Array;
  private readonly ys: Float64Array;
  private readonly facings: Float64Array;
  private head = 0;
  private count = 0;

  constructor(capacity = 32) {
    this.ticks = new Float64Array(capacity);
    this.xs = new Float64Array(capacity);
    this.ys = new Float64Array(capacity);
    this.facings = new Float64Array(capacity);
  }

  /** Adds a sample. A tick older than the newest is ignored; the same tick replaces the newest. */
  push(tick: number, pose: Readonly<Pose2D>): void {
    const capacity = this.ticks.length;
    let slot: number;
    if (this.count > 0) {
      const newest = this.slot(this.count - 1);
      const newestTick = this.ticks[newest]!;
      if (tick < newestTick) return;
      if (tick === newestTick) {
        slot = newest;
      } else if (this.count < capacity) {
        slot = this.slot(this.count++);
      } else {
        slot = this.head; // full: overwrite the oldest
        this.head = (this.head + 1) % capacity;
      }
    } else {
      this.head = 0;
      this.count = 1;
      slot = 0;
    }
    this.ticks[slot] = tick;
    this.xs[slot] = pose.x;
    this.ys[slot] = pose.y;
    this.facings[slot] = pose.facing;
  }

  /**
   * Writes the pose at fractional `tick` into `out`; returns false (out untouched) when empty.
   * Before the oldest sample: the oldest. After the newest: the newest. Between a and b: linear in
   * tick for x and y, lerpAngle for facing; but a until b's tick when a and b are more than
   * TELEPORT_DIST × (b.tick − a.tick) apart.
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
    const ax = this.xs[a]!;
    const ay = this.ys[a]!;
    const dx = this.xs[b]! - ax;
    const dy = this.ys[b]! - ay;
    const ta = this.ticks[a]!;
    const span = this.ticks[b]! - ta;
    const limit = TELEPORT_DIST * span;
    if (dx * dx + dy * dy > limit * limit) return this.copy(a, out);
    const t = (tick - ta) / span;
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

  private copy(slot: number, out: Pose2D): true {
    out.x = this.xs[slot]!;
    out.y = this.ys[slot]!;
    out.facing = this.facings[slot]!;
    return true;
  }
}

/** One PoseBuffer per entity key (chef slot, item id). */
export class PoseBufferSet<K> {
  private readonly buffers = new Map<K, PoseBuffer>();

  push(key: K, tick: number, pose: Readonly<Pose2D>): void {
    let buffer = this.buffers.get(key);
    if (buffer === undefined) {
      buffer = new PoseBuffer();
      this.buffers.set(key, buffer);
    }
    buffer.push(tick, pose);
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
}
