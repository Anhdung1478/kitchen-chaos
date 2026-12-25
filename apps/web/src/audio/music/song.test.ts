import { describe, expect, it } from "vitest";
import {
  BARS,
  BEATS_PER_BAR,
  FINAL_BPM,
  FINAL_KICKS,
  FINAL_SHAKER,
  NORMAL_BPM,
  passMidi,
  SONG,
  type SongEvent,
} from "./song";

/** The plan's melody, bar by bar: [midi, start beat in the bar, length in beats]. */
const MELODY: ReadonlyArray<ReadonlyArray<readonly [number, number, number]>> = [
  [
    [69, 0, 0.5],
    [72, 0.5, 0.5],
    [77, 1, 1],
    [76, 2, 0.5],
    [72, 2.5, 0.5],
    [69, 3, 1],
  ],
  [
    [76, 0, 1],
    [72, 1, 0.5],
    [69, 1.5, 0.5],
    [67, 2, 1],
  ],
  [
    [74, 0, 0.5],
    [77, 0.5, 0.5],
    [69, 1, 1],
    [74, 2, 1],
    [72, 3, 0.5],
    [69, 3.5, 0.5],
  ],
  [
    [70, 0, 1],
    [67, 1, 0.5],
    [70, 1.5, 0.5],
    [72, 2, 1],
    [76, 3, 0.5],
  ],
  [
    [77, 0, 1],
    [76, 1, 0.5],
    [72, 1.5, 0.5],
    [69, 2, 1],
    [72, 3, 1],
  ],
  [
    [74, 0, 1],
    [72, 1, 0.5],
    [70, 1.5, 0.5],
    [69, 2, 1],
  ],
  [
    [67, 0, 0.5],
    [70, 0.5, 0.5],
    [74, 1, 1],
    [72, 2, 0.5],
    [70, 2.5, 0.5],
    [67, 3, 1],
  ],
  [
    [77, 0, 1],
    [76, 1, 1],
    [72, 2, 1],
  ],
];

/** The pad chords: [loop beat, length, MIDI voicing]. */
const CHORDS: ReadonlyArray<readonly [number, number, readonly number[]]> = [
  [0, 4, [57, 60, 64]], // Fmaj7
  [4, 4, [55, 60, 64]], // Am7
  [8, 4, [57, 60, 65]], // Dm7
  [12, 2, [58, 62, 65]], // Gm7
  [14, 2, [58, 64, 67]], // C7
  [16, 4, [57, 60, 64]], // Fmaj7
  [20, 4, [57, 62, 65]], // Bbmaj7
  [24, 4, [58, 62, 65]], // Gm7
  [28, 1, [58, 65, 67]], // C7sus4
  [29, 3, [58, 64, 67]], // C7
];

/** The bass line: [loop beat, midi, length]. */
const BASS: ReadonlyArray<readonly [number, number, number]> = [
  // bars 1-3 and 5-7: root, fifth, root, octave
  ...[
    [0, 41],
    [4, 45],
    [8, 38],
    [16, 41],
    [20, 46],
    [24, 43],
  ].flatMap(([bar, root]) => [
    [bar as number, root as number, 0.75] as const,
    [(bar as number) + 1.5, (root as number) + 7, 0.5] as const,
    [(bar as number) + 2, root as number, 0.75] as const,
    [(bar as number) + 3.5, (root as number) + 12, 0.5] as const,
  ]),
  // bar 4: G then C, cut in half
  [12, 43, 0.75],
  [13.25, 50, 0.5],
  [14, 48, 0.75],
  [15.25, 55, 0.5],
  // bar 8: a single C, then the pattern from beat 1 (its octave at 4.5 falls outside the bar)
  [28, 48, 0.9],
  [29, 48, 0.75],
  [30.5, 55, 0.5],
  [31, 48, 0.75],
];

const F_MAJOR = new Set([5, 7, 9, 10, 0, 2, 4]);
const of = (kind: SongEvent["kind"]) => SONG.filter((e) => e.kind === kind);

