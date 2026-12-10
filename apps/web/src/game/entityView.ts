/**
 * The client's model of the match, built from the server's snapshots (contracts §4.2–§4.3).
 *
 * Reference contract (views may hold what they read across frames):
 * - Every entity object handed out (PlayerView, ItemView, StationView, OrderView, and the raw wire
 *   entries in itemSnaps, stationSnaps, env and ownSnap) is never mutated. A change replaces the
 *   object; an entity that did not change keeps the same object, so a view can skip work by identity.
 * - The arrays handed out (`orders`, contentsOf, floorItems, flyingItems) are never mutated either.
 *   A new array replaces one whose content changed; otherwise the same array is returned.
 * - The Maps (players, items, stations, env, itemSnaps, stationSnaps) are live: `apply` updates them
 *   in place. Hold the Map and read its entries, not a copy.
 * - Reads allocate nothing. All indexes are rebuilt inside `apply`.
 */
import { PLAYER_FLAG, POSITION_SCALE, TICK_RATE } from "../net/protocol";
import type {
  CookingMethod,
  EnvSnap,
  IngredientState,
  ItemLoc,
  ItemSnap,
  OrderSnap,
  PlayerSnap,
  Snapshot,
  StationSnap,
} from "../net/protocol";

export interface PlayerView {
  slot: number;
  /** Tiles. */
  x: number;
  y: number;
  /** Byte 0–255. */
  facing: number;
  flags: number;
  connected: boolean;
}

/** Where an item is; positions in tiles. */
export type ItemLocView =
  | { t: "held"; slot: number }
  | { t: "station"; id: number }
  | { t: "in"; item: number; index: number }
  | { t: "floor"; x: number; y: number }
  | { t: "fly"; x: number; y: number; dx: number; dy: number };

export interface ItemView {
  id: number;
  def: string;
  state: IngredientState | null;
  method: CookingMethod | null;
  progress: number;
  burn: number;
  stack: { plates: number; bowls: number } | null;
  loc: ItemLocView;
}

export interface StationView {
  id: number;
  type: string;
  x: number;
  y: number;
  onFire: boolean;
  progress: number;
  plates: number;
  bowls: number;
}

export interface OrderView {
  id: number;
  recipeId: string;
  duration: number;
  expiresAtTick: number;
}

export interface ApplyResult {
  applied: boolean;
  full: boolean;
  /** A short reason when the state cannot be trusted (the caller asks for room:resync), else null. */
  inconsistent: string | null;
  itemsAdded: readonly number[];
  itemsRemoved: readonly number[];
  itemsChanged: readonly number[];
  stationsChanged: readonly number[];
  ordersChanged: boolean;
  envChanged: boolean;
  hudChanged: boolean;
}

const NO_IDS: readonly number[] = Object.freeze([]);
const NO_ITEMS: readonly ItemView[] = Object.freeze([]);
const NO_ORDERS: readonly OrderView[] = Object.freeze([]);

function notApplied(full: boolean, inconsistent: string | null): ApplyResult {
  return {
    applied: false,
    full,
    inconsistent,
    itemsAdded: NO_IDS,
    itemsRemoved: NO_IDS,
    itemsChanged: NO_IDS,
    stationsChanged: NO_IDS,
    ordersChanged: false,
    envChanged: false,
    hudChanged: false,
  };
}

function toLocView(loc: ItemLoc): ItemLocView {
  switch (loc.t) {
    case "held":
      return { t: "held", slot: loc.slot };
    case "station":
      return { t: "station", id: loc.id };
    case "in":
      return { t: "in", item: loc.item, index: loc.index };
    case "floor":
      return { t: "floor", x: loc.x / POSITION_SCALE, y: loc.y / POSITION_SCALE };
    case "fly":
      return {
        t: "fly",
        x: loc.x / POSITION_SCALE,
        y: loc.y / POSITION_SCALE,
        dx: loc.dx / POSITION_SCALE,
        dy: loc.dy / POSITION_SCALE,
      };
  }
}

