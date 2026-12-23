import { describe, expect, it } from "vitest";
import type { OneShotName } from "../types";
import { FakeBiquadFilterNode, FakeBufferSourceNode } from "../testing/fake-audio-context";
import {
  expectRecipe,
  filterRow,
  glide,
  type PathRow,
  primitiveRow,
} from "../testing/recipe-table";
import {
  checkSummedPeak,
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

/**
 * name, the recipe's stated length in s (the "Sound design" table: last note start plus its envelope),
 * exact node count (the voice's out and gate included)
 */
const SOUNDS: Array<[OneShotName, number, number]> = [
  ["chopDone", 0.23, 15], // C6 at 70 ms for 160 ms
  ["cookDone", 0.46, 8], // the bell at 80 ms decaying over 380 ms
  ["washDone", 0.177, 9], // the second plink at +90 ms, env 2/70/0/15
  ["burnWarning", 0.35, 14], // the third beep at 280 ms, 70 ms long
  ["burnt", 0.325, 8], // env 5/300/0/20
  ["fireStart", 0.38, 10], // the whoomp, env 10/250/0/120
  ["fireOut", 0.49, 8], // 10 ms attack, held to 180 ms after it, then 300 ms release
];

/** Sounds whose recipe has random jitter. */
const JITTERED: OneShotName[] = ["chopDone", "washDone", "fireStart"];

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

describe.each(SOUNDS)("%s", (name, seconds, nodeCount) => {
  it("obeys every sound rule", async () => {
    await expectSoundRules(name, { nodes: nodeCount, maxSeconds: seconds + 0.03 });
  });

  it("keeps the time-aware summed peak at or under 1 at the random extremes", async () => {
    for (const random of [() => 0, () => 0.999999])
      checkSummedPeak(await playSound(name, { random }));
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

// ------------------------------------------------------------------ the recipe table, pinned

/**
 * Peak level at gain 1 of each sound's loudest layer: the "Sound design" level times the mix scale
 * (1 where none). Literal numbers, not read from the source.
 */
const PEAKS: Array<[OneShotName, number]> = [
  ["chopDone", 0.5 * 0.769],
  ["cookDone", 0.6 * 0.757],
  ["washDone", 0.4],
  ["burnWarning", 0.55],
  ["burnt", 0.45],
  ["fireStart", 0.55 * 0.967],
  ["fireOut", 0.4],
];

const CHOP_DONE = 0.5 * 0.769;
const COOK_DONE = 0.6 * 0.757;
const FIRE_START = 0.55 * 0.967;
const THUNK = CHOP_DONE * 0.6;

/** Each sound at gain 1, pitch 1 and random 0.5 (every `j(x, p)` is `x`), path by path. */
const RECIPES: Array<[OneShotName, PathRow[]]> = [
  [
    "chopDone",
    [
      primitiveRow({
        source: "sine",
        freq: 784,
        at: 0,
        attack: 0.003,
        decay: 0.087,
        peak: CHOP_DONE,
      }),
      primitiveRow({
        source: "sine",
        freq: 1047,
        at: 0.07,
        attack: 0.003,
        decay: 0.157,
        peak: CHOP_DONE,
      }),
      // the chop thunk at 0.6 (Task 2's chop recipe)
      primitiveRow({
        source: "sine",
        freq: glide(0, 210, 90, 0.08),
        at: 0,
        attack: 0.001,
        decay: 0.09,
        peak: THUNK,
      }),
      primitiveRow({
        source: "triangle",
        freq: 520,
        at: 0,
        attack: 0.001,
        decay: 0.035,
        peak: THUNK * 0.4,
        filters: [filterRow("lowpass", 8000)],
      }),
      primitiveRow({
        source: "white",
        at: 0,
        attack: 0.001,
        decay: 0.018,
        peak: THUNK * 0.35,
        filters: [filterRow("highpass", 2500), filterRow("lowpass", 6500)],
      }),
    ],
  ],
  [
    "cookDone",
    [
      primitiveRow({
        source: "sine",
        freq: glide(0, 440, 880, 0.09),
        at: 0,
        attack: 0.004,
        decay: 0.09,
        peak: COOK_DONE,
      }),
      primitiveRow({
        source: "sine",
        freq: 1318,
        at: 0.08,
        attack: 0.003,
        decay: 0.38,
        peak: COOK_DONE,
      }),
      primitiveRow({
        source: "sine",
        freq: 2636,
        at: 0.08,
        attack: 0.003,
        decay: 0.2,
        peak: COOK_DONE * 0.2,
      }),
    ],
  ],
  [
    "washDone",
    [
      primitiveRow({
        source: "sine",
        freq: glide(0, 1250, 800, 0.07),
        at: 0,
        attack: 0.002,
        decay: 0.07,
        peak: 0.4,
      }),
      primitiveRow({
        source: "sine",
        freq: glide(0.09, 1250 * 1.25, 800 * 1.25, 0.07),
        at: 0.09,
        attack: 0.002,
        decay: 0.07,
        peak: 0.4 * 0.7,
      }),
      primitiveRow({
        source: "pink",
        at: 0,
        attack: 0.005,
        decay: 0.08,
        peak: 0.4 * 0.15,
        filters: [filterRow("bandpass", 3000, 2)],
      }),
    ],
  ],
  [
    "burnWarning",
    [880, 915.2, 951.808].flatMap((f, i) => [
      primitiveRow({
        source: "sine",
        freq: f,
        at: 0.14 * i,
        attack: 0.004,
        decay: 0.066,
        peak: 0.55,
      }),
      primitiveRow({
        source: "sine",
        freq: f * 2,
        at: 0.14 * i,
        attack: 0.004,
        decay: 0.066,
        peak: 0.55 * 0.2,
      }),
    ]),
  ],
  [
    "burnt",
    [
      primitiveRow({
        source: "pink",
        at: 0,
        attack: 0.005,
        decay: 0.3,
        peak: 0.45,
        filters: [filterRow("lowpass", glide(0, 3500, 500, 0.32))],
      }),
      primitiveRow({
        source: "triangle",
        freq: glide(0, 170, 80, 0.2),
        at: 0,
        attack: 0.005,
        decay: 0.2,
        peak: 0.45 * 0.5,
        filters: [filterRow("lowpass", 8000)],
      }),
    ],
  ],
  [
    "fireStart",
    [
      primitiveRow({
        source: "brown",
        at: 0,
        attack: 0.01,
        decay: 0.25,
        peak: FIRE_START,
        filters: [filterRow("lowpass", glide(0, 200, 2200, 0.25))],
      }),
      primitiveRow({
        source: "sine",
        freq: 90,
        at: 0,
        attack: 0.002,
        decay: 0.12,
        peak: FIRE_START * 0.7,
      }),
      // three crackle ticks (8 ms at random 0.5, bandpass 1800 Hz Q 1.5, peak 0.55) on one source
      {
        source: "white",
        start: 0.2,
        stop: 0.34 + 0.008 + 0.015,
        nodes: [
          filterRow(
            "bandpass",
            [0.2, 0.26, 0.34].map((at) => ["set", 1800, at] as const),
            1.5,
          ),
          {
            node: "gain",
            value: [0.2, 0.26, 0.34].flatMap((at) => [
              ["set", 0, at] as const,
              ["lin", FIRE_START * 0.55, at + 0.003] as const,
              ["exp", 0.0001, at + 0.008] as const,
            ]),
          },
        ],
      },
    ],
  ],
  [
    "fireOut",
    [
      {
        source: "pink",
        loop: true,
        start: 0,
        stop: 0.49 + 0.015,
        nodes: [
          filterRow("highpass", 1500),
          filterRow("bandpass", 4000, 0.8),
          {
            node: "gain",
            value: [
              ["set", 0, 0],
              ["lin", 0.4, 0.01],
              ["set", 0.4, 0.19],
              ["exp", 0.0001, 0.49],
            ],
          },
        ],
      },
      primitiveRow({
        source: "sine",
        freq: glide(0, 700, 300, 0.4),
        at: 0,
        attack: 0.01,
        decay: 0.39,
        peak: 0.4 * 0.2,
      }),
    ],
  ],
];

describe("the recipe table", () => {
  it.each(PEAKS)("%s peaks at its table level times its mix scale (%f)", async (name, peak) => {
    const s = await playSound(name, { random: () => 0.5 });
    expect(Math.max(...layersOf(s).map(peakOf))).toBeCloseTo(peak, 9);
  });

  it.each(RECIPES)("%s matches its recipe row by row", async (name, rows) => {
    const s = await playSound(name, { random: () => 0.5 });
    expectRecipe(s, s.noise, rows);
  });

  it("covers every sound", () => {
    expect(RECIPES.map(([n]) => n)).toEqual(SOUNDS.map(([n]) => n));
  });
});
