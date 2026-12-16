// The looping sounds and effects tied to stations, derived from the snapshot state alone, so a
// rejoin restores them without the fireStart event. Ids follow the audio plan's keys.
import { itemKindOf } from "@kc/game-content";
import type { LoopName } from "../../audio";
import type { EntityView, ItemView, StationView } from "../../game/entityView";

export interface LoopSpec {
  id: string;
  sound: LoopName | null;
  fx: "steam" | "frySpatter" | "grillSmoke" | "smoke" | "flames" | null;
  stationId: number;
}

function cooking(it: ItemView): boolean {
  return (it.progress > 0 && it.progress < 100) || it.burn > 0;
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

function stoveLoops(map: Map<string, LoopSpec>, s: StationView, view: EntityView): void {
  const item = view.onStation(s.id);
  if (item === null || kindOf(item.def) !== "cookware") return;
  const contents = view.contentsOf(item.id);
  let active = false;
  let burnt = false;
  for (const c of contents) {
    if (cooking(c)) active = true;
    if (c.state === "burnt") burnt = true;
  }
  if (active) {
    const id = `cook:${s.id}`;
    if (item.def === "pot") add(map, { id, sound: "boil", fx: "steam", stationId: s.id });
    else if (item.def === "pan") add(map, { id, sound: "fry", fx: "frySpatter", stationId: s.id });
    else if (item.def === "steamer") add(map, { id, sound: "steam", fx: "steam", stationId: s.id });
  }
  if (burnt) add(map, { id: `smoke:${s.id}`, sound: null, fx: "smoke", stationId: s.id });
}

function grillLoops(map: Map<string, LoopSpec>, s: StationView, view: EntityView): void {
  const item = view.onStation(s.id);
  if (item === null) return;
  if (cooking(item)) {
    add(map, { id: `cook:${s.id}`, sound: "grill", fx: "grillSmoke", stationId: s.id });
  }
  if (item.state === "burnt") {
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
