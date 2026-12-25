// Every item of the match as a renderer model, driven by the applied snapshots. Each item has a
// holder Group that keeps its identity for the item's whole life (attached to a chef's carry anchor,
// put on a station, arranged in a container, on the floor or flying); its model is a child that is
// swapped only when the item's model key changes. Geometries and materials belong to the kit and are
// never disposed here; per-clone instance buffers (stack meshes) are released with their model.
import type { RecipeDef } from "@kc/game-content";
import {
  arrangeContents,
  dressBowls,
  getModelMeta,
  liquidFor,
  setCookwareLiquid,
  setModelMeta,
  setStackCounts,
  type ChefRig,
  type IngredientId,
  type IngredientState,
  type LevelView,
  type RendererKit,
} from "@kc/game-renderer";
import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Vector3,
} from "three";
import type { ApplyResult, EntityView, ItemView } from "../game/entityView";
import type { FlyingPose } from "../game/flights";
import type { RenderFrame } from "../game/runtime";
import { isCookwareDef } from "../game/view/cookware";
import { placeItem } from "../game/view/itemPlacement";
import { modelKeyForItem, UNKNOWN_ITEM_KEY } from "../game/view/modelKeys";
import { reportBlockouts } from "../game/graphicsInfo";
import { FLOOR_ITEM_Y, FLY_Y } from "./coords";

interface Entry {
  readonly id: number;
  readonly holder: Group;
  /** The key modelKeyForItem gave when the model was last chosen. */
  key: string | null;
  model: Object3D | null;
  /** The token of the model being loaded; 0 when none is pending. */
  loading: number;
  /** The slot whose rig carries the holder, else −1. */
  slot: number;
  /** Thrown: it is not at its place in the view until its flight has been drawn. */
  away: boolean;
  /** On its own in the world, moved by the frames. */
  loose: boolean;
  removed: boolean;
}

/** The stand-in for an item the view-model does not know: a small neutral box, kit-owned resources. */
const UNKNOWN_BOX_SIZE = 0.24;
const STANDALONE_INGREDIENT_SCALE = 1.35;
const UNKNOWN_BOX_COLOUR = 0xb9b2a6;

/** The model shows what is inside, so the contents themselves are hidden: a finished dish, bread with fillings (on a plate too). */
const SHOWS_CONTENTS = ["dish:", "filled-bread:", "plated-bread:"];
const showsContents = (key: string): boolean => SHOWS_CONTENTS.some((p) => key.startsWith(p));
/** Small things that lie on their own are drawn larger than in a container: ingredients, bread with its fillings. */
const isLoose = (key: string | null): boolean =>
  key !== null && (key.startsWith("ingredient:") || key.startsWith("filled-bread:"));

let layerCount = 0;

/** Frees what a model clone owns itself (instance buffers); shared geometry and materials stay. */
function releaseModel(model: Object3D): void {
  model.removeFromParent();
  model.traverse((o) => {
    if (o instanceof InstancedMesh) o.dispose();
  });
}

function resetTransform(o: Object3D): void {
  o.position.set(0, 0, 0);
  o.rotation.set(0, 0, 0);
  o.scale.set(1, 1, 1);
}

export class ItemLayer {
  private readonly root: Object3D;
  private readonly kit: RendererKit;
  private readonly levelView: LevelView;
  private readonly menu: readonly RecipeDef[];
  private readonly stationIds: ReadonlySet<number>;
  /** Such an item is not at its place in the view yet: it stays where it is drawn. */
  private readonly inFlight: (itemId: number) => boolean;
  private readonly entries = new Map<number, Entry>();
  /** Items whose model shows their contents (a dish, filled bread): the contents are hidden. */
  private readonly dishIds = new Set<number>();
  /** The item id each slot's rig carries. */
  private readonly carried = new Map<number, number>();
  private view: EntityView | null = null;
  private rigOf: (slot: number) => ChefRig | null = () => null;
  private readonly scratch = new Vector3();
  private nextToken = 0;
  private failureLogged = false;
  private unknownLogged = false;
  private disposed = false;
  private readonly reportKey = `items:${++layerCount}`;

  constructor(
    root: Object3D,
    kit: RendererKit,
    levelView: LevelView,
    menu: readonly RecipeDef[],
    inFlight: (itemId: number) => boolean = () => false,
  ) {
    this.inFlight = inFlight;
    this.root = root;
    this.kit = kit;
    this.levelView = levelView;
    this.menu = menu;
    this.stationIds = new Set(levelView.layout.stations.map((s) => s.id));
  }

