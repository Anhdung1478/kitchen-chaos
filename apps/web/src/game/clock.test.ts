import { describe, expect, it } from "vitest";
import { INTERP_DELAY_TICKS, LAG_AFTER_MS, TickClock } from "./clock";

// Scripted network: the server sends tick TICK_BASE + 3k at server time 50k ms; it reaches the
// client at local time LOCAL_BASE + 50k + delay. One-way latency cannot be observed without a
// ping, so the "true" tick the clock should report is the server tick as seen through the
// smallest delay: TICK_BASE + (local − LOCAL_BASE − delay) × 0.06.
const TICK_BASE = 600;
const LOCAL_BASE = 10_000;
const SNAPSHOT_MS = 50;
const FRAME_MS = 16;

interface Arrival {
  tick: number;
  at: number;
}

function snapshotTick(k: number): number {
  return TICK_BASE + 3 * k;
}

function trueTick(localMs: number, delayMs: number): number {
  return TICK_BASE + (localMs - LOCAL_BASE - delayMs) * 0.06;
}

/** Snapshots k = from … to − 1, each arriving `delay(k)` ms after it was sent. */
function stream(from: number, to: number, delay: (k: number) => number): Arrival[] {
  const out: Arrival[] = [];
  for (let k = from; k < to; k++) {
    out.push({ tick: snapshotTick(k), at: LOCAL_BASE + k * SNAPSHOT_MS + delay(k) });
  }
  return out;
}

/** Socket.IO delivers in order: a snapshot cannot arrive before the one sent ahead of it. */
function ordered(arrivals: readonly Arrival[]): Arrival[] {
  let last = -Infinity;
  return arrivals.map((a) => {
    last = Math.max(last, a.at);
    return { tick: a.tick, at: last };
  });
}

/**
 * Feeds the arrivals in time order and reads the clock once per frame from `fromMs` to `toMs`.
 * Arrivals at or before a frame's time are delivered before that frame's read.
 */
function run(
  clock: TickClock,
  arrivals: readonly Arrival[],
  fromMs: number,
  toMs: number,
  onFrame: (nowMs: number, tick: number) => void = () => {},
  frameMs = FRAME_MS,
): void {
  const sorted = [...arrivals].sort((a, b) => a.at - b.at);
  let next = 0;
  for (let now = fromMs; now <= toMs; now += frameMs) {
    while (next < sorted.length && sorted[next]!.at <= now) {
      const a = sorted[next]!;
      clock.onSnapshot(a.tick, a.at);
      next++;
    }
    onFrame(now, clock.serverTick(now));
  }
}

/** Seeded pseudo-random numbers in [0, 1) (mulberry32). */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function expectNonDecreasing(values: readonly number[]): void {
  for (let i = 1; i < values.length; i++) {
    expect(values[i]!).toBeGreaterThanOrEqual(values[i - 1]!);
  }
}

describe("clock constants", () => {
  it("draws remote entities 6 ticks (100 ms) in the past and flags lag after 500 ms", () => {
    expect(INTERP_DELAY_TICKS).toBe(6);
    expect(LAG_AFTER_MS).toBe(500);
  });
});

