import type { OneShotName, OneShotSynth } from "../types";
import { EXP_FLOOR, type Voice } from "../voice";
import { BRIGHT_LOWPASS_HZ, midiToHz, STOP_TAIL_S, tone } from "./primitives";

/**
 * Mix scales: the whole fanfare is scaled by the largest three-digit factor that keeps the time-aware
 * summed peak (the sum of the peak gains of the layers active at one instant) at or under 1.0. Each
 * comment gives the busiest instant, its relative sum and the result. All sums are in units of the
 * table level (the sums below already include it), the triangle of a note being 1 and its octave sine 0.25.
 */
/** fanfare1: under the held E5 the triangle (1), its octave sine (0.25) and the C4 and E4 pad (2 x 0.2) sound together: 1.65 x 0.75 = 1.2375; x 0.808 = 0.9999. */
const FANFARE1_MIX = 0.808;
/**
 * fanfare2: under the held C6 the triangle (1), its octave sine (0.25) and the C4 E4 G4 pad (3 x 0.15)
 * sound together: 1.7 x 0.8 = 1.36; x 0.735 = 0.9996. (The pad is 0.15 per note, not 0.2, so that
 * fanfare2 stays within 1 dB of fanfare1's loudest layer: at 0.2 the factor is 0.675 and it is 1.0004 dB down.)
 */
const FANFARE2_MIX = 0.735;
/**
 * fanfare3 (a deliberate departure from the plan's balance, which made the big fanfare the quietest:
 * chord 0.2 per note not 0.6, shimmer 0.10 with tremolo depth 0.05, bells at 0.35 that do not overlap,
 * run notes that do not overlap): at 560 ms the chord (4 x 0.2 = 0.8), the shimmer (2 x (0.10 + 0.05
 * tremolo depth) = 0.30) and the first bell (0.35 + 0.105 + 0.042 = 0.497) sound together: 1.597 x 0.85
 * = 1.357; x 0.736 = 0.9989 (0.737 gives 1.0004). The run notes (1.25 x 0.85 = 1.0625) fit as well.
 */
const FANFARE3_MIX = 0.736;

/** The sine an octave above each fanfare note, relative to the triangle. */
const OCTAVE = 0.25;
/** Pad and chord sines are this loud relative to the notes. */
const PAD = 0.2;
const FANFARE2_PAD = 0.15;

/** One fanfare note: triangle at `hz` plus a sine an octave up, `at` s after the start, `ms` long. */
export interface FanfareNote {
  hz: number;
  at: number;
  ms: number;
}

/** Plays `notes` as one child voice each (triangle at `peak` plus a sine at `peak * 0.25` an octave up). */
export function playNotes(
  v: Voice,
  notes: readonly FanfareNote[],
  peak: number,
  pitch: number,
): void {
  for (const { hz, at, ms } of notes) {
    v.child(v.t0 + at, (e) => {
      const note = { attackMs: 3, decayMs: ms - 3 };
      tone(e, { ...note, type: "triangle", from: hz * pitch, peak, lowpass: BRIGHT_LOWPASS_HZ });
      tone(e, { ...note, type: "sine", from: hz * 2 * pitch, peak: peak * OCTAVE });
    });
  }
}

/** Sustained notes `at` s after the start for `ms`, all at `peak`, of one wave (a pad or a chord) as one child voice. */
function playHeld(
  v: Voice,
  type: "sine" | "triangle",
  hzs: readonly number[],
  at: number,
  ms: number,
  peak: number,
  pitch: number,
): void {
  v.child(v.t0 + at, (e) => {
    for (const hz of hzs) {
      tone(e, {
        type,
        from: hz * pitch,
        attackMs: 3,
        decayMs: ms - 3,
        peak,
        ...(type === "triangle" ? { lowpass: BRIGHT_LOWPASS_HZ } : {}),
      });
    }
  });
}

const C4 = midiToHz(60);
const E4 = midiToHz(64);
const G4 = midiToHz(67);

/** G4, C5 and E5 as the first star's notes. */
const ONE_STAR = [
  { hz: 392, at: 0, ms: 160 },
  { hz: 523, at: 0.17, ms: 160 },
  { hz: 659, at: 0.34, ms: 500 },
] as const satisfies readonly FanfareNote[];

/** One star, modest: G4 C5 E5 with a C4+E4 pad under the held E5. */
const fanfare1: OneShotSynth = (v, p) => {
  const peak = p.gain * FANFARE1_MIX;
  playNotes(v, ONE_STAR, peak, p.pitch);
  playHeld(v, "sine", [C4, E4], 0.34, 500, peak * PAD, p.pitch);
};

/**
 * Two stars: the same rising notes continued with G5 and C6 over a C major pad. E5 is 155 ms here
 * because the next note enters at 500 ms and must not touch it.
 */
