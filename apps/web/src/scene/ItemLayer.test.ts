import { getLevel, getRecipe, type RecipeId } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import {
  buildLevel,
  createChef,
  createRendererKit,
  getModelMeta,
  getStackCounts,
  type ChefRig,
  type LevelView,
  type RendererKit,
} from "@kc/game-renderer";
import { Group, InstancedMesh, Mesh, type Object3D } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EntityView } from "../game/entityView";
import { blockoutCount } from "../game/graphicsInfo";
import type { RenderFrame } from "../game/runtime";
import { makeDelta, makeItemSnap, makeKeyframe } from "../game/testing/snapshots";
import type { ItemLoc, ItemSnap } from "../net/protocol";
import { ItemLayer } from "./ItemLayer";
import { levelLayoutFrom } from "./levelLayout";

const level = loadLevel(getLevel("starter-kitchen"), 2);
const menu = (["banh-mi", "fried-rice"] as RecipeId[]).map((id) => getRecipe(id));
const stationOf = (type: string): number => {
  const s = level.stations.find((st) => st.type === type);
  if (s === undefined) throw new Error(type);
  return s.id;
};
const BOARD = stationOf("board");
const COUNTER = stationOf("counter");
const STOVE = stationOf("stove");

const held = (slot: number): ItemLoc => ({ t: "held", slot });
const onStation = (id: number): ItemLoc => ({ t: "station", id });
const inside = (item: number, index: number): ItemLoc => ({ t: "in", item, index });

let kit: RendererKit;
let levelView: LevelView;
let root: Group;
let rigs: ChefRig[];
let view: EntityView;
let layer: ItemLayer;
let tick: number;

const rigOf = (slot: number): ChefRig | null => rigs[slot] ?? null;

function keyframe(items: ItemSnap[]): void {
  tick += 1;
  layer.sync(view, view.apply(makeKeyframe(tick, { items })), rigOf);
}
function delta(items: ItemSnap[], removedItems?: number[]): void {
  tick += 1;
  const over = removedItems === undefined ? { items } : { items, removedItems };
  layer.sync(view, view.apply(makeDelta(tick, over)), rigOf);
}
function visibleMeshes(o: Object3D): number {
  let n = 0;
  o.traverseVisible((c) => {
    if (c instanceof Mesh) n++;
  });
  return n;
}
const keyOf = (o: Object3D | null): string | undefined =>
  o === null ? undefined : getModelMeta(o)?.key;

