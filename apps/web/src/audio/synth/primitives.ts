import { NOISE_SECONDS } from "../noise";
import { EXP_FLOOR, MIN_ATTACK_S, NOISE_MAX_OFFSET_S, type Voice } from "../voice";

/** How long a source runs on after its envelope reaches the floor, before `stop`. */
export const STOP_TAIL_S = 0.015;
/** Bright waveforms (triangles, broadband noise) go through a low-pass at this cutoff or lower (the plan's 8 kHz rule). */
export const BRIGHT_LOWPASS_HZ = 8000;
/** The longest a noise source can play from any random offset without reaching its buffer's end. */
const NOISE_ALWAYS_LEFT_S = NOISE_SECONDS - NOISE_MAX_OFFSET_S;
const MIN_HZ = 20;
const MAX_HZ = 20000;

/** Keeps a frequency inside the audible range the engine allows (20 Hz to 20 kHz). */
export function clampHz(hz: number): number {
  return Math.min(MAX_HZ, Math.max(MIN_HZ, hz));
}

/** `centre × (1 ± spread)`: `random()` in [0, 1) maps to the factor 1 - spread … 1 + spread. */
export function jitter(random: () => number, centre: number, spread: number): number {
  return centre * (1 + spread * (2 * random() - 1));
}

/** The frequency of a MIDI note (69 = A4 = 440 Hz). */
export const midiToHz = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

/**
 * Puts the layer's envelope on `layer.gain`: silent at `t`, a linear attack (at least 3 ms) to `peak`,
 * then an exponential decay to 0.0001. Returns the time the envelope reaches the floor.
 */
function layerEnvelope(
  v: Voice,
  layer: GainNode,
  t: number,
  attackMs: number | undefined,
  decayMs: number,
  peak: number,
): number {
  const attack = Math.max(MIN_ATTACK_S, (attackMs ?? 0) / 1000);
  const peakAt = t + attack;
  const end = peakAt + decayMs / 1000;
  v.env(layer.gain, [
    ["set", 0, t],
    ["lin", peak, peakAt],
    ["exp", EXP_FLOOR, end],
  ]);
  return end;
}

export interface ToneOptions {
  type: OscillatorType;
  /** Start frequency in Hz (the caller applies jitter and pitch). */
  from: number;
  /** If set, the frequency glides exponentially to this over `sweepMs` (default `decayMs`). */
  to?: number;
  sweepMs?: number;
  /** Start offset in seconds from the voice's start. */
  at?: number;
  /** Attack in ms; never below 3. */
  attackMs?: number;
  /** Time from the end of the attack until the exponential decay reaches 0.0001. */
  decayMs: number;
  peak: number;
  /** Optional lowpass cutoff in Hz. */
  lowpass?: number;
}

/**
 * One oscillator with its own layer gain: 3 ms minimum attack, an exponential decay to 0.0001 and a
 * `stop` 15 ms after the envelope reaches the floor.
 */
export function tone(v: Voice, o: ToneOptions): void {
  const t = v.t0 + (o.at ?? 0);
  const from = clampHz(o.from);
  const osc = v.osc(o.type, from);
  const layer = v.gain(0);
  if (o.lowpass !== undefined) {
    const lp = v.filter("lowpass", clampHz(o.lowpass));
    osc.connect(lp);
    lp.connect(layer);
  } else {
    osc.connect(layer);
  }
  layer.connect(v.out);
  if (o.to !== undefined && o.to !== o.from) {
    v.env(osc.frequency, [
      ["set", from, t],
      ["exp", clampHz(o.to), t + (o.sweepMs ?? o.decayMs) / 1000],
    ]);
  }
  const end = layerEnvelope(v, layer, t, o.attackMs, o.decayMs, o.peak);
  v.start(osc, t);
  v.stop(osc, end + STOP_TAIL_S);
}

export interface NoiseFilter {
  type: BiquadFilterType;
  /** Frequency in Hz (the caller applies pitch). */
  from: number;
  /** If set, the frequency glides exponentially to this over `sweepMs`. */
  to?: number;
  sweepMs?: number;
  q?: number;
}

export interface NoiseBurstOptions {
  kind: "white" | "pink" | "brown";
  /** Filters in series, in order. */
  filter?: NoiseFilter[];
  at?: number;
  attackMs?: number;
  decayMs: number;
  peak: number;
}

/**
 * A noise source (random buffer offset, chosen by the voice) through optional filters, with its own
 * layer gain; same envelope and stop rules as `tone`. A burst that the buffer cannot always finish
 * loops it.
 */
export function noiseBurst(v: Voice, o: NoiseBurstOptions): void {
  const t = v.t0 + (o.at ?? 0);
  const src = v.noise(o.kind);
  const layer = v.gain(0);
  let tail: AudioNode = src;
  for (const f of o.filter ?? []) {
    const from = clampHz(f.from);
    const node = v.filter(f.type, from, f.q);
    if (f.to !== undefined && f.to !== f.from) {
      v.env(node.frequency, [
        ["set", from, t],
        ["exp", clampHz(f.to), t + (f.sweepMs ?? o.decayMs) / 1000],
      ]);
    }
    tail.connect(node);
    tail = node;
  }
  tail.connect(layer);
  layer.connect(v.out);
  const end = layerEnvelope(v, layer, t, o.attackMs, o.decayMs, o.peak);
  src.loop = end + STOP_TAIL_S - t > NOISE_ALWAYS_LEFT_S;
  v.start(src, t);
  v.stop(src, end + STOP_TAIL_S);
}
