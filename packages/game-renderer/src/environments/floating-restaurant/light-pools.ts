import type { LightPool } from "../../overlays/light-pool.js";
import { LAMPS } from "../../style/palette.js";
import type { LevelLayout } from "../../types.js";
import { poolOf, servingPools } from "../lamps.js";
import { postSpots } from "./env.js";

/** Light round every lantern post at the decks' edges, and over the serving window. */
export function floatingPools(layout: LevelLayout): LightPool[] {
  const { lantern, serving } = LAMPS["floating-restaurant"];
  return [
    ...postSpots(layout).map(([x, z]) => poolOf(lantern, x, z)),
    ...servingPools(layout, serving),
  ];
}
