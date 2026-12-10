import { describe, expect, it } from "vitest";
import { createCollisionWorld, isSolid, setTileSolid } from "./world";

describe("collision world", () => {
  it("fills solid row-major from solidAt", () => {
    const w = createCollisionWorld(3, 2, (x) => x === 1);
    expect(w.width).toBe(3);
    expect(w.height).toBe(2);
    expect(Array.from(w.solid)).toEqual([0, 1, 0, 0, 1, 0]);
  });

  it("is row-major: index = y * width + x", () => {
    const w = createCollisionWorld(3, 2, (x, y) => x === 2 && y === 0);
    expect(Array.from(w.solid)).toEqual([0, 0, 1, 0, 0, 0]);
    const v = createCollisionWorld(3, 2, (x, y) => x === 0 && y === 1);
    expect(Array.from(v.solid)).toEqual([0, 0, 0, 1, 0, 0]);
  });

  it("setTileSolid sets and clears a tile", () => {
    const w = createCollisionWorld(3, 2, (x) => x === 1);
    setTileSolid(w, 0, 0, true);
    expect(w.solid[0]).toBe(1);
    setTileSolid(w, 1, 0, false);
    expect(w.solid[1]).toBe(0);
    expect(Array.from(w.solid)).toEqual([1, 0, 0, 0, 1, 0]);
  });

  it("isSolid reads tiles and treats everything outside as solid", () => {
    const w = createCollisionWorld(3, 2, (x) => x === 1);
    expect(isSolid(w, 0, 0)).toBe(false);
    expect(isSolid(w, 1, 1)).toBe(true);
    expect(isSolid(w, -1, 0)).toBe(true);
    expect(isSolid(w, 3, 1)).toBe(true);
    expect(isSolid(w, 0, -1)).toBe(true);
    expect(isSolid(w, 0, 2)).toBe(true);
  });

  it("setTileSolid throws out of bounds and leaves the grid unchanged", () => {
    const w = createCollisionWorld(3, 2, () => false);
    expect(() => setTileSolid(w, 3, 0, true)).toThrow();
    expect(() => setTileSolid(w, -1, 0, true)).toThrow();
    expect(() => setTileSolid(w, 0, 2, true)).toThrow();
    expect(() => setTileSolid(w, 0, -1, true)).toThrow();
    expect(Array.from(w.solid)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it("isSolid fails closed for fractional, NaN and infinite coordinates", () => {
    const w = createCollisionWorld(3, 2, () => false);
    expect(isSolid(w, 1.5, 0)).toBe(true);
    expect(isSolid(w, 1, 0.5)).toBe(true);
    expect(isSolid(w, Number.NaN, 0)).toBe(true);
    expect(isSolid(w, 0, Number.NaN)).toBe(true);
    expect(isSolid(w, Number.POSITIVE_INFINITY, 0)).toBe(true);
    expect(isSolid(w, 0, Number.NEGATIVE_INFINITY)).toBe(true);
  });

  it("isSolid treats negative zero as tile 0", () => {
    const w = createCollisionWorld(3, 2, () => false);
    expect(isSolid(w, -0, -0)).toBe(false);
    const s = createCollisionWorld(3, 2, (x, y) => x === 0 && y === 0);
    expect(isSolid(s, -0, -0)).toBe(true);
  });

  it("setTileSolid throws on fractional, NaN and infinite coordinates", () => {
    const w = createCollisionWorld(3, 2, () => false);
    expect(() => setTileSolid(w, 1.5, 0, true)).toThrow();
    expect(() => setTileSolid(w, 0, 0.5, true)).toThrow();
    expect(() => setTileSolid(w, Number.NaN, 0, true)).toThrow();
    expect(() => setTileSolid(w, 0, Number.POSITIVE_INFINITY, true)).toThrow();
    expect(Array.from(w.solid)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it.each([
    [1.5, 2],
    [3, 0.5],
    [0, 2],
    [3, 0],
    [-1, 2],
    [3, -2],
    [Number.NaN, 2],
    [3, Number.POSITIVE_INFINITY],
  ])("createCollisionWorld throws for size %f x %f", (width, height) => {
    expect(() => createCollisionWorld(width, height, () => false)).toThrow(/size/);
  });
});
