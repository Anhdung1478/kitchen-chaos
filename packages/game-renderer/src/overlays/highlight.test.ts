import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Scene,
  ShaderMaterial,
  Vector3,
  type Object3D,
} from "three";
import { describe, expect, it } from "vitest";
import { createRendererKit } from "../kit";
import { createTargetHighlight } from "./highlight";

function boxes(count: number, material = new MeshBasicMaterial()): Group {
  const group = new Group();
  for (let i = 0; i < count; i += 1) {
    const mesh = new Mesh(new BoxGeometry(0.4, 0.4, 0.4), material);
    mesh.position.x = i;
    group.add(mesh);
  }
  return group;
}

const hulls = (root: Object3D): Mesh[] =>
  root.children.filter((c): c is Mesh => (c as Mesh).isMesh);
const visible = (root: Object3D): Mesh[] => hulls(root).filter((m) => m.visible);

describe("TargetHighlight", () => {
  it("makes one hull per visible mesh, sharing geometry and one material", () => {
    const kit = createRendererKit();
    const highlight = createTargetHighlight(kit);
    const target = boxes(3);
    target.children[2]!.visible = false;
    highlight.setTarget(target);
    const shown = visible(highlight.root);
    expect(shown).toHaveLength(2);
    const sources = target.children as Mesh[];
    expect(shown[0]?.geometry).toBe(sources[0]?.geometry);
    expect(shown[1]?.geometry).toBe(sources[1]?.geometry);
    const material = kit.materials.custom<ShaderMaterial>("overlay-hull", () => {
      throw new Error("must exist");
    });
    for (const hull of shown) expect(hull.material).toBe(material);
    expect(material.side).toBe(1);
    expect(material.depthWrite).toBe(true);
    kit.dispose();
  });

  it("keeps the pool when the target shrinks, hides the extra and clears on null", () => {
    const kit = createRendererKit();
    const highlight = createTargetHighlight(kit);
    highlight.setTarget(boxes(4));
    expect(hulls(highlight.root)).toHaveLength(4);
    highlight.setTarget(boxes(1));
    expect(hulls(highlight.root)).toHaveLength(4);
    expect(visible(highlight.root)).toHaveLength(1);
    highlight.setTarget(null);
    expect(visible(highlight.root)).toHaveLength(0);
    kit.dispose();
  });

  it("never touches the target's materials or children", () => {
    const kit = createRendererKit();
    const highlight = createTargetHighlight(kit);
    const material = new MeshBasicMaterial({ color: 0x123456 });
    const target = boxes(2, material);
    const before = target.children.length;
    const materialsCreated = kit.materials.stats().created;
    highlight.setTarget(target);
    kit.update(1 / 60, null);
    expect((target.children[0] as Mesh).material).toBe(material);
    expect(target.children).toHaveLength(before);
    expect(material.color.getHex()).toBe(0x123456);
    expect(kit.materials.stats().created).toBe(materialsCreated);
    kit.dispose();
  });

  it("follows a target that moves, with the target's world matrix", () => {
    const kit = createRendererKit();
    const scene = new Scene();
    const highlight = createTargetHighlight(kit);
    scene.add(highlight.root);
    const target = boxes(1);
    scene.add(target);
    highlight.setTarget(target);
    target.position.set(3, 0, -2);
    target.scale.setScalar(0.55);
    kit.update(1 / 60, null);
    const hull = visible(highlight.root)[0];
    const position = new Vector3().setFromMatrixPosition(hull?.matrixWorld ?? new Matrix4());
    expect(position.distanceTo(new Vector3(3, 0, -2))).toBeLessThan(1e-6);
    expect(hull?.matrixWorld.elements[0]).toBeCloseTo(0.55);
    expect(hull?.matrixAutoUpdate).toBe(false);
    kit.dispose();
  });

  it("outlines a station proxy that is not in any scene, and dynamic children added later", () => {
    const kit = createRendererKit();
    const highlight = createTargetHighlight(kit);
    const proxy = boxes(1);
    proxy.position.set(2, 0, 2);
    highlight.setTarget(proxy);
    kit.update(1 / 60, null);
    expect(visible(highlight.root)).toHaveLength(1);
    proxy.add(new Mesh(new BoxGeometry(0.1, 0.1, 0.1), new MeshBasicMaterial()));
    kit.update(1 / 60, null);
    expect(visible(highlight.root)).toHaveLength(2);
    kit.dispose();
  });

  it("outlines an instanced mesh with its own instance matrices", () => {
    const kit = createRendererKit();
    const highlight = createTargetHighlight(kit);
    const instanced = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), 5);
    instanced.count = 3;
    highlight.setTarget(instanced);
    const hull = highlight.root.children.find((c) => (c as InstancedMesh).isInstancedMesh) as
      InstancedMesh | undefined;
    expect(hull?.visible).toBe(true);
    expect(hull?.instanceMatrix).toBe(instanced.instanceMatrix);
    expect(hull?.count).toBe(3);
    expect(hull?.geometry).toBe(instanced.geometry);
    highlight.setTarget(null);
    expect(hull?.visible).toBe(false);
    kit.dispose();
  });

  it("changes the outline colour with one uniform", () => {
    const kit = createRendererKit();
    const highlight = createTargetHighlight(kit);
    const material = kit.materials.custom<ShaderMaterial>("overlay-hull", () => {
      throw new Error("must exist");
    });
    const color = material.uniforms["uColor"]?.value as { getHex(): number };
    const coral = color.getHex();
    highlight.setSlot(1);
    expect(color.getHex()).not.toBe(coral);
    kit.dispose();
  });

  it("releases a target that is taken out of its scene, and every reference when cleared", () => {
    const kit = createRendererKit();
    const scene = new Scene();
    const highlight = createTargetHighlight(kit);
    scene.add(highlight.root);
    const target = boxes(2);
    scene.add(target);
    highlight.setTarget(target);
    expect(visible(highlight.root)).toHaveLength(2);
    scene.remove(target);
    kit.update(1 / 60, null);
    expect(visible(highlight.root)).toHaveLength(0);
    const source = (target.children[0] as Mesh).geometry;
    expect(hulls(highlight.root).some((h) => h.geometry === source)).toBe(false);
    kit.dispose();
  });

  it("does not leak when the target changes sixty times a second", () => {
    const kit = createRendererKit();
    const scene = new Scene();
    const warm = createTargetHighlight(kit);
    warm.setTarget(boxes(1));
    warm.dispose();
    const objects = (): number => {
      let n = 0;
      scene.traverse(() => (n += 1));
      return n;
    };
    const startObjects = objects();
    const startMaterials = kit.materials.stats().created;
    const startGeometries = kit.geometries.stats().entries;
    for (let i = 0; i < 600; i += 1) {
      const highlight = createTargetHighlight(kit);
      scene.add(highlight.root);
      highlight.setTarget(boxes(1 + (i % 4)));
      kit.update(1 / 60, null);
      highlight.setTarget(null);
      highlight.dispose();
    }
    expect(objects()).toBe(startObjects);
    expect(kit.materials.stats().created).toBe(startMaterials);
    expect(kit.geometries.stats().entries).toBe(startGeometries);
    // One long-lived highlight switching targets: the pool is bounded by the largest target.
    const one = createTargetHighlight(kit);
    scene.add(one.root);
    for (let i = 0; i < 600; i += 1) {
      one.setTarget(boxes(1 + (i % 4)));
      if (i % 5 === 0) one.setTarget(null);
    }
    expect(one.root.children.length).toBe(4);
    one.dispose();
    expect(objects()).toBe(startObjects);
    kit.dispose();
  });
});