const fanfare2: OneShotSynth = (v, p) => {
  const peak = p.gain * FANFARE2_MIX;
  playNotes(
    v,
    [
      { hz: 392, at: 0, ms: 160 },
      { hz: 523, at: 0.17, ms: 160 },
      { hz: 659, at: 0.34, ms: 155 },
      { hz: 784, at: 0.5, ms: 160 },
      { hz: 1047, at: 0.67, ms: 700 },
    ],
    peak,
    p.pitch,
  );
  playHeld(v, "sine", [C4, E4, G4], 0.67, 700, peak * FANFARE2_PAD, p.pitch);
};

const RUN = [
  { hz: 523, at: 0, ms: 115 },
  { hz: 659, at: 0.12, ms: 115 },
  { hz: 784, at: 0.24, ms: 115 },
  { hz: 1047, at: 0.36, ms: 115 },
] as const satisfies readonly FanfareNote[];

const CHORD = [523, 659, 784, 1047] as const;
const CHORD_PEAK = 0.2;
const CHORD_AT = 0.52;
const CHORD_MS = 1200;
const SHIMMER_PEAK = 0.1;
const SHIMMER_RATE_HZ = 7;
const SHIMMER_DEPTH = 0.5; // of the shimmer peak: 0.05
/**
 * The serve ding's partials: frequency (x1.5), relative peak and decay as a fraction of the bell's main
 * decay (serve: 700, 400 and 250 ms). Each bell has its own main decay so that no two bells overlap.
 */
const BELL_PARTIALS = [
  [1047 * 1.5, 1, 1],
  [2093 * 1.5, 0.3, 4 / 7],
  [3136 * 1.5, 0.12, 2.5 / 7],
] as const;
/** Bell start (s) and main decay (ms): 190, 120 and 75 ms, so each ends before the next starts. */
const BELLS = [
  [0.56, 190],
  [0.76, 120],
  [0.96, 75],
] as const;
const BELL_PEAK = 0.35;

/**
 * Two sines with a 7 Hz amplitude tremolo. The LFO (oscillator, then a scaling gain with its own
 * envelope, 0.5 of the shimmer's peak) feeds the gain param of each partial's layer: the layer's gain is
 * its envelope plus the LFO. Both decay exponentially to the floor, so the depth starts at 0.5 of the
 * level and drifts towards 1.0 of it as the note fades (0.5 x 2^x after a fraction x of the decay); it is
 * not "envelope x (1 + 0.5 sin)" throughout. The depth counts in the summed peak (0.10 + 0.05 per partial).
 */
function shimmer(v: Voice, at: number, ms: number, peak: number, pitch: number): void {
  v.child(v.t0 + at, (e) => {
    const t = e.t0;
    const end = t + ms / 1000;
    const envelope = (g: GainNode, level: number): void =>
      e.env(g.gain, [
        ["set", 0, t],
        ["lin", level, t + 0.003],
        ["exp", EXP_FLOOR, end],
      ]);
    const lfo = e.osc("sine", SHIMMER_RATE_HZ);
    const depth = e.gain(0);
    lfo.connect(depth);
    envelope(depth, peak * SHIMMER_DEPTH);
    for (const hz of [2093, 2637]) {
      const osc = e.osc("sine", hz * pitch);
      const layer = e.gain(0);
      osc.connect(layer);
      layer.connect(e.out);
      depth.connect(layer.gain);
      envelope(layer, peak);
      e.start(osc, t);
      e.stop(osc, end + STOP_TAIL_S);
    }
    e.start(lfo, t);
    e.stop(lfo, end + STOP_TAIL_S);
  });
}

/** Three stars, the big one: a run, a held chord with a trembling shimmer and three bell dings. */
const fanfare3: OneShotSynth = (v, p) => {
  const peak = p.gain * FANFARE3_MIX;
  playNotes(v, RUN, peak, p.pitch);
  playHeld(v, "triangle", CHORD, CHORD_AT, CHORD_MS, peak * CHORD_PEAK, p.pitch);
  shimmer(v, CHORD_AT, CHORD_MS, peak * SHIMMER_PEAK, p.pitch);
  for (const [at, mainMs] of BELLS) {
    v.child(v.t0 + at, (e) => {
      for (const [hz, relative, fraction] of BELL_PARTIALS) {
        tone(e, {
          type: "sine",
          from: hz * p.pitch,
          attackMs: 3,
          decayMs: Math.round(mainMs * fraction),
          peak: peak * BELL_PEAK * relative,
        });
      }
    });
  }
};

/** The three results fanfares, each one voice. */
export const fanfareSynths = {
  fanfare1,
  fanfare2,
  fanfare3,
} satisfies Partial<Record<OneShotName, OneShotSynth>>;
