import type { LevelRuntime, TilePos } from "./types";

const SIDES: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

/**
 * How many tiles a chef on tile `from` walks to stand beside a station, over tiles for which `open` holds;
 * Infinity when there is no way. The whole kitchen is looked through once, here.
 */
export function walkFrom(
  level: LevelRuntime,
  from: TilePos,
  open: (x: number, y: number) => boolean,
): (station: TilePos) => number {
  const { width, height } = level;
  const steps = new Array<number>(width * height).fill(Infinity);
  steps[from.y * width + from.x] = 0;
  const queue = [from];
  for (const at of queue) {
    const next = (steps[at.y * width + at.x] ?? 0) + 1;
    for (const [dx, dy] of SIDES) {
      const [x, y] = [at.x + dx, at.y + dy];
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      if (steps[y * width + x] !== Infinity || !open(x, y)) continue;
      steps[y * width + x] = next;
      queue.push({ x, y });
    }
  }
  return (s) =>
    Math.min(
      ...SIDES.map(([dx, dy]) => {
        const [x, y] = [s.x + dx, s.y + dy];
        return x < 0 || x >= width ? Infinity : (steps[y * width + x] ?? Infinity);
      }),
    );
}

/** Floor without a station: not a road, the gangplank or a plank, which no miss crosses. */
export function isFirmFloor(level: LevelRuntime, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= level.width || y >= level.height) return false;
  const i = y * level.width + x;
  return level.tiles[i] === "floor" && level.stationIdAt[i] === 0;
}
