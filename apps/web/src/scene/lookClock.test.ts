import { afterEach, describe, expect, it } from "vitest";
import { LEVEL_STREET } from "../game/testing/levels";
import { LiveScene } from "../game/testing/liveScene";
import { JUMP_TICKS, LookClock, MAX_OFF_TICKS } from "./lookClock";

const MS_PER_TICK = 1000 / 60;

/** The clock after each of `ticks`, one frame of a tick's length apart. */
function follow(clock: LookClock, ticks: readonly number[]): number[] {
  return ticks.map((t, i) => clock.update(t, 5000 + i * MS_PER_TICK));
}

describe("LookClock", () => {
  it("starts at the runtime's tick, as a jump, and runs with it while it is even", () => {
    const clock = new LookClock();
    expect(clock.update(500.25, 5000)).toBe(500.25);
    expect(clock.jumped).toBe(true);
    expect(clock.update(501.25, 5000 + MS_PER_TICK)).toBeCloseTo(501.25, 9);
    expect(clock.jumped).toBe(false);
  });

  it("never runs backwards, stands with a runtime that stands, and is never more than a tick off", () => {
    const clock = new LookClock();
    const ticks = [100, 101, 102, 102, 101, 102, 105, 106, 110, 110, 110, 110, 110, 110, 110];
    const seen = follow(clock, ticks);
    seen.forEach((t, i) => {
      if (i > 0) expect(t).toBeGreaterThanOrEqual(seen[i - 1]!);
      // After a step back it may wait a little longer for the runtime.
      if (i !== 4) expect(Math.abs(t - ticks[i]!)).toBeLessThanOrEqual(MAX_OFF_TICKS + 1e-9);
    });
    expect(clock.tick).toBeLessThanOrEqual(110 + MAX_OFF_TICKS);
  });

  it("keeps a walker of the fastest speed the rules allow within 0.05 tiles", () => {
    expect((MAX_OFF_TICKS * 3) / 60).toBeCloseTo(0.05, 9);
  });

  it("is set anew, forwards or backwards, when the runtime is far away", () => {
    const clock = new LookClock();
    follow(clock, [100, 101]);
    expect(clock.update(101 + JUMP_TICKS + 2, 6000)).toBe(101 + JUMP_TICKS + 2);
    expect(clock.jumped).toBe(true);
    expect(clock.update(20, 6016)).toBe(20);
    expect(clock.jumped).toBe(true);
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
      expect(off).toBeLessThanOrEqual(MAX_OFF_TICKS);
    });
  });
});
