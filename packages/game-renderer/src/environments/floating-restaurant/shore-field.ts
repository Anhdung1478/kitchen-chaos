import { DataTexture, LinearFilter, RedFormat, UnsignedByteType } from "three";
import type { LevelLayout } from "../../types.js";

/**
 * Distance to the shore on a grid of texels: texel (i, j) sits at world (originX + i / texelsPerTile, originZ + j /
 * texelsPerTile) and stores min(1, distance in tiles to the nearest solid cell) · 255, row-major (index j · width + i).
 */
export interface ShoreField {
  data: Uint8Array;
  width: number;
  height: number;
  originX: number;
  originZ: number;
  texelsPerTile: number;
}

/** Cells farther than this (in cells) cannot be nearer than one tile, where the distance is clamped. */
const REACH = 2;

/**
 * The water's shore field over the grid plus `margin` tiles on every side. Solid cells are the in-grid cells that are
 * not water: decks, railings, station cells and the gangplank. A texel inside the gangplank measures its distance to
 * the other solid cells only, so its own cell reads as open water (a gap) when the planks are pulled in, while the
 * water around it still foams against it. Only the 5 × 5 cells around a texel are checked.
 */
export function computeShoreField(layout: LevelLayout, texelsPerTile = 8, margin = 2): ShoreField {
  const { width: cols, height: rows, tiles } = layout;
  const width = (cols + 2 * margin) * texelsPerTile;
  const height = (rows + 2 * margin) * texelsPerTile;
  const data = new Uint8Array(width * height);
  const tileAt = (x: number, y: number): string | undefined =>
    x >= 0 && x < cols && y >= 0 && y < rows ? tiles[y * cols + x] : undefined;
  const solid = (x: number, y: number): boolean => {
    const tile = tileAt(x, y);
    return tile !== undefined && tile !== "water";
  };
  for (let j = 0; j < height; j += 1) {
    const z = -margin + j / texelsPerTile;
    const cz = Math.floor(z);
    for (let i = 0; i < width; i += 1) {
      const x = -margin + i / texelsPerTile;
      const cx = Math.floor(x);
      const inPlank = tileAt(cx, cz) === "gangplank";
      let nearest = 1;
      for (let y = cz - REACH; y <= cz + REACH && nearest > 0; y += 1) {
        for (let xx = cx - REACH; xx <= cx + REACH; xx += 1) {
          if (!solid(xx, y) || (inPlank && tileAt(xx, y) === "gangplank")) continue;
          // Distance from the point to the cell's square (0 inside or on its edge).
          const dx = Math.max(xx - x, 0, x - (xx + 1));
          const dz = Math.max(y - z, 0, z - (y + 1));
          nearest = Math.min(nearest, Math.hypot(dx, dz));
          if (nearest === 0) break;
        }
      }
      data[j * width + i] = Math.round(nearest * 255);
    }
  }
  // 0 - margin, not -margin: no negative zero for a zero margin.
  return { data, width, height, originX: 0 - margin, originZ: 0 - margin, texelsPerTile };
}

/**
 * The field as a single-channel byte texture with linear filtering and no mipmaps, built on the CPU. The caller owns it
 * and disposes it.
 */
export function createShoreTexture(field: ShoreField): DataTexture {
  const texture = new DataTexture(
    field.data,
    field.width,
    field.height,
    RedFormat,
    UnsignedByteType,
  );
  texture.name = "water-shore";
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/**
 * The world rectangle the texture covers, as (minX, minZ, sizeX, sizeZ): texel centres sit on the field's sample
 * points, so the rectangle starts half a texel before the origin.
 */
export function shoreRect(field: ShoreField): [number, number, number, number] {
  const half = 0.5 / field.texelsPerTile;
  return [
    field.originX - half,
    field.originZ - half,
    field.width / field.texelsPerTile,
    field.height / field.texelsPerTile,
  ];
}
