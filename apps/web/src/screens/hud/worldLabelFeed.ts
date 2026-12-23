// What the world labels show, derived from the entity view after each applied snapshot (never per
// frame): which stations and burning tiles carry a ring and of which kind, the counts on plate and
// bowl stacks, which chefs are on the field, and where an event's short-lived label belongs.
import { isOut } from "../../game/coreAdapter";
import type { EntityView, ItemView } from "../../game/entityView";
import { isCookwareDef } from "../../game/view/cookware";
import { burnOf, cookingProgress, stationIndicator } from "../../game/view/stationIndicators";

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

export interface FloorRingMark {
  itemId: number;
  variant: RingVariant;
  /** 0..1 */
  progress: number;
}

export interface FireRingMark {
  /** The tile, "x,y". */
  key: string;
  x: number;
  y: number;
  /** 0..1 */
  progress: number;
}

export interface StackMark {
  stationId: number;
  count: number;
}

/**
 * The ring of a cookware vessel (pot/pan/steamer) off the heat: its burn timer, which it keeps, once
 * that runs, else how far its contents are cooked (full when they are done). Null when it is empty,
 * nothing in it has started, or its food is burnt.
 */
function vesselRing(
  vessel: ItemView,
  view: EntityView,
): { variant: RingVariant; progress: number } | null {
  if (!isCookwareDef(vessel.def)) return null;
  const progress = cookingProgress(view.contentsOf(vessel.id));
  if (progress === null) return null;
  const burn = burnOf(vessel);
  return burn === null
    ? { variant: "progress", progress }
    : { variant: burn.warning ? "warning" : "burn", progress: burn.progress };
}

/** Every station with a ring now, in station order. */
export function ringsOf(view: EntityView): RingMark[] {
  const out: RingMark[] = [];
  for (const id of view.stations.keys()) {
    const indicator = stationIndicator(id, view);
    const ring = indicator?.ring ?? null;
    if (indicator !== null && ring !== null) {
      const variant: RingVariant =
        ring.kind === "burn" ? (indicator.warning ? "warning" : "burn") : "progress";
      out.push({ stationId: id, variant, progress: ring.progress });
      continue;
    }
    // Cookware sitting on any non-cooking station (e.g. counter) still shows its cooking progress or burn.
    if (indicator?.fire) continue;
    const item = view.onStation(id);
    if (item === null) continue;
    const off = vesselRing(item, view);
    if (off !== null) out.push({ stationId: id, ...off });
  }
  return out;
}

/** True while any vessel on the heat is in the burn-warning state (the ring's warning variant). */
export function burnWarningActive(view: EntityView): boolean {
  for (const id of view.stations.keys()) if (stationIndicator(id, view)?.warning) return true;
  return false;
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
    if (held === null) continue;
    const ring = vesselRing(held, view);
    if (ring !== null) out.push({ slot, ...ring });
  }
  return out;
}

/** True when both lists ring the same held cookware slots with the same variants (progress is ignored). */
export function sameHeldRingSet(a: readonly HeldRingMark[], b: readonly HeldRingMark[]): boolean {
  return (
    a.length === b.length && a.every((r, i) => r.slot === b[i]?.slot && r.variant === b[i]?.variant)
  );
}

/** Every cookware vessel on the floor with partially or fully cooked contents, in item id order. */
export function floorRingsOf(view: EntityView): FloorRingMark[] {
  const out: FloorRingMark[] = [];
  for (const item of view.items.values()) {
    if (item.loc.t !== "floor") continue;
    const ring = vesselRing(item, view);
    if (ring !== null) out.push({ itemId: item.id, ...ring });
  }
  return out;
}

/** True when both lists ring the same floor cookware items with the same variants (progress is ignored). */
export function sameFloorRingSet(
  a: readonly FloorRingMark[],
  b: readonly FloorRingMark[],
): boolean {
  return (
    a.length === b.length &&
    a.every((r, i) => r.itemId === b[i]?.itemId && r.variant === b[i]?.variant)
  );
}

/** Every burning floor tile somebody has sprayed at, with how far it is put out. */
export function fireRingsOf(view: EntityView): FireRingMark[] {
  const out: FireRingMark[] = [];
  for (const [key, { x, y, progress }] of view.floorFires) {
    if (progress > 0) out.push({ key, x, y, progress: progress / 100 });
  }
  return out;
}

/** True when both lists ring the same tiles (progress is ignored). */
export function sameFireRingSet(a: readonly FireRingMark[], b: readonly FireRingMark[]): boolean {
  return a.length === b.length && a.every((r, i) => r.key === b[i]?.key);
}

/** How many plates or bowls a station has in its stack; 0 for any other station. */
export function stackCount(s: { type: string; plates: number; bowls: number }): number {
  return s.type === "plate-stack" ? s.plates : s.type === "bowl-stack" ? s.bowls : 0;
}

/** The clean count of every plate and bowl stack holding at least one. */
export function stacksOf(view: EntityView): StackMark[] {
  const out: StackMark[] = [];
  for (const s of view.stations.values()) {
    const count = stackCount(s);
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

/** The slots of the present chefs who are on the field (not knocked out), in slot order. */
export function fieldSlots(view: EntityView): number[] {
  return [...view.players.values()].filter((p) => !isOut(p)).map((p) => p.slot);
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