function toItemView(s: ItemSnap): ItemView {
  return {
    id: s.id,
    def: s.def,
    state: s.state ?? null,
    method: s.method ?? null,
    progress: s.progress ?? 0,
    burn: s.burn ?? 0,
    stack: s.stack === undefined ? null : { plates: s.stack.plates, bowls: s.stack.bowls },
    loc: toLocView(s.loc),
  };
}

function sameLoc(a: ItemLoc, b: ItemLoc): boolean {
  switch (a.t) {
    case "held":
      return b.t === "held" && a.slot === b.slot;
    case "station":
      return b.t === "station" && a.id === b.id;
    case "in":
      return b.t === "in" && a.item === b.item && a.index === b.index;
    case "floor":
      return b.t === "floor" && a.x === b.x && a.y === b.y;
    case "fly":
      return b.t === "fly" && a.x === b.x && a.y === b.y && a.dx === b.dx && a.dy === b.dy;
  }
}

/** Equal as wire data, where an absent optional field means 0 / none (contracts §4.1). */
function sameItemSnap(a: ItemSnap, b: ItemSnap): boolean {
  return (
    a.def === b.def &&
    (a.state ?? null) === (b.state ?? null) &&
    (a.method ?? null) === (b.method ?? null) &&
    (a.progress ?? 0) === (b.progress ?? 0) &&
    (a.burn ?? 0) === (b.burn ?? 0) &&
    (a.stack?.plates ?? -1) === (b.stack?.plates ?? -1) &&
    (a.stack?.bowls ?? -1) === (b.stack?.bowls ?? -1) &&
    sameLoc(a.loc, b.loc)
  );
}

function playerMatches(v: PlayerView, s: PlayerSnap): boolean {
  return (
    v.x === s.x / POSITION_SCALE &&
    v.y === s.y / POSITION_SCALE &&
    v.facing === s.facing &&
    v.flags === s.flags
  );
}

function toPlayerView(s: PlayerSnap): PlayerView {
  return {
    slot: s.slot,
    x: s.x / POSITION_SCALE,
    y: s.y / POSITION_SCALE,
    facing: s.facing,
    flags: s.flags,
    connected: (s.flags & PLAYER_FLAG.connected) !== 0,
  };
}

function stationMatches(v: StationView, s: StationSnap | undefined): boolean {
  return (
    v.onFire === (s?.onFire ?? false) &&
    v.progress === (s?.progress ?? 0) &&
    v.plates === (s?.plates ?? 0) &&
    v.bowls === (s?.bowls ?? 0)
  );
}

function withStationSnap(v: StationView, s: StationSnap | undefined): StationView {
  return {
    id: v.id,
    type: v.type,
    x: v.x,
    y: v.y,
    onFire: s?.onFire ?? false,
    progress: s?.progress ?? 0,
    plates: s?.plates ?? 0,
    bowls: s?.bowls ?? 0,
  };
}

function byIndex(a: ItemView, b: ItemView): number {
  return (a.loc.t === "in" ? a.loc.index : 0) - (b.loc.t === "in" ? b.loc.index : 0);
}

export class EntityView {
  private tickValue = -1;
  private keyframeSeen = false;
  private timeLeftValue = 0;
  private scoreValue = 0;
  private comboValue = 1;
  private orderList: readonly OrderView[] = NO_ORDERS;

  private readonly playerMap = new Map<number, PlayerView>();
  private readonly ownSnapMap = new Map<number, PlayerSnap>();
  private readonly itemMap = new Map<number, ItemView>();
  private readonly itemSnapMap = new Map<number, ItemSnap>();
  private readonly stationMap = new Map<number, StationView>();
  private readonly stationSnapMap = new Map<number, StationSnap>();
  private readonly envMap = new Map<string, EnvSnap>();

