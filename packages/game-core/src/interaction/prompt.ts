// Client prompts (contracts §3.9, O-22): the E / Space labels built from snapshot data with the same
// rules table the server's executor uses. The view built here must equal buildInteractView's (view.ts)
// field for field, so the client label never disagrees with what pressing the key does.
// Only justTook is not in the snapshot: the caller counts SECOND_PRESS_TICKS from the snapshot that first
// shows the item held, so the label appears once the key will work, as a rule a few ticks after.
import type { ItemSnap, StationSnap } from "@kc/shared";
import type { ItemKind, RecipeDef } from "@kc/game-content";
import { isWalkableTile, stationAt, type StationInstance } from "../level";
import { componentOf, isExactDish, type Component } from "../recipes";
import { selectInteractRule, selectPrepKind } from "./rules";
import { findDropTile, findFireTarget, findTarget } from "./targeting";
import type {
  InteractRule,
  InteractView,
  ItemView,
  Prompt,
  SnapViewInput,
  StationView,
} from "./types";

/**
 * Item kind from the def. Equals content's itemKindOf for every known def; written here because only
 * content/index.ts may import content run-time values, and an unknown def must not throw in a prompt.
 */
function kindOfDef(def: string): ItemKind {
  switch (def) {
    case "pot":
    case "pan":
    case "steamer":
      return "cookware";
    case "plate":
    case "bowl":
      return "container";
    case "extinguisher":
    case "dirty-stack":
      return def;
    default:
      return "ingredient";
  }
}

/** The snaps lying inside item `id`, in `index` order. */
function childrenOf(items: ReadonlyMap<number, ItemSnap>, id: number): ItemSnap[] {
  const out: ItemSnap[] = [];
  for (const snap of items.values()) {
    if (snap.loc.t === "in" && snap.loc.item === id) out.push(snap);
  }
  return out.sort((a, b) => indexOf(a) - indexOf(b) || a.id - b.id);
}

function indexOf(snap: ItemSnap): number {
  return snap.loc.t === "in" ? snap.loc.index : 0;
}

function itemViewOf(items: ReadonlyMap<number, ItemSnap>, snap: ItemSnap): ItemView {
  return {
    id: snap.id,
    kind: kindOfDef(snap.def),
    def: snap.def,
    state: snap.state ?? null,
    method: snap.method ?? null,
    contents: childrenOf(items, snap.id).map((child) => itemViewOf(items, child)),
  };
}

function stationViewOf(
  items: ReadonlyMap<number, ItemSnap>,
  s: StationInstance,
  snap: StationSnap | undefined,
): StationView {
  let count = 0;
  if (s.type === "plate-stack") count = snap?.plates ?? 0;
  else if (s.type === "bowl-stack") count = snap?.bowls ?? 0;
  else if (s.type === "sink" || s.type === "dirty-return") {
    count = (snap?.plates ?? 0) + (snap?.bowls ?? 0);
  }
  let top: ItemSnap | null = null;
  for (const it of items.values()) {
    if (it.loc.t === "station" && it.loc.id === s.id) {
      top = it;
      break;
    }
  }
  return {
    id: s.id,
    type: s.type,
    onFire: snap?.onFire === true,
    item: top === null ? null : itemViewOf(items, top),
    count,
    crateIngredient: s.crateIngredient,
  };
}

/** The def the action is about (the label's noun); null for a reject. */
function subjectOf(rule: InteractRule, view: InteractView): string | null {
  const t = view.target;
  const targetItem = t === null ? null : t.kind === "floorItem" ? t.item : t.station.item;
  switch (rule.kind) {
    case "takeFromCrate":
      return t !== null && t.kind === "station" ? t.station.crateIngredient : null;
    case "pickUp":
    case "scoopIngredient":
    case "fillBread":
    case "pourFromCookware":
      return targetItem?.def ?? null;
    case "takeClean":
      return t !== null && t.kind === "station" && t.station.type === "bowl-stack"
        ? "bowl"
        : "plate";
    case "takeDirty":
    case "loadSink":
      return "dirty-stack";
    case "putDown":
    case "sendBack":
    case "drop":
    case "addToCookware":
    case "addToContainer":
    case "addToBread":
    case "pourIntoContainer":
    case "trash":
    case "serve":
      return view.held?.def ?? null;
    case "reject":
      return null;
  }
}

// On an exact tie the client's prompt may name a different station than the server acts on for a frame or two; latency is the larger source of disagreement.
/** What E and Space would do for the local chef, from the client's snapshot tables. */
export function promptFor(input: SnapViewInput): Prompt {
  const { slot, body, level, items, stations, menu, justTook, fires = [] } = input;
  const burns = (x: number, y: number): boolean => fires.some((f) => f.x === x && f.y === y);

  let heldSnap: ItemSnap | null = null;
  const floorItems: { id: number; tx: number; ty: number }[] = [];
  for (const snap of items.values()) {
    if (snap.loc.t === "held" && snap.loc.slot === slot) heldSnap = snap;
    else if (snap.loc.t === "floor") {
      const tx = (snap.loc.x - 50) / 100;
      const ty = (snap.loc.y - 50) / 100;
      if (!burns(tx, ty)) floorItems.push({ id: snap.id, tx, ty }); // E takes nothing out of a fire
    }
  }
  // Every station is a candidate (G14), as on the server.
  const target = findTarget(body, { stations: level.stations, floorItems });

  let targetView: InteractView["target"] = null;
  if (target?.kind === "station") {
    const s = level.stations[target.stationId - 1];
    if (s !== undefined) {
      targetView = {
        kind: "station",
        station: stationViewOf(items, s, stations.get(s.id)),
      };
    }
  } else if (target?.kind === "floorItem") {
    const snap = items.get(target.itemId);
    if (snap !== undefined) targetView = { kind: "floorItem", item: itemViewOf(items, snap) };
  }

  const view: InteractView = {
    held: heldSnap === null ? null : itemViewOf(items, heldSnap),
    target: targetView,
    dropTile: findDropTile(
      body,
      (x, y) =>
        isWalkableTile(level, x, y) &&
        !burns(x, y) &&
        stationAt(level, x, y) === null &&
        !floorItems.some((f) => f.tx === x && f.ty === y),
    ),
    menu,
    justTook,
  };

  const interact = selectInteractRule(view);
  const burning = level.stations.filter((s) => stations.get(s.id)?.onFire === true);
  const fire = findFireTarget(body, burning, fires);
  // selectPrepKind only asks whether there is a fire in the aim: a tile, which has no station id, is 0.
  const fireTarget = fire === null ? null : fire.kind === "station" ? fire.id : 0;
  return {
    target,
    interact,
    prep: selectPrepKind(view, fireTarget),
    subject: subjectOf(interact, view),
  };
}

/**
 * Display only: the first recipe in `menu` order whose exact dish (isExactDish) the container holds, else null.
 * Any non-ingredient content, an empty container or any def other than plate or bowl gives null.
 */
export function finishedDishOf(
  container: ItemSnap,
  items: ReadonlyMap<number, ItemSnap>,
  menu: readonly RecipeDef[],
): RecipeDef | null {
  if (container.def !== "plate" && container.def !== "bowl") return null;
  const contents: Component[] = [];
  for (const child of childrenOf(items, container.id)) {
    const component = componentOf(itemViewOf(items, child));
    if (component === null) return null;
    contents.push(component);
  }
  if (contents.length === 0) return null;
  const kind = container.def;
  return menu.find((recipe) => isExactDish({ container: kind, contents }, recipe)) ?? null;
}
