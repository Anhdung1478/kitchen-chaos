// Keyframes and deltas (contracts §3.13, §4.2). A delta is relative to the last commit, which every
// player shares, so all players get the same delta apart from `ack` and their own PlayerSnap fields.
// buildSnapshot never changes the state; commitSnapshot is called once per broadcast tick, after
// every player's snapshot has been built. When to build, and when `full`, is the server's rhythm
// (contracts §3.15), not this module's.
import type { EnvSnap, ItemSnap, PlayerSnap, Snapshot, StationSnap } from "@kc/shared";
import { TICK_RATE } from "@kc/shared";
import { envSnaps } from "../environment/snaps";
import { getPlayer, type MatchState, type PlayerState } from "../match";
import { itemToSnap, orderToSnap, playerToSnap, stationToSnap } from "./convert";

/** Snapshot.timeLeft in seconds, rounded to 0.1 (contracts §4.1). */
function timeLeft(state: MatchState): number {
  let left: number;
  if (state.phase === "countdown") left = state.endsAtTick - state.startsAtTick;
  else if (state.phase === "playing") left = state.endsAtTick - state.tick;
  else left = 0;
  return Math.round((left / TICK_RATE) * 10) / 10;
}

/** The player of a wire slot number, or null when that slot is not in the match. */
function playerOfSlot(state: MatchState, slot: number): PlayerState | null {
  return slot === 0 || slot === 1 || slot === 2 || slot === 3 ? getPlayer(state, slot) : null;
}

/** The open order ids as the cache stores them. */
function orderIdsOf(state: MatchState): string {
  return state.orders.map((o) => o.id).join(",");
}

/** Pure: does not change state. full = keyframe. Delta contents are defined in §4.2. */
export function buildSnapshot(state: MatchState, forSlot: number, full: boolean): Snapshot {
  const players: PlayerSnap[] = [];
  for (const p of state.players) {
    if (p.present) players.push(playerToSnap(state, p, p.slot === forSlot));
  }
  const snap: Snapshot = {
    tick: state.tick,
    full,
    ack: playerOfSlot(state, forSlot)?.input.ackSeq ?? 0,
    timeLeft: timeLeft(state),
    score: state.scoring.score,
    combo: state.scoring.combo,
    players,
  };
  const cache = state.snapshot;

  if (full) {
    snap.items = [...state.items.values()].map((item) => itemToSnap(state, item));
    snap.stations = state.level.stations.map((s) => stationToSnap(s));
    snap.orders = state.orders.map((o) => orderToSnap(state, o));
    snap.env = envSnaps(state);
    return snap;
  }

  const items: ItemSnap[] = [];
  for (const item of state.items.values()) {
    const wire = itemToSnap(state, item);
    if (item.loc.kind === "flying" || cache.items.get(item.id) !== JSON.stringify(wire)) {
      items.push(wire);
    }
  }
  const stations: StationSnap[] = [];
  for (const station of state.level.stations) {
    const wire = stationToSnap(station);
    if (cache.stations.get(station.id) !== JSON.stringify(wire)) stations.push(wire);
  }
  if (items.length > 0) snap.items = items;
  if (cache.removedItems.length > 0) snap.removedItems = [...cache.removedItems];
  if (stations.length > 0) snap.stations = stations;
  // The order list is sent whole when it changed, even when it is now empty: an emptied list must
  // reach the client, which otherwise keeps showing the old orders.
  if (orderIdsOf(state) !== cache.orderIds) {
    snap.orders = state.orders.map((o) => orderToSnap(state, o));
  }
  const env: EnvSnap[] = envSnaps(state);
  if (env.length > 0 && JSON.stringify(env) !== cache.env) snap.env = env;
  return snap;
}

/** Marks the current state as sent: call once after building every player's snapshot for a broadcast tick. */
export function commitSnapshot(state: MatchState): void {
  const cache = state.snapshot;
  cache.items.clear();
  for (const item of state.items.values()) {
    cache.items.set(item.id, JSON.stringify(itemToSnap(state, item)));
  }
  cache.stations.clear();
  for (const station of state.level.stations) {
    cache.stations.set(station.id, JSON.stringify(stationToSnap(station)));
  }
  cache.orderIds = orderIdsOf(state);
  cache.env = JSON.stringify(envSnaps(state));
  cache.removedItems = [];
}
