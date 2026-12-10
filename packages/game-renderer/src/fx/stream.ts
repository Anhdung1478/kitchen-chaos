/**
 * Seeded random streams for the effects: the mulberry32 step of `createPrng` (prng.ts), with its state kept in a
 * Uint32Array instead of a closure, so a stream can be re-seeded per effect without allocating.
 */

/** The next number in [0, 1); the same sequence as `createPrng(seed)` for a state seeded with `seedStream`. */
export function nextRandom(state: Uint32Array): number {
  const s = ((state[0] ?? 0) + 0x6d2b79f5) >>> 0;
  state[0] = s;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function seedStream(state: Uint32Array, seed: number): void {
  state[0] = seed >>> 0;
}

/** One murmur3 round: folds a 32-bit word into a running hash. */
export function hashWord(hash: number, word: number): number {
  let k = Math.imul(word | 0, 0xcc9e2d51);
  k = (k << 15) | (k >>> 17);
  k = Math.imul(k, 0x1b873593);
  let h = (hash | 0) ^ k;
  h = (h << 13) | (h >>> 19);
  return (Math.imul(h, 5) + 0xe6546b64) | 0;
}

/** The murmur3 finaliser: an unsigned 32-bit hash with every input bit spread over the output. */
export function finishHash(hash: number): number {
  let h = hash | 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

const F64 = new Float64Array(1);
const WORDS = new Uint32Array(F64.buffer);

/** Folds the exact bits of a double into the hash (two words), so equal numbers hash equally and nothing rounds. */
export function hashNumber(hash: number, value: number): number {
  F64[0] = value === 0 ? 0 : value; // -0 and 0 hash alike
  return hashWord(hashWord(hash, WORDS[0] ?? 0), WORDS[1] ?? 0);
}
