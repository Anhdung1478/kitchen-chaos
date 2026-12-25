// The item invariants (contracts §3.6, §5.1, §5.8, G1, G5), as a list of named violations.
// "<rule>: <detail>" per violation; [] means the state is sound. Linear in items + stations +
// players, so tests can run it after every tick and every operation.
import type { ContainerKind, CookwareId } from "@kc/game-content";
import { content } from "../content";
import { isWalkableTile, stackKind, stationAt, type StationInstance } from "../level";
import type { MatchState } from "../match";
import { isBread, isReadyFilling, MAX_FILLINGS } from "../recipes";
import { playerOf } from "./store";
import type { Item, ItemLocation } from "./types";

function where(loc: ItemLocation): string {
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

const LOCATION_KINDS: readonly string[] = ["held", "onStation", "inContainer", "onFloor", "flying"];

/** The item's location, or null when a corrupt state left it without a valid one. */
function locOf(item: Item): ItemLocation | null {
  const loc = item.loc as ItemLocation | null | undefined;
  if (loc === null || typeof loc !== "object" || !LOCATION_KINDS.includes(loc.kind)) return null;
  return loc;
}

function capacityOf(def: string): number | null {
  try {
    return content().cookware(def as CookwareId).capacity;
  } catch {
    return null;
  }
}

function stationById(state: MatchState, id: number): StationInstance | null {
  const s = Number.isInteger(id) ? state.level.stations[id - 1] : undefined;
  return s !== undefined && s.id === id ? s : null;
}

/** A floor tile an ember set on fire: it is solid, and what lay there stays (milestone-12.md §B5). */
function isBurningTile(state: MatchState, x: number, y: number): boolean {
  return state.env.some((e) => e.id === "eruption" && e.fires.some((f) => f.x === x && f.y === y));
}

function isCount(n: number): boolean {
  return Number.isInteger(n) && n >= 0;
}

/** Adds `value` to the list kept under `key`. */
function addTo<K>(map: Map<K, number[]>, key: K, value: number): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else list.push(value);
}

/** Item → index checks (rules 1, 2, 4, 5, the slot and cycle checks). */
function checkItems(state: MatchState, v: (rule: string, detail: string) => void): void {
  const holdsItem = (s: StationInstance) => content().stationTypes[s.type].holdsItem;
  const seenIds = new Map<number, number>();
  const slots = new Map<string, number[]>(); // single-capacity places → items there
  for (const [key, item] of state.items) {
    const id = item.id;
    if (key !== id) v("item key", `items key ${key} holds item ${id}`);
    if (seenIds.has(id)) v("duplicate id", `two items have id ${id}`);
    seenIds.set(id, key);
    if (!Number.isInteger(id) || id < 1 || id >= state.nextItemId) {
      v("unallocated id", `item ${id} is not in 1…nextItemId − 1 (${state.nextItemId - 1})`);
    }

    const loc = locOf(item);
    if (loc === null) {
      v("no location", `item ${id} has no valid location`);
    } else {
      checkLocation(state, item, loc, holdsItem, slots, v);
    }

    // Contents, capacity and dirty counts (rule 4).
    if (
      item.contents.length > 0 &&
      item.kind !== "cookware" &&
      item.kind !== "container" &&
      !isBread(item)
    ) {
      v("contents", `item ${id} (${item.kind}) has contents ${item.contents.join(", ")}`);
    }
    if (isBread(item) && item.contents.length > 0) checkFilledBread(state, item, loc, v);
    if (item.kind === "cookware") {
      const capacity = capacityOf(item.def);
      if (capacity === null) v("unknown cookware", `item ${id} has def "${item.def}"`);
      else if (item.contents.length > capacity) {
        v("over capacity", `item ${id} (${item.def}) holds ${item.contents.length} > ${capacity}`);
      }
    }
    if (item.kind === "dirty-stack") {
      const d = item.dirty;
      if (d === null || !isCount(d.plates) || !isCount(d.bowls) || d.plates + d.bowls < 1) {
        v("dirty counts", `dirty stack ${id} has ${JSON.stringify(d)} (rule: plates + bowls ≥ 1)`);
      }
    } else if (item.dirty !== null) {
      v("dirty counts", `item ${id} (${item.kind}) has dirty counts`);
    }

    // Burn timers (rule 5, G5).
    if (item.burnTicks !== 0) {
      const onGrill =
        loc?.kind === "onStation" && stationById(state, loc.stationId)?.type === "grill";
      if (item.kind === "ingredient" && !onGrill) {
        const place = loc === null ? "with no location" : where(loc);
        v("burn timer", `ingredient ${id} ${place} has burnTicks ${item.burnTicks}`);
      } else if (item.kind !== "ingredient" && item.kind !== "cookware") {
        v("burn timer", `item ${id} (${item.kind}) has burnTicks ${item.burnTicks}`);
      }
    }

    // Containment cycle: follow the parents; coming back to the item is a cycle.
    let cur: Item | undefined = item;
    for (let steps = 0; steps <= state.items.size; steps++) {
      const up = cur === undefined ? null : locOf(cur);
      if (up?.kind !== "inContainer") break;
      cur = state.items.get(up.containerId);
      if (cur === item) {
        v("containment cycle", `item ${id} is inside itself`);
        break;
      }
    }
  }
  for (const [place, ids] of slots) {
    if (ids.length > 1)
      v("two items in one slot", `${place} is the location of items ${ids.join(" and ")}`);
  }
}

