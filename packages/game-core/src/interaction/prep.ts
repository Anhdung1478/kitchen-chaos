// Space for one player (contracts §3.9, §5.4): which work applies (spray, chop, wash) and one worker per
// station per tick. No state records who works where: the first slot in order wins, and a later slot
// recomputes the station of each earlier slot whose activity flag is set this tick (G4).
import type { GameEvent } from "@kc/shared";
import { heldItem, playerOf } from "../items";
import type { MatchState, Slot } from "../match";
import { floorFires, workChop, workSpray, workSprayTile, workWash } from "../processing";
import { findFireTarget, findTarget } from "./targeting";
import { selectPrepKind } from "./rules";
import type { FireTarget } from "./types";
import { buildInteractView } from "./view";

/** The ids of the stations that are burning, as targeting candidates. */
function burningStations(state: MatchState): { id: number; x: number; y: number }[] {
  return state.level.stations.filter((s) => s.fire !== null);
}

function fireTargetOf(state: MatchState, slot: Slot): FireTarget | null {
  const player = playerOf(state, slot);
  if (player === null) return null;
  return findFireTarget(player.body, burningStations(state), floorFires(state));
}

function isSameFire(a: FireTarget, b: FireTarget | null): boolean {
  if (a.kind === "station") return b?.kind === "station" && b.id === a.id;
  return b?.kind === "tile" && b.x === a.x && b.y === a.y;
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

/** Whether a slot before `slot` (in player order) has `flag` set and works at the same place. */
function earlierWorker(
  state: MatchState,
  slot: Slot,
  flag: "chopping" | "washing" | "spraying",
  worksThere: (s: Slot) => boolean,
): boolean {
  for (const other of state.players) {
    if (other.slot === slot) return false;
    if (other.present && other.activity[flag] && worksThere(other.slot)) return true;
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
  if (player === null || !player.present || player.outUntilTick !== null || !prep) return;
  const held = heldItem(state, slot);

  if (held !== null) {
    if (held.kind !== "extinguisher") return;
    player.activity.spraying = true;
    const fire = fireTargetOf(state, slot);
    if (fire === null) return;
    // This dedupe exists for G4 only; after a fire goes out the recomputed target may differ from the one the
    // earlier slot used (harmless: at most one skipped spray tick).
    const sprayed = (s: Slot): boolean => isSameFire(fire, fireTargetOf(state, s));
    if (earlierWorker(state, slot, "spraying", sprayed)) return;
    if (fire.kind === "station") workSpray(state, slot, fire.id, events);
    else workSprayTile(state, fire.x, fire.y, events);
    return;
  }

  const view = buildInteractView(state, slot);
  const kind = selectPrepKind(view, null);
  if (kind !== "chop" && kind !== "wash") return;
  const station = view.target?.kind === "station" ? view.target.station.id : null;
  if (station === null) return;
  const worked = (s: Slot): boolean => workedStationOf(state, s) === station;
  if (kind === "chop") {
    if (earlierWorker(state, slot, "chopping", worked)) return;
    player.activity.chopping = workChop(state, slot, station, events);
  } else {
    if (earlierWorker(state, slot, "washing", worked)) return;
    player.activity.washing = workWash(state, slot, station, events);
  }
}
