import { describe, expect, it } from "vitest";
import { createMusicScheduler, type MusicScheduler, type ScheduledEvent } from "./scheduler";

/** The scheduler's window, as the sequencer uses it: 25 ms ticks, 150 ms ahead. */
const TICK = 0.025;
const AHEAD = 0.15;
/** Seconds per beat at 108 and 150 BPM, and beats per pass. */
const SPB_NORMAL = 60 / 108;
const SPB_FINAL = 60 / 150;
const PASS = 32;
/** Events in one pass: melody 39, pad 30, bass 32, kick 16, snare 16, hat 32; final adds 96 shakers and 16 kicks. */
const NORMAL_EVENTS = 165;
const FINAL_EVENTS = 165 + 96 + 16;

/** Ticks from `from` to `to` every `step` s and returns everything scheduled, with the tick's time. */
function run(
  s: MusicScheduler,
  from: number,
  to: number,
  step = TICK,
): Array<ScheduledEvent & { now: number }> {
  const out: Array<ScheduledEvent & { now: number }> = [];
  // Integer tick counts, so the tick times themselves do not drift.
  const ticks = Math.round((to - from) / step);
  for (let i = 0; i <= ticks; i++) {
    const now = from + i * step;
    for (const e of s.advance(now, now + AHEAD)) out.push({ ...e, now });
  }
  return out;
}

const key = (e: ScheduledEvent) => `${e.pass}:${e.index}`;
const kicks = (events: ScheduledEvent[]) => events.filter((e) => e.event.kind === "kick");

describe("timing at 108 BPM", () => {
  it("schedules every event at its beat x 60/108, once, within the 150 ms window", () => {
    const s = createMusicScheduler();
    s.start(0);
    const events = run(s, 0, 20);
    for (const e of events) {
      const beat = e.pass * PASS + e.event.beat;
      expect(Math.abs(e.time - beat * SPB_NORMAL)).toBeLessThan(1e-9);
      expect(e.time).toBeGreaterThanOrEqual(e.now);
      expect(e.time).toBeLessThan(e.now + AHEAD);
      expect(Math.abs(e.duration - e.event.length * SPB_NORMAL)).toBeLessThan(1e-9);
      expect(e.final).toBe(false);
    }
    expect(new Set(events.map(key)).size).toBe(events.length);
    expect(events.filter((e) => e.pass === 0)).toHaveLength(NORMAL_EVENTS);
  });

  it("wraps after 32 beats: bar 1 comes again with a pass counter of 1", () => {
    const s = createMusicScheduler();
    s.start(0);
    const events = run(s, 0, 32 * SPB_NORMAL + 0.1);
    const firstOfPass1 = events.find((e) => e.pass === 1);
    expect(firstOfPass1?.event.beat).toBe(0);
    expect(firstOfPass1?.time).toBeCloseTo(32 * SPB_NORMAL, 9);
    expect(
      events.filter((e) => e.pass === 1 && e.event.beat === 0).map((e) => e.event.kind),
    ).toEqual(["pad", "pad", "pad", "bass", "melody", "kick"]);
  });

  it("starts at the given time and does nothing before start()", () => {
    const s = createMusicScheduler();
    expect(s.advance(0, 10)).toEqual([]);
    s.start(2.5);
    const first = s.advance(2.5, 2.5 + AHEAD);
    expect(first.map((e) => e.event.kind)).toEqual(["pad", "pad", "pad", "bass", "melody", "kick"]);
    expect(first.every((e) => e.time === 2.5)).toBe(true);
  });

  it("does not drift: after 1,000 passes the Nth kick is at start + N x 2 beats", () => {
    const s = createMusicScheduler();
    const start = 3.7;
    s.start(start);
    // Ticks every 120 ms (inside the 150 ms window) to keep the test fast.
    const events = kicks(run(s, start, start + 1001 * PASS * SPB_NORMAL, 0.12));
    expect(events.length).toBeGreaterThanOrEqual(1001 * 16);
    events.forEach((e, n) => {
      expect(Math.abs(e.time - (start + n * 2 * SPB_NORMAL))).toBeLessThan(1e-6);
    });
    const last = events.at(-1) as ScheduledEvent;
    expect(last.pass).toBeGreaterThanOrEqual(1000);
  });
});

