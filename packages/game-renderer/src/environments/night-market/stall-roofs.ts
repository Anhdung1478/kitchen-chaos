import type { PartSpec } from "../../geometry.js";
import { mix } from "../../stations/shared.js";
import { PALETTE, THEMES } from "../../style/palette.js";
import { DIMENSIONS } from "../../style/proportions.js";
import type { LevelLayout } from "../../types.js";

/** The canopies over wall blocks inside the grid: the neighbours' closed stalls, dimmer than the kitchen's own. */
export const ROOF = {
  /** Smallest block that gets a canopy, in tiles each way. */
  minSize: 2,
  inset: 0.2,
  stripe: 0.5,
  thickness: 0.06,
  /** How far the two stripes stand out from the wall. */
  accentShare: 0.3,
  paleShare: 0.12,
} as const;

/** A rectangle of wall tiles, in tiles. */
export interface WallBlock {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const area = (b: WallBlock): number => b.width * b.height;

/** The largest block of free cells; the first in reading order wins a tie. */
function largestBlock(free: (x: number, y: number) => boolean, layout: LevelLayout) {
  let best: WallBlock | null = null;
  for (let y = 1; y < layout.height - 1; y += 1) {
    for (let x = 1; x < layout.width - 1; x += 1) {
      let limit = layout.width;
      for (let height = 1; free(x, y + height - 1); height += 1) {
        let width = 0;
        while (width < limit && free(x + width, y + height - 1)) width += 1;
        limit = width;
        const block = { x, y, width, height };
        const wide = width >= ROOF.minSize && height >= ROOF.minSize;
        if (wide && (best === null || area(block) > area(best))) best = block;
      }
    }
  }
  return best;
}

/** The blocks of wall inside the border, largest first, none overlapping; thin walls and posts are left out. */
export function wallBlocks(layout: LevelLayout): WallBlock[] {
  const used = new Set<number>();
  const free = (x: number, y: number): boolean =>
    x > 0 &&
    x < layout.width - 1 &&
    y > 0 &&
    y < layout.height - 1 &&
    layout.tiles[y * layout.width + x] === "wall" &&
    !used.has(y * layout.width + x);
  const blocks: WallBlock[] = [];
  for (let b = largestBlock(free, layout); b !== null; b = largestBlock(free, layout)) {
    blocks.push(b);
    for (let y = b.y; y < b.y + b.height; y += 1) {
      for (let x = b.x; x < b.x + b.width; x += 1) used.add(y * layout.width + x);
    }
  }
  return blocks;
}

/** A flat striped canopy lying on the wall tops of one block. */
export function roofParts(block: WallBlock, index: number): PartSpec[] {
  const theme = THEMES["night-market"];
  const accent = index % 2 === 0 ? theme.accentB : theme.accentA;
  const width = block.width - 2 * ROOF.inset;
  const depth = block.height - 2 * ROOF.inset;
  const count = Math.round(width / ROOF.stripe);
  const stripe = width / count;
  return Array.from({ length: count }, (_, i) => ({
    shape: {
      kind: "roundedBox",
      size: [stripe, ROOF.thickness, depth],
      radius: 0.01,
      segments: 1,
    },
    color:
      i % 2 === 0
        ? mix(theme.wallBody, accent, ROOF.accentShare)
        : mix(theme.wallBody, PALETTE.white, ROOF.paleShare),
    position: [
      block.x + ROOF.inset + stripe * (i + 0.5),
      DIMENSIONS.wallHeight.side + ROOF.thickness / 2,
      block.y + block.height / 2,
    ],
  }));
}
