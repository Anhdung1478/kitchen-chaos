import { describe, expect, it } from "vitest";
import { createNoiseBuffers } from "../noise";
import {
  expectRecipe,
  envelope,
  filterRow,
  type PathRow,
  primitiveRow,
} from "../testing/recipe-table";
import { FakeAudioContext, FakeSourceNode } from "../testing/fake-audio-context";
import {
  checkSummedPeak,
  expectSoundRules,
  layersOf,
  oscillatorsOf,
  peakOf,
  playSound,
  seededRandom,
  soundEventLog,
  sourcesOf,
} from "../testing/sound-rules";
import type { OneShotName } from "../types";
import { createVoice } from "../voice";
import { fanfareSynths } from "./fanfare";
import { SOUND_LEVELS } from "./levels";

type FanfareName = "fanfare1" | "fanfare2" | "fanfare3";

/**
 * name, the recipe's stated length in s (last start plus its envelope), exact node count (the voice's
 * out and gate included), the plan's total, the table level times the mix factor (literal numbers).
 */
const FANFARES: Array<[FanfareName, number, number, number, number]> = [
  ["fanfare1", 0.84, 21, 0.9, 0.75 * 0.808], // E5 at 340 ms for 500 ms
  ["fanfare2", 1.37, 33, 1.4, 0.8 * 0.735], // C6 at 670 ms for 700 ms
  ["fanfare3", 1.72, 58, 1.8, 0.85 * 0.736], // the chord and shimmer from 520 ms for 1200 ms
];
/** Brief tolerance on the total duration (s). */
const TOTAL: Record<FanfareName, [number, number]> = {
  fanfare1: [0.8, 1.0],
  fanfare2: [1.3, 1.5],
  fanfare3: [1.7, 1.9],
};

const totalOf = (s: Awaited<ReturnType<typeof playSound>>): number =>
  Math.max(...sourcesOf(s).map((o) => (o.stoppedAt as number) - s.t0));

describe.each(FANFARES)("%s", (name, seconds, nodeCount, planTotal, peak) => {
  it("obeys every sound rule", async () => {
    await expectSoundRules(name, { nodes: nodeCount, maxSeconds: seconds + 0.03 });
  });

  it("peaks at its table level times its mix scale and never above 1", async () => {
    for (const random of [() => 0, () => 0.5, () => 0.999999]) {
      const s = await playSound(name, { random });
      const top = Math.max(...layersOf(s).map(peakOf));
      expect(top).toBeCloseTo(peak, 9);
      expect(top).toBeLessThanOrEqual(1);
      checkSummedPeak(s);
    }
  });

  it("lasts about its planned total (within 80 ms) and inside the brief's range", async () => {
    const total = totalOf(await playSound(name));
    expect(Math.abs(total - planTotal)).toBeLessThanOrEqual(0.08);
    expect(total).toBeGreaterThanOrEqual(TOTAL[name][0]);
    expect(total).toBeLessThanOrEqual(TOTAL[name][1]);
  });

  it("repeats exactly for the same seed (full event log)", async () => {
    const a = soundEventLog(await playSound(name, { random: seededRandom(11) }));
    const b = soundEventLog(await playSound(name, { random: seededRandom(11) }));
    expect(a).toEqual(b);
  });

  it("multiplies every oscillator frequency by the pitch option, but not the tremolo rate", async () => {
    const base = oscillatorsOf(await playSound(name)).map((o) => o.frequency.value);
    const high = oscillatorsOf(await playSound(name, { options: { pitch: 1.5 } })).map(
      (o) => o.frequency.value,
    );
    expect(high).toEqual(base.map((f) => expect.closeTo(f < 20 ? f : f * 1.5, 6)));
  });

  it("disconnects every node once duration plus 100 ms have passed", async () => {
    const s = await playSound(name);
    s.fake.advance(totalOf(s) + 0.1);
    expect(s.nodes.every((n) => n.disconnected)).toBe(true);
  });

  it("leaves nothing playing or pending when killed at half time", async () => {
    const fake = new FakeAudioContext();
    await fake.resume();
    const ctx = fake as unknown as AudioContext;
    const random = () => 0.5;
    const noise = createNoiseBuffers(ctx, random);
    const control = createVoice({
      ctx,
      destination: ctx.destination,
      pan: 0,
      noise,
      random,
      fadeIn: { floor: 0.0001, seconds: 0.005 },
      onCleanup: () => undefined,
    });
    fanfareSynths[name](control.voice, { random, pitch: 1, gain: 1, noise, counter: 0 });
    control.seal();
    fake.advance(planTotal / 2);
    control.kill();
    expect(control.cleanedUp).toBe(true);
    expect(fake.nodes.every((n) => n.disconnected)).toBe(true);
    // The 2 are the voice's own out and gate (a voice keeps them tracked after clean-up); every child node is gone.
    expect(control.trackedNodes).toBe(2);
    fake.advance(5);
    const sources = fake.nodes.filter((n): n is FakeSourceNode => n instanceof FakeSourceNode);
    expect(sources.length).toBeGreaterThan(0);
    for (const src of sources) {
      expect(src.ended).toBe(true);
    }
  });
});