  private readonly heldIndex = new Map<number, ItemView>();
  private readonly stationIndex = new Map<number, ItemView>();
  private readonly contentsIndex = new Map<number, readonly ItemView[]>();
  private floorList: readonly ItemView[] = NO_ITEMS;
  private flyList: readonly ItemView[] = NO_ITEMS;

  // Scratch state of the apply in progress.
  private readonly dirtyContainers = new Set<number>();
  private floorDirty = false;
  private flyDirty = false;
  private problem: string | null = null;

  constructor(stations: readonly { id: number; type: string; x: number; y: number }[]) {
    for (const s of stations) {
      this.stationMap.set(s.id, {
        id: s.id,
        type: s.type,
        x: s.x,
        y: s.y,
        onFire: false,
        progress: 0,
        plates: 0,
        bowls: 0,
      });
    }
  }

  /** The tick of the last applied snapshot; −1 before the first keyframe. */
  get tick(): number {
    return this.tickValue;
  }
  get hasKeyframe(): boolean {
    return this.keyframeSeen;
  }
  /** Seconds. */
  get timeLeft(): number {
    return this.timeLeftValue;
  }
  get score(): number {
    return this.scoreValue;
  }
  get combo(): number {
    return this.comboValue;
  }
  /** Present players only, in slot order. */
  get players(): ReadonlyMap<number, PlayerView> {
    return this.playerMap;
  }
  get items(): ReadonlyMap<number, ItemView> {
    return this.itemMap;
  }
  get stations(): ReadonlyMap<number, StationView> {
    return this.stationMap;
  }
  get orders(): readonly OrderView[] {
    return this.orderList;
  }
  get env(): ReadonlyMap<string, EnvSnap> {
    return this.envMap;
  }
  /** The raw wire entries, for game-core promptFor (SnapViewInput.items). */
  get itemSnaps(): ReadonlyMap<number, ItemSnap> {
    return this.itemSnapMap;
  }
  /** The latest StationSnap per id (SnapViewInput.stations). */
  get stationSnaps(): ReadonlyMap<number, StationSnap> {
    return this.stationSnapMap;
  }

  heldBy(slot: number): ItemView | null {
    return this.heldIndex.get(slot) ?? null;
  }

  onStation(stationId: number): ItemView | null {
    return this.stationIndex.get(stationId) ?? null;
  }

  /** Sorted by loc.index. */
  contentsOf(itemId: number): readonly ItemView[] {
    return this.contentsIndex.get(itemId) ?? NO_ITEMS;
  }

  floorItems(): readonly ItemView[] {
    return this.floorList;
  }

  flyingItems(): readonly ItemView[] {
    return this.flyList;
  }

  /** The raw entry from the last applied snapshot, for reconciliation. */
  ownSnap(slot: number): PlayerSnap | null {
    return this.ownSnapMap.get(slot) ?? null;
  }

  apply(s: Snapshot): ApplyResult {
    if (!s.full) {
      if (!this.keyframeSeen) return notApplied(false, "delta before keyframe");
      if (s.tick <= this.tickValue) return notApplied(false, null);
    }
    const first = !this.keyframeSeen;
    const hudChanged =
      first ||
      s.score !== this.scoreValue ||
      s.combo !== this.comboValue ||
      Math.ceil(s.timeLeft) !== Math.ceil(this.timeLeftValue);
    this.tickValue = s.tick;
    this.keyframeSeen = true;
    this.timeLeftValue = s.timeLeft;
    this.scoreValue = s.score;
    this.comboValue = s.combo;
    this.problem = null;
    this.dirtyContainers.clear();
    this.floorDirty = false;
    this.flyDirty = false;

    this.applyPlayers(s.players);

    const added: number[] = [];
    const removed: number[] = [];
    const changed: number[] = [];
    const items = s.items ?? [];
    if (s.full) {
      const present = new Set<number>();
      for (const item of items) present.add(item.id);
      for (const id of this.itemMap.keys()) if (!present.has(id)) this.removeItem(id, removed);
    } else if (s.removedItems !== undefined) {
      for (const id of s.removedItems) this.removeItem(id, removed);
    }
    for (const item of items) this.upsertItem(item, added, changed);

    const stationsChanged = this.applyStations(s);
    const ordersChanged = s.orders !== undefined;
    if (s.orders !== undefined) this.applyOrders(s.orders, s.tick);
    const envChanged = this.applyEnv(s) || first;

    this.reindex();

    return {
      applied: true,
      full: s.full,
      inconsistent: this.problem,
      itemsAdded: added,
      itemsRemoved: removed,
      itemsChanged: changed,
      stationsChanged,
      ordersChanged,
      envChanged,
      hudChanged,
    };
  }

