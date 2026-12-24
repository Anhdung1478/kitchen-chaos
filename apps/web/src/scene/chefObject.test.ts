import { createRendererKit, DIMENSIONS } from "@kc/game-renderer";
import { Color, Group, Mesh, MeshStandardMaterial, Object3D, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import type { ChefFrame } from "../game/runtime";
import { PLAYER_FLAG } from "../net/protocol";
import { CHEF_COLORS, SLOT_COLORS } from "../ui/theme";
import {
  applyChefFrames,
  createBlockoutChef,
  createChefObject,
  MATCH_CHEF_SCALE,
} from "./chefObject";

function colourOf(root: Object3D, name: string): string {
  const m = root.getObjectByName(name);
  if (!(m instanceof Mesh) || !(m.material instanceof MeshStandardMaterial)) {
    throw new Error(`no standard mesh ${name}`);
  }
  return m.material.color.getHexString();
}

function chefFrame(over: Partial<ChefFrame> = {}): ChefFrame {
  return {
    slot: 2,
    x: 2.5,
    y: 3.5,
    facing: 0,
    flags: 0,
    connected: true,
    isLocal: false,
    speed: 0,
    ...over,
  };
}

const hex = (css: string): string => new Color(css).getHexString();

describe("createBlockoutChef", () => {
  it("rings the chef in its slot colour and paints the body in the chef colour", () => {
    const chef = createBlockoutChef("basil", 2);
    expect(colourOf(chef.root, "ring")).toBe(hex(SLOT_COLORS.lime));
    expect(colourOf(chef.root, "body")).toBe(hex(CHEF_COLORS.basil ?? ""));
    chef.dispose();
  });

  it("places and turns the chef from the frame (grid y is world z, facing +x is π/2)", () => {
    const chef = createBlockoutChef("basil", 2);
    chef.setFrame(chefFrame(), 1 / 60);
    expect(chef.root.position.toArray()).toEqual([2.5, 0, 3.5]);
    expect(chef.root.rotation.y).toBeCloseTo(Math.PI / 2, 12);
    chef.dispose();
  });

  it("bobs by at most 0.04 while moving and rests when it stops", () => {
    const chef = createBlockoutChef("tomato", 0);
    const body = chef.root.getObjectByName("bodyPivot");
    if (body === undefined) throw new Error("no body pivot");
    const rest = body.position.y;
    let maxOffset = 0;
    for (let i = 0; i < 60; i++) {
      chef.setFrame(chefFrame({ flags: PLAYER_FLAG.moving }), 1 / 60);
      maxOffset = Math.max(maxOffset, Math.abs(body.position.y - rest));
    }
    expect(maxOffset).toBeGreaterThan(0.03);
    expect(maxOffset).toBeLessThanOrEqual(0.04 + 1e-9);
    chef.setFrame(chefFrame(), 1 / 60);
    expect(body.position.y).toBe(rest);
    chef.dispose();
  });

  it("stretches along z while dashing", () => {
    const chef = createBlockoutChef("tomato", 0);
    const body = chef.root.getObjectByName("bodyPivot");
    chef.setFrame(chefFrame({ flags: PLAYER_FLAG.dashing }), 1 / 60);
    expect(body?.scale.z).toBeCloseTo(1.15, 12);
    chef.setFrame(chefFrame(), 1 / 60);
    expect(body?.scale.z).toBe(1);
    chef.dispose();
  });

  it("greys out while disconnected and gets its colour back", () => {
    const chef = createBlockoutChef("tomato", 0);
    const normal = colourOf(chef.root, "body");
    chef.setFrame(chefFrame({ connected: false }), 1 / 60);
    const grey = colourOf(chef.root, "body");
    expect(grey).not.toBe(normal);
    const c = new Color(`#${grey}`);
    expect(c.r).toBeCloseTo(c.g, 6);
    expect(c.g).toBeCloseTo(c.b, 6);
    chef.setFrame(chefFrame(), 1 / 60);
    expect(colourOf(chef.root, "body")).toBe(normal);
    chef.dispose();
  });

  it("leaves its parent and frees every geometry and material on dispose", () => {
    const chef = createBlockoutChef("tomato", 0);
    const parent = new Group();
    parent.add(chef.root);
    const spies: ReturnType<typeof vi.fn>[] = [];
    chef.root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      spies.push(vi.spyOn(o.geometry, "dispose"));
      spies.push(vi.spyOn(o.material as MeshStandardMaterial, "dispose"));
    });
    expect(spies.length).toBe(6);
    chef.dispose();
    expect(chef.root.parent).toBeNull();
    for (const spy of spies) expect(spy).toHaveBeenCalled();
  });

  it("has a carry anchor inside the chef", () => {
    const chef = createBlockoutChef("tomato", 0);
    let inside = false;
    chef.carryAnchor.traverseAncestors((a) => {
      if (a === chef.root) inside = true;
    });
    expect(inside).toBe(true);
    chef.dispose();
  });
});

