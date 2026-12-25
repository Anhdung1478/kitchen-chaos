import { describe, expect, it } from "vitest";
import type { OneShotName } from "../types";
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
  oscillatorsOf,
  peakOf,
  playSound,
  seededRandom,
  soundEventLog,
  sourcesOf,
} from "../testing/sound-rules";
import { SOUND_LEVELS } from "./levels";

/**
 * name, the recipe's stated length in s (the "Sound design" table), exact node count (the voice's out
 * and gate included).
 */
const SOUNDS: Array<[OneShotName, number, number]> = [
  ["orderNew", 0.22, 6], // B5 at 0, E6 at 90 ms, each 130 ms
  ["serve", 0.7, 11], // the C6 ding decays over 700 ms
  ["success", 0.7, 22], // four notes, each a triangle and an octave sine, the last 420 ms from 270 ms
  ["expired", 0.56, 8], // pulses 0-250 ms and 300-550 ms
  ["reject", 0.16, 8], // two 70 ms blips, 90 ms apart
  ["countdownTick", 0.1, 6], // 100 ms
  ["countdownGo", 0.45, 9], // decay over 450 ms
  ["uiClick", 0.06, 7], // env 2/50/0/10
  ["uiHover", 0.035, 4], // about 35 ms
  ["playerLeft", 0.22, 8], // two 110 ms sines
  ["playerBack", 0.22, 8],
];

const FEEDBACK_NAMES = SOUNDS.map(([name]) => name);

describe.each(SOUNDS)("%s", (name, seconds, nodeCount) => {
  it("obeys every sound rule", async () => {
    await expectSoundRules(name, { nodes: nodeCount, maxSeconds: seconds + 0.03 });
  });

  it("never exceeds peak gain 1, also at the random extremes", async () => {
    for (const random of [() => 0, () => 0.5, () => 0.999999]) {
      const s = await playSound(name, { random });
      expect(Math.max(...layersOf(s).map(peakOf))).toBeLessThanOrEqual(1);
      checkSummedPeak(s);
    }
  });

  it("repeats exactly for the same seed (full event log)", async () => {
    const a = soundEventLog(await playSound(name, { random: seededRandom(11) }));
    const b = soundEventLog(await playSound(name, { random: seededRandom(11) }));
    expect(a).toEqual(b);
  });

  it("multiplies every oscillator frequency by the pitch option", async () => {
    const base = oscillatorsOf(await playSound(name, { random: () => 0.5 }));
    const high = oscillatorsOf(
      await playSound(name, { random: () => 0.5, options: { pitch: 1.5 } }),
    );
    expect(high.map((o) => o.frequency.value)).toEqual(
      base.map((o) => expect.closeTo(o.frequency.value * 1.5, 6)),
    );
  });
});

describe("hurry", () => {
  /** [Hz, start s] of the figure: three quick pairs climbing, then one held note. */
  const NOTES = [
    [784, 0],
    [784, 0.07],
    [932, 0.17],
    [932, 0.24],
    [1047, 0.34],
    [1047, 0.41],
    [1397, 0.52],
  ] as const;

  it("climbs G5, B flat 5, C6 in pairs to a held F6, each a triangle with a sine an octave down", async () => {
    const s = await playSound("hurry");
    const of = (type: OscillatorType) => oscillatorsOf(s).filter((o) => o.type === type);
    expect(of("triangle").map((o) => o.frequency.value)).toEqual(NOTES.map(([f]) => f));
    expect(of("sine").map((o) => o.frequency.value)).toEqual(NOTES.map(([f]) => f / 2));
    expect(of("triangle").map((o) => (o.startedAt as number) - s.t0)).toEqual(
      NOTES.map(([, at]) => expect.closeTo(at, 9)),
    );
  });

  it("is over in under a second and obeys every sound rule", async () => {
    // Seven notes of two layers each (source, filter and gain for the triangle), plus out and gate.
    await expectSoundRules("hurry", { nodes: 37, maxSeconds: 0.87 });
    checkSummedPeak(await playSound("hurry"));
  });

  it("is louder than every other sound but the serve ding", () => {
    const louder = Object.entries(SOUND_LEVELS).filter(([, v]) => v > SOUND_LEVELS.hurry);
    expect(louder.map(([name]) => name).sort()).toEqual(["fanfare3", "serve"]);
  });
});

describe("uiHover variation", () => {
  it("has a different frequency for a different seed", async () => {
    const a = frequencyLog(await playSound("uiHover", { random: seededRandom(11) }));
    const b = frequencyLog(await playSound("uiHover", { random: seededRandom(12) }));
    expect(a).not.toEqual(b);
  });
});

const never = (): never => {
  throw new Error("missing node");
};

