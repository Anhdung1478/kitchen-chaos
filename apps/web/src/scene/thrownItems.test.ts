// A thrown item in the real kitchen scene, from one chef's hands to where it ends up, on the real
// simulation: it is never in two places, never left behind and never out of sight.
import { buildLevel, createRendererKit, type LevelView, type RendererKit } from "@kc/game-renderer";
import { Scene, Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThrowScene } from "../game/testing/throwScene";
import { FLOOR_ITEM_Y } from "./coords";
import { mountKitchen, type Kitchen } from "./KitchenScene";
import { levelLayoutFrom } from "./levelLayout";

let kit: RendererKit;
let level: LevelView | null = null;
let kitchen: Kitchen | null = null;
let game: ThrowScene | null = null;

beforeEach(() => {
  kit = createRendererKit();
});
afterEach(() => {
  kitchen?.dispose();
  level?.dispose();
  game?.dispose();
  kit.dispose();
  kitchen = level = game = null;
  vi.restoreAllMocks();
});

function open(levelId?: string): { game: ThrowScene; kitchen: Kitchen; level: LevelView } {
  const scene = new Scene();
  game = new ThrowScene(levelId === undefined ? {} : { levelId });
  level = buildLevel(kit, levelLayoutFrom(game.runtime.level));
  scene.add(level.root);
  kitchen = mountKitchen(kit, scene, game.runtime, level);
  return { game, kitchen, level };
}

/** Throws from slot 0; the item's world position and the owner of its holder after every frame. */
function throwAndWatch(g: ThrowScene, k: Kitchen, id: number, ticks = 70) {
  const out: { at: Vector3 | null; inHandsOf: number | null }[] = [];
  for (let i = 0; i < ticks; i++) {
    const frame = g.tick(i === 0 ? { 0: { throw: true } } : {});
    k.frame(frame, 1 / 60);
    const holder = k.items.objectFor(id);
    let inHandsOf: number | null = null;
    for (const slot of [0, 1]) {
      const rig = k.chefs.rig(slot);
      holder?.traverseAncestors((o) => {
        if (o === rig?.root) inHandsOf = slot;
      });
    }
    const shown = holder !== null && holder.parent !== null && holder.visible;
    out.push({ at: shown ? holder.getWorldPosition(new Vector3()) : null, inHandsOf });
  }
  return out;
}

function flat(a: Vector3, b: Vector3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

describe("a thrown item in the scene", () => {
  it("stays in the hands until it leaves them, then flies to the counter without a jump", () => {
    const { game: g, kitchen: k, level: l } = open();
    const id = g.takeFromCrate(0);
    g.stand(0, { x: 8.5, y: 2.5, facing: 0 });
    for (let i = 0; i < 10; i++) k.frame(g.tick(), 1 / 60);
    const seen = throwAndWatch(g, k, id);
    expect(seen.every((s) => s.at !== null)).toBe(true);
    const leaves = seen.findIndex((s) => s.inHandsOf === null);
    expect(leaves).toBeGreaterThan(3);
    expect(leaves).toBeLessThanOrEqual(9);
    expect(seen.slice(0, leaves).every((s) => s.inHandsOf === 0)).toBe(true);
    for (let i = leaves + 1; i < seen.length; i++) {
      expect(flat(seen[i]!.at!, seen[i - 1]!.at!), `frame ${i}`).toBeLessThan(0.17);
    }
    const loc = g.runtime.view.items.get(id)?.loc;
    if (loc?.t !== "station") throw new Error(`landed ${loc?.t}`);
    expect(seen.at(-1)!.at!.distanceTo(l.itemAnchor(loc.id, new Vector3()))).toBeLessThan(1e-6);
  });

  it("is in the catcher's hands at the end, and in nobody's before it is there", () => {
    const { game: g, kitchen: k } = open();
    const id = g.takeFromCrate(0);
    g.stand(0, { x: 4.5, y: 2.5, facing: 0 });
    g.stand(1, { x: 8.5, y: 2.5, facing: 128 });
    const seen = throwAndWatch(g, k, id);
    const owners = seen.map((s) => s.inHandsOf).filter((o, i, all) => i === 0 || o !== all[i - 1]);
    expect(owners).toEqual([0, null, 1]);
    const caught = seen.findIndex((s) => s.inHandsOf === 1);
    expect(flat(seen[caught]!.at!, seen[caught - 1]!.at!)).toBeLessThan(0.3);
  });

  it("falls into the water and is then gone from the scene", () => {
    const { game: g, kitchen: k } = open("floating-restaurant");
    const id = g.takeFromCrate(0);
    g.stand(0, { x: 6.4, y: 2.36, facing: 46 });
    const seen = throwAndWatch(g, k, id);
    expect(k.items.objectFor(id)).toBeNull();
    const last = seen.findLast((s) => s.at !== null)!.at!;
    expect(last.y).toBeLessThan(FLOOR_ITEM_Y + 0.45);
  });

  it("is not lost when no frame was drawn during its flight (a hidden tab)", () => {
    const { game: g, kitchen: k } = open("floating-restaurant");
    const id = g.takeFromCrate(0);
    g.stand(0, { x: 6.4, y: 2.36, facing: 46 });
    g.tick({ 0: { throw: true } });
    let frame = g.tick();
    for (let i = 0; i < 80; i++) frame = g.tick();
    k.frame(frame, 1 / 60);
    expect(k.items.objectFor(id)).toBeNull();
  });
});
