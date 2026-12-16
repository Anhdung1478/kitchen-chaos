import { Box3, BoxGeometry, Group, InstancedMesh, Mesh, Vector3, type Material } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { triangleCount } from "../geometry";
import { createRendererKit, type RendererKit } from "../kit";
import { markDynamic } from "../meta";
import { measure } from "../testing/model-assertions";
import { mergeStatic } from "./merge-static";

const kits: RendererKit[] = [];
function kit(): RendererKit {
  const k = createRendererKit();
  kits.push(k);
  return k;
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

function staticMaterials(root: Group): Set<Material> {
  const out = new Set<Material>();
  const m = measure(root);
  for (const material of m.materials) out.add(material);
  return out;
}

describe("mergeStatic", () => {
  it("merges 10 counters into one mesh per material with 10x the triangles", () => {
    const k = kit();
    const one = k.registry.createSync("station:counter");
    const root = new Group();
    for (let i = 0; i < 10; i += 1) {
      const c = k.registry.createSync("station:counter");
      c.position.set(i + 0.5, 0, 0.5);
      root.add(c);
    }
    const merged = mergeStatic(root);
    const materials = staticMaterials(one as Group);
    expect(merged.drawCalls).toBe(materials.size);
    expect(merged.group.children).toHaveLength(materials.size);
    expect(merged.triangles).toBe(10 * triangleCount(one));
    expect(triangleCount(merged.group)).toBe(merged.triangles);
    for (const child of merged.group.children) {
      expect(child).toBeInstanceOf(Mesh);
      const mesh = child as Mesh;
      expect(mesh.castShadow).toBe(true);
      expect(mesh.receiveShadow).toBe(true);
      expect(materials.has(mesh.material as Material)).toBe(true);
      expect(Object.keys(mesh.geometry.attributes).sort()).toEqual([
        "color",
        "normal",
        "position",
        "uv",
      ]);
      expect(mesh.geometry.index).toBeNull();
    }
  });

  it("bakes world transforms (position, rotation, the root's own transform)", () => {
    const k = kit();
    const root = new Group();
    root.position.set(10, 0, 0);
    const c = k.registry.createSync("station:counter");
    c.position.set(2.5, 0, 3.5);
    c.rotation.y = Math.PI / 2;
    root.add(c);
    root.updateMatrixWorld(true);
    const expected = new Box3().setFromObject(c, true);
    const merged = mergeStatic(root);
    const box = new Box3().setFromObject(merged.group, true);
    expect(box.min.distanceTo(expected.min)).toBeLessThan(1e-5);
    expect(box.max.distanceTo(expected.max)).toBeLessThan(1e-5);
    expect(box.getCenter(new Vector3()).x).toBeCloseTo(12.5, 4);
  });

  it("skips dynamic subtrees (hidden ones too) and instanced meshes", () => {
    const k = kit();
    const g = k.geometries.get("test|box", () => new BoxGeometry(1, 1, 1));
    const root = new Group();
    const kept = new Mesh(g, k.materials.matte);
    root.add(kept);
    const dynamic = new Group();
    dynamic.add(new Mesh(g, k.materials.glossy));
    markDynamic(dynamic);
    root.add(dynamic);
    const markedMesh = new Mesh(g, k.materials.satin);
    markDynamic(markedMesh);
    root.add(markedMesh);
    root.add(new InstancedMesh(g, k.materials.liquid, 3));
    const hiddenDynamic = new Mesh(g, k.materials.unlit);
    hiddenDynamic.visible = false;
    markDynamic(hiddenDynamic);
    root.add(hiddenDynamic);
    const merged = mergeStatic(root);
    expect(merged.drawCalls).toBe(1);
    expect((merged.group.children[0] as Mesh).material).toBe(k.materials.matte);
  });

  it("throws on a static mesh that starts invisible, alone or in a hidden group", () => {
    const k = kit();
    const g = k.geometries.get("test|box", () => new BoxGeometry(1, 1, 1));
    const lone = new Group();
    const invisible = new Mesh(g, k.materials.translucent);
    invisible.name = "glass";
    invisible.visible = false;
    lone.add(invisible);
    expect(() => mergeStatic(lone)).toThrow(/"glass".*invisible.*markDynamic/);
    const nested = new Group();
    const hidden = new Group();
    hidden.name = "awning";
    hidden.visible = false;
    hidden.add(new Mesh(g, k.materials.unlit));
    nested.add(hidden);
    expect(() => mergeStatic(nested)).toThrow(/"awning"/);
    const emptyHidden = new Group();
    const marker = new Group();
    marker.visible = false;
    emptyHidden.add(marker);
    expect(() => mergeStatic(emptyHidden)).not.toThrow();
  });

  it("an empty root gives an empty group", () => {
    const merged = mergeStatic(new Group());
    expect(merged).toMatchObject({ drawCalls: 0, triangles: 0 });
    expect(merged.group.children).toHaveLength(0);
  });

  it("makes new geometries, not cached ones, and is deterministic", () => {
    const k = kit();
    const stations = (): Group => {
      const root = new Group();
      for (let i = 0; i < 3; i += 1) {
        const c = k.registry.createSync("station:stove");
        c.position.set(i + 0.5, 0, 0.5);
        root.add(c);
      }
      return root;
    };
    const rootA = stations();
    const rootB = stations();
    const entries = k.geometries.stats().entries;
    const a = mergeStatic(rootA);
    const b = mergeStatic(rootB);
    expect(k.geometries.stats().entries).toBe(entries);
    expect(a.group.children.length).toBe(b.group.children.length);
    a.group.children.forEach((child, i) => {
      const ga = (child as Mesh).geometry;
      const gb = (b.group.children[i] as Mesh).geometry;
      expect(ga).not.toBe(gb);
      expect(Array.from(ga.getAttribute("position").array)).toEqual(
        Array.from(gb.getAttribute("position").array),
      );
    });
  });
});
