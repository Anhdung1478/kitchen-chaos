import { afterEach, describe, expect, it } from "vitest";
import { LEVEL_STREET } from "../game/testing/levels";
import { LiveScene } from "../game/testing/liveScene";
import { seeded } from "../game/testing/matchHarness";
import { JUMP_TICKS, LookClock, MAX_LAG_TICKS, MAX_LEAD_TICKS } from "./lookClock";

const MS_PER_TICK = 1000 / 60;
/** The most two frame rates may differ, in ticks: one frame at 30 a second is 2. */
const FPS_TOLERANCE = 2;

/** The clock after each of `ticks`, one frame of a tick's length apart. */
function follow(clock: LookClock, ticks: readonly number[]): number[] {
  return ticks.map((t, i) => clock.update(t, 5000 + i * MS_PER_TICK));
}

/** `n` ticks from `from`, one after the other. */
function run(from: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => from + i);
}

describe("LookClock", () => {
  it("starts at the runtime's tick, as a jump, and runs with it while it is even", () => {
    const clock = new LookClock();
    expect(clock.update(500.25, 5000)).toBe(500.25);
    expect(clock.jumped).toBe(true);
    expect(clock.update(501.25, 5000 + MS_PER_TICK)).toBeCloseTo(501.25, 9);
    expect(clock.jumped).toBe(false);
  });

  it("stands with a runtime that stands, at most a tick ahead, for as long as that takes", () => {
    const clock = new LookClock();
    const seen = follow(clock, [...run(100, 30), ...Array<number>(600).fill(129)]);
    expect(seen[29]).toBeCloseTo(129, 9);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]!);
    expect(clock.tick).toBeGreaterThanOrEqual(129);
    expect(clock.tick).toBeLessThanOrEqual(129 + MAX_LAG_TICKS);
  });

  it.each([2, 4])("waits, never backwards, when the runtime steps back by %i ticks", (back) => {
    const clock = new LookClock();
    // Tick 200 is drawn, then the runtime says 200 - back and runs on from there.
    const seen = follow(clock, [...run(101, 100), ...run(200 - back, 60)]).slice(99);
    expect(seen[0]).toBeCloseTo(200, 9);
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]!);
      expect(seen[i]! - (199 - back + i)).toBeLessThanOrEqual(MAX_LEAD_TICKS + 1e-9);
    }
    expect(seen[1]).toBeCloseTo(200, 9); // it stands
    expect(clock.tick).toBeCloseTo(200 - back + 59, 1); // and is in time again
    expect(clock.jumped).toBe(false);
  });

  it.each([5, 12, 40])("is set back at once when the runtime steps back by %i ticks", (back) => {
    const clock = new LookClock();
    follow(clock, run(101, 100));
    const now = 5000 + 100 * MS_PER_TICK;
    expect(clock.update(200 - back, now)).toBe(200 - back);
    // Nothing of what lies between was missed: it has been seen already.
    expect(clock.jumped).toBe(false);
    expect(clock.update(201 - back, now + MS_PER_TICK)).toBeCloseTo(201 - back, 9);
  });

  it("is set anew, as a jump, when the runtime is far ahead", () => {
    const clock = new LookClock();
    follow(clock, [100, 101]);
    expect(clock.update(101 + JUMP_TICKS + 2, 6000)).toBe(101 + JUMP_TICKS + 2);
    expect(clock.jumped).toBe(true);
  });

  /** A lookTick by the time in ms: even, but for steps of up to 2 ticks and a stall now and then. */
  function unevenLook(seed: number): (ms: number) => number {
    const random = seeded(seed);
    const steps = Array.from({ length: 4000 }, () => {
      const stall = random() < 0.02 ? 3 + random() * 12 : 0;
      return random() * 2 - stall;
    });
    return (ms) => 1000 + ms * 0.06 + steps[Math.floor(ms / 100)]!; // a new offset ten times a second
  }

  it.each([30, 60, 144])(
    "is never more than a tick behind nor 4 ahead over 5 minutes with stalls, at %i frames a second",
    (fps) => {
      let least = 0;
      let most = 0;
      for (const seed of [1, 2, 3]) {
        const look = unevenLook(seed);
        const clock = new LookClock();
        for (let i = 0; i < 300 * fps; i++) {
          const ms = (i * 1000) / fps;
          const off = clock.update(look(ms), ms) - look(ms);
          least = Math.min(least, off);
          most = Math.max(most, off);
        }
      }
      expect(least).toBeGreaterThanOrEqual(-MAX_LAG_TICKS - 1e-6);
      expect(most).toBeLessThanOrEqual(MAX_LEAD_TICKS + 1e-6);
      expect(most).toBeGreaterThan(3); // the stalls were felt
    },
  );

  it("is the same at 30, 60 and 144 frames a second, to a tenth of a tick on average", () => {
    /** The clock at each sixth of a second: a frame of all three rates. */
    const at = (fps: number): number[] => {
      const look = unevenLook(7);
      const clock = new LookClock();
      const out: number[] = [];
      for (let i = 0; i < 300 * fps; i++) {
        const ms = (i * 1000) / fps;
        clock.update(look(ms), ms);
        if (i % (fps / 6) === 0) out.push(clock.tick);
      }
      return out;
    };
    const base = at(60);
    for (const fps of [30, 144]) {
      const off = at(fps).map((t, i) => Math.abs(t - base[i]!));
      expect(off.reduce((sum, d) => sum + d, 0) / off.length).toBeLessThan(0.1);
      expect(Math.max(...off)).toBeLessThan(FPS_TOLERANCE);
    }
  });

  describe("on a real link with 0 to 2 ticks of jitter", () => {
    let scene: LiveScene;
    afterEach(() => scene.dispose());

    it.each([6, 15])("draws every frame an even step, one-way delay %i ticks", (delay) => {
      scene = new LiveScene({ level: LEVEL_STREET, delay, jitter: 2 });
      scene.until(1200);
      const raw = scene.drawn.map((d) => d.lookTick);
      const smooth = follow(new LookClock(), raw);
      let unevenRaw = 0;
      let worst = 0;
      let off = 0;
      for (let i = 100; i < raw.length; i++) {
        if (Math.abs(raw[i]! - raw[i - 1]! - 1) > 0.25) unevenRaw += 1;
        worst = Math.max(worst, Math.abs(smooth[i]! - smooth[i - 1]! - 1));
        off = Math.max(off, Math.abs(smooth[i]! - raw[i]!));
      }
      expect(unevenRaw / raw.length).toBeGreaterThan(0.1); // or this would prove nothing
      expect(worst).toBeLessThan(0.2);
      expect(off).toBeLessThanOrEqual(MAX_LAG_TICKS);
    });

    it("keeps the fastest walker the rules allow within 0.05 tiles behind and 0.2 ahead", () => {
      let behind = 0;
      let ahead = 0;
      for (const late of [6, 12]) {
        scene = new LiveScene({ level: LEVEL_STREET, delay: 6 });
        const random = seeded(late);
        // 0 to 2 ticks of jitter, and one message in 50 comes `late` ticks later than that.
        Object.defineProperty(scene, "extra", {
          value: () => Math.floor(random() * 3) + (random() < 0.02 ? late : 0),
        });
        scene.until(2400);
        const raw = scene.drawn.map((d) => d.lookTick);
        follow(new LookClock(), raw).forEach((t, i) => {
          const tiles = ((t - raw[i]!) * 3) / 60;
          behind = Math.max(behind, -tiles);
          ahead = Math.max(ahead, tiles);
        });
        if (late === 6) scene.dispose();
      }
      expect(behind).toBeLessThanOrEqual(0.05 + 1e-9);
      expect(ahead).toBeLessThanOrEqual(0.2 + 1e-9);
      expect(ahead).toBeGreaterThan(0.05); // or the late messages would prove nothing
    });
  });
});
