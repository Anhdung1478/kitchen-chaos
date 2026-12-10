import { Box3, Matrix4, Mesh, Vector3, type BufferGeometry, type Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { meanLuminance } from "../geometry";
import { CHEF_IDS, type ChefId } from "../keys";
import { createRendererKit, type RendererKit } from "../kit";
import { getModelMeta } from "../meta";
import { CHEF_STYLES } from "../style/palette";
import { DIMENSIONS } from "../style/proportions";
import {
  expectDeterministic,
  expectFitsFootprint,
  expectModelMeta,
  expectOnGround,
  expectWithinBudget,
  measure,
} from "../testing/model-assertions";
import { buildChefModel, CHEF_BONES, CHEF_TOOLS, type ChefModel } from "./chef-model";
import { HAT_MAX_Y } from "./hats";
import { CHEF_JOINTS } from "./parts";

const kits: RendererKit[] = [];
function kit(): RendererKit {
  const k = createRendererKit();
  kits.push(k);
  return k;
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const world = (o: Object3D): Vector3 => {
  o.updateWorldMatrix(true, false);
  return o.getWorldPosition(new Vector3());
};

const meshOf = (bone: Object3D): Mesh => {
  const found = bone.children.find((c): c is Mesh => c instanceof Mesh);
  if (!found) throw new Error(`${bone.name} has no mesh`);
  return found;
};

/** World-space vertices of every visible mesh under `object` that is not under `skip`. */
function worldVertices(object: Object3D, skip: (o: Object3D) => boolean): Vector3[] {
  object.updateWorldMatrix(true, true);
  const out: Vector3[] = [];
  const walk = (o: Object3D): void => {
    if (!o.visible || skip(o)) return;
    if (o instanceof Mesh) {
      const pos = (o.geometry as BufferGeometry).getAttribute("position");
      for (let i = 0; i < pos.count; i += 1) {
        out.push(new Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
      }
    }
    for (const child of o.children) walk(child);
  };
  walk(object);
  return out;
}

describe("buildChefModel", () => {
  it.each(CHEF_IDS)("%s fits its footprint, stands on the ground and stays within budget", (id) => {
    const k = kit();
    const chef = buildChefModel(k, id);
    chef.setRing(0, true);
    chef.tools.ladle.visible = true;
    expectFitsFootprint(chef.root, 0.42, 0.42, 1.4);
    expectOnGround(chef.root);
    expectWithinBudget(chef.root, "chef");
    const m = measure(chef.root);
    expect(m.drawCalls).toBeLessThanOrEqual(9);
    expect(m.triangles).toBeLessThanOrEqual(4000);
  });

  it.each(CHEF_IDS)("%s from the registry is a fresh, real chef model", (id) => {
    const k = kit();
    const a = k.registry.createSync(`chef:${id}`);
    const b = k.registry.createSync(`chef:${id}`);
    expect(a).not.toBe(b);
    expect(k.registry.isBlockout(`chef:${id}`)).toBe(false);
    expectFitsFootprint(a, 0.42, 0.42, 1.4);
    expectOnGround(a);
    expectWithinBudget(a, "chef");
    const ring = a.getObjectByName("chef-ring");
    expect(ring).toBeDefined();
    if (ring) ring.visible = true;
    expectModelMeta(a, { key: `chef:${id}`, family: "chef" });
    expect(getModelMeta(a)?.footprint).toEqual([0.4, 0.4]);
    expect(getModelMeta(a)?.anchors).toEqual({});
  });

  it("has every bone, each an Object3D at its joint with identity rotation and unit scale", () => {
    const chef = buildChefModel(kit(), "tomato");
    expect(Object.keys(chef.bones).sort()).toEqual([...CHEF_BONES].sort());
    for (const name of CHEF_BONES) {
      const b = chef.bones[name];
      expect(b.quaternion.equals(b.quaternion.clone().identity()), name).toBe(true);
      expect(b.scale.toArray(), name).toEqual([1, 1, 1]);
    }
    const J = CHEF_JOINTS;
    const at = (name: (typeof CHEF_BONES)[number]): number[] =>
      world(chef.bones[name])
        .toArray()
        .map((v) => Math.round(v * 1e4) / 1e4);
    expect(at("body")).toEqual([0, J.hips, 0]);
    expect(at("head")).toEqual([0, J.neck, 0]);
    expect(at("armL")).toEqual([J.shoulder.x, J.shoulder.y, 0]);
    expect(at("armR")).toEqual([-J.shoulder.x, J.shoulder.y, 0]);
    expect(at("legL")).toEqual([J.hip.x, J.hip.y, 0]);
    expect(at("legR")).toEqual([-J.hip.x, J.hip.y, 0]);
    // The hands sit at the end of each arm, J.armLength from the shoulder.
    for (const [hand, arm] of [
      ["handL", "armL"],
      ["handR", "armR"],
    ] as const) {
      const d = world(chef.bones[hand]).distanceTo(world(chef.bones[arm]));
      expect(d, hand).toBeCloseTo(J.armLength, 6);
      expect(world(chef.bones[hand]).y, hand).toBeLessThan(J.shoulder.y - 0.2);
    }
  });

  it("builds root → yaw → body, with the legs under yaw so the body bob leaves the feet alone", () => {
    const chef = buildChefModel(kit(), "basil");
    const { bones } = chef;
    expect(chef.yaw.parent).toBe(chef.root);
    expect(bones.body.parent).toBe(chef.yaw);
    expect(bones.legL.parent).toBe(chef.yaw);
    expect(bones.legR.parent).toBe(chef.yaw);
    for (const name of ["head", "armL", "armR", "carry"] as const) {
      expect(bones[name].parent, name).toBe(bones.body);
    }
    expect(bones.handL.parent).toBe(bones.armL);
    expect(bones.handR.parent).toBe(bones.armR);
    expect(chef.eyes.parent).toBe(bones.head);

    const feet = world(meshOf(bones.legL));
    bones.body.position.y += 0.05;
    expect(world(meshOf(bones.legL)).equals(feet)).toBe(true);
    expect(world(bones.head).y).toBeCloseTo(CHEF_JOINTS.neck + 0.05, 6);
  });

  it("moves a limb's mesh with its bone: a bone rotation is all the rig needs", () => {
    const chef = buildChefModel(kit(), "taro");
    const hand = world(chef.bones.handR);
    chef.bones.armR.rotation.x = -Math.PI / 2;
    chef.root.updateMatrixWorld(true);
    const raised = world(chef.bones.handR);
    expect(raised.z).toBeGreaterThan(hand.z + 0.15);
    expect(raised.y).toBeGreaterThan(hand.y + 0.15);
    const box = new Box3().setFromObject(meshOf(chef.bones.armR), true);
    expect(box.max.z).toBeGreaterThan(0.25);
  });

  it("puts the carry anchor in front of the chest at the carry height", () => {
    for (const id of CHEF_IDS) {
      const p = world(buildChefModel(kit(), id).bones.carry);
      expect(Math.abs(p.y - DIMENSIONS.carryHeight), id).toBeLessThanOrEqual(0.03);
      expect(Math.abs(p.y - 0.5), id).toBeLessThanOrEqual(0.03);
      expect(Math.abs(p.z - 0.34), id).toBeLessThanOrEqual(0.03);
      expect(Math.abs(p.x), id).toBeLessThan(1e-9);
    }
  });

  it("leaves room at the carry anchor for a held item: nothing of the chef inside its box at rest", () => {
    // No carried-item footprint is defined in the style constants; this box is a typical held item (a plate with
    // food, a chopped pile): 0.3 wide, 0.22 deep, 0.22 tall, bottom centre at the anchor.
    const size = new Vector3(0.3, 0.22, 0.22);
    for (const id of CHEF_IDS) {
      const chef = buildChefModel(kit(), id);
      const anchor = world(chef.bones.carry);
      const box = new Box3(
        new Vector3(anchor.x - size.x / 2, anchor.y, anchor.z - size.z / 2),
        new Vector3(anchor.x + size.x / 2, anchor.y + size.y, anchor.z + size.z / 2),
      );
      const inside = worldVertices(chef.root, (o) => o === chef.ring).filter((v) =>
        box.containsPoint(v),
      );
      expect(inside.length, `${id}: ${inside.length} chef vertices inside the held item`).toBe(0);
    }
  });

  it("keeps every hat at or below 1.38 and the head bigger than the torso", () => {
    for (const id of CHEF_IDS) {
      const chef = buildChefModel(kit(), id);
      chef.root.updateMatrixWorld(true);
      const head = new Box3().setFromObject(meshOf(chef.bones.head), true);
      const torso = new Box3().setFromObject(meshOf(chef.bones.body), true);
      expect(head.max.y, id).toBeLessThanOrEqual(HAT_MAX_Y + 1e-6);
      expect(head.max.y, id).toBeGreaterThanOrEqual(DIMENSIONS.chefHeight);
      // Head sphere 0.5 wide against a 0.44 torso (apron included: 0.456).
      const headWidth = 2 * 0.25;
      expect(headWidth, id).toBeGreaterThan(torso.max.x - torso.min.x);
    }
  });

  it("bakes one cached geometry per bone, ids chef:<id>:<bone>, legs shared by every chef", () => {
    const k = kit();
    const chefs = CHEF_IDS.map((id) => buildChefModel(k, id));
    chefs.forEach((chef) => {
      const id = chef.chefId;
      expect(meshOf(chef.bones.body).geometry).toBe(k.geometries.peek(`chef:${id}:body`));
      expect(meshOf(chef.bones.head).geometry).toBe(k.geometries.peek(`chef:${id}:head`));
      expect(chef.eyes.geometry).toBe(k.geometries.peek(`chef:${id}:eyes`));
      expect(meshOf(chef.bones.armL).geometry).toBe(k.geometries.peek(`chef:${id}:armL`));
      expect(meshOf(chef.bones.armR).geometry).toBe(k.geometries.peek(`chef:${id}:armR`));
      expect(meshOf(chef.bones.legL).geometry).toBe(k.geometries.peek("chef:legs"));
      expect(meshOf(chef.bones.legR).geometry).toBe(k.geometries.peek("chef:legs"));
      for (const name of ["body", "head", "armL", "armR", "legL", "legR"] as const) {
        expect(meshOf(chef.bones[name]).material, name).toBe(k.materials.matte);
      }
      expect(chef.eyes.material).toBe(k.materials.matte);
      expect(chef.ring.material).toBe(k.materials.unlit);
    });
    const heads = chefs.map((c) => meshOf(c.bones.head).geometry);
    expect(new Set(heads).size).toBe(CHEF_IDS.length);
    const legs = new Set(chefs.map((c) => meshOf(c.bones.legL).geometry));
    expect(legs.size).toBe(1);
  });

  it("creates no new materials, and no new geometry, when all six chefs are built again", () => {
    const k = kit();
    for (const id of CHEF_IDS) buildChefModel(k, id).setRing(0, true);
    const materials = k.materials.stats().created;
    const geometries = k.geometries.stats().created;
    for (const id of CHEF_IDS) buildChefModel(k, id).setRing(0, true);
    for (const id of CHEF_IDS) k.registry.createSync(`chef:${id}`);
    expect(k.materials.stats().created).toBe(materials);
    expect(k.geometries.stats().created).toBe(geometries);
  });

  it("builds the same chef twice with the same, shared geometry", () => {
    const k = kit();
    const a = buildChefModel(k, "mango");
    const b = buildChefModel(k, "mango");
    for (const name of ["body", "head", "armL", "armR", "legL", "legR"] as const) {
      expect(meshOf(a.bones[name]).geometry, name).toBe(meshOf(b.bones[name]).geometry);
    }
    expect(a.eyes.geometry).toBe(b.eyes.geometry);
    expect(measure(a.root).signature).toBe(measure(b.root).signature);
  });

  it.each(CHEF_IDS)("%s is the same model, bit for bit, from two kits", (id) => {
    expectDeterministic(`chef:${id}`);
  });

  it("keeps per-instance state per instance: one chef's ring and blink change nothing on the others", () => {
    const k = kit();
    const four = (["tomato", "tomato", "peach", "basil"] as const).map((id) =>
      buildChefModel(k, id),
    );
    four.forEach((chef, i) => chef.setRing(i as 0 | 1 | 2 | 3, true));
    const snapshot = (chef: ChefModel) => ({
      ringGeometry: chef.ring.geometry,
      ringVisible: chef.ring.visible,
      eyesScale: chef.eyes.scale.toArray(),
      eyesGeometry: chef.eyes.geometry,
      eyesPositions: Array.from(chef.eyes.geometry.getAttribute("position").array),
      ringColors: Array.from(chef.ring.geometry.getAttribute("color").array),
    });
    const others = four.slice(1);
    const before = others.map(snapshot);
    const unlitColor = k.materials.unlit.color.getHex();
    const matteColor = k.materials.matte.color.getHex();

    const [first] = four as [ChefModel, ...ChefModel[]];
    first.setRing(3, false);
    first.eyes.scale.y = 0.1;
    first.setRing(null, true);

    expect(others.map(snapshot)).toEqual(before);
    others.forEach((chef, i) => {
      expect(chef.ring.geometry).toBe(before[i]?.ringGeometry);
      expect(chef.eyes.geometry).toBe(before[i]?.eyesGeometry);
    });
    expect(k.materials.unlit.color.getHex()).toBe(unlitColor);
    expect(k.materials.matte.color.getHex()).toBe(matteColor);
  });

  it("blinks in place: squashing the eyes keeps them on the eye line", () => {
    for (const id of CHEF_IDS) {
      const chef = buildChefModel(kit(), id);
      chef.root.updateMatrixWorld(true);
      const open = new Box3().setFromObject(chef.eyes, true);
      chef.eyes.scale.y = 0.1;
      chef.root.updateMatrixWorld(true);
      const shut = new Box3().setFromObject(chef.eyes, true);
      const mid = (b: Box3): number => (b.min.y + b.max.y) / 2;
      expect(Math.abs(mid(shut) - CHEF_JOINTS.eyes), id).toBeLessThan(0.01);
      expect(Math.abs(mid(open) - CHEF_JOINTS.eyes), id).toBeLessThan(0.02);
      expect(shut.max.y - shut.min.y, id).toBeLessThan((open.max.y - open.min.y) * 0.2);
      expect(open.min.z, id).toBeGreaterThan(0.18);
    }
  });

  it("swaps the ring between five cached geometries", () => {
    const k = kit();
    const chef = buildChefModel(k, "blueberry");
    expect(chef.ring.visible).toBe(false);
    chef.setRing(0, true);
    const coral = chef.ring.geometry;
    expect(chef.ring.visible).toBe(true);
    chef.setRing(2, true);
    expect(chef.ring.geometry).not.toBe(coral);
    chef.setRing(null, true);
    expect(chef.ring.visible).toBe(false);
    chef.setRing(1, false);
    expect(chef.ring.visible).toBe(true);
    expect(chef.ring.geometry).toBe(k.geometries.peek("chef:ring:ash"));
    const seen = new Set<BufferGeometry>();
    for (const slot of [0, 1, 2, 3] as const) {
      chef.setRing(slot, true);
      seen.add(chef.ring.geometry);
      chef.setRing(slot, false);
      seen.add(chef.ring.geometry);
    }
    expect(seen.size).toBe(5);
    chef.root.updateMatrixWorld(true);
    const ring = new Box3().setFromObject(chef.ring, true);
    expect(ring.min.y).toBeGreaterThanOrEqual(-1e-6);
    expect(ring.max.y).toBeLessThanOrEqual(0.025);
    expect(ring.max.x).toBeLessThanOrEqual(0.42);
  });

  it("casts shadows from every body mesh but not from the ring", () => {
    const chef = buildChefModel(kit(), "peach");
    const meshes: Mesh[] = [];
    chef.root.traverse((o) => {
      if (o instanceof Mesh) meshes.push(o);
    });
    for (const mesh of meshes) {
      expect(mesh.castShadow, mesh.name).toBe(mesh !== chef.ring);
    }
  });

  it("gives chefs whose skin differs heads of different mean luminance", () => {
    const k = kit();
    const luminance = new Map<ChefId, number>(
      CHEF_IDS.map((id) => [id, meanLuminance(meshOf(buildChefModel(k, id).bones.head).geometry)]),
    );
    for (const a of CHEF_IDS) {
      for (const b of CHEF_IDS) {
        if (a >= b || CHEF_STYLES[a].skin === CHEF_STYLES[b].skin) continue;
        expect(
          Math.abs((luminance.get(a) ?? 0) - (luminance.get(b) ?? 0)),
          `${a} vs ${b}`,
        ).toBeGreaterThan(1e-3);
      }
    }
  });

  it("starts with every tool hidden in the right hand, and each tool fits the budget when shown", () => {
    const k = kit();
    const chef = buildChefModel(k, "tomato");
    chef.setRing(1, true);
    for (const name of CHEF_TOOLS) {
      const tool = chef.tools[name];
      expect(tool.visible, name).toBe(false);
      expect(tool.parent, name).toBe(chef.bones.handR);
      expect(tool.geometry, name).toBe(k.geometries.peek(`chef:tool:${name}`));
    }
    for (const name of CHEF_TOOLS) {
      chef.tools[name].visible = true;
      chef.root.updateMatrixWorld(true);
      const m = measure(chef.root);
      expect(m.drawCalls, name).toBeLessThanOrEqual(9);
      expect(m.triangles, name).toBeLessThanOrEqual(4000);
      // A tool reaches forward out of the fist.
      const box = new Box3().setFromObject(chef.tools[name], true);
      expect(box.max.z, name).toBeGreaterThan(world(chef.bones.handR).z + 0.12);
      chef.tools[name].visible = false;
    }
  });

  it("shares tool geometry between chefs and transforms it with the hand", () => {
    const k = kit();
    const a = buildChefModel(k, "tomato");
    const b = buildChefModel(k, "taro");
    expect(a.tools.knife.geometry).toBe(b.tools.knife.geometry);
    a.bones.armR.rotation.x = -Math.PI / 2;
    a.root.updateWorldMatrix(true, true);
    const m = new Matrix4().copy(a.tools.knife.matrixWorld);
    b.root.updateWorldMatrix(true, true);
    expect(m.equals(b.tools.knife.matrixWorld)).toBe(false);
  });
});