/**
 * Bread with fillings: at most 3 and each once, grilled with ready fillings (or burnt, and then so is every filling),
 * and never itself inside something or flying.
 */
function checkFilledBread(
  state: MatchState,
  bread: Item,
  loc: ItemLocation | null,
  v: (rule: string, detail: string) => void,
): void {
  const { id, contents } = bread;
  if (contents.length > MAX_FILLINGS) {
    v("over capacity", `bread ${id} has ${contents.length} fillings > ${MAX_FILLINGS}`);
  }
  if (bread.state !== "cooked" && bread.state !== "burnt") {
    v("filled bread", `bread ${id} is ${String(bread.state)} and has fillings`);
  }
  if (loc?.kind === "inContainer" || loc?.kind === "flying") {
    v("filled bread", `bread ${id} is ${where(loc)} with its fillings`);
  }
  const fillings = contents.flatMap((c) => state.items.get(c) ?? []);
  if (bread.state === "burnt" && fillings.some((f) => f.state !== "burnt")) {
    v("filled bread", `bread ${id} is burnt, but not all of its fillings are`);
  }
  const unready = fillings.filter((f) => !isReadyFilling(f));
  if (bread.state === "cooked" && unready.length > 0) {
    const what = unready.map((f) => `${String(f.state)} ${f.def}`).join(" and ");
    v("filled bread", `bread ${id} is grilled and holds ${what}`);
  }
  const defs = fillings.map((f) => f.def);
  const twice = defs.filter((def, i) => defs.indexOf(def) !== i);
  if (twice.length > 0) {
    v("filled bread", `bread ${id} holds ${twice.join(" and ")} more than once`);
  }
}

/** What stands on a stack station is the last dish of that stack, with food on it, and nothing else. */
function checkLastDish(
  item: Item,
  s: StationInstance,
  dish: ContainerKind,
  v: (rule: string, detail: string) => void,
): void {
  const where = `on station ${s.id} (${s.type})`;
  if (item.kind !== "container" || item.def !== dish) {
    v("last dish", `item ${item.id} (${item.def}) is ${where}`);
  } else if (item.contents.length === 0) {
    v("last dish", `${dish} ${item.id} is ${where} without food`);
  }
  if (s.clean !== 0) v("last dish", `item ${item.id} is ${where}, which has ${s.clean} clean`);
}

