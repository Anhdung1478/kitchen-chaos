import type { OneShotName, OneShotSynth } from "../types";
import { EXP_FLOOR } from "../voice";
import {
  BRIGHT_LOWPASS_HZ,
  clampHz,
  jitter,
  noiseBurst,
  STOP_TAIL_S,
  tone,
  type ToneOptions,
} from "./primitives";

/**
 * Mix scales, only where layers that truly overlap would pass 1.0 at `out` at the table level (the
 * time-aware "summed peak" rule). The recipe's relative balance is kept; the whole sound is scaled by
 * the largest three-digit factor that fits. Each comment gives the overlap, its relative sum and the result.
 */
/** serve: at the start the ding (1), its two partials (0.3 + 0.12) and the click (0.1) overlap: 1.52; x 0.657 = 0.9986. */
const SERVE_MIX = 0.657;
/** countdownGo: the sine (1), the triangle (0.5) and the G6 (0.3) sound together: 1.8 x 0.8 = 1.44; x 0.694 = 0.9994. */
const COUNTDOWN_GO_MIX = 0.694;

/** Two notes, the second one starting after the first (a falling or rising pair). */
function pair(
  first: number,
  second: number,
  gapS: number,
  rest: Omit<ToneOptions, "from" | "peak" | "at">,
): OneShotSynth {
  return (v, p) => {
    tone(v, { ...rest, from: first * p.pitch, peak: p.gain });
    tone(v, { ...rest, from: second * p.pitch, at: gapS, peak: p.gain });
  };
}

/** Quiet "paper ticket" notification: B5 then E6, 90 ms apart. */
const orderNew: OneShotSynth = pair(988, 1319, 0.09, {
  type: "sine",
  attackMs: 3,
  decayMs: 127,
});

/** The reference ding: C6 with two bright partials and a faint pink click. */
const serve: OneShotSynth = (v, p) => {
  const peak = p.gain * SERVE_MIX;
  const ding = { type: "sine", attackMs: 3 } as const;
  tone(v, { ...ding, from: 1047 * p.pitch, decayMs: 700, peak });
  tone(v, { ...ding, from: 2093 * p.pitch, decayMs: 400, peak: peak * 0.3 });
  tone(v, { ...ding, from: 3136 * p.pitch, decayMs: 250, peak: peak * 0.12 });
  noiseBurst(v, {
    kind: "pink",
    filter: [{ type: "lowpass", from: BRIGHT_LOWPASS_HZ }],
    attackMs: 3,
    decayMs: 57,
    peak: peak * 0.1,
  });
};

/**
 * The success arpeggio: note start (s), length (ms) and frequency. The plan's 120 ms notes are shortened
 * to 88 ms (3 ms attack + 85 ms decay) so that they do not overlap at the 90 ms spacing: the notes then
 * never sound together, the summed peak is 1.3 x 0.7 = 0.91 and no mix factor is needed.
 */
const SUCCESS_NOTES = [
  { f: 523, at: 0, ms: 88 },
  { f: 659, at: 0.09, ms: 88 },
  { f: 784, at: 0.18, ms: 88 },
  { f: 1047, at: 0.27, ms: 420 },
] as const;

/** A C major arpeggio, each note a triangle with a sine an octave up at 0.3; `pitch` 1.122 lifts it to D major. */
const success: OneShotSynth = (v, p) => {
  const peak = p.gain;
  for (const { f, at, ms } of SUCCESS_NOTES) {
    const note = { at, attackMs: 3, decayMs: ms - 3 };
    tone(v, {
      ...note,
      type: "triangle",
      from: f * p.pitch,
      peak,
      lowpass: BRIGHT_LOWPASS_HZ,
    });
    tone(v, { ...note, type: "sine", from: f * 2 * p.pitch, peak: peak * 0.3 });
  }
};

/** Three grumpy syllable pulses (start s) and their shape: 10 ms attack, hold, exponential release. */
const EXPIRED_PULSES = [0, 0.19, 0.37] as const;
const EXPIRED_PULSE_S = 0.17;
const EXPIRED_ATTACK_S = 0.01;
const EXPIRED_RELEASE_S = 0.11;
const EXPIRED_GLIDE_S = 0.52;

/**
 * Grumpy customer grumble ("hrm-grr-mph"): two detuned low sawtooths gliding down through a
 * resonant vocal low-pass (520 Hz, Q 3.2), shaped into three short descending syllables.
 */
