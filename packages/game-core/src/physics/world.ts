import type { CollisionWorld } from "./types";

function inBounds(world: CollisionWorld, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < world.width && y < world.height;
}

export function createCollisionWorld(
  width: number,
  height: number,
  solidAt: (x: number, y: number) => boolean,
): CollisionWorld {
  const solid = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      solid[y * width + x] = solidAt(x, y) ? 1 : 0;
    }
  }
  return { width, height, solid };
}

/** Throws Error if (x, y) is outside the grid. */
export function setTileSolid(world: CollisionWorld, x: number, y: number, solid: boolean): void {
  if (!Number.isInteger(x) || !Number.isInteger(y) || !inBounds(world, x, y)) {
    throw new Error(`tile out of bounds: ${x},${y}`);
  }
  world.solid[y * world.width + x] = solid ? 1 : 0;
}

/** Everything outside the grid blocks. */
export function isSolid(world: CollisionWorld, x: number, y: number): boolean {
  if (!inBounds(world, x, y)) return true;
  return world.solid[y * world.width + x] === 1;
}
