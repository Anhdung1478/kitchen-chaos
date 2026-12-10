import type { NoiseBuffers } from "./types";

/** Length of each noise buffer. */
export const NOISE_SECONDS = 2;
/** Brown noise is normalised to this peak. */
const BROWN_PEAK = 0.9;
/** Leak of the brown-noise integrator. */
const BROWN_LEAK = 0.02;

/** Uniform white noise in -1…1. */
export function fillWhite(data: Float32Array, random: () => number): void {
  for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1;
}

/** Pink noise: Paul Kellet's filter of white noise. */
export function fillPink(data: Float32Array, random: () => number): void {
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < data.length; i++) {
    const w = random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
}

/** Brown noise: a leaky integrator of white noise, normalised to a peak of 0.9. */
export function fillBrown(data: Float32Array, random: () => number): void {
  let last = 0;
  let peak = 0;
  for (let i = 0; i < data.length; i++) {
    const w = random() * 2 - 1;
    last = (last + BROWN_LEAK * w) / (1 + BROWN_LEAK);
    data[i] = last;
    peak = Math.max(peak, Math.abs(last));
  }
  if (peak === 0) return;
  const scale = BROWN_PEAK / peak;
  for (let i = 0; i < data.length; i++) data[i] = (data[i] as number) * scale;
}

/** Builds the three 2-second mono buffers at the context's sample rate. */
export function createNoiseBuffers(ctx: AudioContext, random: () => number): NoiseBuffers {
  const make = (fill: (data: Float32Array, random: () => number) => void): AudioBuffer => {
    const buffer = ctx.createBuffer(1, Math.round(NOISE_SECONDS * ctx.sampleRate), ctx.sampleRate);
    fill(buffer.getChannelData(0), random);
    return buffer;
  };
  return { white: make(fillWhite), pink: make(fillPink), brown: make(fillBrown) };
}
