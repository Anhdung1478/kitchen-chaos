import { describe, expect, it } from "vitest";
import type { LevelLayout } from "../../types";
import { layoutFromAscii } from "../ascii-layout";
import { LEVEL_FIXTURES } from "../fixtures";
import { computeShoreField, type ShoreField } from "./shore-field";

const fixture = LEVEL_FIXTURES["floating-restaurant"];
const floating = layoutFromAscii("floating-restaurant", fixture.rows, fixture.crates);

/** The texel whose centre (texel i sits at originX + i / texelsPerTile) is nearest the world point (x, z). */
function texelAt(field: ShoreField, x: number, z: number): number {
  const i = Math.round((x - field.originX) * field.texelsPerTile);
  const j = Math.round((z - field.originZ) * field.texelsPerTile);
  const value = field.data[j * field.width + i];
  if (value === undefined) throw new Error(`no texel at (${x}, ${z})`);
  return value;
}

describe("computeShoreField", () => {
  const strip: LevelLayout = {
    levelId: "floating-restaurant",
    width: 3,
    height: 1,
    tiles: ["floor", "water", "floor"],
    stations: [],
  };

  it("stores the distance to the nearest solid cell, clamped at one tile, as 0..255", () => {
    const field = computeShoreField(strip, 8, 0);
    expect(field).toMatchObject({ width: 24, height: 8, originX: 0, originZ: 0, texelsPerTile: 8 });
    expect(field.data).toHaveLength(24 * 8);
    expect(Math.abs(texelAt(field, 1.5, 0.5) - Math.round(0.5 * 255))).toBeLessThanOrEqual(8);
    for (let j = 0; j < 8; j += 1) {
      for (let i = 0; i < 8; i += 1) {
        expect(field.data[j * 24 + i], `left floor texel (${i}, ${j})`).toBe(0);
        expect(field.data[j * 24 + 16 + i], `right floor texel (${i}, ${j})`).toBe(0);
      }
    }
  });

  it("defaults to 8 texels per tile and a 2-tile margin", () => {
    const field = computeShoreField(strip);
    expect(field).toMatchObject({
      width: (3 + 4) * 8,
      height: (1 + 4) * 8,
      originX: -2,
      originZ: -2,
      texelsPerTile: 8,
    });
  });

  it("is 0 on every deck cell of the floating restaurant and 255 two tiles outside the grid", () => {
    const field = computeShoreField(floating);
    for (let y = 0; y < floating.height; y += 1) {
      for (let x = 0; x < floating.width; x += 1) {
        const tile = floating.tiles[y * floating.width + x];
        if (tile !== "floor" && tile !== "wall") continue;
        for (const [dx, dz] of [
          [0.07, 0.07],
          [0.5, 0.5],
          [0.93, 0.93],
        ] as const) {
          expect(texelAt(field, x + dx, y + dz), `${tile} (${x}, ${y})`).toBe(0);
        }
      }
    }
    expect(texelAt(field, -1.95, 5)).toBe(255);
    expect(texelAt(field, floating.width + 1.9, 5)).toBe(255);
    expect(texelAt(field, 8, -1.95)).toBe(255);
    expect(texelAt(field, 8, floating.height + 1.9)).toBe(255);
  });

  it("puts foam around the gangplank but keeps its own cell open water, so a retracted plank shows a gap", () => {
    const field = computeShoreField(floating);
    const plank = { x: 8, y: 5 };
    expect(floating.tiles[plank.y * floating.width + plank.x]).toBe("gangplank");
    // The middle of the gangplank cell is half a tile from the decks on either side.
    expect(Math.abs(texelAt(field, plank.x + 0.5, plank.y + 0.5) - 128)).toBeLessThanOrEqual(8);
    // The water cell south of it sees the gangplank as solid: foam starts right at the plank edge.
    expect(texelAt(field, plank.x + 0.5, plank.y + 1)).toBe(0);
    expect(texelAt(field, plank.x + 0.5, plank.y + 1.125)).toBe(Math.round(0.125 * 255));
  });

  it("is deterministic", () => {
    expect(computeShoreField(floating).data).toEqual(computeShoreField(floating).data);
  });
});
