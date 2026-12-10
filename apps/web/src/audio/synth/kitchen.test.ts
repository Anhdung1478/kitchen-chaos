import { describe, expect, it } from "vitest";
import type { OneShotName } from "../types";
import { FakeBiquadFilterNode, FakeBufferSourceNode } from "../testing/fake-audio-context";
import {
  expectSoundRules,
  frequencyLog,
  layerOfSource,
  layersOf,
  noiseSourcesOf,
  oscillatorsOf,
  peakOf,
  playSound,
  seededRandom,
  soundEventLog,
} from "../testing/sound-rules";

/** name, stated length in s, exact node count (the voice's out and gate included) */
const SOUNDS: Array<[OneShotName, number, number]> = [
  ["chopDone", 0.245, 15],
  ["cookDone", 0.478, 8],
  ["washDone", 0.178, 9],
  ["burnWarning", 0.365, 14],
  ["burnt", 0.32, 8],
  ["fireStart", 0.367, 10],
  ["fireOut", 0.505, 8],
];

/** Sounds whose recipe has random jitter. */
const JITTERED: OneShotName[] = ["chopDone", "washDone", "fireStart"];

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

describe.each(SOUNDS)("%s", (name, seconds, nodeCount) => {
  it("obeys every sound rule", async () => {
    await expectSoundRules(name, { nodes: nodeCount, maxSeconds: seconds + 0.03 });
  });

  it("keeps the summed layer peaks at or under 1 at the random extremes", async () => {
    for (const random of [() => 0, () => 0.999999]) {
      const s = await playSound(name, { random });
      // Every layer of these recipes feeds out directly, so the summed peak is the sum of layer peaks.
      for (const layer of layersOf(s)) expect(layer.connections).toEqual([s.out]);
      expect(layersOf(s).reduce((sum, l) => sum + peakOf(l), 0)).toBeLessThanOrEqual(1);
    }
  });

  it("starts noise sources at a random offset in [0, 1.5]", async () => {
    for (const s of noiseSourcesOf(await playSound(name, { random: seededRandom(5) }))) {
      expect(s.offset).toBeGreaterThanOrEqual(0);
      expect(s.offset).toBeLessThanOrEqual(1.5);
    }
  });

  it("repeats exactly for the same seed (full event log)", async () => {
    const a = soundEventLog(await playSound(name, { random: seededRandom(11) }));
    const b = soundEventLog(await playSound(name, { random: seededRandom(11) }));
    expect(a).toEqual(b);
  });
});

describe.each(JITTERED)("%s variation", (name) => {
  it("has different oscillator and filter frequencies for a different seed", async () => {
    const a = frequencyLog(await playSound(name, { random: seededRandom(11) }));
    const b = frequencyLog(await playSound(name, { random: seededRandom(12) }));
    expect(a).not.toEqual(b);
  });
});

