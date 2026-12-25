import type { CookwareId } from "@kc/game-content";
import type { GameEvent } from "@kc/shared";
import { createItem, stationItem, stationOf } from "../items";
import type { StationInstance } from "../level";
import type { MatchState, PendingRespawn } from "../match";

function lowestStation(state: MatchState, type: StationInstance["type"]): StationInstance {
  let best: StationInstance | null = null;
  for (const s of state.level.stations) {
    if (s.type === type && (best === null || s.id < best.id)) best = s;
  }
  if (best === null) throw new Error(`tickReturnsAndRespawns: the level has no ${type}`);
  return best;
}

/** True when the respawn is done and can be removed; false when it must wait for its home. */
function respawn(state: MatchState, r: PendingRespawn): boolean {
  const home = stationOf(state, r.homeStationId);
  if (r.def === "plate" || r.def === "bowl") {
    // Not onto the stack while its last dish stands there with food on it.
    if (home.itemId !== null) return false;
    home.clean += 1;
    return true;
  }
  if (r.def === "dirty-stack") {
    if (r.dirty === null)
      throw new Error("tickReturnsAndRespawns: a dirty-stack respawn has no counts");
    home.dirtyPlates += r.dirty.plates;
    home.dirtyBowls += r.dirty.bowls;
    return true;
  }
  // The extinguisher alone may land on a burning home (rule 1 lets it be taken off): otherwise a fire on its
  // flammable home would keep it out forever, and nothing could put any fire out (Task 22 ruling).
  const blockedByFire = home.fire !== null && r.def !== "extinguisher";
  if (blockedByFire || stationItem(state, home.id) !== null) return false;
  createItem(state, {
    kind: r.def === "extinguisher" ? "extinguisher" : "cookware",
    def: r.def as CookwareId | "extinguisher",
    loc: { kind: "onStation", stationId: home.id },
    home: home.id,
  });
  return true;
}

/** Delivers due dirty returns and due respawns (contracts §5.8). Emits no events. */
export function tickReturnsAndRespawns(state: MatchState, events: GameEvent[]): void {
  void events; // part of the tick-function signature; this step emits nothing
  const returns = state.pendingReturns;
  const waitingReturns = [];
  for (const r of returns) {
    if (r.atTick > state.tick) {
      waitingReturns.push(r);
      continue;
    }
    const ret = lowestStation(state, "dirty-return");
    if (r.kind === "plate") ret.dirtyPlates += 1;
    else ret.dirtyBowls += 1;
  }
  state.pendingReturns = waitingReturns;

  const waiting: PendingRespawn[] = [];
  for (const r of state.pendingRespawns) {
    if (r.atTick > state.tick || !respawn(state, r)) waiting.push(r);
  }
  state.pendingRespawns = waiting;
}
