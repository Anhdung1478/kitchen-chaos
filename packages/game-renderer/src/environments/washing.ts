import type { ModelSide } from "../registry.js";
import type { Facing, LevelLayout, LevelStationLayout } from "../types.js";
import { NEIGHBOURS } from "./facing.js";

/** The sides of a model by quarter turns from the way it faces (0 south, 1 east, 2 north, 3 west). */
const SIDES: readonly ModelSide[] = ["front", "right", "back", "left"];

/**
 * On which side of a sink its dish rack stands, or of a dish rack its sink, seen from a model that faces `facing`.
 * Undefined for any other station and for one that stands alone.
 */
export function joinedSide(
  layout: LevelLayout,
  s: LevelStationLayout,
  facing: Facing,
): ModelSide | undefined {
  const other = s.type === "sink" ? "dish-rack" : s.type === "dish-rack" ? "sink" : null;
  if (other === null) return undefined;
  const found = NEIGHBOURS.find(([dx, dy]) =>
    layout.stations.some((o) => o.type === other && o.x === s.x + dx && o.y === s.y + dy),
  );
  return found === undefined ? undefined : SIDES[(found[2] - facing + 4) % 4];
}
