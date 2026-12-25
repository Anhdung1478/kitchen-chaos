/**
 * The music: an original 8-bar loop in F major, 4/4, as pure note data (no Web Audio). Built from the
 * compact bar tables of the plan's "Music" section (chords, bass roots and pattern, melody) and
 * flattened into one list sorted by beat. MIDI numbers: 60 = C4, 69 = A4.
 */

export type PartKind = "melody" | "pad" | "bass" | "kick" | "snare" | "hat";

/** One note or drum hit. `beat` counts from the start of the loop (0 to 32); `length` is in beats. */
export interface SongEvent {
  beat: number;
  kind: PartKind;
  midi: number;
  length: number;
}

export const BARS = 8;
export const BEATS_PER_BAR = 4;
export const NORMAL_BPM = 108;
export const FINAL_BPM = 150;
/** Beats in one pass of the loop. */
export const LOOP_BEATS = BARS * BEATS_PER_BAR;

/** Drums have no pitch: their events carry this MIDI number. */
const UNPITCHED = 0;

/** [midi, start beat in the bar, length in beats]. */
type Note = readonly [midi: number, start: number, length: number];

/** Pad voicings, held for their span. */
const VOICING = {
  Fmaj7: [57, 60, 64],
  Am7: [55, 60, 64],
  Dm7: [57, 60, 65],
  Gm7: [58, 62, 65],
  C7: [58, 64, 67],
  Bbmaj7: [57, 62, 65],
  C7sus4: [58, 65, 67],
} as const satisfies Record<string, readonly number[]>;

/** Per bar: [chord, start beat in the bar, length]. Bar 4 splits Gm7 | C7; bar 8 is C7sus4 then C7. */
const CHORDS: ReadonlyArray<ReadonlyArray<readonly [keyof typeof VOICING, number, number]>> = [
  [["Fmaj7", 0, 4]],
  [["Am7", 0, 4]],
  [["Dm7", 0, 4]],
  [
    ["Gm7", 0, 2],
    ["C7", 2, 2],
  ],
  [["Fmaj7", 0, 4]],
  [["Bbmaj7", 0, 4]],
  [["Gm7", 0, 4]],
  [
    ["C7sus4", 0, 1],
    ["C7", 1, 3],
  ],
];

/** The usual bass bar: [start, semitones above the root, length]: root, fifth, root, octave. */
const BASS_PATTERN = [
  [0, 0, 0.75],
  [1.5, 7, 0.5],
  [2, 0, 0.75],
  [3.5, 12, 0.5],
] as const;

/** Bass bars: a root for the usual pattern, or the notes written out. */
const BASS: ReadonlyArray<number | readonly Note[]> = [
  41,
  45,
  38,
  // bar 4: the pattern cut in half, G then C
  [
    [43, 0, 0.75],
    [50, 1.25, 0.5],
    [48, 2, 0.75],
    [55, 3.25, 0.5],
  ],
  41,
  46,
  43,
  // bar 8: one C under C7sus4, then the pattern from beat 1 (its octave at 4.5 would leave the bar)
  [
    [48, 0, 0.9],
    ...BASS_PATTERN.map(([at, up, length]) => [48 + up, at + 1, length] as const).filter(
      ([, at]) => at < BEATS_PER_BAR,
    ),
  ],
];

const MELODY: ReadonlyArray<readonly Note[]> = [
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

const bars = Array.from({ length: BARS }, (_, i) => i * BEATS_PER_BAR);

function buildSong(): SongEvent[] {
  const events: SongEvent[] = [];
  const add = (kind: PartKind, bar: number, [midi, start, length]: Note) =>
    events.push({ beat: bar + start, kind, midi, length });

  bars.forEach((bar, i) => {
    for (const [chord, start, length] of CHORDS[i] ?? []) {
      for (const midi of VOICING[chord]) add("pad", bar, [midi, start, length]);
    }
    const bass = BASS[i] ?? [];
    const bassNotes =
      typeof bass === "number"
        ? BASS_PATTERN.map(([at, up, length]) => [bass + up, at, length] as const)
        : bass;
    for (const note of bassNotes) add("bass", bar, note);
    for (const note of MELODY[i] ?? []) add("melody", bar, note);
    for (const at of [0, 2]) add("kick", bar, [UNPITCHED, at, 0.25]);
    for (const at of [1, 3]) add("snare", bar, [UNPITCHED, at, 0.25]);
    for (const at of [0.5, 1.5, 2.5, 3.5]) add("hat", bar, [UNPITCHED, at, 0.25]);
  });
  // A stable sort: events on one beat keep the build order (pad, bass, melody, drums).
  return events.sort((a, b) => a.beat - b.beat);
}

/** Every event of one pass, sorted by beat. */
export const SONG: readonly SongEvent[] = buildSong();

/** The "1e&a" shaker layer of the final 30 s: a hat on every sixteenth that has no off-beat hat. */
export const FINAL_SHAKER: readonly SongEvent[] = Array.from({ length: LOOP_BEATS }, (_, beat) =>
  [0, 0.25, 0.75].map((at) => ({
    beat: beat + at,
    kind: "hat" as const,
    midi: UNPITCHED,
    length: 0.25,
  })),
).flat();

/** The other layer of the final 30 s: a kick on beats 2 and 4, so there is one on every beat. */
export const FINAL_KICKS: readonly SongEvent[] = Array.from({ length: LOOP_BEATS / 2 }, (_, i) => ({
  beat: 2 * i + 1,
  kind: "kick" as const,
  midi: UNPITCHED,
  length: 0.25,
}));

/** Bars 5-6 (beats 16 to 24) of the melody go up an octave on every odd pass, for variety. */
const LIFT_FROM = 4 * BEATS_PER_BAR;
const LIFT_TO = 6 * BEATS_PER_BAR;

/** The MIDI note `event` plays on pass `pass` (counted from 0). */
export function passMidi(event: SongEvent, pass: number): number {
  const lifted =
    event.kind === "melody" && pass % 2 === 1 && event.beat >= LIFT_FROM && event.beat < LIFT_TO;
  return lifted ? event.midi + 12 : event.midi;
}