const expired: OneShotSynth = (v, p) => {
  const t = v.t0;
  const lp = v.filter("lowpass", 520, 3.2);
  const layer = v.gain(0);
  lp.connect(layer);
  layer.connect(v.out);
  const points = EXPIRED_PULSES.flatMap((at) => [
    ["set", 0, t + at] as const,
    ["lin", p.gain, t + at + EXPIRED_ATTACK_S] as const,
    ["set", p.gain, t + at + EXPIRED_PULSE_S - EXPIRED_RELEASE_S] as const,
    ["exp", EXP_FLOOR, t + at + EXPIRED_PULSE_S] as const,
  ]);
  v.env(layer.gain, points);
  const end = t + (EXPIRED_PULSES[2] ?? 0) + EXPIRED_PULSE_S;
  for (const [from, to] of [
    [138, 82],
    [129, 129 * (82 / 138)],
  ] as const) {
    const osc = v.osc("sawtooth", clampHz(from * p.pitch));
    const half = v.gain(0.5);
    osc.connect(half);
    half.connect(lp);
    v.env(osc.frequency, [
      ["set", clampHz(from * p.pitch), t],
      ["exp", clampHz(to * p.pitch), t + EXPIRED_GLIDE_S],
    ]);
    v.start(osc, t);
    v.stop(osc, end + STOP_TAIL_S);
  }
};

/** "Uh-uh": two short sine blips, 330 Hz then 262 Hz, 90 ms apart, through a 1500 Hz low-pass. */
const reject: OneShotSynth = pair(330, 262, 0.09, {
  type: "sine",
  attackMs: 4,
  decayMs: 70,
  lowpass: 1500,
});

/** Tick for 3, 2 and 1: E5 with a faint octave partial. */
const countdownTick: OneShotSynth = (v, p) => {
  const tick = { type: "sine", attackMs: 3, decayMs: 100 } as const;
  tone(v, { ...tick, from: 660 * p.pitch, peak: p.gain });
  tone(v, { ...tick, from: 1320 * p.pitch, peak: p.gain * 0.2 });
};

/** Brighter and longer: C6 (rising from 880 Hz in the first 40 ms), a triangle E6 at 0.5 and a G6 at 0.3. */
const countdownGo: OneShotSynth = (v, p) => {
  const peak = p.gain * COUNTDOWN_GO_MIX;
  const go = { attackMs: 3, decayMs: 447 } as const;
  tone(v, { ...go, type: "sine", from: 880 * p.pitch, to: 1047 * p.pitch, sweepMs: 40, peak });
  tone(v, {
    ...go,
    type: "triangle",
    from: 1319 * p.pitch,
    peak: peak * 0.5,
    lowpass: BRIGHT_LOWPASS_HZ,
  });
  tone(v, { ...go, type: "sine", from: 1568 * p.pitch, peak: peak * 0.3 });
};

/**
 * The hurry figure: three quick pairs climbing (G5, B flat 5, C6) into a held F6, all in the music's
 * key. [frequency, start (s), decay (ms)]. A short note ends before the next one starts, so the summed
 * peak is one note's and no mix factor is needed.
 */
const HURRY_NOTES = [
  [784, 0, 50],
  [784, 0.07, 50],
  [932, 0.17, 50],
  [932, 0.24, 50],
  [1047, 0.34, 50],
  [1047, 0.41, 50],
  [1397, 0.52, 320],
] as const;

/** Each note: a triangle for the edge and a sine an octave below for body (shares 0.7 and 0.3). */
const hurry: OneShotSynth = (v, p) => {
  for (const [hz, at, decayMs] of HURRY_NOTES) {
    const note = { at, attackMs: 3, decayMs };
    tone(v, {
      ...note,
      type: "triangle",
      from: hz * p.pitch,
      peak: p.gain * 0.7,
      lowpass: BRIGHT_LOWPASS_HZ,
    });
    tone(v, { ...note, type: "sine", from: (hz / 2) * p.pitch, peak: p.gain * 0.3 });
  }
};

/** Soft pop: a falling sine plus a 25 ms triangle tick. */
const uiClick: OneShotSynth = (v, p) => {
  tone(v, {
    type: "sine",
    from: 700 * p.pitch,
    to: 500 * p.pitch,
    sweepMs: 40,
    attackMs: 2,
    decayMs: 50,
    peak: p.gain,
  });
  tone(v, {
    type: "triangle",
    from: 1400 * p.pitch,
    attackMs: 3,
    decayMs: 22,
    peak: p.gain * 0.15,
    lowpass: BRIGHT_LOWPASS_HZ,
  });
};

/** Barely-there tick: a 1200 Hz sine, 3% random. */
const uiHover: OneShotSynth = (v, p) => {
  tone(v, {
    type: "sine",
    from: jitter(p.random, 1200, 0.03) * p.pitch,
    attackMs: 2,
    decayMs: 25,
    peak: p.gain,
  });
};

const lowpassedPair = { type: "sine", attackMs: 4, decayMs: 110, lowpass: 2000 } as const;

/** Two falling sines, 523 then 392 Hz. */
const playerLeft: OneShotSynth = pair(523, 392, 0.11, lowpassedPair);

/** Two rising sines, 392 then 523 Hz. */
const playerBack: OneShotSynth = pair(392, 523, 0.11, lowpassedPair);

/** The feedback, UI and countdown one-shots. */
export const feedbackSynths = {
  orderNew,
  serve,
  success,
  expired,
  reject,
  countdownTick,
  countdownGo,
  hurry,
  uiClick,
  uiHover,
  playerLeft,
  playerBack,
} satisfies Partial<Record<OneShotName, OneShotSynth>>;
