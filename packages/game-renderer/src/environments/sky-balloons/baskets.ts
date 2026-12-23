import type { LevelLayout } from "../../types.js";

/** One basket: a connected area of floor (stations included) and the walls that stand on its edge. */
export interface Basket {
  /** Cells as [x, y], row by row. */
  readonly floor: readonly (readonly [number, number])[];
  readonly walls: readonly (readonly [number, number])[];
  /** The rectangle round its cells, floor and walls: from minX to maxX, minZ to maxZ in the world. */
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

const STEPS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

const byRow = (a: readonly [number, number], b: readonly [number, number]): number =>
  a[1] - b[1] || a[0] - b[0];

/** The baskets of a layout, in the order of their first floor cell, row by row. */
export function findBaskets(layout: LevelLayout): Basket[] {
  const { width, height, tiles } = layout;
  const taken = new Array<boolean>(tiles.length).fill(false);
  /** Every untaken `tile` cell connected by sides to `from` (cells already taken). */
  const flood = (
    from: readonly (readonly [number, number])[],
    tile: "floor" | "wall",
  ): [number, number][] => {
    const found: [number, number][] = [];
    const open = [...from];
    for (let cell = open.pop(); cell !== undefined; cell = open.pop()) {
      for (const [dx, dy] of STEPS) {
        const x = cell[0] + dx;
        const y = cell[1] + dy;
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const i = y * width + x;
        if (taken[i] === true || tiles[i] !== tile) continue;
        taken[i] = true;
        found.push([x, y]);
        open.push([x, y]);
      }
    }
    return found;
  };
  const areas: [number, number][][] = [];
  tiles.forEach((tile, i) => {
    if (tile !== "floor" || taken[i] === true) return;
    taken[i] = true;
    const first: [number, number] = [i % width, Math.floor(i / width)];
    areas.push([first, ...flood([first], "floor")].sort(byRow));
  });
  return areas.map((floor) => {
    const walls = flood(floor, "wall").sort(byRow);
    const cells = [...floor, ...walls];
    const xs = cells.map(([x]) => x);
    const ys = cells.map(([, y]) => y);
    return {
      floor,
      walls,
      minX: Math.min(...xs),
      maxX: Math.max(...xs) + 1,
      minZ: Math.min(...ys),
      maxZ: Math.max(...ys) + 1,
    };
  });
}