describe("a late or frozen clock", () => {
  it.each([0.5, 5])("a tick %s s late schedules no past note and keeps the phase", (late) => {
    const s = createMusicScheduler();
    s.start(0);
    const before = run(s, 0, 3);
    const now = 3 + late;
    const after = s.advance(now, now + AHEAD);
    for (const e of after) expect(e.time).toBeGreaterThanOrEqual(now);
    for (const e of after) {
      const beat = e.pass * PASS + e.event.beat;
      expect(Math.abs(e.time - beat * SPB_NORMAL)).toBeLessThan(1e-9);
    }
    // Everything after the gap is the same grid as if nothing had happened.
    const rest = run(s, now + TICK, now + 6);
    const all = [...before, ...after, ...rest];
    expect(new Set(all.map(key)).size).toBe(all.length);
    const firstAfterGap = [...after, ...rest][0] as ScheduledEvent;
    const lastBeforeGap = before.at(-1) as ScheduledEvent;
    expect(firstAfterGap.time).toBeGreaterThanOrEqual(now);
    // The skipped events are exactly those whose time fell inside the gap.
    const skippedBeats = (firstAfterGap.time - lastBeforeGap.time) / SPB_NORMAL;
    expect(skippedBeats).toBeGreaterThan(late / SPB_NORMAL - 1);
  });

  it("a clock that does not move (suspended context) schedules nothing new", () => {
    const s = createMusicScheduler();
    s.start(0);
    run(s, 0, 1);
    const now = 1;
    for (let i = 0; i < 1000; i++) expect(s.advance(now, now + AHEAD)).toEqual([]);
  });
});

