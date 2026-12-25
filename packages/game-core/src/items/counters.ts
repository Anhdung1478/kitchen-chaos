// Where an item goes that has left the hands and nothing took: a free counter near by. Nothing ever
// lands on the floor, where it is hard to pick up (contracts §5.7, §5.10).
import type { GameEvent } from "@kc/shared";
import type { LevelRuntime, StationInstance } from "../level";
import type { MatchState, Slot } from "../match";
import { loseToWater } from "./floor";
import { getItem, moveItem, playerOf } from "./store";

/** Two distances closer than this count as equal: far above the rounding of a flight, far below a real difference. */
const TIE_EPS = 1e-9;

const SIDES: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

/**
 * A chef can stand beside it: one of its four sides is floor or road. The inner corner of an L of
 * counters has none, and what lay there could never be taken again. Tiles that come and go do not count.
 */
function hasAccess(level: LevelRuntime, s: StationInstance): boolean {
  return SIDES.some(([dx, dy]) => {
    const [x, y] = [s.x + dx, s.y + dy];
    if (x < 0 || y < 0 || x >= level.width || y >= level.height) return false;
    const i = y * level.width + x;
    return level.stationIdAt[i] === 0 && (level.tiles[i] === "floor" || level.tiles[i] === "road");
  });
}

/**
 * What may come to rest on station `s` without a chef: a counter a chef can stand beside. Not one that
 * is the home of the extinguisher or of cookware, which could not come back to it; `home` is the item's own.
 */
function givesRest(level: LevelRuntime, s: StationInstance, home: number | null): boolean {
  if (s.type !== "counter" || !hasAccess(level, s)) return false;
  return s.id === home || !level.initialEquipment.some((e) => e.stationId === s.id);
}

/** How far a station is, in whatever counts first; Infinity for one that is out of the question. */
export type Way = (s: StationInstance) => number;

/**
 * The station with the shortest `way`, of those that give rest to an item with that home and that
 * `isFree` accepts; of equal ones the one whose middle is nearest to (x, y), then the lower id. Null when
 * there is none.
 */
export function nearestCounter(
  level: LevelRuntime,
  x: number,
  y: number,
  isFree: (s: StationInstance) => boolean,
  { home = null, way = () => 0 }: { home?: number | null; way?: Way } = {},
): StationInstance | null {
  let best: StationInstance | null = null;
  let bestWay = Infinity;
  let bestD = Infinity;
  for (const s of level.stations) {
    if (!isFree(s) || !givesRest(level, s, home)) continue;
    const w = way(s);
    if (w === Infinity || w > bestWay) continue;
    const dx = s.x + 0.5 - x;
    const dy = s.y + 0.5 - y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (w < bestWay || d < bestD - TIE_EPS) {
      best = s;
      bestWay = w;
      bestD = d;
    }
  }
  return best;
}

/**
 * The item goes onto the free counter nearest to `from`: lastHandler = slot, and place {slot, itemId}.
 * Each of `ways` is tried first, in order, and the straight distance only when none leads to a counter.
 * With no free counter in the whole kitchen it is lost (loseToWater): an ingredient is gone, equipment
 * comes back at its home.
 */
export function putOnNearestCounter(
  state: MatchState,
  itemId: number,
  from: { x: number; y: number },
  slot: Slot,
  events: GameEvent[],
  ways: Iterable<Way> = [],
): void {
  const { home } = getItem(state, itemId);
  const isFree = (s: StationInstance): boolean => s.itemId === null && s.fire === null;
  const nearest = (way?: Way): StationInstance | null =>
    nearestCounter(state.level, from.x, from.y, isFree, { home, ...(way && { way }) });
  let counter: StationInstance | null = null;
  for (const way of ways) {
    counter = nearest(way);
    if (counter !== null) break;
  }
  counter ??= nearest();
  if (counter === null) {
    loseToWater(state, itemId);
    return;
  }
  moveItem(state, itemId, { kind: "onStation", stationId: counter.id });
  getItem(state, itemId).lastHandler = slot;
  events.push({ e: "place", slot, itemId });
}

/** What the slot holds goes onto the free counter nearest to its chef. Nothing for an empty hand or a slot not in the match. */
export function putDownForChef(state: MatchState, slot: Slot, events: GameEvent[]): void {
  const p = playerOf(state, slot);
  if (p === null || p.heldItemId === null) return;
  putOnNearestCounter(state, p.heldItemId, p.body, slot, events);
}