  /** After each applied snapshot. */
  sync(view: EntityView, changes: ApplyResult, chefRig: (slot: number) => ChefRig | null): void {
    if (this.disposed) return;
    this.view = view;
    this.rigOf = chefRig;
    const touched = new Set<number>();
    const containers = new Set<number>();
    const orphans: number[] = [];
    for (const id of changes.itemsRemoved) {
      const entry = this.entries.get(id);
      // A thrown item that fell into the water goes once its fall has been drawn (update).
      if (entry === undefined) continue;
      if (this.inFlight(id)) {
        entry.away = true;
        continue;
      }
      const parentId = this.containerOf(entry);
      if (parentId !== null) containers.add(parentId);
      for (const child of entry.holder.children) {
        const childId: unknown = child.userData["itemId"];
        if (typeof childId === "number") orphans.push(childId);
      }
      this.remove(entry);
    }
    // Contents that outlive their container are placed again now, not left in a detached holder.
    for (const id of orphans) if (this.entries.has(id)) touched.add(id);
    for (const id of changes.itemsAdded) touched.add(id);
    for (const id of changes.itemsChanged) touched.add(id);
    for (const id of touched) {
      const item = view.items.get(id);
      if (item === undefined) continue;
      let entry = this.entries.get(id);
      if (entry === undefined) entry = this.create(id);
      const before = this.containerOf(entry);
      if (before !== null) containers.add(before);
      if (item.loc.t === "in") containers.add(item.loc.item);
    }
    // Keys first (a container's key depends on its contents), then places, then arrangements.
    for (const id of touched) this.chooseModel(id);
    for (const id of containers) if (!touched.has(id)) this.chooseModel(id);
    for (const id of touched) this.place(id);
    for (const id of containers) this.arrange(id);
  }

  /** Per frame: flying items only. One whose flight has ended takes its place in the view. */
  update(frame: RenderFrame): void {
    if (this.disposed) return;
    frame.flying.forEach(this.moveFlying);
    for (const entry of this.entries.values()) {
      if (entry.away && !frame.flying.has(entry.id) && !this.inFlight(entry.id)) this.land(entry);
    }
  }

  objectFor(itemId: number): Object3D | null {
    return this.entries.get(itemId)?.holder ?? null;
  }

  dispose(): void {
    if (this.disposed) return;
    for (const entry of [...this.entries.values()]) this.remove(entry);
    this.disposed = true;
    reportBlockouts(this.reportKey, 0);
  }

  /** Tells the debug hook how many placeholder models the layer holds. */
  private reportBlockouts(): void {
    let n = 0;
    for (const e of this.entries.values()) {
      if (e.model !== null && getModelMeta(e.model)?.blockout === true) n++;
    }
    reportBlockouts(this.reportKey, n);
  }

  private readonly moveFlying = (pose: FlyingPose, id: number): void => {
    const entry = this.entries.get(id);
    if (entry === undefined) return;
    entry.away = true;
    if (!entry.loose) this.setLoose(entry);
    const y = FLY_Y + pose.hop + (FLOOR_ITEM_Y - FLY_Y) * pose.fall * pose.fall;
    entry.holder.position.set(pose.x, y, pose.y);
  };

  private land(entry: Entry): void {
    entry.away = false;
    entry.loose = false;
    const item = this.view?.items.get(entry.id);
    if (item === undefined) {
      this.remove(entry);
      return;
    }
    this.place(entry.id);
    if (item.loc.t !== "in") return;
    this.chooseModel(item.loc.item);
    this.arrange(item.loc.item);
  }

  /** Takes the holder out of any hands or container and shows it on its own in the world. */
  private setLoose(entry: Entry): void {
    entry.loose = true;
    this.letGo(entry);
    if (entry.holder.parent !== this.root) this.root.add(entry.holder);
    resetTransform(entry.holder);
    entry.holder.visible = true;
    if (isLoose(entry.key)) entry.holder.scale.setScalar(STANDALONE_INGREDIENT_SCALE);
  }

