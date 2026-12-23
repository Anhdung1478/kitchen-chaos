import { TUNING } from "@kc/game-content";
import { Vector3, type Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { WALKER_LOOKS, type WalkerLook } from "../../keys";
import { createRendererKit, type RendererKit } from "../../kit";
import {
  expectDeterministic,
  expectModelMeta,
  expectNoNewResources,
  expectOnGround,
  expectWithinBudget,
  measure,
} from "../../testing/model-assertions";
import { meshOf } from "./model";
import { poseWalk, rigWalker, STRIDE, type WalkerRig } from "./walkers";

const theme = "busy-street";
const kits: RendererKit[] = [];
function kit(): RendererKit {
  const k = createRendererKit();
  kits.push(k);
  return k;
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const walker = (look: WalkerLook): WalkerRig =>
  rigWalker(kit().registry.createSync(`walker:${look}`, { theme }), look);

/** The middle of the vertices of a mesh that lay in `pick` at rest, where they are now. */
function middleOf(root: Object3D, name: string, pick: (p: Vector3) => boolean): Vector3 {
  root.updateMatrixWorld(true);
  const mesh = meshOf(root, name);
  const position = mesh.geometry.getAttribute("position");
  const sum = new Vector3();
  let count = 0;
  for (let i = 0; i < position.count; i += 1) {
    const p = new Vector3().fromBufferAttribute(position, i);
    if (!pick(p)) continue;
    sum.add(mesh.localToWorld(p));
    count += 1;
  }
  if (count === 0) throw new Error(`nothing picked in ${name}`);
  return sum.divideScalar(count);
}
const footOf = (rig: WalkerRig, side: "left" | "right"): Vector3 =>
  middleOf(rig.root, `limbs-${side}`, (p) => p.y < 0.02);
/** Every matrix of the walker's meshes. */
const poseOf = (rig: WalkerRig): number[] => {
  rig.root.updateMatrixWorld(true);
  return [rig.body, rig.left, rig.right].flatMap((mesh) => mesh.matrixWorld.toArray());
};

describe.each(WALKER_LOOKS)("walker:%s", (look) => {
  const key = `walker:${look}` as const;
  const stride = STRIDE[look];

  it("is a real model on the ground, within its budget", () => {
    const k = kit();
    const model = k.registry.createSync(key, { theme });
    expectModelMeta(model, { key, family: "walker" });
    expectOnGround(model);
    expectWithinBudget(model, "walker");
    expectNoNewResources(k, key, 3, { theme });
    expectDeterministic(key, { theme });
  });

  it("takes no more room than the game keeps clear of a chef, at every moment of its walk", () => {
    const rig = walker(look);
    // The widest part of any of them, the porter's load, reaches about 0.41.
    const reach = 0.45;
    // The middle of a chef stays this far away.
    expect(reach).toBeLessThan(TUNING.walkerRadius + TUNING.chefRadius);
    for (let i = 0; i < 12; i += 1) {
      poseWalk(rig, (i / 12) * stride);
      const { box } = measure(rig.root);
      for (const extent of [-box.min.x, box.max.x, -box.min.z, box.max.z])
        expect(extent).toBeLessThan(reach);
      expect(box.max.y).toBeGreaterThan(1.1);
      expect(box.max.y).toBeLessThan(1.35);
    }
  });

  it("moves its feet with `walked`, one ahead of the other in turn", () => {
    const rig = walker(look);
    poseWalk(rig, stride / 4);
    expect(footOf(rig, "left").z).toBeGreaterThan(footOf(rig, "right").z + 0.15);
    poseWalk(rig, (3 * stride) / 4);
    expect(footOf(rig, "right").z).toBeGreaterThan(footOf(rig, "left").z + 0.15);
  });

  it("stands still when `walked` does not change, and looks the same a stride later", () => {
    const rig = walker(look);
    poseWalk(rig, 0.37);
    const before = poseOf(rig);
    poseWalk(rig, 0.37);
    expect(poseOf(rig)).toEqual(before);
    poseWalk(rig, 0.45);
    expect(poseOf(rig)).not.toEqual(before);
    poseWalk(rig, 0.37 + stride);
    poseOf(rig).forEach((value, i) => expect(value).toBeCloseTo(before[i] ?? NaN, 9));
  });

  it("keeps one foot on the ground, which does not slide in the middle of a step", () => {
    const rig = walker(look);
    const foot = (walked: number): { height: number; world: number } => {
      poseWalk(rig, walked);
      const { y, z } = footOf(rig, "left");
      return { height: y, world: walked + z };
    };
    // Half a stride on, the left foot is under the body, on its way back.
    const [a, b] = [foot(0.47 * stride), foot(0.53 * stride)];
    expect(Math.abs(a.world - b.world)).toBeLessThan(0.002);
    expect(a.height).toBeCloseTo(b.height, 6);
    for (let i = 0; i < 16; i += 1) {
      poseWalk(rig, (i / 16) * stride);
      const lowest = Math.min(footOf(rig, "left").y, footOf(rig, "right").y);
      expect(lowest).toBeLessThan(0.02);
      expect(lowest).toBeGreaterThanOrEqual(-0.001);
    }
  });
});

describe("the walkers", () => {
  it("differ in their silhouettes", () => {
    const shape = (look: WalkerLook): number => {
      const { size } = measure(walker(look).root);
      return size.x / size.z;
    };
    // The porter's load makes him longer than wide, the shopper's bags make her wider than long.
    expect(shape("shopper")).toBeGreaterThan(1.2);
    expect(shape("porter")).toBeLessThan(0.8);
    expect(Math.abs(shape("tourist") - 1)).toBeLessThan(0.2);
  });

  it("swing the arms against the legs, from shoulders that stay in place", () => {
    const rig = walker("tourist");
    poseWalk(rig, STRIDE.tourist / 4);
    // The left leg's mesh carries the right arm (x < 0): both are ahead.
    const hand = middleOf(rig.root, "limbs-left", (p) => p.x < -0.15 && p.y < 0.45);
    const shoulder = middleOf(rig.root, "limbs-left", (p) => p.x < -0.15 && p.y > 0.7);
    expect(hand.z).toBeGreaterThan(0.1);
    expect(Math.abs(shoulder.z)).toBeLessThan(0.03);
  });
});
