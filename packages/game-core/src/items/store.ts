// The item store (contracts §3.6, §5.1): every live item is in `state.items` and has exactly one
// location, mirrored by one index entry (PlayerState.heldItemId, StationInstance.itemId or the
// parent's contents) for held, onStation and inContainer items. Every mutation here first checks
// everything that could fail and only then writes, so a throw leaves the state unchanged.
import type { CookwareId } from "@kc/game-content";
import { content } from "../content";
import { isWalkableTile, stationAt, type StationInstance } from "../level";
import type { MatchState, PlayerState, Slot } from "../match";
import { isReadyFilling, MAX_FILLINGS, takesFillings } from "../recipes";
import type { Item, ItemLocation, NewItem } from "./types";

/** The player in a slot, present or not; null if the slot never was in the match (G11). */
export function playerOf(state: MatchState, slot: Slot): PlayerState | null {
  for (const p of state.players) if (p.slot === slot) return p;
  return null;
}

/** The station with that id, or null. */
function findStation(state: MatchState, stationId: number): StationInstance | null {
  const s = Number.isInteger(stationId) ? state.level.stations[stationId - 1] : undefined;
  return s !== undefined && s.id === stationId ? s : null;
}

/** The station with that id; throws on an unknown id. */
export function stationOf(state: MatchState, stationId: number): StationInstance {
  const s = findStation(state, stationId);
  if (s === null) throw new Error(`stationOf: no station ${stationId}`);
  return s;
}

/** The item with that id; throws if it is missing. */
export function getItem(state: MatchState, id: number): Item {
  const item = state.items.get(id);
  if (item === undefined) throw new Error(`getItem: no item ${id}`);
  return item;
}

/** The item a slot holds, or null (also for a slot not in the match). */
export function heldItem(state: MatchState, slot: Slot): Item | null {
  const p = playerOf(state, slot);
  return p === null || p.heldItemId === null ? null : getItem(state, p.heldItemId);
}

/** The item on a station, or null. Throws on an unknown station id. */
export function stationItem(state: MatchState, stationId: number): Item | null {
  const id = stationOf(state, stationId).itemId;
  return id === null ? null : getItem(state, id);
}

/** The item lying on floor tile (tx, ty), or null. Scans the items in id order. */
export function floorItemAt(state: MatchState, tx: number, ty: number): Item | null {
  for (const item of state.items.values()) {
    if (item.loc.kind === "onFloor" && item.loc.tx === tx && item.loc.ty === ty) return item;
  }
  return null;
}

/** The items inside cookware, a container or bread, in insertion order. */
export function contentsOf(state: MatchState, item: Item): Item[] {
  return item.contents.map((id) => getItem(state, id));
}

/** Walkable now, not a station, and no item lying there. Chefs standing there do not matter. */
export function isFreeFloorTile(state: MatchState, tx: number, ty: number): boolean {
  return (
    isWalkableTile(state.level, tx, ty) &&
    stationAt(state.level, tx, ty) === null &&
    floorItemAt(state, tx, ty) === null
  );
}

// ---- destinations and indexes -------------------------------------------------------------------

/** A location in words, for error messages. */
function describeLocation(loc: ItemLocation): string {
  switch (loc.kind) {
    case "held":
      return `held by slot ${loc.slot}`;
    case "onStation":
      return `on station ${loc.stationId}`;
    case "inContainer":
      return `in item ${loc.containerId}`;
    case "onFloor":
      return `on the floor at (${loc.tx},${loc.ty})`;
    case "flying":
      return `flying at (${loc.x},${loc.y})`;
  }
}

/** The capacity of a cookware def, or null for an unknown one. */
function cookwareCapacity(def: string): number | null {
  try {
    return content().cookware(def as CookwareId).capacity;
  } catch {
    return null;
  }
}

/** True if `id` is `item` itself or anywhere inside it. */
function isWithin(state: MatchState, id: number, item: Item): boolean {
  if (item.id === id) return true;
  for (const childId of item.contents) {
    const child = state.items.get(childId);
    if (child !== undefined && isWithin(state, id, child)) return true;
  }
  return false;
}

function finite(...values: number[]): boolean {
  return values.every((v) => Number.isFinite(v));
}

/** A ready-to-run index write: set (or clear) the one index entry of a location. */
type IndexWrite = () => void;

/**
 * Checks that `item` (null while it is being created from `what`) may go to `to`. Returns the
 * index write that puts it there, or the reason it may not.
 */