describe("the levels and the richness", () => {
  it("orders the table levels fanfare1 < fanfare2 < fanfare3", () => {
    expect(SOUND_LEVELS.fanfare1).toBe(0.75);
    expect(SOUND_LEVELS.fanfare2).toBe(0.8);
    expect(SOUND_LEVELS.fanfare3).toBe(0.85);
  });

  it("never gets quieter from fanfare1 to fanfare3, and fanfare2 is within 1 dB of fanfare1", async () => {
    // Loudest layer at gain 1: table level x mix factor x that layer's own level (1 for a note's triangle).
    const loudest = async (n: OneShotName) => Math.max(...layersOf(await playSound(n)).map(peakOf));
    const one = await loudest("fanfare1");
    const two = await loudest("fanfare2");
    const three = await loudest("fanfare3");
    expect(one).toBeCloseTo(0.75 * 0.808, 9);
    expect(two).toBeCloseTo(0.8 * 0.735, 9);
    expect(three).toBeCloseTo(0.85 * 0.736, 9);
    expect(three).toBeGreaterThanOrEqual(one);
    expect(20 * Math.log10(two / one)).toBeGreaterThanOrEqual(-1);
  });

  it("creates more oscillators the more stars", async () => {
    const count = async (n: OneShotName) => oscillatorsOf(await playSound(n)).length;
    expect(await count("fanfare1")).toBe(8);
    expect(await count("fanfare2")).toBe(13);
    expect(await count("fanfare3")).toBe(24);
  });
});

// ------------------------------------------------------------------ notes, pinned

/** Triangle notes (name, Hz, start s, length s) of each fanfare, as played at pitch 1. */
const TRIANGLES: Record<FanfareName, Array<[string, number, number, number]>> = {
  fanfare1: [
    ["G4", 392, 0, 0.16],
    ["C5", 523, 0.17, 0.16],
    ["E5", 659, 0.34, 0.5],
  ],
  fanfare2: [
    ["G4", 392, 0, 0.16],
    ["C5", 523, 0.17, 0.16],
    ["E5", 659, 0.34, 0.155],
    ["G5", 784, 0.5, 0.16],
    ["C6", 1047, 0.67, 0.7],
  ],
  fanfare3: [
    ["C5", 523, 0, 0.115],
    ["E5", 659, 0.12, 0.115],
    ["G5", 784, 0.24, 0.115],
    ["C6", 1047, 0.36, 0.115],
    // the held chord, from 520 ms for 1100 ms
    ["C5", 523, 0.52, 1.2],
    ["E5", 659, 0.52, 1.2],
    ["G5", 784, 0.52, 1.2],
    ["C6", 1047, 0.52, 1.2],
  ],
};

describe("the notes", () => {
  it.each(
    Object.entries(TRIANGLES) as Array<[FanfareName, Array<[string, number, number, number]>]>,
  )("%s plays its triangle notes at their pitch, start and length", async (name, notes) => {
    const s = await playSound(name);
    const triangles = oscillatorsOf(s).filter((o) => o.type === "triangle");
    expect(triangles.map((o) => o.frequency.value)).toEqual(notes.map(([, hz]) => hz));
    expect(triangles.map((o) => (o.startedAt as number) - s.t0)).toEqual(
      notes.map(([, , at]) => expect.closeTo(at, 9)),
    );
    // each stops 15 ms after its envelope reaches the floor: its length plus the tail
    expect(triangles.map((o) => (o.stoppedAt as number) - (o.startedAt as number))).toEqual(
      notes.map(([, , , len]) => expect.closeTo(len + 0.015, 9)),
    );
  });

  it("fanfare2 holds fanfare1's three starts and adds G5 at 500 ms and C6 at 670 ms", () => {
    const starts = (n: FanfareName) => TRIANGLES[n].map(([, hz, at]) => `${hz}@${at}`);
    expect(starts("fanfare2").slice(0, 3)).toEqual(starts("fanfare1"));
    expect(starts("fanfare2").slice(3)).toEqual(["784@0.5", "1047@0.67"]);
  });
});

// ------------------------------------------------------------------ the recipe table, pinned