describe("recipes", () => {
  it("serve: three sines at 1047, 2093 and 3136 Hz with peaks 1, 0.3 and 0.12", async () => {
    const s = await playSound("serve");
    const oscs = oscillatorsOf(s);
    expect(oscs.map((o) => o.type)).toEqual(["sine", "sine", "sine"]);
    expect(oscs.map((o) => o.frequency.value)).toEqual([1047, 2093, 3136]);
    const peaks = oscs.map((o) => peakOf(layerOfSource(o) ?? never()));
    expect((peaks[1] ?? 0) / (peaks[0] ?? 1)).toBeCloseTo(0.3, 9);
    expect((peaks[2] ?? 0) / (peaks[0] ?? 1)).toBeCloseTo(0.12, 9);
  });

  it("success: four notes at 523, 659, 784 and 1047 Hz, 0, 90, 180 and 270 ms", async () => {
    const s = await playSound("success");
    const triangles = oscillatorsOf(s).filter((o) => o.type === "triangle");
    expect(triangles.map((o) => o.frequency.value)).toEqual([523, 659, 784, 1047]);
    expect(triangles.map((o) => (o.startedAt as number) - s.t0)).toEqual(
      [0, 0.09, 0.18, 0.27].map((t) => expect.closeTo(t, 9)),
    );
    const octaves = oscillatorsOf(s).filter((o) => o.type === "sine");
    expect(octaves.map((o) => o.frequency.value)).toEqual([1046, 1318, 1568, 2094]);
  });

  it("success: pitch 1.122 puts all four notes 12% higher (D major)", async () => {
    const s = await playSound("success", { options: { pitch: 1.122 } });
    const triangles = oscillatorsOf(s).filter((o) => o.type === "triangle");
    triangles.forEach((o, i) =>
      expect(o.frequency.value).toBeCloseTo(([523, 659, 784, 1047][i] ?? 0) * 1.122, 6),
    );
  });

  it("expired: three grumble pulses and the glide ends below where it began", async () => {
    const s = await playSound("expired");
    const layer = layersOf(s).find((l) => l.gain.events.length > 0) ?? never();
    const events = layer.gain.events.map((e) => [e.type, e.time - s.t0]);
    expect(events).toEqual([
      ["setValueAtTime", expect.closeTo(0, 9)],
      ["linearRampToValueAtTime", expect.closeTo(0.01, 9)],
      ["setValueAtTime", expect.closeTo(0.06, 9)],
      ["exponentialRampToValueAtTime", expect.closeTo(0.17, 9)],
      ["setValueAtTime", expect.closeTo(0.19, 9)],
      ["linearRampToValueAtTime", expect.closeTo(0.2, 9)],
      ["setValueAtTime", expect.closeTo(0.25, 9)],
      ["exponentialRampToValueAtTime", expect.closeTo(0.36, 9)],
      ["setValueAtTime", expect.closeTo(0.37, 9)],
      ["linearRampToValueAtTime", expect.closeTo(0.38, 9)],
      ["setValueAtTime", expect.closeTo(0.43, 9)],
      ["exponentialRampToValueAtTime", expect.closeTo(0.54, 9)],
    ]);
    for (const o of oscillatorsOf(s)) {
      const end = o.frequency.events.at(-1);
      expect(end && "value" in end ? end.value : Infinity).toBeLessThan(o.frequency.value);
    }
  });

  it("countdownTick is at most 140 ms and countdownGo at least 400 ms", async () => {
    const length = async (name: OneShotName) => {
      const s = await playSound(name);
      return Math.max(...sourcesOf(s).map((o) => (o.stoppedAt as number) - s.t0));
    };
    expect(await length("countdownTick")).toBeLessThanOrEqual(0.14);
    expect(await length("countdownGo")).toBeGreaterThanOrEqual(0.4);
  });

  it("serve's peak is the highest and uiHover's the lowest in SOUND_LEVELS", () => {
    const levels = Object.entries(SOUND_LEVELS);
    const max = Math.max(...levels.map(([, v]) => v));
    const min = Math.min(...levels.map(([, v]) => v));
    expect(SOUND_LEVELS.serve).toBe(max);
    expect(levels.filter(([, v]) => v === max)).toHaveLength(1);
    expect(SOUND_LEVELS.uiHover).toBe(min);
    expect(levels.filter(([, v]) => v === min)).toHaveLength(1);
  });

  it("SOUND_LEVELS lists the table's level of every sound here", () => {
    expect(FEEDBACK_NAMES.map((n) => SOUND_LEVELS[n])).toEqual([
      0.3, 1, 0.7, 0.55, 0.4, 0.55, 0.8, 0.3, 0.1, 0.3, 0.3,
    ]);
  });
});

// ------------------------------------------------------------------ the recipe table, pinned

/** Peak level at gain 1 of each sound's loudest layer: the table level times its mix scale (1 where none). Literal numbers. */
const PEAKS: Array<[OneShotName, number]> = [
  ["orderNew", 0.3],
  ["serve", 1 * 0.657],
  ["success", 0.7],
  ["expired", 0.55],
  ["reject", 0.4],
  ["countdownTick", 0.55],
  ["countdownGo", 0.8 * 0.694],
  ["uiClick", 0.3],
  ["uiHover", 0.1],
  ["playerLeft", 0.3],
  ["playerBack", 0.3],
];

const SERVE = 1 * 0.657;
const SUCCESS = 0.7;
const GO = 0.8 * 0.694;