function destinationWrite(
  state: MatchState,
  item: Item | null,
  what: Pick<NewItem, "kind" | "def"> & { state?: Item["state"] | undefined },
  id: number,
  to: ItemLocation,
): IndexWrite | string {
  switch (to.kind) {
    case "held": {
      const p = playerOf(state, to.slot);
      if (p === null) return `slot ${to.slot} is not in the match`;
      if (!p.present) return `slot ${to.slot} was removed from the match`;
      if (p.heldItemId !== null) return `slot ${to.slot} already holds item ${p.heldItemId}`;
      return () => {
        p.heldItemId = id;
      };
    }
    case "onStation": {
      const s = findStation(state, to.stationId);
      if (s === null) return `there is no station ${to.stationId}`;
      if (!content().stationTypes[s.type].holdsItem) {
        return `station ${s.id} (${s.type}) does not hold items`;
      }
      if (s.itemId !== null) return `station ${s.id} already holds item ${s.itemId}`;
      return () => {
        s.itemId = id;
      };
    }
    case "inContainer": {
      const parent = state.items.get(to.containerId);
      if (parent === undefined) return `there is no item ${to.containerId}`;
      if (parent.id === id) return `item ${id} cannot go into itself`;
      if (item !== null && isWithin(state, parent.id, item)) {
        return `item ${parent.id} is inside item ${id} (no item goes into its own contents)`;
      }
      const bread = takesFillings(parent);
      if (parent.kind !== "cookware" && parent.kind !== "container" && !bread) {
        return `item ${parent.id} (${parent.kind}) is not cookware or a container, nor grilled bread`;
      }
      if (what.kind !== "ingredient") {
        return `only ingredients go into containers, not ${what.kind}`;
      }
      // Contents never nest: bread is emptied onto the plate it goes on, and takes no filling inside anything.
      if (item !== null && item.contents.length > 0) return `item ${id} has contents of its own`;
      if (bread && (parent.loc.kind === "inContainer" || parent.loc.kind === "flying")) {
        return `item ${parent.id} is bread ${describeLocation(parent.loc)}`;
      }
      if (bread && parent.contents.length >= MAX_FILLINGS) {
        return `item ${parent.id} is full (${MAX_FILLINGS} fillings)`;
      }
      if (bread && !isReadyFilling(what)) return `${what.def} is no filling, it is ${what.state}`;
      if (bread && parent.contents.some((c) => state.items.get(c)?.def === what.def)) {
        return `item ${parent.id} has ${what.def} already`;
      }
      if (parent.kind === "cookware") {
        const capacity = cookwareCapacity(parent.def);
        if (capacity === null) return `item ${parent.id} is unknown cookware "${parent.def}"`;
        if (parent.contents.length >= capacity) {
          return `item ${parent.id} (${parent.def}) is full (capacity ${capacity})`;
        }
      }
      return () => {
        parent.contents.push(id);
      };
    }
    case "onFloor":
      if (!isFreeFloorTile(state, to.tx, to.ty)) {
        return `(${to.tx},${to.ty}) is not a free floor tile`;
      }
      return () => undefined;
    case "flying": {
      if (item !== null && item.kind === "ingredient" && item.contents.length > 0) {
        return `bread with fillings is not thrown`;
      }
      const free = to.lastFreeTile;
      const ok =
        finite(to.x, to.y, to.dirX, to.dirY, to.travelled, to.thrower) &&
        (free === null || finite(free.x, free.y));
      if (!ok) return "a flying location needs finite numbers";
      if (playerOf(state, to.thrower) === null) return `thrower ${to.thrower} is not in the match`;
      return () => undefined;
    }
    default:
      return `unknown location kind "${(to as { kind: unknown }).kind as string}"`;
  }
}

/** The index write that takes `item` out of its current location, or the reason the index disagrees. */
function departureWrite(state: MatchState, item: Item): IndexWrite | string {
  const loc = item.loc;
  switch (loc.kind) {
    case "held": {
      const p = playerOf(state, loc.slot);
      if (p === null || p.heldItemId !== item.id) return `slot ${loc.slot} does not hold it`;
      return () => {
        p.heldItemId = null;
      };
    }
    case "onStation": {
      const s = findStation(state, loc.stationId);
      if (s === null || s.itemId !== item.id) return `station ${loc.stationId} does not hold it`;
      return () => {
        s.itemId = null;
      };
    }
    case "inContainer": {
      const parent = state.items.get(loc.containerId);
      const at = parent === undefined ? -1 : parent.contents.indexOf(item.id);
      if (parent === undefined || at < 0) return `item ${loc.containerId} does not contain it`;
      return () => {
        parent.contents.splice(at, 1);
      };
    }
    case "onFloor":
    case "flying":
      return () => undefined;
    default:
      return `unknown location kind "${(loc as { kind: unknown }).kind as string}"`;
  }
}

function sameLocation(a: ItemLocation, b: ItemLocation): boolean {
  switch (a.kind) {
    case "held":
      return b.kind === "held" && a.slot === b.slot;
    case "onStation":
      return b.kind === "onStation" && a.stationId === b.stationId;
    case "inContainer":
      return b.kind === "inContainer" && a.containerId === b.containerId;
    case "onFloor":
      return b.kind === "onFloor" && a.tx === b.tx && a.ty === b.ty;
    case "flying":
      return (
        b.kind === "flying" &&
        a.x === b.x &&
        a.y === b.y &&
        a.dirX === b.dirX &&
        a.dirY === b.dirY &&
        a.travelled === b.travelled &&
        a.thrower === b.thrower &&
        a.lastFreeTile?.x === b.lastFreeTile?.x &&
        a.lastFreeTile?.y === b.lastFreeTile?.y
      );
  }
}

