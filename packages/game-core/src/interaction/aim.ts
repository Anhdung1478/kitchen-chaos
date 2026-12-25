// Who or what would take a throw made now (contracts §3.9), from the client's snapshot tables. It runs
// the server's own flight ahead (flight.ts) with everybody else standing still, so the client can say
// before the throw whether anything is in the line.
import { PLAYER_FLAG, POSITION_SCALE, type PlayerSnap } from "@kc/shared";
import type { Slot } from "../match";
import { facingVector } from "../physics";
import { advanceFlight, flightEnd, type Catcher, type FlightEnd, type FlightPoint } from "./flight";
import { heldSnapOf, itemViewOf, stationViewOf } from "./prompt";
import { receivesThrown } from "./throw";
import type { SnapViewInput } from "./types";

export interface ThrowAimInput extends Pick<
  SnapViewInput,
  "slot" | "body" | "level" | "items" | "stations"
> {
  /** The chefs of the latest snapshot; the own one is passed over. */
  players: readonly PlayerSnap[];
}

/** How a throw made now would end, or null when the chef holds nothing that can be thrown. */
export function throwAimFor(input: ThrowAimInput): FlightEnd | null {
  const { slot, body, level, items, stations, players } = input;
  const held = heldSnapOf(items, slot);
  if (held === null) return null;
  const ingredient = itemViewOf(items, held);
  if (ingredient.kind !== "ingredient" || ingredient.contents.length > 0) return null;

  const catchers: Catcher[] = players
    .filter(
      (p) =>
        p.slot !== slot &&
        (p.flags & PLAYER_FLAG.connected) !== 0 &&
        (p.flags & PLAYER_FLAG.out) === 0 &&
        heldSnapOf(items, p.slot) === null,
    )
    .map((p) => ({
      slot: p.slot as Slot, // the server sends its own slots, 0 to 3
      x: p.x / POSITION_SCALE,
      y: p.y / POSITION_SCALE,
      facing: p.facing,
    }));
  const receives = (stationId: number): boolean => {
    const s = level.stations[stationId - 1];
    if (s === undefined) return false;
    return receivesThrown(stationViewOf(items, s, stations.get(stationId)), ingredient);
  };
  const dir = facingVector(body.facing);
  let at: FlightPoint = { x: body.x, y: body.y, dirX: dir.x, dirY: dir.y, travelled: 0 };
  for (;;) {
    const next = advanceFlight(at);
    const end = flightEnd(at, next, { level, catchers, receives });
    if (end !== null) return end;
    at = next;
  }
}
