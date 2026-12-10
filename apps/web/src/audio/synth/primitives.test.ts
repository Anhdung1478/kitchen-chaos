import { afterEach, describe, expect, it } from "vitest";
import { oneShotRegistry } from "../engine";
import type { OneShotName, OneShotSynth } from "../types";
import {
  filtersOf,
  layersOf,
  oscillatorsOf,
  noiseSourcesOf,
  playSound,
} from "../testing/sound-rules";
import { jitter, midiToHz, noiseBurst, tone } from "./primitives";

const saved = { ...oneShotRegistry };
afterEach(() => {
  for (const key of Object.keys(oneShotRegistry)) delete oneShotRegistry[key as OneShotName];
  Object.assign(oneShotRegistry, saved);
});

function use(synth: OneShotSynth): void {
  oneShotRegistry.footstep = synth;
}

describe("jitter and midiToHz", () => {
  it("maps the random range onto centre x (1 +- spread)", () => {
    expect(jitter(() => 0, 100, 0.1)).toBeCloseTo(90, 9);
    expect(jitter(() => 0.5, 100, 0.1)).toBe(100);
    expect(jitter(() => 0.999999, 100, 0.1)).toBeCloseTo(110, 3);
    expect(jitter(() => 0.999999, 100, 0.1)).toBeLessThan(110);
  });

  it("converts MIDI notes to Hz", () => {
    expect(midiToHz(69)).toBe(440);
    expect(midiToHz(81)).toBeCloseTo(880, 9);
    expect(midiToHz(60)).toBeCloseTo(261.6256, 3);
  });
});

describe("tone", () => {
  it("honours `at` in seconds: source and envelope start at t0 + at", async () => {
    use((v) => tone(v, { type: "sine", from: 440, at: 0.05, decayMs: 40, peak: 0.5 }));
    const s = await playSound("footstep");
    const osc = oscillatorsOf(s)[0];
    expect(osc?.startedAt).toBeCloseTo(s.t0 + 0.05, 9);
    expect(layersOf(s)[0]?.gain.events[0]?.time).toBeCloseTo(s.t0 + 0.05, 9);
    expect(osc?.stoppedAt).toBeCloseTo(s.t0 + 0.05 + 0.003 + 0.04 + 0.015, 9);
  });

  it("raises a short attack to 3 ms and sweeps the frequency from the anchor", async () => {
    use((v) =>
      tone(v, { type: "sine", from: 400, to: 800, sweepMs: 30, attackMs: 1, decayMs: 40, peak: 1 }),
    );
    const s = await playSound("footstep");
    const events = layersOf(s)[0]?.gain.events ?? [];
    expect((events[1]?.time as number) - (events[0]?.time as number)).toBeCloseTo(0.003, 9);
    const f = oscillatorsOf(s)[0]?.frequency.events ?? [];
    expect(f.map((e) => e.type)).toEqual(["setValueAtTime", "exponentialRampToValueAtTime"]);
    expect(f[1]).toMatchObject({ value: 800, time: s.t0 + 0.03 });
  });

  it("routes through a lowpass when asked, clamped to 20 kHz", async () => {
    use((v) => tone(v, { type: "triangle", from: 440, lowpass: 30000, decayMs: 40, peak: 0.5 }));
    const s = await playSound("footstep");
    const lp = filtersOf(s)[0];
    expect(lp?.type).toBe("lowpass");
    expect(lp?.frequency.value).toBe(20000);
    expect(oscillatorsOf(s)[0]?.connections[0]).toBe(lp);
    expect(lp?.connections[0]).toBe(layersOf(s)[0]);
  });

  it("two tones on one voice keep separate layer gains", async () => {
    use((v) => {
      tone(v, { type: "sine", from: 300, decayMs: 40, peak: 0.4 });
      tone(v, { type: "sine", from: 600, decayMs: 80, peak: 0.2 });
    });
    const layers = layersOf(await playSound("footstep"));
    expect(layers).toHaveLength(2);
  });
});

describe("noiseBurst", () => {
  it("honours `at` in seconds: source and envelope start at t0 + at", async () => {
    use((v) =>
      noiseBurst(v, {
        kind: "white",
        at: 0.07,
        decayMs: 30,
        peak: 0.3,
        filter: [{ type: "lowpass", from: 2000 }],
      }),
    );
    const s = await playSound("footstep");
    const src = noiseSourcesOf(s)[0];
    expect(src?.startedAt).toBeCloseTo(s.t0 + 0.07, 9);
    expect(layersOf(s)[0]?.gain.events[0]?.time).toBeCloseTo(s.t0 + 0.07, 9);
  });

  it("chains filters in order and sweeps the one that asks", async () => {
    use((v) =>
      noiseBurst(v, {
        kind: "pink",
        decayMs: 100,
        peak: 0.3,
        filter: [
          { type: "highpass", from: 500 },
          { type: "bandpass", from: 700, to: 2200, sweepMs: 140, q: 2 },
        ],
      }),
    );
    const s = await playSound("footstep");
    const [hp, bp] = filtersOf(s);
    expect(noiseSourcesOf(s)[0]?.connections[0]).toBe(hp);
    expect(hp?.connections[0]).toBe(bp);
    expect(bp?.Q.value).toBe(2);
    expect(bp?.frequency.events[1]).toMatchObject({ value: 2200, time: s.t0 + 0.14 });
  });
});