const successNote = (f: number, at: number, ms: number): PathRow[] => [
  primitiveRow({
    source: "triangle",
    freq: f,
    at,
    attack: 0.003,
    decay: ms / 1000 - 0.003,
    peak: SUCCESS,
    filters: [filterRow("lowpass", 8000)],
  }),
  primitiveRow({
    source: "sine",
    freq: f * 2,
    at,
    attack: 0.003,
    decay: ms / 1000 - 0.003,
    peak: SUCCESS * 0.3,
  }),
];

const EXPIRED_GAIN = [0, 0.19, 0.37].flatMap((at) => [
  ["set", 0, at] as const,
  ["lin", 0.55, at + 0.01] as const,
  ["set", 0.55, at + 0.06] as const,
  ["exp", 0.0001, at + 0.17] as const,
]);

const expiredRow = (from: number, to: number): PathRow => ({
  source: "sawtooth",
  freq: glide(0, from, to, 0.52),
  start: 0,
  stop: 0.54 + 0.015,
  nodes: [
    { node: "gain", value: 0.5 },
    filterRow("lowpass", 520, 3.2),
    { node: "gain", value: EXPIRED_GAIN },
  ],
});

const pairRows = (
  freqs: [number, number],
  gap: number,
  attack: number,
  decay: number,
  peak: number,
  filters: PathRow["nodes"],
): PathRow[] =>
  freqs.map((freq, i) =>
    primitiveRow({
      source: "sine",
      freq,
      at: gap * i,
      attack,
      decay,
      peak,
      filters,
    }),
  );

/** Each sound at gain 1, pitch 1 and random 0.5 (every `j(x, p)` is `x`), path by path. */
const RECIPES: Array<[OneShotName, PathRow[]]> = [
  ["orderNew", pairRows([988, 1319], 0.09, 0.003, 0.127, 0.3, [])],
  [
    "serve",
    [
      primitiveRow({ source: "sine", freq: 1047, at: 0, attack: 0.003, decay: 0.7, peak: SERVE }),
      primitiveRow({
        source: "sine",
        freq: 2093,
        at: 0,
        attack: 0.003,
        decay: 0.4,
        peak: SERVE * 0.3,
      }),
      primitiveRow({
        source: "sine",
        freq: 3136,
        at: 0,
        attack: 0.003,
        decay: 0.25,
        peak: SERVE * 0.12,
      }),
      primitiveRow({
        source: "pink",
        at: 0,
        attack: 0.003,
        decay: 0.057,
        peak: SERVE * 0.1,
        filters: [filterRow("lowpass", 8000)],
      }),
    ],
  ],
  [
    "success",
    [
      ...successNote(523, 0, 88),
      ...successNote(659, 0.09, 88),
      ...successNote(784, 0.18, 88),
      ...successNote(1047, 0.27, 420),
    ],
  ],
  ["expired", [expiredRow(138, 82), expiredRow(129, 129 * (82 / 138))]],
  ["reject", pairRows([330, 262], 0.09, 0.004, 0.07, 0.4, [filterRow("lowpass", 1500)])],
  [
    "countdownTick",
    [
      primitiveRow({ source: "sine", freq: 660, at: 0, attack: 0.003, decay: 0.1, peak: 0.55 }),
      primitiveRow({
        source: "sine",
        freq: 1320,
        at: 0,
        attack: 0.003,
        decay: 0.1,
        peak: 0.55 * 0.2,
      }),
    ],
  ],
  [
    "countdownGo",
    [
      primitiveRow({
        source: "sine",
        freq: glide(0, 880, 1047, 0.04),
        at: 0,
        attack: 0.003,
        decay: 0.447,
        peak: GO,
      }),
      primitiveRow({
        source: "triangle",
        freq: 1319,
        at: 0,
        attack: 0.003,
        decay: 0.447,
        peak: GO * 0.5,
        filters: [filterRow("lowpass", 8000)],
      }),
      primitiveRow({
        source: "sine",
        freq: 1568,
        at: 0,
        attack: 0.003,
        decay: 0.447,
        peak: GO * 0.3,
      }),
    ],
  ],
  [
    "uiClick",
    [
      primitiveRow({
        source: "sine",
        freq: glide(0, 700, 500, 0.04),
        at: 0,
        attack: 0.002,
        decay: 0.05,
        peak: 0.3,
      }),
      primitiveRow({
        source: "triangle",
        freq: 1400,
        at: 0,
        attack: 0.003,
        decay: 0.022,
        peak: 0.3 * 0.15,
        filters: [filterRow("lowpass", 8000)],
      }),
    ],
  ],
  [
    "uiHover",
    [primitiveRow({ source: "sine", freq: 1200, at: 0, attack: 0.002, decay: 0.025, peak: 0.1 })],
  ],
  ["playerLeft", pairRows([523, 392], 0.11, 0.004, 0.11, 0.3, [filterRow("lowpass", 2000)])],
  ["playerBack", pairRows([392, 523], 0.11, 0.004, 0.11, 0.3, [filterRow("lowpass", 2000)])],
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
    expect(PEAKS.map(([n]) => n)).toEqual(SOUNDS.map(([n]) => n));
  });
});
