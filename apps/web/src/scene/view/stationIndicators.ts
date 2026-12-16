// What a station shows beside its model (game-design §3). Cookware has no progress of its own
// (contracts §4.1): the ring comes from the item on the station and, for cookware and containers,
// from the items inside. RingKind names are the renderer's; Task 18 draws them as DOM rings.
import { TUNING, itemKindOf } from "@kc/game-content";
import type { EntityView, ItemView } from "../../game/entityView";

export interface Indicator {
  ring: { kind: "chop" | "cook" | "wash" | "burn"; progress: number } | null;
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

export function stationIndicator(stationId: number, view: EntityView): Indicator | null {
  const station = view.stations.get(stationId);
  if (station === undefined) return null;
  if (station.onFire) return { ring: null, warning: false, fire: true };
  if (station.type === "sink" && station.progress > 0) {
    return {
      ring: { kind: "wash", progress: station.progress / 100 },
      warning: false,
      fire: false,
    };
  }
  const item = view.onStation(stationId);
  if (item === null) return null;

  let maxBurn = 0;
  let minProgress = 101;
  const scan = (it: ItemView): void => {
    if (it.burn > maxBurn) maxBurn = it.burn;
    if (it.progress > 0 && it.progress < 100 && it.progress < minProgress)
      minProgress = it.progress;
  };
  scan(item);
  if (holdsContents(item.def)) for (const c of view.contentsOf(item.id)) scan(c);

  if (maxBurn > 0) {
    return {
      ring: { kind: "burn", progress: maxBurn / 100 },
      warning: maxBurn >= WARN_BURN,
      fire: false,
    };
  }
  if (minProgress <= 100) {
    const kind = station.type === "board" ? "chop" : "cook";
    return { ring: { kind, progress: minProgress / 100 }, warning: false, fire: false };
  }
  return null;
}