describe("recipes", () => {
  it("burnWarning: three beeps at 0, 140 and 280 ms, 4% higher each, with octave overtones", async () => {
    const s = await playSound("burnWarning", { random: () => 0.5 });
    const oscs = oscillatorsOf(s);
    const beeps = oscs.filter((o) => o.frequency.value < 1200);
    expect(beeps).toHaveLength(3);
    expect(beeps.map((o) => (o.startedAt as number) - s.t0)).toEqual([
      expect.closeTo(0, 9),
      expect.closeTo(0.14, 9),
      expect.closeTo(0.28, 9),
    ]);
    const freqs = beeps.map((o) => o.frequency.value);
    expect(freqs[0]).toBeCloseTo(880, 6);
    expect(Math.abs((freqs[1] as number) - 915)).toBeLessThan(1);
    expect(Math.abs((freqs[2] as number) - 951)).toBeLessThan(1);
    const overtones = oscs.filter((o) => o.frequency.value >= 1200);
    expect(overtones.map((o) => o.frequency.value)).toEqual(
      freqs.map((f) => expect.closeTo(f * 2, 6)),
    );
    for (const [i, beep] of beeps.entries()) {
      const over = overtones[i];
      expect(over?.startedAt).toBe(beep.startedAt);
      const ratio =
        peakOf(layerOfSource(over ?? never()) ?? never()) / peakOf(layerOfSource(beep) ?? never());
      expect(ratio).toBeCloseTo(0.2, 9);
    }
  });

  it("chopDone: G5 at once, C6 at 70 ms, and the chop thunk at 0.6 of the chime", async () => {
    const s = await playSound("chopDone", { random: () => 0.5 });
    const sines = oscillatorsOf(s).filter((o) => o.type === "sine");
    const g5 = sines.find((o) => near(o.frequency.value, 784));
    const c6 = sines.find((o) => near(o.frequency.value, 1047));
    expect(g5?.startedAt).toBeCloseTo(s.t0, 9);
    expect(c6?.startedAt).toBeCloseTo(s.t0 + 0.07, 9);
    // The chop's main sine (210 Hz at random 0.5) peaks at 0.6 of the chime's first note.
    const thunk = sines.find((o) => near(o.frequency.value, 210));
    expect(thunk).toBeDefined();
    const chime = peakOf(layerOfSource(g5 ?? never()) ?? never());
    expect(peakOf(layerOfSource(thunk ?? never()) ?? never()) / chime).toBeCloseTo(0.6, 9);
  });

  it("cookDone: a 440 to 880 Hz bloop, then an E6 bell and its partial at 80 ms", async () => {
    const s = await playSound("cookDone");
    const [bloop, bell, partial] = oscillatorsOf(s);
    expect(bloop?.frequency.value).toBe(440);
    expect(bloop?.frequency.events.at(-1)).toMatchObject({ value: 880 });
    expect(bell?.frequency.value).toBe(1318);
    expect(partial?.frequency.value).toBe(2636);
    expect(bell?.startedAt).toBeCloseTo(s.t0 + 0.08, 9);
    expect(partial?.startedAt).toBeCloseTo(s.t0 + 0.08, 9);
    const bellPeak = peakOf(layerOfSource(bell ?? never()) ?? never());
    expect(peakOf(layerOfSource(partial ?? never()) ?? never()) / bellPeak).toBeCloseTo(0.2, 9);
  });

  it("washDone: the second plink is 90 ms later, x1.25 in pitch and at 0.7", async () => {
    const s = await playSound("washDone", { random: () => 0.5 });
    const [first, second] = oscillatorsOf(s);
    expect(first?.frequency.value).toBeCloseTo(1250, 9);
    expect(second?.frequency.value).toBeCloseTo(1250 * 1.25, 9);
    expect(second?.startedAt).toBeCloseTo(s.t0 + 0.09, 9);
    const a = peakOf(layerOfSource(first ?? never()) ?? never());
    expect(peakOf(layerOfSource(second ?? never()) ?? never()) / a).toBeCloseTo(0.7, 9);
  });

  it("fireStart: three crackle ticks at 200, 260 and 340 ms on one white-noise source", async () => {
    const s = await playSound("fireStart", { random: seededRandom(3) });
    const noises = noiseSourcesOf(s);
    expect(noises).toHaveLength(2);
    const tick = noises[1] as FakeBufferSourceNode;
    expect(tick.startedAt).toBeCloseTo(s.t0 + 0.2, 9);
    const bumps = (layerOfSource(tick) ?? never()).gain.events
      .filter((e) => e.type === "linearRampToValueAtTime")
      .map((e) => e.time - s.t0);
    expect(bumps).toEqual([
      expect.closeTo(0.203, 9),
      expect.closeTo(0.263, 9),
      expect.closeTo(0.343, 9),
    ]);
    const band = tick.connections[0];
    expect(band).toBeInstanceOf(FakeBiquadFilterNode);
    expect((band as FakeBiquadFilterNode).type).toBe("bandpass");
    expect((band as FakeBiquadFilterNode).frequency.events).toHaveLength(3);
  });

  it("fireOut: the hiss holds until 190 ms and releases by 490 ms", async () => {
    const s = await playSound("fireOut");
    const hiss = noiseSourcesOf(s)[0] as FakeBufferSourceNode;
    const events = (layerOfSource(hiss) ?? never()).gain.events;
    expect(events.map((e) => [e.type, e.time - s.t0])).toEqual([
      ["setValueAtTime", expect.closeTo(0, 9)],
      ["linearRampToValueAtTime", expect.closeTo(0.01, 9)],
      ["setValueAtTime", expect.closeTo(0.19, 9)],
      ["exponentialRampToValueAtTime", expect.closeTo(0.49, 9)],
    ]);
  });

  it("burnt: the hiss low-pass sweeps from 3500 down to 500 Hz", async () => {
    const s = await playSound("burnt");
    const hiss = noiseSourcesOf(s)[0] as FakeBufferSourceNode;
    const lp = hiss.connections[0] as FakeBiquadFilterNode;
    expect(lp.type).toBe("lowpass");
    expect(lp.frequency.events.map((e) => ("value" in e ? e.value : null))).toEqual([3500, 500]);
  });
});

function never(): never {
  throw new Error("missing node");
}
