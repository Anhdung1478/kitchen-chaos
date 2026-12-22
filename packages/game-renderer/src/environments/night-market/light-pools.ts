import type { LightPool } from "../../overlays/light-pool.js";
import { LAMPS } from "../../style/palette.js";
import type { LevelLayout } from "../../types.js";
import { firePools, poolOf, servingPools, type IsBurning } from "../lamps.js";
import { backRuns } from "./scenery-parts.js";
import { lanternPositions } from "./string-lights.js";

/** One lamp under the awning for every two tiles. */
const AWNING_SPACING = 2;

/**
 * Light under the paper lanterns, under the awning along the back row, over the fires and over the serving window.
 * At low quality the lanterns and the serving window only.
 */
export function nightMarketPools(layout: LevelLayout, isBurning: IsBurning): LightPool[] {
  const { lantern, awning, fire, serving } = LAMPS["night-market"];
  return [
    ...lanternPositions(layout).map(([x, , z]) => poolOf(lantern, x, z)),
    ...backRuns(layout).flatMap(({ x, tiles }) => {
      const count = Math.max(1, Math.round(tiles / AWNING_SPACING));
      return Array.from({ length: count }, (_, i) => ({
        ...poolOf(awning, x + ((i + 0.5) * tiles) / count, 1.9),
        extra: true,
      }));
    }),
    ...firePools(layout, fire, isBurning),
    ...servingPools(layout, serving),
  ];
}