describe("SONG", () => {
  it("has the plan's shape and tempos", () => {
    expect(BARS).toBe(8);
    expect(BEATS_PER_BAR).toBe(4);
    expect(NORMAL_BPM).toBe(108);
    expect(FINAL_BPM).toBe(150);
  });

  it("is sorted by beat with every beat in [0, 32)", () => {
    for (let i = 1; i < SONG.length; i++) {
      expect((SONG[i] as SongEvent).beat).toBeGreaterThanOrEqual((SONG[i - 1] as SongEvent).beat);
    }
    for (const e of SONG) {
      expect(e.beat).toBeGreaterThanOrEqual(0);
      expect(e.beat).toBeLessThan(32);
    }
  });

  it("keeps every melody note inside the loop and inside F major", () => {
    for (const e of of("melody")) {
      expect(e.beat + e.length).toBeLessThanOrEqual(32);
      expect(F_MAJOR.has(e.midi % 12), `midi ${e.midi}`).toBe(true);
    }
  });

  it("plays bar 1 of the melody as written", () => {
    const bar1 = of("melody")
      .filter((e) => e.beat < 4)
      .map((e) => `${e.midi}@${e.beat}`);
    expect(bar1).toEqual(["69@0", "72@0.5", "77@1", "76@2", "72@2.5", "69@3"]);
  });

  it("plays the whole melody table, lengths included", () => {
    const expected = MELODY.flatMap((bar, i) =>
      bar.map(([midi, start, length]) => ({ beat: i * 4 + start, midi, length })),
    );
    expect(of("melody").map(({ beat, midi, length }) => ({ beat, midi, length }))).toEqual(
      expected,
    );
  });

  it("holds the pad chords for their spans, ending on C7sus4 then C7", () => {
    const expected = CHORDS.flatMap(([beat, length, notes]) =>
      notes.map((midi) => `${beat}/${length}/${midi}`),
    );
    expect(of("pad").map((e) => `${e.beat}/${e.length}/${e.midi}`)).toEqual(expected);
    const bar8 = of("pad").filter((e) => e.beat >= 28);
    expect(bar8.filter((e) => e.beat === 28).map((e) => e.midi)).toEqual([58, 65, 67]);
    expect(bar8.filter((e) => e.beat === 29).map((e) => e.midi)).toEqual([58, 64, 67]);
  });

  it("plays the bass pattern on the plan's roots (bar 6 on Bb, 46)", () => {
    expect(of("bass").map((e) => [e.beat, e.midi, e.length])).toEqual(
      [...BASS].sort((a, b) => a[0] - b[0]).map((r) => [...r]),
    );
    expect(of("bass").find((e) => e.beat === 20)?.midi).toBe(46);
  });

  it("has 16 kicks on beats 1 and 3, 16 snares on 2 and 4 and 32 off-beat hats", () => {
    const beatsIn = (kind: SongEvent["kind"]) => of(kind).map((e) => e.beat);
    const bars = Array.from({ length: 8 }, (_, i) => i * 4);
    expect(beatsIn("kick")).toEqual(bars.flatMap((b) => [b, b + 2]));
    expect(beatsIn("snare")).toEqual(bars.flatMap((b) => [b + 1, b + 3]));
    expect(beatsIn("hat")).toEqual(bars.flatMap((b) => [b + 0.5, b + 1.5, b + 2.5, b + 3.5]));
  });

  it("has nothing else", () => {
    expect(SONG.length).toBe(39 + 30 + 32 + 16 + 16 + 32);
  });
});

describe("FINAL_SHAKER", () => {
  it("adds a hat on every sixteenth that has none (beats x.0, x.25, x.75), 96 per loop", () => {
    expect(FINAL_SHAKER.length).toBe(96);
    for (const e of FINAL_SHAKER) {
      expect(e.kind).toBe("hat");
      expect([0, 0.25, 0.75]).toContain(e.beat % 1);
      expect(e.beat).toBeLessThan(32);
    }
    for (let i = 1; i < FINAL_SHAKER.length; i++) {
      expect((FINAL_SHAKER[i] as SongEvent).beat).toBeGreaterThan(
        (FINAL_SHAKER[i - 1] as SongEvent).beat,
      );
    }
  });
});

describe("FINAL_KICKS", () => {
  it("adds a kick on beats 2 and 4, so the final section has one on every beat", () => {
    expect(FINAL_KICKS.map((e) => e.kind)).toEqual(Array.from({ length: 16 }, () => "kick"));
    const beats = [...of("kick"), ...FINAL_KICKS].map((e) => e.beat).sort((a, b) => a - b);
    expect(beats).toEqual(Array.from({ length: 32 }, (_, i) => i));
  });
});

describe("passMidi", () => {
  const melodyAt = (beat: number) => of("melody").find((e) => e.beat === beat) as SongEvent;

  it("lifts the melody of bars 5-6 an octave on odd passes only", () => {
    expect(passMidi(melodyAt(16), 0)).toBe(77);
    expect(passMidi(melodyAt(16), 1)).toBe(89);
    expect(passMidi(melodyAt(22), 3)).toBe(81);
    expect(passMidi(melodyAt(22), 2)).toBe(69);
  });

  it("leaves other bars and parts alone", () => {
    expect(passMidi(melodyAt(0), 1)).toBe(69);
    expect(passMidi(melodyAt(24), 1)).toBe(67);
    const bass = of("bass").find((e) => e.beat === 20) as SongEvent;
    expect(passMidi(bass, 1)).toBe(46);
  });
});
