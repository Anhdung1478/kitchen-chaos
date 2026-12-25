// Who or what would take a throw made now (contracts §3.9), from the client's snapshot tables. It runs
// the server's own flight ahead (flight.ts) with everybody else standing still, so the client can say
// before the throw whether anything is in the line.
import { PLAYER_FLAG } from "@kc/shared";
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
  /** The chefs of the latest snapshot in slot order, x and y in tiles; the own one is passed over. */
  chefs: Iterable<{ slot: number; x: number; y: number; facing: number; flags: number }>;
}

/** How a throw made now would end, or null when the chef holds nothing that can be thrown. */
export function throwAimFor(input: ThrowAimInput): FlightEnd | null {
  const { slot, body, level, items, stations, chefs } = input;
  const held = heldSnapOf(items, slot);
  if (held === null) return null;
  const ingredient = itemViewOf(items, held);
  if (ingredient.kind !== "ingredient" || ingredient.contents.length > 0) return null;

  const catchers: Catcher[] = [];
  for (const c of chefs) {
    const canCatch =
      (c.flags & (PLAYER_FLAG.connected | PLAYER_FLAG.out)) === PLAYER_FLAG.connected;
    if (c.slot === slot || !canCatch || heldSnapOf(items, c.slot) !== null) continue;
    // The server sends its own slots, 0 to 3.
    catchers.push({ slot: c.slot as Slot, x: c.x, y: c.y, facing: c.facing });
  }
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
