import type { OneShotName, OneShotSynth, SynthParams } from "../types";
import { EXP_FLOOR, type Voice } from "../voice";
import { handlingSynths } from "./handling";
import { clampHz, jitter, noiseBurst, tone } from "./primitives";

/** Bright waveforms (triangles) are low-passed here, per the plan's rule of at most 8 kHz. */
const BRIGHT_LOWPASS_HZ = 8000;
/** How long a hand-built source runs on after its envelope reaches the floor (as in the primitives). */
const STOP_TAIL_S = 0.015;

/**
 * Mix scales, only where layers that truly overlap would pass 1.0 at `out` at the table level (the
 * time-aware "summed peak" rule). The recipe's relative balance is kept; the whole sound is scaled by
 * the least factor that fits. Each comment gives the overlap, its relative sum and the result.
 */
/** chopDone: at 70 ms the G5 tail, the C6 attack and the chop thunk (0.6) overlap: 2.6 x 0.5 = 1.3; x 0.769 = 0.9997. */
const CHOP_DONE_MIX = 0.769;
/** cookDone: at 80 ms the bloop tail, the bell and its partial overlap: 2.2 x 0.6 = 1.32; x 0.757 = 0.9992. */
const COOK_DONE_MIX = 0.757;
/** fireStart: at 200 ms the whoomp and the loudest possible crackle (0.88) overlap: 1.88 x 0.55 = 1.034; x 0.967 = 0.9999. */
const FIRE_START_MIX = 0.967;

/** One fire crackle tick: white noise 4–12 ms through a bandpass `j(1800,.5)` Hz, Q 1.5, peak `j(0.55,.6)`. */
export interface CrackleTick {
  lengthMs: number;
  centreHz: number;
  peak: number;
}

export const CRACKLE_Q = 1.5;

/** Draws one crackle tick's random values (length, bandpass centre before pitch, relative peak). */
export function drawCrackle(random: () => number): CrackleTick {
  return {
    lengthMs: 4 + 8 * random(),
    centreHz: jitter(random, 1800, 0.5),
    peak: jitter(random, 0.55, 0.6),
  };
}

/**
 * Several crackle ticks on one white-noise source: one bandpass whose centre steps at each tick and
 * one layer whose envelope has a short bump per tick. `at` are offsets in seconds from the voice start.
 */
function crackleBurst(v: Voice, p: SynthParams, at: readonly number[], level: number): void {
  const ticks = at.map((offset) => ({ t: v.t0 + offset, ...drawCrackle(p.random) }));
  const first = ticks[0];
  if (!first) return;
  const src = v.noise("white");
  const band = v.filter("bandpass", clampHz(first.centreHz * p.pitch), CRACKLE_Q);
  const layer = v.gain(0);
  src.connect(band);
  band.connect(layer);
  layer.connect(v.out);
  v.env(
    band.frequency,
    ticks.map(({ t, centreHz }) => ["set", clampHz(centreHz * p.pitch), t] as const),
  );
  v.env(
    layer.gain,
    ticks.flatMap(({ t, lengthMs, peak }) => [
      ["set", 0, t] as const,
      ["lin", p.gain * level * peak, t] as const,
      ["exp", EXP_FLOOR, t + lengthMs / 1000] as const,
    ]),
  );
  const last = ticks[ticks.length - 1] ?? first;
  v.start(src, first.t);
  v.stop(src, last.t + last.lengthMs / 1000 + STOP_TAIL_S);
}

/** Rising two-note chime (G5 then C6) over the chop thunk at 0.6. */
const chopDone: OneShotSynth = (v, p) => {
  const peak = p.gain * CHOP_DONE_MIX;
  tone(v, {
    type: "sine",
    from: jitter(p.random, 784, 0.01) * p.pitch,
    attackMs: 3,
    decayMs: 87,
    peak,
  });
  tone(v, { type: "sine", from: 1047 * p.pitch, at: 0.07, attackMs: 3, decayMs: 157, peak });
  handlingSynths.chop(v, { ...p, gain: peak * 0.6, counter: 0 });
};

/** "Bloop-ding": a 440 to 880 Hz sweep, then an E6 bell with a partial an octave up. */
const cookDone: OneShotSynth = (v, p) => {
  const peak = p.gain * COOK_DONE_MIX;
  tone(v, {
    type: "sine",
    from: 440 * p.pitch,
    to: 880 * p.pitch,
    sweepMs: 90,
    attackMs: 4,
    decayMs: 90,
    peak,
  });
  tone(v, { type: "sine", from: 1318 * p.pitch, at: 0.08, attackMs: 3, decayMs: 380, peak });
  tone(v, {
    type: "sine",
    from: 2636 * p.pitch,
    at: 0.08,
    attackMs: 3,
    decayMs: 200,
    peak: peak * 0.2,
  });
};

