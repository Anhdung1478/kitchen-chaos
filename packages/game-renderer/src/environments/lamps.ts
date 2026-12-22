import type { LightPool } from "../overlays/light-pool.js";
import type { LampLight } from "../style/palette.js";
import type { LevelLayout } from "../types.js";
import { inferFacing } from "./facing.js";

/** A run of serving windows side by side: its middle, and the grid step from it towards the kitchen. */
export interface ServingPass {
  readonly x: number;
  readonly z: number;
  readonly front: readonly [dx: number, dz: number];
}

const STEPS = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
] as const;

/** The level's serving windows, neighbours as one: one lamp lights them. */
export function servingPasses(layout: LevelLayout): ServingPass[] {
  const left = layout.stations.filter((s) => s.type === "serving-window");
  const passes: ServingPass[] = [];
  while (left.length > 0) {
    const run = left.splice(0, 1);
    for (let i = 0; i < run.length; i += 1) {
      const at = run[i];
      if (at === undefined) break;
      for (let k = left.length - 1; k >= 0; k -= 1) {
        const other = left[k];
        if (other !== undefined && Math.abs(other.x - at.x) + Math.abs(other.y - at.y) === 1) {
          run.push(...left.splice(k, 1));
        }
      }
    }
    const first = run[0];
    if (first === undefined) break;
    const mean = (of: (s: { x: number; y: number }) => number): number =>
      run.reduce((sum, s) => sum + of(s), 0) / run.length + 0.5;
    passes.push({
      x: mean((s) => s.x),
      z: mean((s) => s.y),
      front: STEPS[first.facing ?? inferFacing(layout, first.x, first.y)] ?? STEPS[0],
    });
  }
  return passes;
}

/** A pool of `lamp`'s light around (x, z). */
export function poolOf(lamp: LampLight, x: number, z: number): LightPool {
  return { x, z, radius: lamp.radius, color: lamp.color, strength: lamp.strength };
}

/** Whether a station's fire is lit now (a stove's burner, a grill's coals). */
export type IsBurning = (stationId: number) => boolean;

/** A fire's light over every stove and grill, from medium quality up. */
export function firePools(layout: LevelLayout, lamp: LampLight, isBurning: IsBurning): LightPool[] {
  return layout.stations
    .filter((s) => s.type === "stove" || s.type === "grill")
    .map((s) => ({
      ...poolOf(lamp, s.x + 0.5, s.y + 0.5),
      burning: () => isBurning(s.id),
      extra: true,
    }));
}

/** The light over every serving window, a little towards the kitchen. */
export function servingPools(layout: LevelLayout, lamp: LampLight): LightPool[] {
  return servingPasses(layout).map(({ x, z, front }) =>
    poolOf(lamp, x + 0.3 * front[0], z + 0.3 * front[1]),
  );
}