  private report(reason: string): void {
    this.problem ??= reason;
  }

  private applyPlayers(list: readonly PlayerSnap[]): void {
    let sameSlots = list.length === this.playerMap.size;
    if (sameSlots) {
      let i = 0;
      for (const slot of this.playerMap.keys()) {
        if (list[i]?.slot !== slot) {
          sameSlots = false;
          break;
        }
        i++;
      }
    }
    const old = sameSlots ? this.playerMap : new Map(this.playerMap);
    if (!sameSlots) this.playerMap.clear();
    this.ownSnapMap.clear();
    for (const p of list) {
      const before = old.get(p.slot);
      if (before === undefined || !playerMatches(before, p))
        this.playerMap.set(p.slot, toPlayerView(p));
      else if (!sameSlots) this.playerMap.set(p.slot, before);
      this.ownSnapMap.set(p.slot, p);
    }
  }

  /** Marks every derived list that an item at `loc` belongs to. */
  private touch(loc: ItemLocView): void {
    if (loc.t === "in") this.dirtyContainers.add(loc.item);
    else if (loc.t === "floor") this.floorDirty = true;
    else if (loc.t === "fly") this.flyDirty = true;
  }

  private removeItem(id: number, removed: number[]): void {
    const view = this.itemMap.get(id);
    if (view === undefined) return; // unknown id: ignored (contracts §4.2)
    this.touch(view.loc);
    this.dirtyContainers.add(id);
    this.itemMap.delete(id);
    this.itemSnapMap.delete(id);
    removed.push(id);
  }

  private upsertItem(snap: ItemSnap, added: number[], changed: number[]): void {
    const prevSnap = this.itemSnapMap.get(snap.id);
    const prevView = this.itemMap.get(snap.id);
    this.itemSnapMap.set(snap.id, snap);
    if (prevSnap === undefined || prevView === undefined) {
      const view = toItemView(snap);
      this.itemMap.set(snap.id, view);
      this.touch(view.loc);
      this.dirtyContainers.add(snap.id);
      added.push(snap.id);
      return;
    }
    if (sameItemSnap(prevSnap, snap)) return;
    const view = toItemView(snap);
    this.itemMap.set(snap.id, view);
    this.touch(prevView.loc);
    this.touch(view.loc);
    changed.push(snap.id);
  }

  private setStation(id: number, snap: StationSnap | undefined, changed: number[]): void {
    const view = this.stationMap.get(id);
    if (view === undefined) {
      this.report(`unknown station ${id}`);
      return;
    }
    if (snap === undefined) this.stationSnapMap.delete(id);
    else this.stationSnapMap.set(id, snap);
    if (stationMatches(view, snap)) return;
    this.stationMap.set(id, withStationSnap(view, snap));
    changed.push(id);
  }

  private applyStations(s: Snapshot): number[] {
    const changed: number[] = [];
    const list = s.stations ?? [];
    for (const st of list) this.setStation(st.id, st, changed);
    if (s.full) {
      const present = new Set<number>();
      for (const st of list) present.add(st.id);
      for (const id of this.stationMap.keys())
        if (!present.has(id)) this.setStation(id, undefined, changed);
    }
    return changed;
  }

