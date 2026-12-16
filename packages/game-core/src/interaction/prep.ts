// Space for one player (contracts §3.9, §5.4): which work applies (spray, chop, wash) and one worker per
// station per tick. No state records who works where: the first slot in order wins, and a later slot
// recomputes the station of each earlier slot whose activity flag is set this tick (G4).
import type { GameEvent } from "@kc/shared";
import { heldItem, playerOf } from "../items";
import type { MatchState, Slot } from "../match";
import { workChop, workSpray, workWash } from "../processing";
import { findFireTarget, findTarget } from "./targeting";
import { selectPrepKind } from "./rules";
import { buildInteractView } from "./view";

/** The ids of the stations that are burning, as targeting candidates. */
function burningStations(state: MatchState): { id: number; x: number; y: number }[] {
  return state.level.stations.filter((s) => s.fire !== null);
}

function fireTargetOf(state: MatchState, slot: Slot): number | null {
  const player = playerOf(state, slot);
  return player === null ? null : findFireTarget(player.body, burningStations(state));
}

/**
 * The station `slot` works at when its chop/wash flag is set. Stations only, no floor items: an item that
 * landed in its cone after it worked (another chef's E) must not hide the station it really worked.
 */
function workedStationOf(state: MatchState, slot: Slot): number | null {
  const player = playerOf(state, slot);
  if (player === null) return null;
  const target = findTarget(player.body, { stations: state.level.stations, floorItems: [] });
  return target?.kind === "station" ? target.stationId : null;
}

/** Whether a slot before `slot` (in player order) has `flag` set and `targetOf` gives `id`. */
function earlierWorker(
  state: MatchState,
  slot: Slot,
  flag: "chopping" | "washing" | "spraying",
  id: number,
  targetOf: (s: Slot) => number | null,
): boolean {
  for (const other of state.players) {
    if (other.slot === slot) return false;
    if (other.present && other.activity[flag] && targetOf(other.slot) === id) return true;
  }
  return false;
}

/** Space for `slot`, once per tick. Sets `activity`; never emits interactRejected. */
export function resolvePrep(
  state: MatchState,
  slot: Slot,
  prep: boolean,
  events: GameEvent[],
): void {
  const player = playerOf(state, slot);
  if (player === null || !player.present || !prep) return;
  const held = heldItem(state, slot);

  if (held !== null) {
    if (held.kind !== "extinguisher") return;
    player.activity.spraying = true;
    const fire = fireTargetOf(state, slot);
    if (fire === null) return;
    // This dedupe exists for G4 only; after a fire goes out the recomputed target may differ from the one the
    // earlier slot used (harmless: at most one skipped spray tick).
    if (earlierWorker(state, slot, "spraying", fire, (s) => fireTargetOf(state, s))) return;
    workSpray(state, slot, fire, events);
    return;
  }

  const view = buildInteractView(state, slot);
  const kind = selectPrepKind(view, null);
  if (kind !== "chop" && kind !== "wash") return;
  const station = view.target?.kind === "station" ? view.target.station.id : null;
  if (station === null) return;
  if (kind === "chop") {
    if (earlierWorker(state, slot, "chopping", station, (s) => workedStationOf(state, s))) return;
    player.activity.chopping = workChop(state, slot, station, events);
  } else {
    if (earlierWorker(state, slot, "washing", station, (s) => workedStationOf(state, s))) return;
    player.activity.washing = workWash(state, slot, station, events);
  }
}
