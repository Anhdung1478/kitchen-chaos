import type { LoopHandle, LoopName, LoopSynth, SynthParams } from "../types";
import type { Voice } from "../voice";
import { CRACKLE_Q, drawCrackle } from "./kitchen";
import { clampHz, jitter, noiseBurst, tone } from "./primitives";

/** A tick never creates more micro-events than this, whatever its window (a tab that slept). */
export const MAX_EVENTS_PER_TICK = 12;

/** Bright waveforms (triangles) are low-passed here, per the plan's rule of at most 8 kHz. */
const BRIGHT_LOWPASS_HZ = 8000;
/** The fire loop has no content above this. */
const FIRE_LOWPASS_HZ = 6000;

/**
 * A small seeded generator (mulberry32). Each loop draws its seed from the injected `random` when it
 * starts and then uses only this stream, so one loop's events never shift another loop's.
 */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A sine LFO feeding `target` through a scaling gain of `depth`. Its start phase is random: the
 * oscillator starts up to one period after the loop (the param rests at its own value until then).
 */
function lfo(v: Voice, p: SynthParams, rateHz: number, depth: number, target: AudioParam): void {
  const osc = v.osc("sine", rateHz);
  const scale = v.gain(depth);
  osc.connect(scale);
  scale.connect(target);
  v.start(osc, v.t0 + p.random() / rateHz);
}

type FilterSpec = readonly [type: BiquadFilterType, hz: number, q?: number];

/** `input` through the filters in series, then a fixed gain of `level` into `into`. */
function chain(
  v: Voice,
  input: AudioNode,
  filters: readonly FilterSpec[],
  level: number,
  into: AudioNode,
): { filters: BiquadFilterNode[]; layer: GainNode } {
  const made = filters.map(([type, hz, q]) => v.filter(type, clampHz(hz), q));
  let tail = input;
  for (const f of made) {
    tail.connect(f);
    tail = f;
  }
  const layer = v.gain(level);
  tail.connect(layer);
  layer.connect(into);
  return { filters: made, layer };
}

/** A looping noise source started with the loop (at a random offset, chosen by the voice). */
function bed(v: Voice, kind: "white" | "pink" | "brown"): AudioBufferSourceNode {
  const src = v.noise(kind, true);
  v.start(src, v.t0);
  return src;
}

/**
 * Schedules micro-events at random gaps of `minMs`–`maxMs`. Keeps its own "next event" cursor, so an
 * event is created once even when windows overlap or repeat; an event whose time has passed (the tab
 * slept) is dropped rather than played late, and a tick creates at most MAX_EVENTS_PER_TICK events.
 */
function scheduled(
  v: Voice,
  p: SynthParams,
  minMs: number,
  maxMs: number,
  event: (e: Voice, random: () => number) => void,
): LoopHandle {
  const random = seeded(Math.floor(p.random() * 2 ** 32));
  const gap = () => (minMs + (maxMs - minMs) * random()) / 1000;
  let next = v.t0 + gap();
  return {
    tick(now, until) {
      if (v.ended) return;
      if (next < now) next = now;
      for (let n = 0; n < MAX_EVENTS_PER_TICK && next < until; n++) {
        v.child(next, (e) => event(e, random), random);
        next += gap();
      }
    },
  };
}

/** Bubbling: a brown-noise water body and rising sine "blips" every 60–220 ms. */
const boil: LoopSynth = (v, p) => {
  chain(v, bed(v, "brown"), [["lowpass", 500]], p.gain * 0.4, v.out);
  return scheduled(v, p, 60, 220, (e, r) => {
    const f = Math.min(450, Math.max(180, jitter(r, 300, 0.5))) * p.pitch;
    const sweepMs = jitter(r, 45, 0.4);
    tone(e, {
      type: "sine",
      from: f,
      to: f * 1.8,
      sweepMs,
      attackMs: 2,
      decayMs: 45,
      peak: p.gain * jitter(r, 0.35, 0.5),
    });
  });
};