describe("ItemLayer", () => {
  beforeEach(() => {
    kit = createRendererKit();
    levelView = buildLevel(kit, levelLayoutFrom(level));
    root = new Group();
    rigs = [createChef(kit, "tomato", { slot: 0 }), createChef(kit, "basil", { slot: 1 })];
    for (const rig of rigs) root.add(rig.root);
    view = new EntityView(level.stations.map((s) => ({ id: s.id, type: s.type, x: s.x, y: s.y })));
    layer = new ItemLayer(root, kit, levelView, menu);
    tick = 0;
  });
  afterEach(() => {
    layer.dispose();
    for (const rig of rigs) rig.dispose();
    levelView.dispose();
    kit.dispose();
    vi.restoreAllMocks();
  });

  it("puts a held pork in slot 0's hands, swaps it for the chopped look on a board, and drops it on removal", () => {
    keyframe([makeItemSnap(1, held(0), { def: "pork", state: "raw" })]);
    const holder = layer.objectFor(1);
    expect(holder).not.toBeNull();
    expect(holder?.parent).toBe(rigs[0]?.carryAnchor);
    expect(keyOf(holder)).toBe("ingredient:pork:raw");

    delta([makeItemSnap(1, onStation(BOARD), { def: "pork", state: "chopped" })]);
    expect(layer.objectFor(1)).toBe(holder);
    expect(keyOf(holder)).toBe("ingredient:pork:chopped");
    expect(holder?.parent).toBe(root);
    expect(holder?.position.distanceTo(levelView.itemAnchor(BOARD))).toBeLessThan(1e-9);
    expect(rigs[0]?.carryAnchor.children).not.toContain(holder);

    delta([], [1]);
    expect(layer.objectFor(1)).toBeNull();
    expect(holder?.parent).toBeNull();
  });

  it("keeps the model when the key does not change, and swaps it when it does", () => {
    keyframe([makeItemSnap(1, onStation(BOARD), { def: "pork", state: "raw" })]);
    const first = layer.objectFor(1)?.children[0];
    delta([makeItemSnap(1, onStation(BOARD), { def: "pork", state: "raw", progress: 40 })]);
    expect(layer.objectFor(1)?.children[0]).toBe(first);
    delta([makeItemSnap(1, onStation(BOARD), { def: "pork", state: "chopped" })]);
    expect(layer.objectFor(1)?.children[0]).not.toBe(first);
    expect(first?.parent).toBeNull();
  });

  it("discards a model that resolves after its item was removed", async () => {
    let resolve: (o: Object3D) => void = () => undefined;
    kit.registry.register(
      "ingredient:egg:raw",
      () =>
        new Promise<Object3D>((r) => {
          resolve = r;
        }),
      { replace: true, mode: "fresh" },
    );
    keyframe([makeItemSnap(1, held(0), { def: "egg", state: "raw" })]);
    const holder = layer.objectFor(1);
    expect(holder?.children).toHaveLength(0);
    delta([], [1]);
    const late = new Group();
    resolve(late);
    await Promise.resolve();
    await Promise.resolve();
    expect(late.parent).toBeNull();
    expect(holder?.children).toHaveLength(0);
  });

  it("installs a model that resolves while its item lives, and seats it again", async () => {
    let resolve: (o: Object3D) => void = () => undefined;
    kit.registry.register(
      "ingredient:egg:raw",
      () =>
        new Promise<Object3D>((r) => {
          resolve = r;
        }),
      { replace: true, mode: "fresh" },
    );
    keyframe([makeItemSnap(1, held(0), { def: "egg", state: "raw" })]);
    const late = new Group();
    resolve(late);
    await Promise.resolve();
    await Promise.resolve();
    expect(late.parent).toBe(layer.objectFor(1));
    expect(layer.objectFor(1)?.parent).toBe(rigs[0]?.carryAnchor);
  });

  it("shows a plate with a complete fried rice as the dish model and hides its four contents", () => {
    const parts: ItemSnap[] = [
      makeItemSnap(2, inside(1, 0), { def: "rice", state: "cooked", method: "boil" }),
      makeItemSnap(3, inside(1, 1), { def: "egg", state: "cooked", method: "fry" }),
      makeItemSnap(4, inside(1, 2), { def: "carrot", state: "chopped" }),
    ];
    keyframe([makeItemSnap(1, onStation(COUNTER), { def: "plate" }), ...parts]);
    const plate = layer.objectFor(1);
    expect(keyOf(plate)).toBe("container:plate");
    for (const id of [2, 3, 4]) {
      expect(layer.objectFor(id)?.parent).toBe(plate);
      expect(layer.objectFor(id)?.visible).toBe(true);
    }

    delta([makeItemSnap(5, inside(1, 3), { def: "onion", state: "chopped" })]);
    expect(layer.objectFor(1)).toBe(plate);
    expect(keyOf(plate)).toBe("dish:fried-rice");
    for (const id of [2, 3, 4, 5]) {
      expect(layer.objectFor(id)?.parent).toBe(plate);
      expect(layer.objectFor(id)?.visible).toBe(false);
    }
  });

  it("fills bread in the hand, on a counter and on the floor, and puts it on a plate, with one model at a time", () => {
    const grilled = { def: "bread", state: "cooked", method: "grill" } as const;
    const pork = { def: "pork", state: "cooked", method: "grill" } as const;
    const cucumber = { def: "cucumber", state: "chopped" } as const;
    const carrot = { def: "carrot", state: "chopped" } as const;
    keyframe([
      makeItemSnap(1, held(0), grilled),
      makeItemSnap(2, onStation(BOARD), pork),
      makeItemSnap(3, held(1), cucumber),
      makeItemSnap(4, onStation(COUNTER), { def: "plate" }),
      makeItemSnap(5, { t: "floor", x: 350, y: 350 }, carrot),
    ]);
    const bread = layer.objectFor(1);
    const models = (): (string | undefined)[] =>
      (bread?.children ?? [])
        .filter((c) => c.userData["itemId"] === undefined)
        .map((c) => keyOf(c));
    const carried = bread?.scale.x;
    expect(models()).toEqual(["ingredient:bread:cooked:grill"]);

    // In the hand: one model, the pork is part of it, at the size the bread had.
    delta([makeItemSnap(2, inside(1, 0), pork)]);
    expect(models()).toEqual(["filled-bread:cooked:pork"]);
    expect(bread?.parent).toBe(rigs[0]?.carryAnchor);
    expect(bread?.scale.x).toBe(carried);
    expect(layer.objectFor(2)?.visible).toBe(false);
    expect(visibleMeshes(bread as Object3D)).toBe(1);

    // On a counter, at the size of a loose ingredient.
    delta([makeItemSnap(1, onStation(STOVE), grilled), makeItemSnap(3, inside(1, 1), cucumber)]);
    expect(models()).toEqual(["filled-bread:cooked:cucumber+pork"]);
    expect(bread?.scale.x).toBe(1.35);
    expect(visibleMeshes(bread as Object3D)).toBe(1);
    expect(rigs[1]?.carryAnchor.children).toEqual([]);

    // On the floor, with the third.
    delta([
      makeItemSnap(1, { t: "floor", x: 450, y: 350 }, grilled),
      makeItemSnap(5, inside(1, 2), carrot),
    ]);
    expect(models()).toEqual(["filled-bread:cooked:carrot+cucumber+pork"]);
    expect(bread?.scale.x).toBe(1.35);
    expect(visibleMeshes(bread as Object3D)).toBe(1);

    // Onto the plate, all in one snapshot: the finished dish, nothing of the bread or the fillings beside it.
    delta([
      makeItemSnap(1, inside(4, 3), grilled),
      makeItemSnap(2, inside(4, 0), pork),
      makeItemSnap(3, inside(4, 1), cucumber),
      makeItemSnap(5, inside(4, 2), carrot),
    ]);
    const plate = layer.objectFor(4);
    expect(keyOf(plate)).toBe("dish:banh-mi");
    expect(models()).toEqual(["ingredient:bread:cooked:grill"]);
    for (const id of [1, 2, 3, 5]) {
      expect(layer.objectFor(id)?.parent).toBe(plate);
      expect(layer.objectFor(id)?.visible).toBe(false);
    }
    expect(visibleMeshes(plate as Object3D)).toBe(2);
    expect(blockoutCount()).toBe(0);
  });

  it("keeps bread with a filling one sandwich on a plate, until the dish is finished or it burns", () => {
    const grilled = { def: "bread", state: "cooked", method: "grill" } as const;
    const pork = { def: "pork", state: "cooked", method: "grill" } as const;
    const cucumber = { def: "cucumber", state: "chopped" } as const;
    const carrot = { def: "carrot", state: "chopped" } as const;
    keyframe([
      makeItemSnap(1, held(0), grilled),
      makeItemSnap(2, inside(1, 0), cucumber),
      makeItemSnap(3, held(1), pork),
      makeItemSnap(4, onStation(COUNTER), { def: "plate" }),
      makeItemSnap(5, onStation(BOARD), carrot),
    ]);
    const plate = layer.objectFor(4);
    const expectOneModel = (key: string, contents: number[]): void => {
      expect(keyOf(plate)).toBe(key);
      for (const id of contents) {
        expect(layer.objectFor(id)?.parent).toBe(plate);
        expect(layer.objectFor(id)?.visible).toBe(false);
      }
      expect(visibleMeshes(plate as Object3D)).toBe(2);
      expect(blockoutCount()).toBe(0);
    };

    delta([makeItemSnap(1, inside(4, 1), grilled), makeItemSnap(2, inside(4, 0), cucumber)]);
    expectOneModel("plated-bread:cooked:cucumber", [1, 2]);
    expect(rigs[0]?.carryAnchor.children).toEqual([]);

    delta([makeItemSnap(5, inside(4, 2), carrot)]);
    expectOneModel("plated-bread:cooked:carrot+cucumber", [1, 2, 5]);

    delta([makeItemSnap(3, inside(4, 3), pork)]);
    expectOneModel("dish:banh-mi", [1, 2, 3, 5]);

    delta([
      makeItemSnap(1, inside(4, 1), { ...grilled, state: "burnt" }),
      makeItemSnap(2, inside(4, 0), { ...cucumber, state: "burnt" }),
      makeItemSnap(3, inside(4, 3), { ...pork, state: "burnt" }),
      makeItemSnap(5, inside(4, 2), { ...carrot, state: "burnt" }),
    ]);
    expect(keyOf(plate)).toBe("plated-bread:burnt:carrot+cucumber+pork");
    for (const id of [1, 2, 3, 5]) expect(layer.objectFor(id)?.visible).toBe(false);
  });

  it("arranges contents in cookware and shows its liquid", () => {
    keyframe([
      makeItemSnap(1, onStation(STOVE), { def: "pot" }),
      makeItemSnap(2, inside(1, 0), { def: "rice", state: "raw" }),
    ]);
    const pot = layer.objectFor(1);
    expect(layer.objectFor(2)?.parent).toBe(pot);
    const liquid = pot?.getObjectByName("liquid");
    expect(liquid?.visible).toBe(true);
  });

  it("moves a flying item from frame.flying across two updates", () => {
    keyframe([makeItemSnap(1, { t: "fly", x: 300, y: 400, dx: 100, dy: 0 }, { def: "onion" })]);
    const holder = layer.objectFor(1);
    const frame = {
      flying: new Map([[1, { x: 3.2, y: 4, facing: 0, fall: 0, hop: 0 }]]),
    } as Partial<RenderFrame>;
    layer.update(frame as RenderFrame);
    expect(holder?.position.toArray()).toEqual([3.2, 0.9, 4]);
    frame.flying?.set(1, { x: 3.6, y: 4.1, facing: 0, fall: 0, hop: 0.5 });
    layer.update(frame as RenderFrame);
    expect(holder?.position.x).toBeCloseTo(3.6);
    expect(holder?.position.z).toBeCloseTo(4.1);
    expect(holder?.position.y).toBeCloseTo(1.4);
  });

  it("re-seats a carried item when another chef catches it, and lets go of the first chef", () => {
    keyframe([makeItemSnap(1, held(0), { def: "onion" })]);
    const holder = layer.objectFor(1);
    delta([makeItemSnap(1, held(1), { def: "onion" })]);
    expect(holder?.parent).toBe(rigs[1]?.carryAnchor);
    expect(rigs[0]?.carryAnchor.children).not.toContain(holder);
  });

  it("shows a dirty stack's counts", () => {
    keyframe([
      makeItemSnap(1, onStation(COUNTER), { def: "dirty-stack", stack: { plates: 2, bowls: 0 } }),
    ]);
    const shown = layer.objectFor(1);
    if (shown === null) throw new Error("no stack");
    expect(getStackCounts(shown)).toEqual({ plates: 2, bowls: 0 });
  });

  it("shows an empty bowl dark in a kitchen of ramen, and blue and white in any other", () => {
    const bowlOf = (recipes: readonly RecipeId[]): unknown => {
      const own = new ItemLayer(
        root,
        kit,
        levelView,
        recipes.map((id) => getRecipe(id)),
      );
      const seen = new EntityView([]);
      const items = [makeItemSnap(1, onStation(COUNTER), { def: "bowl" })];
      own.sync(seen, seen.apply(makeKeyframe(1, { items })), rigOf);
      const model = own.objectFor(1)?.children[0];
      const geometry = model instanceof Mesh ? (model.geometry as unknown) : null;
      own.dispose();
      return geometry;
    };
    const plain = bowlOf(["pho-bo"]);
    expect(plain).not.toBeNull();
    expect(bowlOf(["ramen", "banh-mi"])).not.toBe(plain);
    expect(bowlOf(["banh-mi"])).toBe(plain);
  });

  it("shows a well-formed key with no model as the renderer's visible blockout, warning once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    keyframe([
      makeItemSnap(1, onStation(COUNTER), { def: "rice", state: "chopped" }),
      makeItemSnap(2, onStation(BOARD), { def: "rice", state: "chopped" }),
    ]);
    const holder = layer.objectFor(1) as Object3D;
    expect(getModelMeta(holder)?.key).toBe("ingredient:rice:chopped");
    expect(getModelMeta(holder)?.blockout).toBe(true);
    expect(visibleMeshes(holder)).toBeGreaterThan(0);
    expect(visibleMeshes(layer.objectFor(2) as Object3D)).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain("ingredient:rice:chopped");
  });

  it("reports its placeholder models to the debug hook and clears them on removal and dispose", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(blockoutCount()).toBe(0);
    keyframe([
      makeItemSnap(1, onStation(COUNTER), { def: "nonsense" }),
      makeItemSnap(2, onStation(BOARD), { def: "nonsense" }),
    ]);
    expect(blockoutCount()).toBe(2);
    delta([], [1]);
    expect(blockoutCount()).toBe(1);
    layer.dispose();
    expect(blockoutCount()).toBe(0);
  });

  it("shows an item the view-model does not know as a small visible box, warning once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    keyframe([
      makeItemSnap(1, onStation(COUNTER), { def: "nonsense" }),
      makeItemSnap(2, onStation(BOARD), { def: "nonsense" }),
    ]);
    const holder = layer.objectFor(1) as Object3D;
    expect(getModelMeta(holder)?.key).toBe("item:unknown");
    expect(getModelMeta(holder)?.blockout).toBe(true);
    expect(visibleMeshes(holder)).toBe(1);
    expect(visibleMeshes(layer.objectFor(2) as Object3D)).toBe(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("re-places the surviving contents of a container removed in the same snapshot", () => {
    keyframe([
      makeItemSnap(1, onStation(COUNTER), { def: "plate" }),
      makeItemSnap(2, inside(1, 0), { def: "carrot", state: "chopped" }),
      makeItemSnap(3, inside(1, 1), { def: "onion", state: "chopped" }),
    ]);
    const plate = layer.objectFor(1);
    // The plate goes; item 2 is listed on the board, item 3 is not listed at all (a broken
    // snapshot until the resync): neither may stay inside the detached plate holder.
    delta([makeItemSnap(2, onStation(BOARD), { def: "carrot", state: "chopped" })], [1]);
    expect(layer.objectFor(1)).toBeNull();
    expect(plate?.children.filter((c) => c.userData["itemId"] !== undefined)).toEqual([]);
    expect(layer.objectFor(2)?.parent).toBe(root);
    expect(layer.objectFor(2)?.visible).toBe(true);
    expect(layer.objectFor(3)?.parent).toBe(root);
    expect(layer.objectFor(3)?.visible).toBe(false);
    delta([makeItemSnap(3, onStation(COUNTER), { def: "onion", state: "chopped" })]);
    expect(layer.objectFor(3)?.visible).toBe(true);
    expect(layer.objectFor(3)?.position.distanceTo(levelView.itemAnchor(COUNTER))).toBeLessThan(
      1e-9,
    );
  });

  it("ignores a model that resolves or fails after the layer is disposed, silently", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let resolve: (o: Object3D) => void = () => undefined;
    let reject: (e: Error) => void = () => undefined;
    kit.registry.register(
      "ingredient:egg:raw",
      () =>
        new Promise<Object3D>((r) => {
          resolve = r;
        }),
      { replace: true, mode: "fresh" },
    );
    kit.registry.register(
      "ingredient:onion:raw",
      () =>
        new Promise<Object3D>((_r, j) => {
          reject = j;
        }),
      { replace: true, mode: "fresh" },
    );
    keyframe([
      makeItemSnap(1, held(0), { def: "egg", state: "raw" }),
      makeItemSnap(2, onStation(COUNTER), { def: "onion", state: "raw" }),
    ]);
    layer.dispose();
    const late = new Group();
    resolve(late);
    reject(new Error("gone"));
    for (let i = 0; i < 4; i++) await Promise.resolve();
    expect(late.parent).toBeNull();
    expect(error).not.toHaveBeenCalled();
  });

  it("removes every holder, lets go of the chefs and frees instance buffers on dispose", () => {
    keyframe([
      makeItemSnap(1, held(0), { def: "onion" }),
      makeItemSnap(2, onStation(COUNTER), { def: "egg" }),
    ]);
    const instanced = new InstancedMesh(undefined, undefined, 1);
    const freed = vi.fn();
    instanced.addEventListener("dispose", freed);
    layer.objectFor(2)?.children[0]?.add(instanced);
    layer.dispose();
    expect(freed).toHaveBeenCalled();
    expect(rigs[0]?.carryAnchor.children).toHaveLength(0);
    const left: number[] = [];
    root.traverse((o) => {
      if (typeof o.userData["itemId"] === "number") left.push(o.userData["itemId"] as number);
    });
    expect(left).toEqual([]);
    expect(layer.objectFor(1)).toBeNull();
  });
});
