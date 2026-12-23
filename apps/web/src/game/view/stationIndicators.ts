// What a station shows beside its model (game-design §3). Cookware has no progress of its own
// (contracts §4.1): the ring comes from the item on the station and, for cookware and containers,
// from the items inside. Drawn as DOM rings (screens/hud/WorldLabels.tsx).
import { TUNING, itemKindOf } from "@kc/game-content";
import type { EntityView, ItemView } from "../entityView";

export interface Indicator {
  ring: { kind: "chop" | "cook" | "wash" | "burn" | "extinguish"; progress: number } | null;
  warning: boolean;
  fire: boolean;
}

/** Burn (0..100) from which the ring warns: 4 s of the 8 s. */
const WARN_BURN = (TUNING.burnWarnSeconds / TUNING.burnSeconds) * 100;

function holdsContents(def: string): boolean {
  try {
    const kind = itemKindOf(def);
    return kind === "cookware" || kind === "container";
  } catch {
    return false;
  }
}

/** How far an item burns (its own timer), and whether it is in the warning state; null while it does not. */
export function burnOf(item: ItemView): { progress: number; warning: boolean } | null {
  return item.burn > 0 ? { progress: item.burn / 100, warning: item.burn >= WARN_BURN } : null;
}

/**
 * The mean cooking progress (0..1) of a vessel's contents: a cooked item counts as 1, one not started
 * as 0, so a second item starting never moves the ring back. Null when nothing is in it, nothing has
 * started, or something is burnt.
 */
export function cookingProgress(contents: readonly ItemView[]): number | null {
  let sum = 0;
  for (const c of contents) {
    if (c.state === "burnt") return null;
    sum += c.state === "cooked" ? 1 : c.progress / 100;
  }
  return sum > 0 ? sum / contents.length : null;
}

/**
 * The ring for a station. Allocates a fresh object: callers compare by value and call this only
 * when the station or its items changed, not every frame. The burn timer lives on the vessel (the
 * pot, pan or steamer item) or on the ingredient lying on a grill; cooking progress lives on the
 * ingredients (inside the vessel).
 */
export function stationIndicator(stationId: number, view: EntityView): Indicator | null {
  const station = view.stations.get(stationId);
  if (station === undefined) return null;
  if (station.onFire) {
    // Its progress is then how far the fire is put out, also on a sink.
    const progress = station.progress / 100;
    const ring = progress > 0 ? ({ kind: "extinguish", progress } as const) : null;
    return { ring, warning: false, fire: true };
  }
  if (station.type === "sink" && station.progress > 0) {
    return {
      ring: { kind: "wash", progress: station.progress / 100 },
      warning: false,
      fire: false,
    };
  }
  const item = view.onStation(stationId);
  if (item === null) return null;

  const heat = station.type === "stove" || station.type === "grill";
  const burn = heat ? burnOf(item) : null;
  if (burn !== null) {
    return { ring: { kind: "burn", progress: burn.progress }, warning: burn.warning, fire: false };
  }
  const kind = station.type === "board" ? "chop" : heat ? "cook" : null;
  if (kind === null) return null;

  const progress = holdsContents(item.def)
    ? cookingProgress(view.contentsOf(item.id))
    : item.progress / 100;
  // Finished: the burn ring follows on the heat, and a chopped item needs none.
  if (progress === null || progress <= 0 || progress >= 1) return null;
  return { ring: { kind, progress }, warning: false, fire: false };
}