  /**
   * The chef takes the item `id` while a thrown one still waits in the hands for its flight: that one
   * stays in the world where it is until the flight moves it.
   */
  private makeRoom(slot: number, id: number): void {
    const before = this.entries.get(this.carried.get(slot) ?? id);
    if (before === undefined || before.id === id || !before.away) return;
    const at = this.root.worldToLocal(before.holder.getWorldPosition(this.scratch));
    this.setLoose(before);
    before.holder.position.copy(at);
  }

  private create(id: number): Entry {
    const holder = new Group();
    holder.name = `item-${id}`;
    holder.userData["itemId"] = id;
    const entry: Entry = {
      id,
      holder,
      key: null,
      model: null,
      loading: 0,
      slot: -1,
      away: false,
      loose: false,
      removed: false,
    };
    this.entries.set(id, entry);
    return entry;
  }

  /** The item id of the container holding the entry's holder, else null. */
  private containerOf(entry: Entry): number | null {
    const id: unknown = entry.holder.parent?.userData["itemId"];
    return typeof id === "number" ? id : null;
  }

  private remove(entry: Entry): void {
    this.letGo(entry);
    entry.removed = true;
    entry.loading = 0;
    if (entry.model !== null) releaseModel(entry.model);
    entry.model = null;
    entry.holder.removeFromParent();
    this.entries.delete(entry.id);
    this.dishIds.delete(entry.id);
    this.reportBlockouts();
  }

  /** Takes the holder out of the hands of the rig carrying it, if any. */
  private letGo(entry: Entry): void {
    if (entry.slot < 0) return;
    const slot = entry.slot;
    entry.slot = -1;
    if (this.carried.get(slot) !== entry.id) return;
    this.carried.delete(slot);
    this.rigOf(slot)?.attach(null);
  }

  private chooseModel(id: number): void {
    const entry = this.entries.get(id);
    const item = this.view?.items.get(id);
    if (entry === undefined || item === undefined || this.view === null) return;
    const key = modelKeyForItem(item, this.view, this.menu);
    if (key === entry.key) return;
    entry.key = key;
    if (showsContents(key)) this.dishIds.add(id);
    else this.dishIds.delete(id);
    this.load(entry, key);
  }

  private load(entry: Entry, key: string): void {
    const token = ++this.nextToken;
    entry.loading = token;
    if (key === UNKNOWN_ITEM_KEY) {
      this.install(entry, this.unknownBox());
      return;
    }
    let made: Object3D | Promise<Object3D>;
    try {
      // The registry walks the fallbacks itself and gives any well-formed key without a model its
      // visible blockout (with one development warning per key).
      made = this.kit.registry.create(key);
    } catch (error) {
      this.logFailure(key, error);
      entry.loading = 0;
      return;
    }
    if (!(made instanceof Promise)) {
      this.install(entry, made);
      return;
    }
    made.then(
      (model) => {
        if (this.disposed || entry.removed || entry.loading !== token) {
          releaseModel(model);
          return;
        }
        this.install(entry, model);
        this.refresh(entry);
      },
      (error: unknown) => {
        if (this.disposed || entry.removed) return;
        if (entry.loading === token) entry.loading = 0;
        this.logFailure(key, error);
      },
    );
  }

  private unknownBox(): Object3D {
    if (!this.unknownLogged && import.meta.env.DEV) {
      this.unknownLogged = true;
      console.warn("[scene] an item with an unknown def is shown as a plain box");
    }
    const geometry = this.kit.geometries.get("web:unknown-item-box", () =>
      new BoxGeometry(UNKNOWN_BOX_SIZE, UNKNOWN_BOX_SIZE, UNKNOWN_BOX_SIZE).translate(
        0,
        UNKNOWN_BOX_SIZE / 2,
        0,
      ),
    );
    const material = this.kit.materials.custom(
      "web:unknown-item",
      () => new MeshStandardMaterial({ color: UNKNOWN_BOX_COLOUR, roughness: 0.8 }),
    );
    const box = new Mesh(geometry, material);
    box.castShadow = true;
    setModelMeta(box, {
      key: UNKNOWN_ITEM_KEY,
      family: "item",
      blockout: true,
      anchors: {},
      footprint: [UNKNOWN_BOX_SIZE / 2, UNKNOWN_BOX_SIZE / 2],
    });
    return box;
  }

  private logFailure(key: string, error: unknown): void {
    if (this.failureLogged || this.disposed) return;
    this.failureLogged = true;
    console.error(`[scene] the model for ${key} failed to load`, error);
  }

