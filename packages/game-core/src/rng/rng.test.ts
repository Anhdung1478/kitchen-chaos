import { describe, expect, it } from "vitest";
import { createRng } from "./rng";

const MASK = 0xffffffffn;

/** Independent mulberry32 written with BigInt: the test's reference for the algorithm. */
function referenceDraws(seed: number, count: number): number[] {
  let a = BigInt(seed >>> 0);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    a = (a + 0x6d2b79f5n) & MASK;
    let t = ((a ^ (a >> 15n)) * (1n | a)) & MASK;
    t = ((t + (((t ^ (t >> 7n)) * (61n | t)) & MASK)) & MASK) ^ t;
    out.push(Number((t ^ (t >> 14n)) & MASK) / 4294967296);
  }
  return out;
}

function draws(seed: number, count: number): number[] {
  const rng = createRng(seed);
  return Array.from({ length: count }, () => rng.next());
}

describe("createRng", () => {
  it("pins the first values of seed 1", () => {
    const [a, b, c] = draws(1, 3);
    expect(a).toBeCloseTo(0.6270739406, 10);
    expect(b).toBeCloseTo(0.0027357212, 10);
    expect(c).toBeCloseTo(0.52744704, 10);
  });

  it("pins the first values of seed 42", () => {
    const [a, b, c] = draws(42, 3);
    expect(a).toBeCloseTo(0.6011037519, 10);
    expect(b).toBeCloseTo(0.448290559, 10);
    expect(c).toBeCloseTo(0.8524657935, 10);
  });

  it.each([0, 1, 42, 0x7fffffff, 0x80000000, 4294967295, 123456789])(
    "matches the BigInt reference exactly for seed %i over 200 draws",
    (seed) => {
      expect(draws(seed, 200)).toEqual(referenceDraws(seed, 200));
    },
  );

  it("takes the seed as uint32: -1 equals 4294967295, 2^32 equals 0, fractions truncate", () => {
    expect(draws(-1, 10)).toEqual(draws(4294967295, 10));
    expect(draws(4294967296, 10)).toEqual(draws(0, 10));
    expect(draws(5.9, 10)).toEqual(draws(5, 10));
  });

  it("gives different streams for seeds 0 and 4294967295", () => {
    expect(draws(0, 3)).not.toEqual(draws(4294967295, 3));
  });

  it("next() stays in [0, 1)", () => {
    for (const seed of [0, 1, 4294967295]) {
      for (const v of draws(seed, 5000)) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(1);
      }
    }
  });

  it("int(6) from seed 42 gives 3, 2, 5, 4, 1", () => {
    const rng = createRng(42);
    expect(Array.from({ length: 5 }, () => rng.int(6))).toEqual([3, 2, 5, 4, 1]);
  });

  it("int(n) is exactly floor(next() * n) and consumes exactly one draw per call", () => {
    const a = createRng(7);
    const b = createRng(7);
    const ns = [1, 2, 3, 6, 10, 100, 1000];
    for (let i = 0; i < 70; i++) {
      const n = ns[i % ns.length] ?? 1;
      expect(a.int(n)).toBe(Math.floor(b.next() * n));
    }
    // Interleaving int and next keeps both generators in step: one draw per int call.
    expect(a.next()).toBe(b.next());
  });

  it("int(1) is always 0 and still consumes one draw", () => {
    const a = createRng(11);
    const b = createRng(11);
    for (let i = 0; i < 20; i++) {
      expect(a.int(1)).toBe(0);
      b.next();
    }
    expect(a.next()).toBe(b.next());
  });

  it("int(n) covers [0, n) with a roughly uniform spread", () => {
    const rng = createRng(2024);
    const counts = new Array<number>(6).fill(0);
    for (let i = 0; i < 60000; i++) {
      const v = rng.int(6);
      expect(Number.isInteger(v)).toBe(true);
      counts[v] = (counts[v] ?? 0) + 1;
    }
    for (const c of counts) {
      expect(c).toBeGreaterThan(9500);
      expect(c).toBeLessThan(10500);
    }
  });

  it("two generators with the same seed stay identical over 10000 draws", () => {
    const a = createRng(99);
    const b = createRng(99);
    for (let i = 0; i < 10000; i++) {
      expect(a.next()).toBe(b.next());
    }
  });

  it("generators are independent: drawing from one does not move another", () => {
    const a = createRng(5);
    const b = createRng(5);
    a.next();
    a.next();
    expect(b.next()).toBe(draws(5, 1)[0]);
  });
});
