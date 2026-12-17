// Background chefs for whole-recipe tests (core Task 27): chefs that are present but idle, and step
// aside when the cook has to wait for them. Driven from a driver's onTick. Never imported by non-test
// source.
import { getPlayer, type MatchState, type Slot } from "../match";
import { isWalkableTile, type TilePos } from "../level";
import { createNavigator, type Navigator } from "./driver";
import { isOpenTile, STEPS } from "./kitchenMap";
import { feed } from "./run";

/**
 * Background chefs for a driver's onTick: each idler walks to its post (if given), then stands still.
 * When the cook's walk is waiting for chefs (`cookWaits()` grew since the last tick), every idler not
 * on an open tile walks to the nearest free open tile and stays there. Their inputs are queued after
 * each tick for the next one (feed), so they act in the same ticks as the cook.
 */
export function idlers(
  posts: readonly { slot: Slot; post: TilePos | null }[],
  cookWaits: () => number,
): (state: MatchState) => void {
  const targets = new Map<Slot, TilePos>();
  for (const { slot, post } of posts) if (post !== null) targets.set(slot, post);
  const navs = new Map<Slot, Navigator>();
  let lastWaits = 0;
  return (state) => {
    const waits = cookWaits();
    if (waits > lastWaits) {
      for (const { slot } of posts) {
        const p = getPlayer(state, slot);
        if (p === null || targets.has(slot)) continue;
        const here = { x: Math.floor(p.body.x), y: Math.floor(p.body.y) };
        if (isOpenTile(state, here.x, here.y)) continue;
        const spot = nearestFreeOpenTile(state, here, targets);
        if (spot !== null) targets.set(slot, spot);
      }
    }
    lastWaits = waits;
    for (const [slot, to] of targets) {
      let nav = navs.get(slot);
      if (nav === undefined) {
        nav = createNavigator(state, slot, to.x, to.y, { avoidChefs: true });
        navs.set(slot, nav);
      }
      const move = nav.next();
      if (move === "arrived") {
        targets.delete(slot);
        navs.delete(slot);
        feed(state, slot, {});
      } else {
        feed(state, slot, move === "blocked" ? {} : move);
      }
    }
  };
}

/** The open tile nearest (BFS over walkable tiles) to `from` that no chef stands on and no idler is heading to. */
function nearestFreeOpenTile(
  state: MatchState,
  from: TilePos,
  taken: ReadonlyMap<Slot, TilePos>,
): TilePos | null {
  const { width } = state.level;
  const occupied = new Set<number>();
  for (const p of state.players) {
    if (p.present) occupied.add(Math.floor(p.body.y) * width + Math.floor(p.body.x));
  }
  for (const t of taken.values()) occupied.add(t.y * width + t.x);
  const seen = new Set<number>([from.y * width + from.x]);
  const queue: TilePos[] = [from];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    if (cur === undefined) break;
    if (isOpenTile(state, cur.x, cur.y) && !occupied.has(cur.y * width + cur.x)) return cur;
    for (const [dx, dy] of STEPS) {
      const x = cur.x + dx;
      const y = cur.y + dy;
      if (seen.has(y * width + x) || !isWalkableTile(state.level, x, y)) continue;
      seen.add(y * width + x);
      queue.push({ x, y });
    }
  }
  return null;
}