describe("tempo glide", () => {
  it("glides linearly from 108 to 150 BPM over 2 s and never past 150", () => {
    const s = createMusicScheduler();
    s.start(0);
    run(s, 0, 4);
    s.setMode("final", 4);
    expect(s.mode).toBe("final");
    expect(s.bpmAt(4)).toBeCloseTo(108, 9);
    expect(s.bpmAt(5)).toBeCloseTo(129, 9);
    expect(s.bpmAt(6)).toBeCloseTo(150, 9);
    let previous = 108;
    for (let t = 4; t <= 9; t += 0.01) {
      const bpm = s.bpmAt(t);
      expect(bpm).toBeLessThanOrEqual(150 + 1e-9);
      expect(bpm).toBeGreaterThanOrEqual(previous - 1e-9);
      previous = bpm;
    }
  });

  it("places events on the integral of the tempo during the glide (beats = area under bpm/60)", () => {
    const s = createMusicScheduler();
    s.start(0);
    run(s, 0, 4);
    s.setMode("final", 4);
    const events = run(s, 4 + TICK, 8);
    const area = (a: number, b: number) => {
      // Simpson's rule over the live tempo, in beats.
      const n = 2000;
      const h = (b - a) / n;
      let sum = s.bpmAt(a) + s.bpmAt(b);
      for (let i = 1; i < n; i++) sum += (i % 2 === 1 ? 4 : 2) * s.bpmAt(a + i * h);
      return (sum * h) / 3 / 60;
    };
    const beatAt4 = 4 / SPB_NORMAL;
    for (const e of events.filter((x) => x.event.kind === "kick")) {
      const beat = e.pass * PASS + e.event.beat;
      expect(Math.abs(beatAt4 + area(4, e.time) - beat)).toBeLessThan(1e-6);
    }
  });

  it("after the glide, kicks are one beat of 60/150 apart, shakers play and the pad opens", () => {
    const s = createMusicScheduler();
    s.start(0);
    run(s, 0, 1);
    s.setMode("final", 1);
    const events = run(s, 1 + TICK, 3 + 2 * PASS * SPB_FINAL);
    const late = kicks(events).filter((e) => e.time > 3.5);
    for (let i = 1; i < late.length; i++) {
      expect((late[i] as ScheduledEvent).time - (late[i - 1] as ScheduledEvent).time).toBeCloseTo(
        SPB_FINAL,
        9,
      );
    }
    const fullPass = events.filter((e) => e.pass === 1);
    expect(fullPass).toHaveLength(FINAL_EVENTS);
    expect(fullPass.every((e) => e.final)).toBe(true);
  });

  it("returns to 108 with setMode('normal'), without the final layers", () => {
    const s = createMusicScheduler();
    s.start(0);
    s.setMode("final", 0);
    run(s, 0, 5);
    s.setMode("normal", 5);
    expect(s.mode).toBe("normal");
    expect(s.bpmAt(6)).toBeCloseTo(129, 9);
    expect(s.bpmAt(7)).toBeCloseTo(108, 9);
    expect(s.bpmAt(60)).toBeCloseTo(108, 9);
    const events = run(s, 5 + TICK, 5 + 3 * PASS * SPB_NORMAL);
    const pass = events.filter((e) => e.pass === 2);
    expect(pass).toHaveLength(NORMAL_EVENTS);
    expect(pass.some((e) => e.final)).toBe(false);
  });

  it("keeps the musical position: beats only move forward across a tempo change", () => {
    const s = createMusicScheduler();
    s.start(0);
    const before = run(s, 0, 7);
    s.setMode("final", 7);
    const after = run(s, 7 + TICK, 12);
    const beats = [...before, ...after].map((e) => e.pass * PASS + e.event.beat);
    for (let i = 1; i < beats.length; i++) {
      expect(beats[i] as number).toBeGreaterThanOrEqual(beats[i - 1] as number);
    }
    expect(
      (after[0] as ScheduledEvent).pass * PASS + (after[0] as ScheduledEvent).event.beat,
    ).toBeGreaterThan(12);
  });

  it("a repeated mode is a no-op (the glide is not restarted)", () => {
    const s = createMusicScheduler();
    s.start(0);
    s.setMode("final", 0);
    s.setMode("final", 1);
    expect(s.bpmAt(2)).toBeCloseTo(150, 9);
  });

  it("a mode set before start() starts at that tempo with no glide", () => {
    const s = createMusicScheduler();
    s.setMode("final", 0);
    s.start(10);
    expect(s.bpmAt(10)).toBe(150);
    const events = kicks(run(s, 10, 12));
    expect((events[1] as ScheduledEvent).time - (events[0] as ScheduledEvent).time).toBeCloseTo(
      SPB_FINAL,
      9,
    );
  });

  it("schedules no (pass, event) twice and leaves no gap across wraps and quick tempo changes", () => {
    const s = createMusicScheduler();
    s.start(0);
    const seen: ScheduledEvent[] = [];
    // Tempo changes at these times (two of them inside one tick), over three passes.
    const changes: Array<[number, "normal" | "final"]> = [
      [5, "final"],
      [5.01, "normal"],
      [5.02, "final"],
      [16.9, "normal"],
      [17.0, "final"],
      [30.3, "normal"],
      [31.1, "final"],
    ];
    const end = 52;
    for (let i = 0; i * TICK <= end; i++) {
      const now = i * TICK;
      for (const [at, mode] of changes) if (at >= now - TICK && at < now) s.setMode(mode, at);
      seen.push(...s.advance(now, now + AHEAD));
    }
    expect(new Set(seen.map(key)).size).toBe(seen.length);
    // Every event that is not final-only appears, in order, with times that never go backwards.
    const core = seen.filter(
      (e) =>
        !(e.event.kind === "hat" && e.event.beat % 1 !== 0.5) &&
        !(e.event.kind === "kick" && e.event.beat % 2 === 1),
    );
    const passes = Math.max(...core.map((e) => e.pass));
    for (let p = 0; p < passes; p++) {
      expect(core.filter((e) => e.pass === p)).toHaveLength(NORMAL_EVENTS);
    }
    for (let i = 1; i < seen.length; i++) {
      expect((seen[i] as ScheduledEvent).time).toBeGreaterThanOrEqual(
        (seen[i - 1] as ScheduledEvent).time - 1e-9,
      );
    }
  });
});