/** A copy of a location, so the caller's object never becomes part of the state. */
function copyLocation(loc: ItemLocation): ItemLocation {
  if (loc.kind !== "flying") return { ...loc };
  const free = loc.lastFreeTile;
  return { ...loc, lastFreeTile: free === null ? null : { x: free.x, y: free.y } };
}

const ITEM_KINDS: readonly string[] = [
  "ingredient",
  "cookware",
  "container",
  "extinguisher",
  "dirty-stack",
];

// ---- create, move, destroy ----------------------------------------------------------------------

/** Allocates id = state.nextItemId++ and places the item. Throws, changing nothing, if the location is not free. */
export function createItem(state: MatchState, init: NewItem): Item {
  const id = state.nextItemId;
  const fail = (reason: string): never => {
    throw new Error(
      `createItem: ${init.kind} ${init.def} cannot go ${describeLocation(init.loc)}: ${reason}`,
    );
  };
  if (!ITEM_KINDS.includes(init.kind)) fail(`unknown item kind "${init.kind}"`);
  if (state.items.has(id)) fail(`id ${id} is already in use`);
  let dirty: Item["dirty"] = null;
  if (init.kind === "dirty-stack") {
    const d = init.dirty;
    const count = (n: number) => Number.isInteger(n) && n >= 0;
    if (d === undefined || !count(d.plates) || !count(d.bowls) || d.plates + d.bowls < 1) {
      fail("a dirty stack needs dirty counts with plates + bowls ≥ 1");
    } else {
      dirty = { plates: d.plates, bowls: d.bowls };
    }
  }
  const write = destinationWrite(state, null, init, id, init.loc);
  if (typeof write === "string") return fail(write);

  const item: Item = {
    id,
    kind: init.kind,
    def: init.def,
    state: init.state ?? (init.kind === "ingredient" ? "raw" : null),
    method: null,
    progressVia: null,
    progressTicks: 0,
    burnTicks: 0,
    contents: [],
    dirty,
    home: init.home ?? null,
    loc: copyLocation(init.loc),
    lastHandler: init.lastHandler ?? null,
  };
  state.items.set(id, item);
  write();
  state.nextItemId = id + 1;
  return item;
}

/**
 * Atomic move: takes the item out of its old location and puts it in the new one, updating the
 * indexes. It either fully succeeds or throws without changing anything. Moving to the item's own
 * location throws. An ingredient leaving a grill gets burnTicks = 0 (G5).
 */
export function moveItem(state: MatchState, itemId: number, to: ItemLocation): void {
  const item = state.items.get(itemId);
  const fail = (reason: string): never => {
    throw new Error(`moveItem: item ${itemId} cannot go ${describeLocation(to)}: ${reason}`);
  };
  if (item === undefined) return fail(`there is no item ${itemId}`);
  if (sameLocation(item.loc, to)) fail(`it is already there`);
  const leave = departureWrite(state, item);
  if (typeof leave === "string") return fail(`its index is broken (${leave})`);
  const arrive = destinationWrite(state, item, item, item.id, to);
  if (typeof arrive === "string") return fail(arrive);

  const from = item.loc;
  const offGrill =
    item.kind === "ingredient" &&
    from.kind === "onStation" &&
    findStation(state, from.stationId)?.type === "grill";
  leave();
  item.loc = copyLocation(to);
  arrive();
  if (offGrill) item.burnTicks = 0;
}

/** The item and, recursively, its contents in pre-order; throws if one of them is missing. */
function subtree(state: MatchState, item: Item, out: Item[]): Item[] {
  out.push(item);
  for (const childId of item.contents) {
    const child = state.items.get(childId);
    if (child === undefined) {
      throw new Error(`destroyItem: item ${item.id} contains item ${childId}, which is missing`);
    }
    subtree(state, child, out);
  }
  return out;
}

/**
 * Removes the item from its location's index and deletes it and, recursively, its contents.
 * Their ids are appended to state.snapshot.removedItems in pre-order. Throws, changing nothing, if
 * the item or one of its contents is missing or its index is broken.
 */
export function destroyItem(state: MatchState, itemId: number): void {
  const item = state.items.get(itemId);
  if (item === undefined) throw new Error(`destroyItem: there is no item ${itemId}`);
  const leave = departureWrite(state, item);
  if (typeof leave === "string") {
    throw new Error(`destroyItem: item ${itemId}'s index is broken (${leave})`);
  }
  const doomed = subtree(state, item, []);
  leave();
  for (const d of doomed) {
    state.items.delete(d.id);
    state.snapshot.removedItems.push(d.id);
  }
}
