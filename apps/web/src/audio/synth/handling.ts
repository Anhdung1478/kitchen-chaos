import type { OneShotName, OneShotSynth, SynthParams } from "../types";
import type { Voice } from "../voice";
import { clampHz, jitter, noiseBurst, tone } from "./primitives";

/** Where and how loud a reused sub-sound plays inside a bigger one. */
interface Placement {
  at: number;
  /** Multiplies the sub-sound's peak. */
  level: number;
  /** Multiplies its frequencies on top of `params.pitch`. */
  pitch: number;
}

/** Bright waveforms (triangles) are low-passed here, per the plan's rule of at most 8 kHz. */
const BRIGHT_LOWPASS_HZ = 8000;

const HERE: Placement = { at: 0, level: 1, pitch: 1 };

/** "Pop": a rising sine plus a quiet triangle an octave up. About 80 ms. */
function pop(v: Voice, p: SynthParams, w: Placement): void {
  const f = jitter(p.random, 520, 0.06) * p.pitch * w.pitch;
  const sweep = { to: 980 * p.pitch * w.pitch, sweepMs: 55, at: w.at, attackMs: 2, decayMs: 60 };
  tone(v, { type: "sine", from: f, peak: p.gain * w.level, ...sweep });
  tone(v, {
    type: "triangle",
    from: f * 2,
    peak: p.gain * w.level * 0.3,
    ...sweep,
    to: sweep.to * 2,
    lowpass: BRIGHT_LOWPASS_HZ,
  });
}

/** "Tap": a falling sine plus a short brown-noise thud. About 75 ms. */
function tap(v: Voice, p: SynthParams, w: Placement): void {
  const pm = p.pitch * w.pitch;
  tone(v, {
    type: "sine",
    from: jitter(p.random, 330, 0.06) * pm,
    to: 180 * pm,
    sweepMs: 50,
    at: w.at,
    attackMs: 1,
    decayMs: 55,
    peak: p.gain * w.level,
  });
  noiseBurst(v, {
    kind: "brown",
    filter: [{ type: "lowpass", from: 1200 * pm }],
    at: w.at,
    attackMs: 1,
    decayMs: 25,
    peak: p.gain * w.level * 0.4,
  });
}

const footstep: OneShotSynth = (v, p) => {
  const pm = p.pitch * (p.counter % 2 === 1 ? 0.93 : 1);
  tone(v, {
    type: "sine",
    from: jitter(p.random, 150, 0.12) * pm,
    to: 70 * pm,
    sweepMs: 70,
    attackMs: 3,
    decayMs: 60,
    peak: p.gain,
  });
  noiseBurst(v, {
    kind: "brown",
    filter: [{ type: "lowpass", from: jitter(p.random, 900, 0.2) * pm, q: 0.7 }],
    attackMs: 2,
    decayMs: 45,
    peak: p.gain * 0.6,
  });
};

const dash: OneShotSynth = (v, p) => {
  const t = v.t0;
  const src = v.noise("pink");
  const band = v.filter("bandpass", clampHz(500 * p.pitch), 1.2);
  const layer = v.gain(0);
  src.connect(band);
  band.connect(layer);
  layer.connect(v.out);
  v.env(band.frequency, [
    ["set", clampHz(500 * p.pitch), t],
    ["exp", clampHz(2400 * p.pitch), t + 0.22],
    ["exp", clampHz(900 * p.pitch), t + 0.34],
  ]);
  v.env(layer.gain, [
    ["set", 0, t],
    ["lin", p.gain, t + 0.015],
    ["set", p.gain, t + 0.15],
    ["exp", 0.0001, t + 0.34],
  ]);
  v.start(src, t);
  v.stop(src, t + 0.355);
  tone(v, {
    type: "sine",
    from: 280 * p.pitch,
    to: 520 * p.pitch,
    sweepMs: 200,
    attackMs: 15,
    decayMs: 325,
    peak: p.gain * 0.25,
  });
};

/**
 * Layer peaks are 1 + 0.4 + 0.35 = 1.75 of the voice level, so 0.55 x 1.75 = 0.9625 summed at `out`;
 * `expectSoundRules` guards that sum (at most 1.0).
 */
const chop: OneShotSynth = (v, p) => {
  const pm = p.pitch * (p.counter % 3 === 2 ? 1.12 : 1);
  tone(v, {
    type: "sine",
    from: jitter(p.random, 210, 0.08) * pm,
    to: 90 * pm,
    sweepMs: 80,
    attackMs: 1,
    decayMs: 90,
    peak: p.gain,
  });
  tone(v, {
    type: "triangle",
    from: jitter(p.random, 520, 0.1) * pm,
    attackMs: 1,
    decayMs: 35,
    peak: p.gain * 0.4,
    lowpass: BRIGHT_LOWPASS_HZ,
  });
  noiseBurst(v, {
    kind: "white",
    filter: [
      { type: "highpass", from: 2500 * p.pitch },
      { type: "lowpass", from: 6500 * p.pitch },
    ],
    attackMs: 1,
    decayMs: 18,
    peak: p.gain * 0.35,
  });
};

const pickup: OneShotSynth = (v, p) => pop(v, p, HERE);

const place: OneShotSynth = (v, p) => tap(v, p, HERE);

const throwIt: OneShotSynth = (v, p) => {
  noiseBurst(v, {
    kind: "pink",
    filter: [{ type: "bandpass", from: 700 * p.pitch, to: 2200 * p.pitch, sweepMs: 140, q: 2 }],
    attackMs: 8,
    decayMs: 100,
    peak: p.gain,
  });
  pop(v, p, { at: 0, level: 0.5, pitch: 1 });
};

const catchIt: OneShotSynth = (v, p) => {
  tap(v, p, { at: 0, level: 0.8, pitch: 1.3 });
  pop(v, p, { at: 0.04, level: 0.8, pitch: 1.2 });
};

const trash: OneShotSynth = (v, p) => {
  tone(v, {
    type: "triangle",
    from: 300 * p.pitch,
    to: 110 * p.pitch,
    sweepMs: 180,
    attackMs: 3,
    decayMs: 190,
    peak: p.gain,
  });
  noiseBurst(v, {
    kind: "brown",
    filter: [{ type: "lowpass", from: 700 * p.pitch }],
    attackMs: 5,
    decayMs: 150,
    peak: p.gain * 0.5,
  });
  tap(v, p, { at: 0.12, level: 0.4, pitch: 1 });
};

/** The movement and handling sounds. */
export const handlingSynths = {
  footstep,
  dash,
  chop,
  pickup,
  place,
  throw: throwIt,
  catch: catchIt,
  trash,
} satisfies Partial<Record<OneShotName, OneShotSynth>>;