describe("TickClock", () => {
  it("is not ready, reports 0 and an infinite gap before the first snapshot", () => {
    const clock = new TickClock();
    expect(clock.isReady()).toBe(false);
    expect(clock.msSinceSnapshot(1234)).toBe(Infinity);
    expect(clock.serverTick(1234)).toBe(0);
    clock.onSnapshot(90, 1000);
    expect(clock.isReady()).toBe(true);
    expect(clock.serverTick(1000)).toBeCloseTo(90, 9);
  });

  it("steady 50 ms snapshots with a 40 ms delay: within 0.5 tick after 1 s, renderTick exactly 6 less", () => {
    const clock = new TickClock();
    const delay = 40;
    run(
      clock,
      stream(0, 21, () => delay),
      LOCAL_BASE,
      LOCAL_BASE + 1000,
    );
    const now = LOCAL_BASE + 1000 + 10;
    const server = clock.serverTick(now);
    expect(Math.abs(server - trueTick(now, delay))).toBeLessThan(0.5);
    expect(clock.renderTick(now)).toBe(server - INTERP_DELAY_TICKS);
  });

  it("follows a delay that rises from 40 ms to 140 ms within 3 s (within 1 tick)", () => {
    const clock = new TickClock();
    const switchK = 40; // 2 s of 40 ms delay, then 140 ms from then on
    const delay = (k: number): number => (k < switchK ? 40 : 140);
    const switchAt = LOCAL_BASE + switchK * SNAPSHOT_MS;
    const ticks: number[] = [];
    run(clock, stream(0, 140, delay), LOCAL_BASE, switchAt + 5000, (now, tick) => {
      ticks.push(tick);
      if (now >= switchAt + 3000) {
        expect(Math.abs(tick - trueTick(now, 140))).toBeLessThan(1);
      }
    });
    expectNonDecreasing(ticks);
  });

  it("never runs backwards through a 600 ms stall followed by 12 snapshots within 5 ms", () => {
    const clock = new TickClock();
    const stallFrom = 20; // snapshots 20…31 are held back, then delivered 0.4 ms apart
    const stallEnd = LOCAL_BASE + stallFrom * SNAPSHOT_MS + 40 + 600;
    const arrivals = ordered(
      stream(0, 60, () => 40).map((a, k) =>
        k >= stallFrom && k < stallFrom + 12
          ? { tick: a.tick, at: stallEnd + (k - stallFrom) * 0.4 }
          : a,
      ),
    );
    const ticks: number[] = [];
    run(clock, arrivals, LOCAL_BASE, LOCAL_BASE + 3000, (_now, tick) => ticks.push(tick));
    expectNonDecreasing(ticks);
    // The burst of late snapshots did not drag the estimate back: it is still on time.
    const now = LOCAL_BASE + 3000 + 5;
    expect(Math.abs(clock.serverTick(now) - trueTick(now, 40))).toBeLessThan(0.5);
  });

  it("keeps time through a 300 ms stall and its burst, without slowing or speeding up", () => {
    const clock = new TickClock();
    const stallFrom = 30;
    const stallEnd = LOCAL_BASE + stallFrom * SNAPSHOT_MS + 40 + 300;
    const arrivals = ordered(
      stream(0, 80, () => 40).map((a, k) =>
        k >= stallFrom && k < stallFrom + 6 ? { tick: a.tick, at: stallEnd + (k - stallFrom) } : a,
      ),
    );
    const ticks: number[] = [];
    run(clock, arrivals, LOCAL_BASE, LOCAL_BASE + 4000, (now, tick) => {
      ticks.push(tick);
      if (now >= LOCAL_BASE + 200) {
        expect(Math.abs(tick - trueTick(now, 40))).toBeLessThan(0.5);
      }
    });
    expectNonDecreasing(ticks);
  });

  it("stays within 1 tick and moves smoothly under seeded jitter (40–100 ms delays)", () => {
    const clock = new TickClock();
    const random = seeded(12345);
    const delays = Array.from({ length: 400 }, () => 40 + random() * 60);
    const ticks: number[] = [];
    run(
      clock,
      stream(0, 400, (k) => delays[k]!),
      LOCAL_BASE,
      LOCAL_BASE + 20_000,
      (now, tick) => {
        ticks.push(tick);
        if (now >= LOCAL_BASE + 2000) {
          expect(Math.abs(tick - trueTick(now, 40))).toBeLessThan(1);
        }
      },
    );
    expectNonDecreasing(ticks);
    // Once settled, a 16 ms frame advances the clock by about 0.96 tick, never by a large jump.
    const settled = ticks.slice(Math.ceil(2000 / FRAME_MS));
    for (let i = 1; i < settled.length; i++) {
      const step = settled[i]! - settled[i - 1]!;
      expect(step).toBeGreaterThan(0.5);
      expect(step).toBeLessThan(1.5);
    }
  });

  it("recovers from a 10 s pause at once, without a fast-forward afterwards", () => {
    for (const deliverBacklog of [false, true]) {
      const clock = new TickClock();
      const pauseFromK = 40; // 2 s of play, then 10 s in which nothing is processed
      const resumeAt = LOCAL_BASE + pauseFromK * SNAPSHOT_MS + 10_000;
      const resumeK = pauseFromK + 200;
      const backlog = deliverBacklog
        ? stream(pauseFromK, resumeK, () => 40).map((a, i) => ({
            tick: a.tick,
            at: resumeAt + i * 0.01,
          }))
        : [];
      const arrivals = [
        ...stream(0, pauseFromK, () => 40),
        ...backlog,
        ...stream(resumeK, resumeK + 60, () => 40),
      ];
      run(clock, arrivals, LOCAL_BASE, LOCAL_BASE + pauseFromK * SNAPSHOT_MS);
      const ticks: number[] = [];
      run(
        clock,
        arrivals.filter((a) => a.at > LOCAL_BASE + pauseFromK * SNAPSHOT_MS),
        resumeAt + 50,
        resumeAt + 2000,
        (now, tick) => {
          ticks.push(tick);
          expect(Math.abs(tick - trueTick(now, 40))).toBeLessThan(0.5);
        },
      );
      expectNonDecreasing(ticks);
      for (let i = 1; i < ticks.length; i++) {
        expect(ticks[i]! - ticks[i - 1]!).toBeLessThan(1.1);
      }
    }
  });

  it("stays on time when a 10 s backlog drains over 100–300 ms of local time", () => {
    for (const drainMsPerSnapshot of [0.5, 1, 1.5]) {
      const clock = new TickClock();
      const pauseFromK = 40;
      const pauseStart = LOCAL_BASE + pauseFromK * SNAPSHOT_MS;
      const resumeAt = pauseStart + 10_000;
      // The stream is ordered: everything sent from the pause on waits behind the backlog, which
      // drains at drainMsPerSnapshot until it catches up with live snapshots (40 ms delay).
      const arrivals = [
        ...stream(0, pauseFromK, () => 40),
        ...stream(pauseFromK, pauseFromK + 300, () => 40).map((a, i) => ({
          tick: a.tick,
          at: Math.max(resumeAt + i * drainMsPerSnapshot, a.at),
        })),
      ];
      // The backlog catches up after about 100, 200 and 300 ms respectively.
      run(clock, arrivals, LOCAL_BASE, pauseStart);
      const ticks: number[] = [];
      run(
        clock,
        arrivals.filter((a) => a.at > pauseStart),
        resumeAt + 1,
        resumeAt + 3000,
        (now, tick) => {
          ticks.push(tick);
          expect(Math.abs(tick - trueTick(now, 40))).toBeLessThan(0.5);
        },
      );
      expectNonDecreasing(ticks);
      for (let i = 1; i < ticks.length; i++) {
        expect(ticks[i]! - ticks[i - 1]!).toBeLessThan(1.1);
      }
    }
  });

  it("a backward error of 120 ticks (2 s more delay) stands time still for 2 s in all, never backwards", () => {
    const clock = new TickClock();
    // 2 s on time, then every snapshot arrives 2040 ms after it was sent. The window (2 s) must
    // fill with late samples first (at +6 s); then the drop is slewed at most 3 ticks per 50 ms,
    // which is exactly real time, so the clock stands still instead of running backwards. It
    // cannot slow down any other way, so the 120 lost ticks are 2 s of standing still in all
    // (counted below in 16 ms frames that advance less than a tenth of real time).
    const arrivals = stream(0, 300, (k) => (k < 40 ? 40 : 2040));
    let stillMs = 0;
    let previous = -Infinity;
    const ticks: number[] = [];
    run(clock, arrivals, LOCAL_BASE, LOCAL_BASE + 15_000, (now, tick) => {
      if (now > LOCAL_BASE + 100 && tick - previous < 0.1 * FRAME_MS * 0.06) {
        stillMs += FRAME_MS;
        expect(now).toBeGreaterThanOrEqual(LOCAL_BASE + 5990); // not before the window turns
      }
      if (now >= LOCAL_BASE + 10_000) {
        expect(Math.abs(tick - trueTick(now, 2040))).toBeLessThan(0.5);
      }
      previous = tick;
      ticks.push(tick);
    });
    expect(stillMs).toBeGreaterThan(1700);
    expect(stillMs).toBeLessThanOrEqual(2000);
    expectNonDecreasing(ticks);
  });

  it("reads a new match's timeline within one snapshot, with or without reset()", () => {
    for (const explicitReset of [false, true]) {
      const clock = new TickClock();
      // A 5-minute match: 6000 snapshots up to tick 18 000.
      for (let k = 0; k < 6000; k++) clock.onSnapshot(3 * k, LOCAL_BASE + k * SNAPSHOT_MS + 40);
      const end = LOCAL_BASE + 6000 * SNAPSHOT_MS;
      expect(clock.serverTick(end)).toBeGreaterThan(17_990);
      if (explicitReset) clock.reset();
      const at = end + 20_000; // the next match starts after a lobby
      clock.onSnapshot(3, at);
      expect(clock.serverTick(at)).toBeCloseTo(3, 9);
      expect(clock.serverTick(at + 100)).toBeCloseTo(9, 9);
      expect(clock.renderTick(at + 100)).toBeCloseTo(3, 9);
    }
  });

  it("corrects slow drift (client clock 0.1 % fast) to within 0.5 tick over 60 s", () => {
    const clock = new TickClock();
    const scale = 1.001; // local ms per real ms
    const arrivals = stream(0, 1200, () => 40).map((a) => ({
      tick: a.tick,
      at: LOCAL_BASE + (a.at - LOCAL_BASE) * scale,
    }));
    const ticks: number[] = [];
    run(clock, arrivals, LOCAL_BASE, LOCAL_BASE + 60_000, (now, tick) => {
      ticks.push(tick);
      const realMs = LOCAL_BASE + (now - LOCAL_BASE) / scale;
      if (now >= LOCAL_BASE + 1000) {
        expect(Math.abs(tick - trueTick(realMs, 40))).toBeLessThan(0.5);
      }
    });
    expectNonDecreasing(ticks);
  });

  it("is unaffected by reordered and duplicated snapshots", () => {
    const clock = new TickClock();
    const arrivals: Arrival[] = [];
    for (const a of stream(0, 200, () => 40)) {
      const k = (a.tick - TICK_BASE) / 3;
      if (k % 7 === 3) arrivals.push({ tick: a.tick, at: a.at + 25 }); // duplicate, 25 ms late
      // swap each 11th pair: snapshot k arrives just after snapshot k + 1
      arrivals.push(k % 11 === 5 ? { tick: a.tick, at: a.at + 51 } : a);
    }
    const ticks: number[] = [];
    run(clock, arrivals, LOCAL_BASE, LOCAL_BASE + 10_000, (now, tick) => {
      ticks.push(tick);
      if (now >= LOCAL_BASE + 200) {
        expect(Math.abs(tick - trueTick(now, 40))).toBeLessThan(0.5);
      }
    });
    expectNonDecreasing(ticks);
  });

  it("adopts a jump of +600 ticks (rejoin) on the next snapshot", () => {
    const clock = new TickClock();
    run(
      clock,
      stream(0, 40, () => 40),
      LOCAL_BASE,
      LOCAL_BASE + 2000,
    );
    const at = LOCAL_BASE + 40 * SNAPSHOT_MS + 40;
    clock.onSnapshot(snapshotTick(40) + 600, at);
    expect(Math.abs(clock.serverTick(at) - (snapshotTick(40) + 600))).toBeLessThan(0.5);
  });

  it("slews instead of jumping when the error is within snapTicks", () => {
    const clock = new TickClock({ snapTicks: 1000 });
    run(
      clock,
      stream(0, 40, () => 40),
      LOCAL_BASE,
      LOCAL_BASE + 2000,
    );
    const at = LOCAL_BASE + 40 * SNAPSHOT_MS + 40;
    const before = clock.serverTick(at);
    clock.onSnapshot(snapshotTick(40) + 600, at);
    // 10 % of the 600-tick error is taken on this snapshot.
    expect(clock.serverTick(at) - before).toBeCloseTo(60, 6);
  });

  it("holds time still rather than going backwards when the estimate drops by more than snapTicks", () => {
    const clock = new TickClock({ windowSize: 4 });
    // 1 s on time, then every snapshot arrives 1 s late: the offset drops by 60 ticks (> 30).
    const arrivals = stream(0, 120, (k) => (k < 20 ? 40 : 1040));
    const ticks: number[] = [];
    run(clock, arrivals, LOCAL_BASE, LOCAL_BASE + 6000, (_now, tick) => ticks.push(tick));
    expectNonDecreasing(ticks);
    // In the end it settles on the new delay.
    const now = LOCAL_BASE + 6000;
    expect(Math.abs(clock.serverTick(now) - trueTick(now, 1040))).toBeLessThan(0.5);
  });

  it("never returns less than its previous value, when the offset falls or time is read out of order", () => {
    const clock = new TickClock({ windowSize: 1 });
    clock.onSnapshot(100, 0);
    const before = clock.serverTick(49.9); // 102.994
    clock.onSnapshot(100, 50); // a late duplicate: the offset falls by 0.3 tick
    expect(clock.serverTick(50)).toBe(before);
    expect(clock.serverTick(10)).toBe(before);
    expect(clock.serverTick(100)).toBeCloseTo(100 + 100 * 0.06 - 0.3, 9);
  });

  it("msSinceSnapshot passes 500 ms 500 ms after the last snapshot", () => {
    const clock = new TickClock();
    clock.onSnapshot(300, 5000);
    expect(clock.msSinceSnapshot(5000)).toBe(0);
    expect(clock.msSinceSnapshot(5499)).toBeLessThan(LAG_AFTER_MS);
    expect(clock.msSinceSnapshot(5500)).toBeGreaterThanOrEqual(LAG_AFTER_MS);
  });

  it("reset forgets everything, so a new match may start from a lower tick", () => {
    const clock = new TickClock();
    run(
      clock,
      stream(0, 40, () => 40),
      LOCAL_BASE,
      LOCAL_BASE + 2000,
    );
    clock.reset();
    expect(clock.isReady()).toBe(false);
    expect(clock.msSinceSnapshot(LOCAL_BASE + 3000)).toBe(Infinity);
    clock.onSnapshot(0, LOCAL_BASE + 3000);
    expect(clock.serverTick(LOCAL_BASE + 3000)).toBeCloseTo(0, 9);
    expect(clock.serverTick(LOCAL_BASE + 3100)).toBeCloseTo(6, 9);
  });
});