  private install(entry: Entry, model: Object3D): void {
    if (entry.model !== null) releaseModel(entry.model);
    entry.model = model;
    entry.loading = 0;
    entry.holder.add(model);
    // The holder stands for its model: anchors and content layer for arrangeContents.
    entry.holder.userData["kc"] = model.userData["kc"];
    dressBowls(
      model,
      this.kit,
      this.menu.map((recipe) => recipe.id),
    );
    this.reportBlockouts();
    const item = this.view?.items.get(entry.id);
    if (item !== undefined) this.applyState(entry, item);
  }

  /** After a late model arrives: seat it again where its item is. */
  private refresh(entry: Entry): void {
    const parentId = this.containerOf(entry);
    this.place(entry.id);
    this.arrange(entry.id);
    if (parentId !== null) this.arrange(parentId);
  }

  private applyState(entry: Entry, item: ItemView): void {
    if (entry.model !== null && item.stack !== null) setStackCounts(entry.model, item.stack);
  }

  private place(id: number): void {
    const entry = this.entries.get(id);
    const item = this.view?.items.get(id);
    if (entry === undefined || item === undefined || this.view === null) return;
    this.applyState(entry, item);
    // Not thrown yet as far as the picture goes, or still on its way: the frames move it.
    if (this.inFlight(id)) entry.away = true;
    const holder = entry.holder;
    if (entry.away) {
      // Taken and thrown between two snapshots: it was never in the hands here, so it waits for its
      // flight where the flight begins.
      if (holder.parent === null && item.loc.t === "fly") {
        this.setLoose(entry);
        holder.position.set(item.loc.x, FLY_Y, item.loc.y);
      }
      return;
    }
    const p = placeItem(item, this.view, this.dishIds);
    if (p.parent === "item" && this.entries.has(p.containerId)) return; // arranged with it
    if (p.parent === "chef") {
      const rig = this.rigOf(p.slot);
      if (rig !== null) {
        if (entry.slot !== p.slot) this.letGo(entry);
        this.makeRoom(p.slot, id);
        rig.attach(holder);
        entry.slot = p.slot;
        this.carried.set(p.slot, id);
        holder.visible = true;
        return;
      }
    }
    this.letGo(entry);
    if (holder.parent !== this.root) this.root.add(holder);
    resetTransform(holder);
    holder.visible = true;
    if (p.parent === "station") {
      if (this.stationIds.has(p.stationId)) {
        this.levelView.itemAnchor(p.stationId, holder.position);
        if (isLoose(entry.key)) holder.scale.setScalar(STANDALONE_INGREDIENT_SCALE);
      } else {
        holder.visible = false;
      }
    } else if (p.parent === "world") {
      holder.position.set(p.x, p.y, p.z);
      if (isLoose(entry.key)) holder.scale.setScalar(STANDALONE_INGREDIENT_SCALE);
    } else {
      holder.visible = false; // held by a slot without a chef, or in a container that is gone
    }
  }

  /** Parents, shows or hides and arranges the contents of a container or cookware. */
  private arrange(containerId: number): void {
    const container = this.entries.get(containerId);
    const view = this.view;
    if (container === undefined || view === null) return;
    const contents = view
      .contentsOf(containerId)
      .filter((c) => !this.inFlight(c.id) && this.entries.get(c.id)?.away !== true);
    const hidden = this.dishIds.has(containerId);
    const shown: Object3D[] = [];
    for (const item of contents) {
      const entry = this.entries.get(item.id);
      if (entry === undefined) continue;
      this.letGo(entry);
      if (entry.holder.parent !== container.holder) container.holder.add(entry.holder);
      entry.holder.visible = !hidden;
      if (!hidden) shown.push(entry.holder);
    }
    if (shown.length > 0) arrangeContents(container.holder, shown);
    const def = view.items.get(containerId)?.def;
    if (container.model !== null && def !== undefined && isCookwareDef(def)) {
      const parts = contents.map((c) => ({
        ingredient: c.def as IngredientId,
        state: (c.state ?? "raw") as IngredientState,
      }));
      setCookwareLiquid(container.model, liquidFor(def, parts));
    }
    // A carried container is seated again: its size changed with its contents.
    if (container.slot >= 0 && this.carried.get(container.slot) === containerId) {
      this.rigOf(container.slot)?.attach(container.holder);
    }
  }
}
