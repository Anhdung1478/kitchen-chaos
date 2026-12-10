export interface Rng {
  /** Uniform float in [0, 1). mulberry32. */
  next(): number;
  /** Uniform integer in [0, n). Exactly one next() call: Math.floor(next() * n). */
  int(n: number): number;
}
