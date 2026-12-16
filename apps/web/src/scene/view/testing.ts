// Test-only helper: an EntityView with eight stations (ids 1-8) built from item snapshots.
import { EntityView } from "../../game/entityView";
import type { ItemSnap, StationSnap } from "../../net/protocol";
import { makeKeyframe, makePlayerSnap } from "../../game/testing/snapshots";

export function viewWith(
  stationTypes: readonly string[],
  items: readonly ItemSnap[],
  stations: readonly StationSnap[] = [],
): EntityView {
  const view = new EntityView(stationTypes.map((type, i) => ({ id: i + 1, type, x: i, y: 1 })));
  view.apply(
    makeKeyframe(1, {
      players: [makePlayerSnap(0), makePlayerSnap(1)],
      items: [...items],
      stations: [...stations],
    }),
  );
  return view;
}
