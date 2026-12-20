// What the world labels show, derived from the entity view after each applied snapshot (never per
// frame): which stations carry a ring and of which kind, the counts on plate and bowl stacks, which
// chefs are present, and where an event's short-lived label belongs.
import type { EntityView } from "../../game/entityView";
import { isCookwareDef } from "../../game/view/cookware";
import { stationIndicator } from "../../game/view/stationIndicators";

export type RingVariant = "progress" | "burn" | "warning";

export interface RingMark {
  stationId: number;
  variant: RingVariant;
  /** 0..1 */
  progress: number;
}

export interface HeldRingMark {
  slot: number;
  variant: RingVariant;
  /** 0..1 */
  progress: number;
}

export interface StackMark {
  stationId: number;
  count: number;
}

/** Every station with a ring now, in station order. */
export function ringsOf(view: EntityView): RingMark[] {
  const out: RingMark[] = [];
  for (const id of view.stations.keys()) {
    const indicator = stationIndicator(id, view);
    const ring = indicator?.ring ?? null;
    if (indicator === null || ring === null) continue;
    const variant: RingVariant =
      ring.kind === "burn" ? (indicator.warning ? "warning" : "burn") : "progress";
    out.push({ stationId: id, variant, progress: ring.progress });
  }
  return out;
}

/** True while any vessel on the heat is in the burn-warning state (the ring's warning variant). */
export function burnWarningActive(view: EntityView): boolean {
  return ringsOf(view).some((r) => r.variant === "warning");
}

/** True when both lists ring the same stations with the same variants (progress is ignored). */
export function sameRingSet(a: readonly RingMark[], b: readonly RingMark[]): boolean {
  return (
    a.length === b.length &&
    a.every((r, i) => r.stationId === b[i]?.stationId && r.variant === b[i]?.variant)
  );
}

/** Every chef currently holding cookware with partially or fully cooked contents, in slot order. */
export function heldRingsOf(view: EntityView): HeldRingMark[] {
  const out: HeldRingMark[] = [];
  for (const slot of view.players.keys()) {
    const held = view.heldBy(slot);
    if (held === null || !isCookwareDef(held.def)) continue;
    const contents = view.contentsOf(held.id);
    if (contents.length === 0) continue;
    if (contents.some((c) => c.state === "burnt")) continue;
    let minInFlight = 101;
    let cookedCount = 0;
    for (const c of contents) {
      if (c.progress > 0 && c.progress < 100 && c.progress < minInFlight) {
        minInFlight = c.progress;
      }
      if (c.state === "cooked") cookedCount += 1;
    }
    if (minInFlight <= 100) {
      out.push({ slot, variant: "progress", progress: minInFlight / 100 });
    } else if (cookedCount > 0) {
      out.push({ slot, variant: "progress", progress: cookedCount / contents.length });
    }
  }
  return out;
}

/** True when both lists ring the same held cookware slots with the same variants (progress is ignored). */
export function sameHeldRingSet(a: readonly HeldRingMark[], b: readonly HeldRingMark[]): boolean {
  return (
    a.length === b.length && a.every((r, i) => r.slot === b[i]?.slot && r.variant === b[i]?.variant)
  );
}

/** The clean count of every plate and bowl stack holding at least one. */
export function stacksOf(view: EntityView): StackMark[] {
  const out: StackMark[] = [];
  for (const s of view.stations.values()) {
    const count = s.type === "plate-stack" ? s.plates : s.type === "bowl-stack" ? s.bowls : 0;
    if (count > 0) out.push({ stationId: s.id, count });
  }
  return out;
}

export function sameStacks(a: readonly StackMark[], b: readonly StackMark[]): boolean {
  return (
    a.length === b.length &&
    a.every((s, i) => s.stationId === b[i]?.stationId && s.count === b[i]?.count)
  );
}

/** The slots of the present chefs, in slot order. */
export function presentSlots(view: EntityView): number[] {
  return [...view.players.keys()];
}

export function sameSlots(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((s, i) => s === b[i]);
}

/** The station an item sits on, directly or inside cookware or a container; null otherwise. */
export function stationOfItem(view: EntityView, itemId: number): number | null {
  let item = view.items.get(itemId);
  for (let depth = 0; item !== undefined && depth < 4; depth++) {
    if (item.loc.t === "station") return item.loc.id;
    if (item.loc.t !== "in") return null;
    item = view.items.get(item.loc.item);
  }
  return null;
}

/** The serving window nearest the chef in `slot` (the first one when the chef is not present). */
export function servingWindowNear(view: EntityView, slot: number): number | null {
  const chef = view.players.get(slot);
  let best: number | null = null;
  let bestD = Infinity;
  for (const s of view.stations.values()) {
    if (s.type !== "serving-window") continue;
    const d = chef === undefined ? 0 : (s.x + 0.5 - chef.x) ** 2 + (s.y + 0.5 - chef.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = s.id;
    }
  }
  return best;
}
