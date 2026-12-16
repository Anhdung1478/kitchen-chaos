// Where an item is drawn. The renderer arranges contents and the level gives station anchors; this
// only says which rule applies. Positions arrive in tiles (the wire's centi-tiles are already divided).
import type { EntityView, ItemView } from "../entityView";
import { FLOOR_ITEM_Y, FLY_Y } from "../../scene/coords";

export type ItemPlacement =
  | { parent: "chef"; slot: number }
  | { parent: "station"; stationId: number }
  | { parent: "item"; containerId: number; index: number; hidden: boolean }
  | { parent: "world"; x: number; y: number; z: number };

/** `hiddenByDish`: ids of containers shown as a dish model, whose contents are not drawn. */
export function placeItem(
  item: ItemView,
  _view: EntityView,
  hiddenByDish: ReadonlySet<number>,
): ItemPlacement {
  const loc = item.loc;
  switch (loc.t) {
    case "held":
      return { parent: "chef", slot: loc.slot };
    case "station":
      return { parent: "station", stationId: loc.id };
    case "in":
      return {
        parent: "item",
        containerId: loc.item,
        index: loc.index,
        hidden: hiddenByDish.has(loc.item),
      };
    case "floor":
      return { parent: "world", x: loc.x, y: FLOOR_ITEM_Y, z: loc.y };
    case "fly":
      return { parent: "world", x: loc.x, y: FLY_Y, z: loc.y };
  }
}
