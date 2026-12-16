import { describe, expect, it } from "vitest";
import { facingToRotationY, FLOOR_ITEM_Y, FLY_Y, gridToWorld, tileCenter } from "./coords";

describe("coords", () => {
  it("puts a tile's centre half a tile in", () => {
    expect(tileCenter(3, 4)).toEqual({ x: 3.5, z: 4.5 });
  });

  it("maps grid x to world x, grid y to world z and writes into out", () => {
    const out = { x: 0, y: 0, z: 0 };
    const r = gridToWorld(2.5, 3.5, FLY_Y, out);
    expect(r).toBe(out);
    expect(out).toEqual({ x: 2.5, y: 0.9, z: 3.5 });
  });

  it("exposes the contract heights", () => {
    expect(FLOOR_ITEM_Y).toBe(0.05);
    expect(FLY_Y).toBe(0.9);
  });

  it("turns facing +y (grid) into rotation 0 (model +z) and facing +x into π/2", () => {
    expect(facingToRotationY(Math.PI / 2)).toBeCloseTo(0, 12);
    expect(facingToRotationY(0)).toBeCloseTo(Math.PI / 2, 12);
  });
});
