import { BoxGeometry, MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";
import {
  createParticlePool,
  hazeSizeAt,
  sizeAt,
  type ParticlePool,
  type ParticleSpawn,
} from "./pool";

function spawnAt(x: number, overrides: Partial<ParticleSpawn> = {}): ParticleSpawn {
  return {
    x,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    life: 1,
    size: 0.1,
    grow: 1,
    gravity: 0,
    drag: 0,
    spin: 0,
    r: 1,
    g: 1,
    b: 1,
    alpha: 1,
    ...overrides,
  };
}

const makePool = (capacity: number): ParticlePool =>
  createParticlePool(new BoxGeometry(), new MeshBasicMaterial(), capacity);

/** The 16 floats of instance i. */
const matrixOf = (pool: ParticlePool, i: number): number[] =>
  Array.from(pool.mesh.instanceMatrix.array.slice(i * 16, i * 16 + 16));

describe("sizeAt", () => {
  it("grows to size by 20 %, to size·grow by 65 %, and shrinks to 0 at the end", () => {
    expect(sizeAt(0, 2, 3)).toBe(0);
    expect(sizeAt(0.1, 2, 3)).toBeCloseTo(1, 10);
    expect(sizeAt(0.2, 2, 3)).toBeCloseTo(2, 10);
    expect(sizeAt(0.425, 2, 3)).toBeCloseTo(4, 10);
    expect(sizeAt(0.65, 2, 3)).toBeCloseTo(6, 10);
    expect(sizeAt(0.825, 2, 3)).toBeCloseTo(3, 10);
    expect(sizeAt(1, 2, 3)).toBe(0);
  });
});

describe("a fading pool", () => {
  it("grows evenly to size·grow, at full size from its birth", () => {
    expect(hazeSizeAt(0, 2, 1.5)).toBe(2);
    expect(hazeSizeAt(0.5, 2, 1.5)).toBeCloseTo(2.5, 10);
    expect(hazeSizeAt(1, 2, 1.5)).toBe(0);
  });

  it("carries each particle's opacity, falling evenly to 0, where a transform has a 0", () => {
    const pool = createParticlePool(new BoxGeometry(), new MeshBasicMaterial(), 2, true);
    pool.spawn(spawnAt(0, { alpha: 0.6, grow: 2 }));
    expect(matrixOf(pool, 0)[3]).toBeCloseTo(0.6, 5);
    pool.step(0.5);
    expect(matrixOf(pool, 0)[3]).toBeCloseTo(0.3, 5);
    expect(matrixOf(pool, 0)[0]).toBeCloseTo(0.15, 5);
    pool.step(0.6);
    expect(pool.live).toBe(0);
    const solid = makePool(1);
    solid.spawn(spawnAt(0, { alpha: 0.6 }));
    solid.step(0.5);
    expect(matrixOf(solid, 0)[3]).toBe(0);
  });
});

describe("createParticlePool", () => {
  it("starts empty, never culled, casting no shadow, with every matrix at zero scale", () => {
    const pool = makePool(8);
    expect(pool.capacity).toBe(8);
    expect(pool.live).toBe(0);
    expect(pool.mesh.count).toBe(0);
    expect(pool.mesh.frustumCulled).toBe(false);
    expect(pool.mesh.castShadow).toBe(false);
    expect(pool.mesh.instanceColor?.array.length).toBe(24);
    expect(Array.from(pool.mesh.instanceMatrix.array).every((v) => v === 0)).toBe(true);
  });

  it("rejects a capacity that is not a positive integer", () => {
    expect(() => makePool(0)).toThrow(RangeError);
    expect(() => makePool(2.5)).toThrow(RangeError);
  });

  it("overwrites the oldest particles when full", () => {
    const pool = makePool(4);
    for (let i = 0; i < 6; i += 1) pool.spawn(spawnAt(i + 1));
    expect(pool.live).toBe(4);
    expect(pool.mesh.count).toBe(4);
    // Slots 0 and 1 held the first two particles (x = 1, 2); they now hold the fifth and sixth.
    expect(matrixOf(pool, 0)[12]).toBe(5);
    expect(matrixOf(pool, 1)[12]).toBe(6);
    expect(matrixOf(pool, 2)[12]).toBe(3);
    expect(matrixOf(pool, 3)[12]).toBe(4);
    // The next overwrite takes the next oldest (x = 3), not one of the newest.
    pool.spawn(spawnAt(7));
    expect(matrixOf(pool, 2)[12]).toBe(7);
  });

  it("reuses a dead slot before overwriting a live one", () => {
    const pool = makePool(4);
    pool.spawn(spawnAt(1, { life: 10 }));
    for (let i = 0; i < 3; i += 1) pool.spawn(spawnAt(2 + i, { life: 0.1 }));
    pool.step(0.2);
    expect(pool.live).toBe(1);
    pool.spawn(spawnAt(9));
    expect(pool.live).toBe(2);
    expect(matrixOf(pool, 0)[12]).toBe(1);
    expect(matrixOf(pool, 1)[12]).toBe(9);
  });

  it("writes colours per instance", () => {
    const pool = makePool(2);
    pool.spawn(spawnAt(0, { r: 0.25, g: 0.5, b: 0.75 }));
    expect(Array.from(pool.mesh.instanceColor?.array.slice(0, 3) ?? [])).toEqual([0.25, 0.5, 0.75]);
  });

  it("kills particles after their life, leaving zero matrices and count 0", () => {
    const pool = makePool(8);
    for (let i = 0; i < 5; i += 1) pool.spawn(spawnAt(i, { life: 0.5 }));
    for (let i = 0; i < 30; i += 1) pool.step(1 / 60);
    expect(pool.live).toBe(0);
    expect(pool.mesh.count).toBe(0);
    expect(Array.from(pool.mesh.instanceMatrix.array).every((v) => v === 0)).toBe(true);
  });

  it("sets count to the highest live index + 1", () => {
    const pool = makePool(8);
    pool.spawn(spawnAt(0, { life: 1 }));
    pool.spawn(spawnAt(1, { life: 1 }));
    pool.spawn(spawnAt(2, { life: 0.1 }));
    expect(pool.mesh.count).toBe(3);
    pool.step(0.2);
    expect(pool.live).toBe(2);
    expect(pool.mesh.count).toBe(2);
  });

  it("falls under gravity as y = -½·g·t² with no drag", () => {
    const pool = makePool(1);
    pool.spawn(spawnAt(0, { gravity: -9 }));
    for (let i = 0; i < 12; i += 1) pool.step(1 / 60);
    const y = matrixOf(pool, 0)[13] ?? NaN;
    const expected = -0.5 * 9 * 0.2 * 0.2;
    expect(Math.abs(y - expected) / Math.abs(expected)).toBeLessThan(0.02);
  });

  it("integrates drag with gravity exactly, whatever the step", () => {
    const rising = { vy: 3, gravity: -5, drag: 1.5, life: 5 };
    const coarse = makePool(1);
    const fine = makePool(1);
    coarse.spawn(spawnAt(0, rising));
    fine.spawn(spawnAt(0, rising));
    coarse.step(0.1);
    for (let i = 0; i < 10; i += 1) fine.step(0.01);
    expect(matrixOf(fine, 0)[13]).toBeCloseTo(matrixOf(coarse, 0)[13] ?? NaN, 5);

    // y(t) = (g/k)·t + (v0 - g/k)·(1 - e^(-k·t))/k
    const pool = makePool(1);
    pool.spawn(spawnAt(0, rising));
    for (let i = 0; i < 36; i += 1) pool.step(1 / 60);
    const t = 0.6;
    const terminal = -5 / 1.5;
    const expected = terminal * t + ((3 - terminal) * (1 - Math.exp(-1.5 * t))) / 1.5;
    expect(matrixOf(pool, 0)[13]).toBeCloseTo(expected, 5);
  });

  it("uploads only what changed, and nothing while idle", () => {
    const pool = makePool(16);
    const matrices = pool.mesh.instanceMatrix;
    const colors = pool.mesh.instanceColor;
    const idle = matrices.version;
    for (let i = 0; i < 10; i += 1) pool.step(1 / 60);
    expect(matrices.version).toBe(idle);
    for (let i = 0; i < 3; i += 1) pool.spawn(spawnAt(i, { life: 0.1 + 0.1 * i }));
    expect(matrices.updateRanges).toEqual([{ start: 0, count: 3 * 16 }]);
    expect(colors?.updateRanges).toEqual([{ start: 0, count: 3 * 3 }]);
    matrices.clearUpdateRanges(); // what the renderer does after an upload
    pool.step(0.25); // kills slots 0 and 1; slot 2 lives
    expect(pool.mesh.count).toBe(3);
    matrices.clearUpdateRanges(); // rendered
    pool.step(0.1); // kills slot 2: its zeros must still upload
    expect(pool.mesh.count).toBe(0);
    expect(matrices.updateRanges).toEqual([{ start: 0, count: 3 * 16 }]);
    const settled = matrices.version;
    for (let i = 0; i < 10; i += 1) pool.step(1 / 60);
    expect(matrices.version).toBe(settled);
  });

  it("slows velocity by exp(-drag·dt)", () => {
    const pool = makePool(1);
    pool.spawn(spawnAt(0, { vx: 2, drag: 3, life: 5 }));
    for (let i = 0; i < 120; i += 1) pool.step(1 / 60);
    const x = matrixOf(pool, 0)[12] ?? NaN;
    // ∫ 2·e^(-3t) dt from 0 to 2 = (2/3)(1 - e^-6).
    expect(x).toBeCloseTo((2 / 3) * (1 - Math.exp(-6)), 2);
  });

  it("scales the matrix by size over life and spins about a fixed axis", () => {
    const pool = makePool(1);
    pool.spawn(spawnAt(0, { size: 0.5, grow: 1, life: 1, spin: 4 }));
    pool.step(0.4);
    const m = matrixOf(pool, 0);
    const sx = Math.hypot(m[0] ?? 0, m[1] ?? 0, m[2] ?? 0);
    const sy = Math.hypot(m[4] ?? 0, m[5] ?? 0, m[6] ?? 0);
    expect(sx).toBeCloseTo(0.5, 6);
    expect(sy).toBeCloseTo(0.5, 6);
    // Spinning: not the identity rotation.
    expect(m[0]).not.toBeCloseTo(0.5, 3);
  });

  it("keeps a particle with no spin upright", () => {
    const pool = makePool(1);
    pool.spawn(spawnAt(0, { vx: 1.3, vz: -0.4, life: 1, spin: 0 }));
    pool.step(0.3);
    const m = matrixOf(pool, 0);
    expect(m[1]).toBe(0);
    expect(m[4]).toBe(0);
    expect(m[5]).toBeGreaterThan(0);
  });

  it("changes nothing on dt = 0, and stays finite on a huge dt", () => {
    const pool = makePool(4);
    pool.spawn(spawnAt(0, { vy: 3, gravity: -9, drag: 2, life: 2 }));
    pool.step(0.1);
    const before = Array.from(pool.mesh.instanceMatrix.array);
    pool.step(0);
    pool.step(Number.NaN);
    pool.step(-1);
    expect(Array.from(pool.mesh.instanceMatrix.array)).toEqual(before);
    pool.spawn(spawnAt(0, { vy: 3, gravity: -9, drag: 2, life: 1e9 }));
    pool.step(5);
    expect(Array.from(pool.mesh.instanceMatrix.array).every(Number.isFinite)).toBe(true);
  });

  it("ignores a particle without a positive life", () => {
    const pool = makePool(2);
    pool.spawn(spawnAt(0, { life: 0 }));
    pool.spawn(spawnAt(0, { life: Number.NaN }));
    expect(pool.live).toBe(0);
  });

  it("clears every particle", () => {
    const pool = makePool(4);
    for (let i = 0; i < 3; i += 1) pool.spawn(spawnAt(i + 1));
    pool.step(0.3);
    pool.clear();
    expect(pool.live).toBe(0);
    expect(pool.mesh.count).toBe(0);
    expect(Array.from(pool.mesh.instanceMatrix.array).every((v) => v === 0)).toBe(true);
    pool.spawn(spawnAt(8));
    expect(matrixOf(pool, 0)[12]).toBe(8);
  });

  it("allocates nothing after construction: its arrays stay the same objects", () => {
    const pool = makePool(16);
    const matrices = pool.mesh.instanceMatrix.array;
    const colors = pool.mesh.instanceColor?.array;
    for (let i = 0; i < 200; i += 1) {
      pool.spawn(spawnAt(i, { life: 0.3 }));
      pool.step(1 / 60);
    }
    expect(pool.mesh.instanceMatrix.array).toBe(matrices);
    expect(pool.mesh.instanceColor?.array).toBe(colors);
  });
});