/** Rule 2 for one item: its location agrees with its index. */
function checkLocation(
  state: MatchState,
  item: Item,
  loc: ItemLocation,
  holdsItem: (s: StationInstance) => boolean,
  slots: Map<string, number[]>,
  v: (rule: string, detail: string) => void,
): void {
  const id = item.id;
  switch (loc.kind) {
    case "held": {
      addTo(slots, `the hands of slot ${loc.slot}`, id);
      const p = playerOf(state, loc.slot);
      if (p === null) {
        v("missing player", `item ${id} is held by slot ${loc.slot}, which is not in the match`);
        return;
      }
      if (!p.present) v("absent holder", `item ${id} is held by removed slot ${loc.slot}`);
      if (p.heldItemId !== id) {
        v(
          "holder does not point back",
          `item ${id} is held by slot ${loc.slot}, which holds ${String(p.heldItemId)}`,
        );
      }
      return;
    }
    case "onStation": {
      addTo(slots, `station ${loc.stationId}`, id);
      const s = stationById(state, loc.stationId);
      if (s === null) {
        v("missing station", `item ${id} is on station ${loc.stationId}, which does not exist`);
        return;
      }
      if (!holdsItem(s))
        v("station holds no items", `item ${id} is on station ${s.id} (${s.type})`);
      const dish = stackKind(s.type);
      if (dish !== null) checkLastDish(item, s, dish, v);
      if (s.itemId !== id) {
        v(
          "station does not point back",
          `item ${id} is on station ${s.id}, which holds ${String(s.itemId)}`,
        );
      }
      return;
    }
    case "inContainer": {
      const parent = state.items.get(loc.containerId);
      if (parent === undefined) {
        v("missing container", `item ${id} is in item ${loc.containerId}, which does not exist`);
        return;
      }
      if (parent.kind !== "cookware" && parent.kind !== "container" && !isBread(parent)) {
        v("not a container", `item ${id} is in item ${parent.id} (${parent.kind})`);
      }
      const times = parent.contents.filter((c) => c === id).length;
      if (times !== 1) {
        v(
          "container does not point back",
          `item ${id} is in item ${parent.id}, whose contents list it ${times} times`,
        );
      }
      if (item.kind !== "ingredient")
        v("not an ingredient", `item ${id} (${item.kind}) is in item ${parent.id}`);
      return;
    }
    case "onFloor": {
      addTo(slots, `floor tile (${loc.tx},${loc.ty})`, id);
      if (
        !(isWalkableTile(state.level, loc.tx, loc.ty) || isBurningTile(state, loc.tx, loc.ty)) ||
        stationAt(state.level, loc.tx, loc.ty) !== null
      ) {
        v(
          "floor tile",
          `item ${id} lies on (${loc.tx},${loc.ty}), which is not walkable or burning floor without a station`,
        );
      }
      return;
    }
    case "flying": {
      const numbers = [loc.x, loc.y, loc.dirX, loc.dirY, loc.travelled, loc.thrower];
      if (!numbers.every((n) => Number.isFinite(n)))
        v("flying", `item ${id} has a non-finite flight field`);
      else if (playerOf(state, loc.thrower) === null) {
        v(
          "missing player",
          `item ${id} was thrown by slot ${loc.thrower}, which is not in the match`,
        );
      }
      return;
    }
  }
}

/** True if `item` is where an index entry of that kind says it is. */
function isAt(item: Item, loc: ItemLocation): boolean {
  const l = locOf(item);
  if (l === null || l.kind !== loc.kind) return false;
  if (l.kind === "held" && loc.kind === "held") return l.slot === loc.slot;
  if (l.kind === "onStation" && loc.kind === "onStation") return l.stationId === loc.stationId;
  if (l.kind === "inContainer" && loc.kind === "inContainer")
    return l.containerId === loc.containerId;
  return false;
}

/** Index → item checks (rule 3). */
function checkIndexes(state: MatchState, v: (rule: string, detail: string) => void): void {
  const pointsTo = (owner: string, itemId: number, expected: ItemLocation) => {
    const item = state.items.get(itemId);
    if (item === undefined)
      v("missing item", `${owner} refers to item ${itemId}, which does not exist`);
    else if (!isAt(item, expected)) {
      const l = locOf(item);
      const actual = l === null ? "nowhere" : where(l);
      v("two locations", `${owner} refers to item ${itemId}, which is ${actual}`);
    }
  };
  for (const p of state.players) {
    if (p.heldItemId === null) continue;
    if (!p.present) v("absent holder", `removed slot ${p.slot} still holds item ${p.heldItemId}`);
    pointsTo(`slot ${p.slot}'s hands`, p.heldItemId, { kind: "held", slot: p.slot });
  }
  for (const s of state.level.stations) {
    if (s.itemId === null) continue;
    if (!content().stationTypes[s.type].holdsItem) {
      v("station holds no items", `station ${s.id} (${s.type}) has itemId ${s.itemId}`);
    }
    pointsTo(`station ${s.id}`, s.itemId, { kind: "onStation", stationId: s.id });
  }
  const parents = new Map<number, number[]>(); // child id → parent ids, one per listing
  for (const item of state.items.values()) {
    for (const childId of item.contents) {
      addTo(parents, childId, item.id);
      pointsTo(`the contents of item ${item.id}`, childId, {
        kind: "inContainer",
        containerId: item.id,
      });
    }
  }
  for (const [childId, ids] of parents) {
    if (ids.length > 1)
      v("two locations", `item ${childId} is listed in the contents of items ${ids.join(", ")}`);
  }
}

