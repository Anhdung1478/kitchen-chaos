// Dish work for the random matches: what makes chefs who cannot cook meet every rule of the stacks, the rack
// and the sink. Runs as FuzzOptions.before, between two ticks. No dish is made or lost, and it is
// deterministic. Test support, never imported by non-test source.
import { createItem } from "../items";
import { stackKind } from "../level";
import type { MatchState } from "../match";

/** This often most dishes come back dirty, as if they had been served, and this often some food is ready. */
const DIRTY_EVERY = 2000;
const FOOD_EVERY = 300;
/** No more ready food while so much of it lies on the counters. */
const FOOD_MAX = 3;

/** All dishes of the rack and all but one of each stack go onto the dirty return. */
function dirtyMost(state: MatchState): void {
  const stations = state.level.stations;
  const ret = stations.find((s) => s.type === "dirty-return");
  if (ret === undefined) throw new Error("dish work: no dirty return");
  for (const s of stations) {
    ret.dirtyPlates += s.rackPlates;
    ret.dirtyBowls += s.rackBowls;
    s.rackPlates = 0;
    s.rackBowls = 0;
    const kind = stackKind(s.type);
    if (kind === null || s.clean <= 1) continue;
    if (kind === "plate") ret.dirtyPlates += s.clean - 1;
    else ret.dirtyBowls += s.clean - 1;
    s.clean = 1;
  }
}

/** One part of a dish of the menu, prepared as the dish wants it, on the first free counter; a new one each time. */
function readyFood(state: MatchState, n: number): void {
  const counters = state.level.stations.filter((s) => s.type === "counter" && s.fire === null);
  const lying = counters.filter(
    (s) => s.itemId !== null && state.items.get(s.itemId)?.kind === "ingredient",
  );
  const free = counters.filter((s) => s.itemId === null);
  const parts = state.menu.flatMap((r) => r.components);
  const part = parts[n % parts.length];
  const counter = free[n % Math.max(1, free.length)];
  if (part === undefined || counter === undefined || lying.length >= FOOD_MAX) return;
  const item = createItem(state, {
    kind: "ingredient",
    def: part.ingredient,
    state: part.state,
    loc: { kind: "onStation", stationId: counter.id },
  });
  item.method = part.method ?? null;
}

/** For FuzzOptions.before, one for each run. */
export function createDishwork(): (state: MatchState) => void {
  let tick = 0;
  return (state) => {
    if (tick % DIRTY_EVERY === 0) dirtyMost(state);
    if (tick % FOOD_EVERY === 0) readyFood(state, tick / FOOD_EVERY);
    tick += 1;
  };
}
