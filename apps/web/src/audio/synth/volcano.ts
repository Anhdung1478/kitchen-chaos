import type { OneShotName, OneShotSynth } from "../types";
import { jitter, noiseBurst, tone } from "./primitives";

/** The ground before an eruption, 3 s as the warning: a swelling low roar with two falling stones. */
const rumble: OneShotSynth = (v, p) => {
  noiseBurst(v, {
    kind: "brown",
    filter: [{ type: "lowpass", from: 320 * p.pitch }],
    attackMs: 900,
    decayMs: 2100,
    peak: p.gain * 0.8,
  });
  tone(v, {
    type: "triangle",
    from: 70 * p.pitch,
    to: 48 * p.pitch,
    sweepMs: 3000,
    attackMs: 900,
    decayMs: 2100,
    peak: p.gain * 0.35,
    lowpass: 220,
  });
  for (const at of [0.6, 1.7]) {
    noiseBurst(v, {
      kind: "brown",
      filter: [{ type: "lowpass", from: 600 * p.pitch }],
      at,
      attackMs: 30,
      decayMs: 350,
      peak: p.gain * 0.25,
    });
  }
};

/** An ember hits the floor: a thud, then a short sizzle. */
const emberLand: OneShotSynth = (v, p) => {
  tone(v, {
    type: "sine",
    from: jitter(p.random, 160, 0.12) * p.pitch,
    to: 55 * p.pitch,
    sweepMs: 120,
    decayMs: 150,
    peak: p.gain * 0.8,
  });
  noiseBurst(v, {
    kind: "brown",
    filter: [{ type: "lowpass", from: 900 * p.pitch }],
    decayMs: 90,
    peak: p.gain * 0.5,
  });
  noiseBurst(v, {
    kind: "white",
    filter: [
      { type: "highpass", from: 3000 * p.pitch },
      { type: "lowpass", from: 7000 * p.pitch },
    ],
    at: 0.03,
    attackMs: 20,
    decayMs: 300,
    peak: p.gain * 0.35,
  });
};

/** The one-shots of the Volcano Rim (chapter 6). */
export const volcanoSynths = {
  rumble,
  emberLand,
} satisfies Partial<Record<OneShotName, OneShotSynth>>;
