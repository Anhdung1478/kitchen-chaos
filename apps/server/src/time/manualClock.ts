import type { Clock, TimerHandle } from "./clock.js";

interface Entry {
  id: number;
  due: number;
  seq: number;
  fn: () => void;
  interval: number | null;
}

export class ManualClock implements Clock {
  private current: number;
  private nextId = 1;
  private nextSeq = 1;
  private readonly timers = new Map<number, Entry>();

  constructor(startMs: number = Date.UTC(2026, 0, 1)) {
    this.current = startMs;
  }

  now(): number {
    return this.current;
  }

  setTimeout(fn: () => void, ms: number): TimerHandle {
    return this.add(fn, ms, null);
  }

  setInterval(fn: () => void, ms: number): TimerHandle {
    return this.add(fn, ms, Math.max(1, ms));
  }

  clearTimeout(handle: TimerHandle): void {
    this.timers.delete(handle.id);
  }

  clearInterval(handle: TimerHandle): void {
    this.timers.delete(handle.id);
  }

  pendingTimers(): number {
    return this.timers.size;
  }

  advance(ms: number): void {
    const target = this.current + ms;
    for (let e = this.takeDue(target); e; e = this.takeDue(target)) {
      e.fn();
    }
    this.current = target;
  }

  async advanceAsync(ms: number): Promise<void> {
    const target = this.current + ms;
    for (let e = this.takeDue(target); e; e = this.takeDue(target)) {
      e.fn();
      await new Promise<void>((r) => setImmediate(r));
    }
    this.current = target;
  }

  private add(fn: () => void, ms: number, interval: number | null): TimerHandle {
    const id = this.nextId++;
    this.timers.set(id, {
      id,
      due: this.current + Math.max(0, ms),
      seq: this.nextSeq++,
      fn,
      interval,
    });
    return { id };
  }

  /** Removes/reschedules the earliest timer due at or before target and sets now() to its due time. */
  private takeDue(target: number): Entry | undefined {
    let best: Entry | undefined;
    for (const e of this.timers.values()) {
      if (e.due > target) continue;
      if (!best || e.due < best.due || (e.due === best.due && e.seq < best.seq)) best = e;
    }
    if (!best) return undefined;
    this.current = Math.max(this.current, best.due);
    if (best.interval === null) {
      this.timers.delete(best.id);
    } else {
      best.due += best.interval;
      best.seq = this.nextSeq++;
    }
    return best;
  }
}
