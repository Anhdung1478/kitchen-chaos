import type { Rng } from "./types";

/** mulberry32. The seed is taken as uint32. All arithmetic is 32-bit integer (Math.imul, | 0, >>> 0). */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    /** Uniform integer in [0, n). n must be a positive integer (not checked). Exactly one draw. */
    int: (n: number): number => Math.floor(next() * n),
  };
}