/** Two falling water-drop plinks (the second higher and softer) over a short pink swish. */
const washDone: OneShotSynth = (v, p) => {
  const f = jitter(p.random, 1250, 0.05) * p.pitch;
  const plink = { type: "sine", sweepMs: 70, attackMs: 2, decayMs: 70 } as const;
  tone(v, { ...plink, from: f, to: 800 * p.pitch, peak: p.gain });
  tone(v, { ...plink, from: f * 1.25, to: 1000 * p.pitch, at: 0.09, peak: p.gain * 0.7 });
  noiseBurst(v, {
    kind: "pink",
    filter: [{ type: "bandpass", from: 3000 * p.pitch, q: 2 }],
    attackMs: 5,
    decayMs: 80,
    peak: p.gain * 0.15,
  });
};

/** Three alert beeps at 0, 140 and 280 ms, each 4% higher, with an octave overtone at 0.2. */
const burnWarning: OneShotSynth = (v, p) => {
  const peak = p.gain;
  for (let i = 0; i < 3; i++) {
    const f = 880 * Math.pow(1.04, i) * p.pitch;
    const beep = { type: "sine", at: 0.14 * i, attackMs: 4, decayMs: 66 } as const;
    tone(v, { ...beep, from: f, peak });
    tone(v, { ...beep, from: f * 2, peak: peak * 0.2 });
  }
};

/** "Fsss-poof": a pink hiss whose low-pass closes, over a falling triangle. */
const burnt: OneShotSynth = (v, p) => {
  noiseBurst(v, {
    kind: "pink",
    filter: [{ type: "lowpass", from: 3500 * p.pitch, to: 500 * p.pitch, sweepMs: 320 }],
    attackMs: 5,
    decayMs: 300,
    peak: p.gain,
  });
  tone(v, {
    type: "triangle",
    from: 170 * p.pitch,
    to: 80 * p.pitch,
    sweepMs: 200,
    attackMs: 5,
    decayMs: 200,
    peak: p.gain * 0.5,
    lowpass: BRIGHT_LOWPASS_HZ,
  });
};

/** "Whoomp": brown noise with an opening low-pass, a 90 Hz thump, then three crackle ticks. */
const fireStart: OneShotSynth = (v, p) => {
  const level = FIRE_START_MIX;
  noiseBurst(v, {
    kind: "brown",
    filter: [{ type: "lowpass", from: 200 * p.pitch, to: 2200 * p.pitch, sweepMs: 250 }],
    attackMs: 10,
    decayMs: 250,
    peak: p.gain * level,
  });
  tone(v, {
    type: "sine",
    from: 90 * p.pitch,
    attackMs: 2,
    decayMs: 120,
    peak: p.gain * level * 0.7,
  });
  crackleBurst(v, p, [0.2, 0.26, 0.34], level);
};

/** "Pssh-ahh": a held, band-passed pink hiss with a relieved falling sine under it. */
const fireOut: OneShotSynth = (v, p) => {
  const t = v.t0;
  const src = v.noise("pink");
  const high = v.filter("highpass", clampHz(1500 * p.pitch));
  const band = v.filter("bandpass", clampHz(4000 * p.pitch), 0.8);
  const layer = v.gain(0);
  src.connect(high);
  high.connect(band);
  band.connect(layer);
  layer.connect(v.out);
  v.env(layer.gain, [
    ["set", 0, t],
    ["lin", p.gain, t + 0.01],
    ["set", p.gain, t + 0.19],
    ["exp", EXP_FLOOR, t + 0.49],
  ]);
  v.start(src, t);
  v.stop(src, t + 0.49 + STOP_TAIL_S);
  tone(v, {
    type: "sine",
    from: 700 * p.pitch,
    to: 300 * p.pitch,
    sweepMs: 400,
    attackMs: 10,
    decayMs: 390,
    peak: p.gain * 0.2,
  });
};

/** The station and cooking one-shots. */
export const kitchenSynths = {
  chopDone,
  cookDone,
  washDone,
  burnWarning,
  burnt,
  fireStart,
  fireOut,
} satisfies Partial<Record<OneShotName, OneShotSynth>>;
