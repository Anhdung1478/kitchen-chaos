// Server-tick clock, estimated from snapshot arrival times (network-protocol.md §5.3, §5.5).
// There is no ping, so one-way latency cannot be measured: the clock reports the server's tick as
// seen through the least-delayed recent snapshot. Pure and DOM-free: every time is passed in by the
// caller as a monotonic local clock reading in milliseconds (like performance.now()).
import { INTERPOLATION_DELAY_MS, SNAPSHOT_RATE, TICK_RATE } from "@kc/shared";

/** Remote chefs and flying items are drawn this many ticks in the past. */
export const INTERP_DELAY_TICKS = (INTERPOLATION_DELAY_MS * TICK_RATE) / 1000; // 6
/** No snapshot for this long: the connection badge turns yellow. */
export const LAG_AFTER_MS = 500;

const TICKS_PER_MS = TICK_RATE / 1000;
/** Share of the gap between the used offset and the target taken per snapshot interval. */
const SLEW = 0.1;
const SNAPSHOT_INTERVAL_MS = 1000 / SNAPSHOT_RATE; // 50

export class TickClock {
  /** Ring of the last `windowSize` offset samples (tick − nowMs × 0.06). */
  private readonly samples: Float64Array;
  private readonly snapTicks: number;
  private sampleCount = 0;
  private nextSample = 0;
  /** The offset in use: serverTick(nowMs) = nowMs × 0.06 + offset. */
  private offset = 0;
  private ready = false;
  private lastArrivalMs = 0;
  /** The last value serverTick returned; it never returns less. */
  private floor = -Infinity;

  constructor(opts?: { windowSize?: number /* 40 samples = 2 s */; snapTicks?: number /* 30 */ }) {
    this.samples = new Float64Array(opts?.windowSize ?? 40);
    this.snapTicks = opts?.snapTicks ?? 30;
  }

  /** A snapshot for server `tick` arrived at local time `nowMs`. */
  onSnapshot(tick: number, nowMs: number): void {
    this.samples[this.nextSample] = tick - nowMs * TICKS_PER_MS;
    this.nextSample = (this.nextSample + 1) % this.samples.length;
    if (this.sampleCount < this.samples.length) this.sampleCount++;

    // Target: the least-delayed arrival in the window, i.e. the largest offset.
    let target = -Infinity;
    for (let i = 0; i < this.sampleCount; i++) {
      const s = this.samples[i]!;
      if (s > target) target = s;
    }
    if (!this.ready || target - this.offset > this.snapTicks) {
      // First snapshot, or far ahead of us (a rejoin): adopt at once.
      this.offset = target;
    } else {
      // Slew: 10 % of the gap per nominal snapshot interval of local time, the gap counted as at
      // most snapTicks. A backlog delivered in one burst (after a stall or a frozen tab) spans
      // almost no local time, so its stale samples cannot drag the offset down before the burst's
      // freshest sample arrives. A large drop is slewed, not snapped: serverTick's floor would
      // hold time still through a snap down anyway.
      const elapsedMs = Math.max(0, nowMs - this.lastArrivalMs);
      const share = 1 - (1 - SLEW) ** (elapsedMs / SNAPSHOT_INTERVAL_MS);
      const gap = Math.max(target - this.offset, -this.snapTicks);
      this.offset += gap * share;
    }
    this.lastArrivalMs = nowMs;
    this.ready = true;
  }

  /** The estimated server tick (fractional) at local time `nowMs`; 0 before the first snapshot. Never lower than the value returned by the previous call. */
  serverTick(nowMs: number): number {
    if (!this.ready) return 0;
    const tick = Math.max(nowMs * TICKS_PER_MS + this.offset, this.floor);
    this.floor = tick;
    return tick;
  }

  /** The tick at which remote entities are drawn: serverTick − INTERP_DELAY_TICKS. */
  renderTick(nowMs: number): number {
    return this.serverTick(nowMs) - INTERP_DELAY_TICKS;
  }

  /** Milliseconds since the last snapshot arrived; Infinity before the first snapshot. */
  msSinceSnapshot(nowMs: number): number {
    return this.ready ? nowMs - this.lastArrivalMs : Infinity;
  }

  isReady(): boolean {
    return this.ready;
  }

  /** Forget everything (a new match, whose ticks start again from 0). */
  reset(): void {
    this.sampleCount = 0;
    this.nextSample = 0;
    this.offset = 0;
    this.ready = false;
    this.lastArrivalMs = 0;
    this.floor = -Infinity;
  }
}
