import { Box3, InstancedMesh, Mesh, Triangle, Vector3, type Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { ALL_MODEL_KEYS, type ModelKey } from "../keys";
import { createRendererKit, type RendererKit } from "../kit";
import { getModelMeta } from "../meta";
import {
  expectDeterministic,
  expectFitsFootprint,
  expectModelMeta,
  expectNoNewResources,
  expectOnGround,
  expectWithinBudget,
  measure,
} from "../testing/model-assertions";
import { createStackMesh, plateGeometry, bowlGeometry, setStackCounts } from "./stacks";

const kits: RendererKit[] = [];
function kit(): RendererKit {
  const k = createRendererKit();
  kits.push(k);
  return k;
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const KEYS: readonly { key: ModelKey; family: "cookware" | "container" | "item" }[] = [
  { key: "cookware:pot", family: "cookware" },
  { key: "cookware:pan", family: "cookware" },
  { key: "cookware:steamer", family: "cookware" },
  { key: "container:plate", family: "container" },
  { key: "container:bowl", family: "container" },
  { key: "container:plate:dirty", family: "container" },
  { key: "container:bowl:dirty", family: "container" },
  { key: "item:extinguisher", family: "item" },
  { key: "item:dirty-stack", family: "item" },
];

describe.each(KEYS)("$key", ({ key, family }) => {
  it("is a real model that fits, stands on the ground and stays in budget", () => {
    const k = kit();
    const model = k.registry.createSync(key);
    expectModelMeta(model, { key, family });
    expectFitsFootprint(model, 0.5, 0.5, 0.5);
    expectOnGround(model);
    expectWithinBudget(model, family);
    expectNoNewResources(k, key);
  });
  it("is deterministic", () => {
    expectDeterministic(key);
  });
});

const CONTENT_COUNTS: Record<string, number> = {
  "cookware:pot": 4,
  "cookware:pan": 1,
  "cookware:steamer": 2,
  "container:plate": 5,
  "container:bowl": 4,
};

/** The blockout ingredient: a 0.3 wide, 0.2 tall box. */
const CONTENT = { half: 0.15, height: 0.2 } as const;

function bodyTriangles(model: Object3D): Triangle[] {
  model.updateWorldMatrix(true, true);
  const out: Triangle[] = [];
  model.traverse((o) => {
    if (!(o instanceof Mesh) || o instanceof InstancedMesh || o.name === "liquid") return;
    const pos = o.geometry.getAttribute("position");
    for (let i = 0; i + 2 < pos.count; i += 3) {
      out.push(
        new Triangle(
          new Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld),
          new Vector3().fromBufferAttribute(pos, i + 1).applyMatrix4(o.matrixWorld),
          new Vector3().fromBufferAttribute(pos, i + 2).applyMatrix4(o.matrixWorld),
        ),
      );
    }
  });
  return out;
}

describe.each(Object.entries(CONTENT_COUNTS))("%s anchors", (key, count) => {
  it("has the promised content anchors, all inside the vessel's bounds", () => {
    const k = kit();
    const model = k.registry.createSync(key);
    const meta = getModelMeta(model);
    expect(meta?.anchors.contents).toHaveLength(count);
    const { box } = measure(model);
    for (const [x, y, z] of meta?.anchors.contents ?? []) {
      expect(x).toBeGreaterThanOrEqual(box.min.x);
      expect(x).toBeLessThanOrEqual(box.max.x);
      expect(z).toBeGreaterThanOrEqual(box.min.z);
      expect(z).toBeLessThanOrEqual(box.max.z);
      expect(y).toBeGreaterThanOrEqual(box.min.y);
      expect(y).toBeLessThanOrEqual(box.max.y);
    }
  });

  it("holds a content box at every anchor without touching a wall", () => {
    const k = kit();
    const model = k.registry.createSync(key);
    const meta = getModelMeta(model);
    const scale = meta?.anchors.contentScale ?? 1;
    const triangles = bodyTriangles(model);
    for (const [x, y, z] of meta?.anchors.contents ?? []) {
      const half = CONTENT.half * scale;
      // Shrunk by a millimetre: resting on a surface is allowed, cutting through it is not.
      const box = new Box3(
        new Vector3(x - half + 0.001, y + 0.001, z - half + 0.001),
        new Vector3(x + half - 0.001, y + CONTENT.height * scale - 0.001, z + half - 0.001),
      );
      const hit = triangles.filter((t) => box.intersectsTriangle(t)).length;
      expect(hit, `${key}: the content box at (${x}, ${y}, ${z}) cuts ${hit} triangles`).toBe(0);
    }
  });
});

describe("dirty containers", () => {
  it.each(["plate", "bowl"] as const)("a dirty %s differs from a clean one", (id) => {
    const k = kit();
    const clean = measure(k.registry.createSync(`container:${id}`));
    const dirty = measure(k.registry.createSync(`container:${id}:dirty`));
    expect(dirty.signature).not.toBe(clean.signature);
    const drop = (clean.meanLuminance - dirty.meanLuminance) / clean.meanLuminance;
    expect(drop).toBeGreaterThanOrEqual(0.15);
    expect(dirty.meanLuminance).toBeGreaterThan(0.1);
  });

  it("uses the cached geometry ids stations and dishes rely on", () => {
    const k = kit();
    expect(plateGeometry(k, true)).toBe(plateGeometry(k, true));
    expect(plateGeometry(k, false)).not.toBe(plateGeometry(k, true));
    k.registry.createSync("container:bowl:dirty");
    expect(k.geometries.peek("container:bowl:dirty")).toBe(bowlGeometry(k, true));
  });
});

const countOf = (o: Object3D | undefined): number => (o instanceof InstancedMesh ? o.count : -1);

describe("stacks", () => {
  it("the dirty stack starts at 3 plates and 1 bowl, the bowl above the top plate", () => {
    const k = kit();
    const stack = k.registry.createSync("item:dirty-stack");
    expect(countOf(stack.getObjectByName("stack-plate"))).toBe(3);
    expect(countOf(stack.getObjectByName("stack-bowl"))).toBe(1);
    expect(stack.getObjectByName("stack-bowl")?.position.y).toBeCloseTo(0.09, 9);
  });

  it("setStackCounts caps at the capacity and rests the bowls on the plates", () => {
    const k = kit();
    const stack = k.registry.createSync("item:dirty-stack");
    setStackCounts(stack, { plates: 12, bowls: 2 });
    expect(countOf(stack.getObjectByName("stack-plate"))).toBe(10);
    expect(countOf(stack.getObjectByName("stack-bowl"))).toBe(2);
    expect(stack.getObjectByName("stack-bowl")?.position.y).toBeCloseTo(10 * 0.03, 9);
    setStackCounts(stack, { plates: -3, bowls: 99 });
    expect(countOf(stack.getObjectByName("stack-plate"))).toBe(0);
    expect(countOf(stack.getObjectByName("stack-bowl"))).toBe(8);
  });

  it("is idempotent and a no-op on models without stacks", () => {
    const k = kit();
    const stack = k.registry.createSync("item:dirty-stack");
    setStackCounts(stack, { plates: 5, bowls: 3 });
    const once = [...(stack.getObjectByName("stack-bowl")?.position.toArray() ?? [])];
    setStackCounts(stack, { plates: 5, bowls: 3 });
    expect(stack.getObjectByName("stack-bowl")?.position.toArray()).toEqual(once);
    const pot = k.registry.createSync("cookware:pot");
    expect(() => setStackCounts(pot, { plates: 3, bowls: 1 })).not.toThrow();
  });

  it("two clones have independent counts and their own instance matrices", () => {
    const k = kit();
    const a = k.registry.createSync("item:dirty-stack");
    const b = k.registry.createSync("item:dirty-stack");
    setStackCounts(a, { plates: 9, bowls: 6 });
    expect(countOf(b.getObjectByName("stack-plate"))).toBe(3);
    expect(countOf(b.getObjectByName("stack-bowl"))).toBe(1);
    const ma = (a.getObjectByName("stack-plate") as InstancedMesh).instanceMatrix;
    const mb = (b.getObjectByName("stack-plate") as InstancedMesh).instanceMatrix;
    expect(ma).not.toBe(mb);
    expect(ma.array).not.toBe(mb.array);
    expect(Array.from(ma.array)).toEqual(Array.from(mb.array));
    expect((a.getObjectByName("stack-plate") as InstancedMesh).geometry).toBe(
      (b.getObjectByName("stack-plate") as InstancedMesh).geometry,
    );
  });

  it("disposing a clone leaves shared geometry and materials alone", () => {
    const k = kit();
    const a = k.registry.createSync("item:dirty-stack");
    const before = k.geometries.stats().disposed + k.materials.stats().disposed;
    a.traverse((o) => {
      if (o instanceof InstancedMesh) o.dispose();
    });
    expect(k.geometries.stats().disposed + k.materials.stats().disposed).toBe(before);
    const b = k.registry.createSync("item:dirty-stack");
    expect(measure(b).triangles).toBeGreaterThan(0);
  });

  it("jitters a dirty stack deterministically within the promised bounds and keeps a clean one neat", () => {
    const k = kit();
    const dirty = createStackMesh(k, "plate", true, 10, 0.03);
    const clean = createStackMesh(k, "plate", false, 10, 0.03);
    expect(dirty.name).toBe("stack-plate");
    expect(createStackMesh(k, "bowl", true, 8, 0.06).name).toBe("stack-bowl");
    const m = new (dirty.instanceMatrix.array.constructor as new (n: number) => Float32Array)(0);
    expect(m.length).toBe(0);
    const again = createStackMesh(k, "plate", true, 10, 0.03);
    expect(Array.from(again.instanceMatrix.array)).toEqual(Array.from(dirty.instanceMatrix.array));
    const e = dirty.instanceMatrix.array;
    for (let i = 0; i < 10; i += 1) {
      expect(Math.abs(e[i * 16 + 12] ?? 9)).toBeLessThanOrEqual(0.015);
      expect(Math.abs(e[i * 16 + 14] ?? 9)).toBeLessThanOrEqual(0.015);
      expect(e[i * 16 + 13]).toBeCloseTo(i * 0.03, 6);
      // m[0] is cos(yaw): at most 0.3 rad of jitter
      expect(e[i * 16] ?? 0).toBeGreaterThanOrEqual(Math.cos(0.3) - 1e-6);
    }
    expect(
      Array.from(clean.instanceMatrix.array)
        .filter((_, j) => j % 16 === 12)
        .every((v) => v === 0),
    ).toBe(true);
  });
});

describe("registration", () => {
  it("replaces every blockout of the family", () => {
    const k = kit();
    const keys = ALL_MODEL_KEYS.filter((key) => /^(cookware|container|item):/.test(key));
    expect(keys).toHaveLength(9);
    for (const key of keys) expect(k.registry.isBlockout(key)).toBe(false);
  });
});