/** Sizzle: band-limited white noise breathing at 3.1 Hz, and 6 ms pops every 80–300 ms. */
const fry: LoopSynth = (v, p) => {
  const level = p.gain * 0.35;
  const { layer } = chain(
    v,
    bed(v, "white"),
    [
      ["highpass", 3000],
      ["lowpass", 7500],
    ],
    level,
    v.out,
  );
  lfo(v, p, 3.1, level * 0.25, layer.gain);
  return scheduled(v, p, 80, 300, (e, r) => {
    noiseBurst(e, {
      kind: "white",
      filter: [{ type: "bandpass", from: jitter(r, 4500, 0.3) * p.pitch, q: 3 }],
      attackMs: 1,
      decayMs: 3,
      peak: p.gain * jitter(r, 0.4, 0.5),
    });
  });
};

/** Hiss: pink noise band-passed (0.6) plus a low-pass layer swept 1800–3200 Hz (0.4), breathing at 0.7 Hz. No pops. */
const steam: LoopSynth = (v, p) => {
  const breath = v.gain(p.gain);
  breath.connect(v.out);
  const src = bed(v, "pink");
  chain(
    v,
    src,
    [
      ["bandpass", 2800, 0.5],
      ["lowpass", 6000],
    ],
    0.6,
    breath,
  );
  const swept = chain(v, src, [["lowpass", 2500]], 0.4, breath);
  lfo(v, p, 0.4, 700, (swept.filters[0] as BiquadFilterNode).frequency);
  lfo(v, p, 0.7, p.gain * 0.3, breath.gain);
  return {};
};

/** Crackle: a low brown bed and dry cracks every 50–250 ms, one in six a louder snap. */
const grill: LoopSynth = (v, p) => {
  chain(v, bed(v, "brown"), [["lowpass", 400]], p.gain * 0.15, v.out);
  return scheduled(v, p, 50, 250, (e, r) => {
    const snap = r() < 1 / 6;
    const band = { type: "bandpass", from: jitter(r, 2500, 0.5) * p.pitch, q: 2 } as const;
    if (snap) {
      tone(e, {
        type: "triangle",
        from: 180 * p.pitch,
        attackMs: 1,
        decayMs: 5,
        peak: p.gain * 0.7,
        lowpass: BRIGHT_LOWPASS_HZ,
      });
      noiseBurst(e, { kind: "white", filter: [band], attackMs: 1, decayMs: 5, peak: p.gain * 0.7 });
    } else {
      const lengthMs = 3 + 5 * r();
      noiseBurst(e, {
        kind: "white",
        filter: [band],
        attackMs: 1,
        decayMs: Math.max(1, lengthMs - 3),
        peak: p.gain * jitter(r, 0.5, 0.6),
      });
    }
  });
};

/** Roaring crackle: a flickering, wobbling brown-noise roar and crackles every 40–180 ms, all under 6 kHz. */
const fire: LoopSynth = (v, p) => {
  const level = p.gain * 0.5;
  const roar = chain(v, bed(v, "brown"), [["lowpass", 900]], level, v.out);
  lfo(v, p, 5, level * 0.175, roar.layer.gain);
  lfo(v, p, 8.3, level * 0.175, roar.layer.gain);
  lfo(v, p, 0.5, 200, (roar.filters[0] as BiquadFilterNode).frequency);
  return scheduled(v, p, 40, 180, (e, r) => {
    const c = drawCrackle(r);
    noiseBurst(e, {
      kind: "white",
      filter: [
        { type: "bandpass", from: c.centreHz * p.pitch, q: CRACKLE_Q },
        { type: "lowpass", from: FIRE_LOWPASS_HZ },
      ],
      attackMs: 1,
      decayMs: c.lengthMs - 3,
      peak: p.gain * c.peak,
    });
  });
};

/** Hissy spray: white noise band-passed (centre drifting 4500–5500 Hz) at 0.6 and pink at 0.4, with 14 Hz turbulence. */
const extinguisher: LoopSynth = (v, p) => {
  const mix = v.gain(p.gain);
  mix.connect(v.out);
  const spray = chain(
    v,
    bed(v, "white"),
    [
      ["bandpass", 5000, 0.6],
      ["lowpass", 8000],
    ],
    0.6,
    mix,
  );
  chain(v, bed(v, "pink"), [["lowpass", 2500]], 0.4, mix);
  lfo(v, p, 14, p.gain * 0.1, mix.gain);
  lfo(v, p, 0.3, 500, (spray.filters[0] as BiquadFilterNode).frequency);
  return {};
};

/** The cooking, fire and extinguisher loops. */
export const cookingLoops = {
  boil,
  fry,
  steam,
  grill,
  fire,
  extinguisher,
} satisfies Record<LoopName, LoopSynth>;