/** Rule 6 for one container kind: the conservation sum of contracts §5.8 plus G1. */
function conserved(state: MatchState, kind: ContainerKind): { total: number; parts: string } {
  const stack = kind === "plate" ? "plate-stack" : "bowl-stack";
  const dirtyOf = (d: { plates: number; bowls: number } | null) =>
    d === null ? 0 : kind === "plate" ? d.plates : d.bowls;
  let clean = 0;
  let racked = 0;
  let dirtyOnStations = 0;
  for (const s of state.level.stations) {
    if (s.type === stack) clean += s.clean;
    if (s.type === "dish-rack") racked += kind === "plate" ? s.rackPlates : s.rackBowls;
    if (s.type === "dirty-return" || s.type === "sink") {
      dirtyOnStations += kind === "plate" ? s.dirtyPlates : s.dirtyBowls;
    }
  }
  let live = 0;
  let dirtyStacks = 0;
  for (const item of state.items.values()) {
    if (item.kind === "container" && item.def === kind) live += 1;
    if (item.kind === "dirty-stack") dirtyStacks += dirtyOf(item.dirty);
  }
  const returns = state.pendingReturns.filter((r) => r.kind === kind).length;
  let respawns = 0;
  for (const r of state.pendingRespawns) {
    if (r.def === kind) respawns += 1;
    if (r.def === "dirty-stack") respawns += dirtyOf(r.dirty);
  }
  const total = clean + racked + live + returns + dirtyOnStations + dirtyStacks + respawns;
  const parts = `${clean} clean + ${racked} on racks + ${live} items + ${returns} returning + ${dirtyOnStations} dirty on stations + ${dirtyStacks} in dirty stacks + ${respawns} respawning`;
  return { total, parts };
}

/** Every count of a station, and the types that may have more than 0 of it. */
const COUNTED: readonly (readonly [
  "clean" | "rackPlates" | "rackBowls" | "dirtyPlates" | "dirtyBowls" | "workTicks",
  readonly StationInstance["type"][],
])[] = [
  ["clean", ["plate-stack", "bowl-stack"]],
  ["rackPlates", ["dish-rack"]],
  ["rackBowls", ["dish-rack"]],
  ["dirtyPlates", ["sink", "dirty-return"]],
  ["dirtyBowls", ["sink", "dirty-return"]],
  ["workTicks", ["sink"]],
];

/** Rules 6–8: counts that must add up. */
function checkCounts(state: MatchState, v: (rule: string, detail: string) => void): void {
  for (const kind of ["plate", "bowl"] as const) {
    const expected = kind === "plate" ? state.profile.plateCount : state.profile.bowlCount;
    const { total, parts } = conserved(state, kind);
    if (total !== expected) {
      v(`${kind} count`, `${parts} = ${total}, expected profile.${kind}Count ${expected}`);
    }
  }

  // Rule 7: equipment is never created or lost, only moved or waiting to respawn.
  const initial = new Map<string, number>();
  const now = new Map<string, number>();
  const bump = (map: Map<string, number>, def: string) => map.set(def, (map.get(def) ?? 0) + 1);
  for (const e of state.level.initialEquipment) bump(initial, e.def);
  for (const item of state.items.values()) {
    if (item.kind === "cookware" || item.kind === "extinguisher") bump(now, item.def);
  }
  for (const r of state.pendingRespawns) {
    if (r.def !== "plate" && r.def !== "bowl" && r.def !== "dirty-stack") bump(now, r.def);
  }
  const defs = [...new Map([...initial, ...now]).keys()].sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  for (const def of defs) {
    const want = initial.get(def) ?? 0;
    const have = now.get(def) ?? 0;
    if (have !== want) v("equipment", `${have} ${def} live or respawning, expected ${want}`);
  }

  for (const r of state.pendingRespawns) {
    if (stationById(state, r.homeStationId) === null) {
      v(
        "missing station",
        `a ${r.def} respawns at station ${r.homeStationId}, which does not exist`,
      );
    }
  }

  // Rule 8.
  for (const s of state.level.stations) {
    for (const [field, on] of COUNTED) {
      const n = s[field];
      if (!isCount(n) || (n > 0 && !on.includes(s.type))) {
        v("station count", `station ${s.id} (${s.type}) has ${field} ${n}`);
      }
    }
  }
}

/**
 * Every item invariant of contracts §5.1 and §5.8 plus G5.
 * Returns one "<rule>: <detail>" per violation; an empty list means OK. Never throws on a corrupt
 * state.
 */
export function checkInvariants(state: MatchState): string[] {
  const out: string[] = [];
  const v = (rule: string, detail: string): void => {
    out.push(`${rule}: ${detail}`);
  };
  checkItems(state, v);
  checkIndexes(state, v);
  checkCounts(state, v);
  return out;
}

/**
 * In play nothing ever lies on the floor: a miss, a disconnect and a leave go to a counter. One
 * "on the floor: …" per item that does. Not part of checkInvariants, which also holds for a state that
 * was put together by hand.
 */
export function itemsOnFloor(state: MatchState): string[] {
  const out: string[] = [];
  for (const { id, def, loc } of state.items.values()) {
    if (loc.kind !== "onFloor") continue;
    out.push(`on the floor: item ${id} (${def}) lies on (${loc.tx},${loc.ty})`);
  }
  return out;
}