const PEAK1 = 0.75 * 0.808;
const PEAK2 = 0.8 * 0.735;
const PEAK3 = 0.85 * 0.736;

/** A note as `playNotes` builds it: a lowpassed triangle and a sine an octave up at 0.25. */
const note = (hz: number, at: number, ms: number, peak: number): PathRow[] => [
  primitiveRow({
    source: "triangle",
    freq: hz,
    at,
    attack: 0.003,
    decay: ms / 1000 - 0.003,
    peak,
    filters: [filterRow("lowpass", 8000)],
  }),
  primitiveRow({
    source: "sine",
    freq: hz * 2,
    at,
    attack: 0.003,
    decay: ms / 1000 - 0.003,
    peak: peak * 0.25,
  }),
];

const pad = (hzs: number[], at: number, ms: number, peak: number): PathRow[] =>
  hzs.map((hz) =>
    primitiveRow({ source: "sine", freq: hz, at, attack: 0.003, decay: ms / 1000 - 0.003, peak }),
  );

const C4 = 261.6255653;
const E4 = 329.6275569;
const G4 = 391.995436;

/** A shimmer partial: a sine whose layer gain carries the 7 Hz LFO (its scaling gain rests at 0). */
const shimmerRow = (hz: number): PathRow => ({
  source: "sine",
  freq: hz,
  start: 0.52,
  stop: 0.52 + 1.2 + 0.015,
  nodes: [
    {
      node: "gain",
      value: envelope(0.52, 0.003, 1.197, PEAK3 * 0.1),
      lfo: [{ rate: 7, depth: 0 }],
    },
  ],
});

/** A bell: the serve partials x1.5 (1570.5, 3139.5, 4704 Hz) at 1, 0.3 and 0.12 of 0.35, decays in ms. */
const bell = (at: number, decays: [number, number, number]): PathRow[] =>
  [
    [1570.5, 1],
    [3139.5, 0.3],
    [4704, 0.12],
  ].map(([hz, rel], i) =>
    primitiveRow({
      source: "sine",
      freq: hz as number,
      at,
      attack: 0.003,
      decay: (decays[i] as number) / 1000,
      peak: PEAK3 * 0.35 * (rel as number),
    }),
  );

const RECIPES: Array<[FanfareName, PathRow[]]> = [
  [
    "fanfare1",
    [
      ...note(392, 0, 160, PEAK1),
      ...note(523, 0.17, 160, PEAK1),
      ...note(659, 0.34, 500, PEAK1),
      ...pad([C4, E4], 0.34, 500, PEAK1 * 0.2),
    ],
  ],
  [
    "fanfare2",
    [
      ...note(392, 0, 160, PEAK2),
      ...note(523, 0.17, 160, PEAK2),
      ...note(659, 0.34, 155, PEAK2),
      ...note(784, 0.5, 160, PEAK2),
      ...note(1047, 0.67, 700, PEAK2),
      ...pad([C4, E4, G4], 0.67, 700, PEAK2 * 0.15),
    ],
  ],
  [
    "fanfare3",
    [
      ...note(523, 0, 115, PEAK3),
      ...note(659, 0.12, 115, PEAK3),
      ...note(784, 0.24, 115, PEAK3),
      ...note(1047, 0.36, 115, PEAK3),
      ...[523, 659, 784, 1047].map((hz) =>
        primitiveRow({
          source: "triangle",
          freq: hz,
          at: 0.52,
          attack: 0.003,
          decay: 1.197,
          peak: PEAK3 * 0.2,
          filters: [filterRow("lowpass", 8000)],
        }),
      ),
      shimmerRow(2093),
      shimmerRow(2637),
      ...bell(0.56, [190, 109, 68]),
      ...bell(0.76, [120, 69, 43]),
      ...bell(0.96, [75, 43, 27]),
    ],
  ],
];

describe("the recipe table", () => {
  it.each(RECIPES)("%s matches its recipe row by row", async (name, rows) => {
    const s = await playSound(name, { random: () => 0.5 });
    expectRecipe(s, s.noise, rows);
  });

  it("fanfare3's tremolo is 7 Hz at depth 0.5 of the shimmer's level, from one LFO", async () => {
    const s = await playSound("fanfare3");
    const lfos = oscillatorsOf(s).filter((o) => o.frequency.value < 20);
    expect(lfos).toHaveLength(1);
    expect(lfos[0]?.frequency.value).toBe(7);
    const scale = lfos[0]?.connections[0];
    expect(scale && "gain" in scale ? peakOf(scale as never) : 0).toBeCloseTo(
      0.85 * 0.736 * 0.1 * 0.5,
      9,
    );
    expect(lfos[0]?.startedAt).toBeCloseTo(s.t0 + 0.52, 9);
  });
});
