import { getLevel, getRecipe, type RecipeId } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import {
  buildLevel,
  createChef,
  createRendererKit,
  getModelMeta,
  type ChefRig,
  type LevelView,
  type RendererKit,
} from "@kc/game-renderer";
import { Group, InstancedMesh, type Object3D } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EntityView } from "../game/entityView";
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
const keyOf = (o: Object3D | null): string | undefined =>
  o === null ? undefined : getModelMeta(o)?.key;

describe("ItemLayer", () => {
  beforeEach(() => {
    kit = createRendererKit();
    levelView = buildLevel(kit, levelLayoutFrom(level, "starter-kitchen"));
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
    const frame = { flying: new Map([[1, { x: 3.2, y: 4, facing: 0 }]]) } as Partial<RenderFrame>;
    layer.update(frame as RenderFrame);
    expect(holder?.position.toArray()).toEqual([3.2, 0.9, 4]);
    frame.flying?.set(1, { x: 3.6, y: 4.1, facing: 0 });
    layer.update(frame as RenderFrame);
    expect(holder?.position.x).toBeCloseTo(3.6);
    expect(holder?.position.z).toBeCloseTo(4.1);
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
    const stack = layer.objectFor(1)?.getObjectByName("stack-plate");
    expect(stack).toBeInstanceOf(InstancedMesh);
    expect((stack as InstancedMesh).count).toBe(2);
  });

  it("does not crash on an unknown def and uses the renderer's fallback", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    keyframe([
      makeItemSnap(1, onStation(COUNTER), { def: "nonsense" }),
      makeItemSnap(2, onStation(BOARD), { def: "nonsense" }),
    ]);
    expect(layer.objectFor(1)).not.toBeNull();
    expect(getModelMeta(layer.objectFor(1) as Object3D)?.blockout).toBe(true);
    expect(warn.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it("removes every holder, lets go of the chefs and frees instance buffers on dispose", () => {
    keyframe([
      makeItemSnap(1, held(0), { def: "onion" }),
      makeItemSnap(2, onStation(COUNTER), { def: "dirty-stack", stack: { plates: 1, bowls: 1 } }),
    ]);
    const stack = layer.objectFor(2)?.getObjectByName("stack-plate") as InstancedMesh;
    const freed = vi.fn();
    stack.addEventListener("dispose", freed);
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