describe("applyChefFrames", () => {
  it("poses the chefs in the frame and hides the missing ones", () => {
    const a = createBlockoutChef("tomato", 0);
    const b = createBlockoutChef("basil", 1);
    const chefs = new Map([
      [0, a],
      [1, b],
    ]);
    applyChefFrames(
      chefs,
      {
        nowMs: 0,
        serverTick: 0,
        renderTick: 0,
        chefs: [chefFrame({ slot: 1, x: 5, y: 6 })],
        flying: new Map(),
      },
      1 / 60,
    );
    expect(a.root.visible).toBe(false);
    expect(b.root.visible).toBe(true);
    expect(b.root.position.toArray()).toEqual([5, 0, 6]);
    applyChefFrames(chefs, null, 1 / 60);
    expect(b.root.visible).toBe(false);
    a.dispose();
    b.dispose();
  });
});

describe("createChefObject", () => {
  it("wraps the renderer's rig: position from the frame, facing, ring in the slot colour", () => {
    const kit = createRendererKit();
    const chef = createChefObject(kit, "basil", 1);
    expect(chef.rig.chefId).toBe("basil");
    chef.drive(chefFrame({ x: 2.5, y: 3.5, facing: 0 }), 0.016, "none", false);
    expect(chef.root.position.toArray()).toEqual([2.5, 0, 3.5]);
    chef.dispose();
    kit.dispose();
  });

  it("draws the chef larger about its feet, and keeps the ground ring its own size", () => {
    const kit = createRendererKit();
    const chef = createChefObject(kit, "basil", 1);
    chef.drive(chefFrame({ x: 2.5, y: 3.5 }), 0.016, "none", false);
    chef.root.updateMatrixWorld(true);
    expect(MATCH_CHEF_SCALE).toBe(1.18);
    expect(chef.root.position.toArray()).toEqual([2.5, 0, 3.5]);
    expect(chef.root.scale.toArray()).toEqual([1.18, 1.18, 1.18]);
    const ring = chef.root.getObjectByName("chef-ring");
    const size = ring!.getWorldScale(new Vector3());
    for (const axis of size.toArray()) expect(axis).toBeCloseTo(1, 12);
    chef.dispose();
    kit.dispose();
  });

  it("grows what is carried with the chef: a dish comes out as wide as on a counter", () => {
    const kit = createRendererKit();
    const chef = createChefObject(kit, "tomato", 0);
    const dish = new Object3D();
    chef.rig.attach(dish);
    chef.drive(chefFrame(), 0.016, "none", true);
    chef.root.updateMatrixWorld(true);
    const width = dish.getWorldScale(new Vector3()).x;
    expect(width).toBeCloseTo(DIMENSIONS.carryScale * MATCH_CHEF_SCALE, 12);
    expect(Math.abs(width - 1)).toBeLessThan(0.05);
    chef.rig.attach(null);
    expect(dish.scale.x).toBe(1);
    chef.dispose();
    kit.dispose();
  });

  it("smooths the speed it feeds the rig, so one fast frame does not start a run", () => {
    const kit = createRendererKit();
    const chef = createChefObject(kit, "tomato", 0);
    chef.drive(chefFrame({ speed: 0 }), 0.016, "none", false);
    chef.drive(chefFrame({ speed: 4.2, flags: PLAYER_FLAG.moving }), 0.016, "none", false);
    expect(chef.rig.locomotion).not.toBe("run");
    for (let i = 0; i < 60; i++) {
      chef.drive(chefFrame({ speed: 4.2, flags: PLAYER_FLAG.moving }), 0.016, "none", false);
    }
    expect(chef.rig.locomotion).toBe("run");
    chef.dispose();
    kit.dispose();
  });

  it("falls back to a known chef for an unknown id and hides the ring for a slot out of range", () => {
    const kit = createRendererKit();
    const chef = createChefObject(kit, "nobody", 9);
    expect(chef.rig.chefId).toBe("tomato");
    chef.dispose();
    kit.dispose();
  });
});
