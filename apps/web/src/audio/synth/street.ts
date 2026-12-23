import type { OneShotName, OneShotSynth } from "../types";
import { EXP_FLOOR, type Voice } from "../voice";
import { clampHz, jitter, noiseBurst, STOP_TAIL_S, tone } from "./primitives";

/** The horn's low-pass: it keeps the triangles soft. */
const HORN_LOWPASS_HZ = 2200;

/** A horn voice holds its level, unlike `tone`: up in 12 ms, held to 100 ms, gone at 140 ms. */
function hornVoice(v: Voice, hz: number, at: number, peak: number): void {
  const t = v.t0 + at;
  const osc = v.osc("triangle", clampHz(hz));
  const soft = v.filter("lowpass", HORN_LOWPASS_HZ);
  const layer = v.gain(0);
  osc.connect(soft);
  soft.connect(layer);
  layer.connect(v.out);
  v.env(layer.gain, [
    ["set", 0, t],
    ["lin", peak, t + 0.012],
    ["set", peak, t + 0.1],
    ["exp", EXP_FLOOR, t + 0.14],
  ]);
  v.start(osc, t);
  v.stop(osc, t + 0.14 + STOP_TAIL_S);
}

/** "Beep-beep": two short, friendly notes, each a major third. */
const carHorn: OneShotSynth = (v, p) => {
  for (const at of [0, 0.17]) {
    hornVoice(v, 415 * p.pitch, at, p.gain);
    hornVoice(v, 523 * p.pitch, at, p.gain * 0.6);
  }
};

/** A vehicle going by: a swelling rush of air and a motor hum, both falling in pitch. */
const carPass: OneShotSynth = (v, p) => {
  noiseBurst(v, {
    kind: "pink",
    filter: [{ type: "bandpass", from: 1400 * p.pitch, to: 350 * p.pitch, sweepMs: 850, q: 1.2 }],
    attackMs: 300,
    decayMs: 550,
    peak: p.gain,
  });
  tone(v, {
    type: "triangle",
    from: 130 * p.pitch,
    to: 80 * p.pitch,
    sweepMs: 850,
    attackMs: 300,
    decayMs: 550,
    peak: p.gain * 0.7,
    lowpass: 600,
  });
};

/** Cartoon knock-out: a thump, then a whistle that slides down. */
const knockout: OneShotSynth = (v, p) => {
  tone(v, {
    type: "sine",
    from: 170 * p.pitch,
    to: 60 * p.pitch,
    sweepMs: 120,
    decayMs: 120,
    peak: p.gain * 0.7,
  });
  noiseBurst(v, {
    kind: "brown",
    filter: [{ type: "lowpass", from: 700 * p.pitch }],
    decayMs: 90,
    peak: p.gain * 0.4,
  });
  tone(v, {
    type: "sine",
    from: 900 * p.pitch,
    to: 220 * p.pitch,
    sweepMs: 380,
    at: 0.05,
    attackMs: 10,
    decayMs: 390,
    peak: p.gain * 0.6,
  });
};

/** Back on the field: three rising notes (C5, E5, G5). */
const chefBack: OneShotSynth = (v, p) => {
  [523, 659, 784].forEach((hz, i) => {
    tone(v, {
      type: "sine",
      from: hz * p.pitch,
      at: 0.07 * i,
      attackMs: 4,
      decayMs: i === 2 ? 200 : 110,
      peak: p.gain,
    });
  });
};

/** A passer-by's step: a chef's "pat", lower and duller. */
const walkerStep: OneShotSynth = (v, p) => {
  tone(v, {
    type: "sine",
    from: jitter(p.random, 120, 0.15) * p.pitch,
    to: 65 * p.pitch,
    sweepMs: 50,
    decayMs: 50,
    peak: p.gain,
  });
  noiseBurst(v, {
    kind: "brown",
    filter: [{ type: "lowpass", from: jitter(p.random, 600, 0.2) * p.pitch, q: 0.7 }],
    decayMs: 35,
    peak: p.gain * 0.5,
  });
};

/** The one-shots of the Busy Street (chapter 4). */
export const streetSynths = {
  carHorn,
  carPass,
  knockout,
  chefBack,
  walkerStep,
} satisfies Partial<Record<OneShotName, OneShotSynth>>;
