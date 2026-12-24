// The looping sounds and effects tied to stations, derived from the snapshot state alone, so a
// rejoin restores them without the fireStart event. Ids follow the audio plan's keys.
import { itemKindOf } from "@kc/game-content";
import type { CookwareId } from "@kc/game-content";
import type { LoopName } from "../../audio";
import type { EntityView, ItemView, StationView } from "../entityView";
import { burnOf } from "./stationIndicators";

export interface LoopSpec {
  id: string;
  sound: LoopName | null;
  fx: "steam" | "frySpatter" | "grillSteam" | "smoke" | "flames" | null;
  stationId: number;
}

/**
 * On the heat and not burnt. Cooked food counts even while its burn timer still reads 0, as it does for the first
 * moments after it is done: the loop must not stop and start again there.
 */
function cooking(it: ItemView): boolean {
  return (it.progress > 0 && it.progress < 100) || it.burn > 0 || it.state === "cooked";
}

function kindOf(def: string): string | null {
  try {
    return itemKindOf(def);
  } catch {
    return null;
  }
}

function add(map: Map<string, LoopSpec>, spec: LoopSpec): void {
  map.set(spec.id, spec);
}

/** Sound and effect of each cookware's cooking loop; a new cookware id is a compile error here. */
const COOKWARE_LOOPS: Record<CookwareId, { sound: LoopName; fx: LoopSpec["fx"] }> = {
  pot: { sound: "boil", fx: "steam" },
  pan: { sound: "fry", fx: "frySpatter" },
  steamer: { sound: "steam", fx: "steam" },
};

// Progress lives on the ingredients; the burn timer lives on the vessel (heat.ts, convert.ts).
function stoveLoops(map: Map<string, LoopSpec>, s: StationView, view: EntityView): void {
  const item = view.onStation(s.id);
  if (item === null || kindOf(item.def) !== "cookware") return;
  const spec = COOKWARE_LOOPS[item.def as CookwareId];
  let active = item.burn > 0;
  // It smokes from the moment the ring warns.
  let smokes = burnOf(item)?.warning === true;
  for (const c of view.contentsOf(item.id)) {
    if (cooking(c)) active = true;
    if (c.state === "burnt") smokes = true;
  }
  if (active && spec !== undefined) {
    // White steam says that all is well: it ends where the smoke begins. A loop of its own, so that the sound runs on.
    const steams = spec.fx === "steam";
    add(map, {
      id: `cook:${s.id}`,
      sound: spec.sound,
      fx: steams ? null : spec.fx,
      stationId: s.id,
    });
    if (steams && !smokes) {
      add(map, { id: `steam:${s.id}`, sound: null, fx: "steam", stationId: s.id });
    }
  }
  if (smokes) add(map, { id: `smoke:${s.id}`, sound: null, fx: "smoke", stationId: s.id });
}

function grillLoops(map: Map<string, LoopSpec>, s: StationView, view: EntityView): void {
  const item = view.onStation(s.id);
  if (item === null) return;
  if (cooking(item)) {
    add(map, { id: `cook:${s.id}`, sound: "grill", fx: "grillSteam", stationId: s.id });
  }
  if (item.state === "burnt" || burnOf(item)?.warning === true) {
    add(map, { id: `smoke:${s.id}`, sound: null, fx: "smoke", stationId: s.id });
  }
}

export function activeLoops(view: EntityView): ReadonlyMap<string, LoopSpec> {
  const map = new Map<string, LoopSpec>();
  for (const s of view.stations.values()) {
    if (s.type === "stove") stoveLoops(map, s, view);
    else if (s.type === "grill") grillLoops(map, s, view);
    if (s.onFire) add(map, { id: `fire:${s.id}`, sound: "fire", fx: "flames", stationId: s.id });
  }
  return map;
}

/** A loop whose sound or effect changed under the same id is stopped and started again. */
export function diffLoops(
  prev: ReadonlyMap<string, LoopSpec>,
  next: ReadonlyMap<string, LoopSpec>,
): { start: LoopSpec[]; stop: LoopSpec[] } {
  const start: LoopSpec[] = [];
  const stop: LoopSpec[] = [];
  for (const [id, spec] of next) {
    const old = prev.get(id);
    if (old === undefined) start.push(spec);
    else if (old.sound !== spec.sound || old.fx !== spec.fx) {
      stop.push(old);
      start.push(spec);
    }
  }
  for (const [id, spec] of prev) if (!next.has(id)) stop.push(spec);
  return { start, stop };
}