  private applyOrders(list: readonly OrderSnap[], tick: number): void {
    const known = new Map<number, OrderView>();
    for (const o of this.orderList) known.set(o.id, o);
    this.orderList = Object.freeze(
      list.map((o) => {
        // An order's deadline is fixed on the server, so the first estimate is kept (no jitter from rounding).
        const prev = known.get(o.id);
        if (prev !== undefined && prev.recipeId === o.recipeId && prev.duration === o.duration)
          return prev;
        return {
          id: o.id,
          recipeId: o.recipeId,
          duration: o.duration,
          expiresAtTick: tick + Math.round(o.timeLeft * TICK_RATE),
        };
      }),
    );
  }

  private applyEnv(s: Snapshot): boolean {
    if (s.env === undefined) return false;
    let changed = false;
    if (s.full) {
      const present = new Set<string>();
      for (const e of s.env) present.add(e.id);
      for (const id of this.envMap.keys()) {
        if (!present.has(id)) {
          this.envMap.delete(id);
          changed = true;
        }
      }
    }
    for (const e of s.env) {
      const prev = this.envMap.get(e.id);
      if (prev !== undefined && prev.phase === e.phase && prev.since === e.since) continue;
      this.envMap.set(e.id, e);
      changed = true;
    }
    return changed;
  }

  /** Rebuilds the hand and station indexes and the changed lists, and checks every location. */
  private reindex(): void {
    this.heldIndex.clear();
    this.stationIndex.clear();
    const contents = new Map<number, ItemView[]>();
    for (const id of this.dirtyContainers) contents.set(id, []);
    const floor: ItemView[] | null = this.floorDirty ? [] : null;
    const fly: ItemView[] | null = this.flyDirty ? [] : null;

    for (const item of this.itemMap.values()) {
      const loc = item.loc;
      switch (loc.t) {
        case "held":
          if (!this.playerMap.has(loc.slot))
            this.report(`item ${item.id} held by absent slot ${loc.slot}`);
          if (this.heldIndex.has(loc.slot)) this.report(`slot ${loc.slot} holds two items`);
          else this.heldIndex.set(loc.slot, item);
          break;
        case "station":
          if (!this.stationMap.has(loc.id))
            this.report(`item ${item.id} on unknown station ${loc.id}`);
          if (this.stationIndex.has(loc.id)) this.report(`station ${loc.id} holds two items`);
          else this.stationIndex.set(loc.id, item);
          break;
        case "in":
          this.checkContainer(item.id, loc.item);
          contents.get(loc.item)?.push(item);
          break;
        case "floor":
          floor?.push(item);
          break;
        case "fly":
          fly?.push(item);
          break;
      }
    }

    for (const [id, list] of contents) {
      if (list.length === 0 || !this.itemMap.has(id)) {
        this.contentsIndex.delete(id);
      } else {
        list.sort(byIndex);
        this.contentsIndex.set(id, Object.freeze(list));
      }
    }
    if (floor !== null) this.floorList = floor.length === 0 ? NO_ITEMS : Object.freeze(floor);
    if (fly !== null) this.flyList = fly.length === 0 ? NO_ITEMS : Object.freeze(fly);
  }

  /** The container must exist and must not be the item itself or one of the item's own contents. */
  private checkContainer(itemId: number, containerId: number): void {
    if (!this.itemMap.has(containerId)) {
      this.report(`item ${itemId} in missing item ${containerId}`);
      return;
    }
    let current = containerId;
    for (let steps = 0; steps <= this.itemMap.size; steps++) {
      if (current === itemId) {
        this.report(`item ${itemId} is inside itself`);
        return;
      }
      const parent = this.itemMap.get(current);
      if (parent?.loc.t !== "in") return;
      current = parent.loc.item;
    }
    this.report(`containment cycle above item ${itemId}`);
  }
}
