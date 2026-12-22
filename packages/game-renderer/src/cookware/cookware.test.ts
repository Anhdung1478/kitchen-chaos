import {
  Box3,
  Color,
  InstancedMesh,
  Mesh,
  Raycaster,
  Triangle,
  Vector3,
  type BufferAttribute,
  type Object3D,
} from "three";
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
import { triangleCount } from "../geometry";
import { PALETTE } from "../style/palette";
import { setSteamerLid } from "./steamer";
import { createStackMesh, plateGeometry, bowlGeometry, setStackCounts } from "./stacks";
import { bowlRimGeometry, lacquerBowlGeometry, plateRimGeometry } from "./containers";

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

describe("container normals", () => {
  it.each([
    ["plate", plateGeometry],
    ["plate rim", plateRimGeometry],
    ["bowl", bowlGeometry],
    ["bowl rim", bowlRimGeometry],
    ["lacquer bowl", lacquerBowlGeometry],
  ] as const)("every triangle of a %s faces the same way as its vertex normals", (_name, build) => {
    const k = kit();
    for (const dirty of [false, true]) {
      const geometry = build(k, dirty);
      const pos = geometry.getAttribute("position");
      const nor = geometry.getAttribute("normal");
      const a = new Vector3();
      const b = new Vector3();
      const c = new Vector3();
      const n = new Vector3();
      let wrong = 0;
      for (let i = 0; i + 2 < pos.count; i += 3) {
        a.fromBufferAttribute(pos, i);
        b.fromBufferAttribute(pos, i + 1).sub(a);
        c.fromBufferAttribute(pos, i + 2).sub(a);
        const face = b.clone().cross(c);
        if (face.lengthSq() < 1e-14) continue;
        for (let v = 0; v < 3; v += 1) {
          n.fromBufferAttribute(nor, i + v);
          if (face.dot(n) <= 0) wrong += 1;
        }
      }
      expect(wrong, `${_name} dirty=${dirty}: vertex normals against their face`).toBe(0);
    }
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
    const again = createStackMesh(k, "plate", true, 10, 0.03);
    expect(Array.from(again.instanceMatrix.array)).toEqual(Array.from(dirty.instanceMatrix.array));
    const e = dirty.instanceMatrix.array;
    for (let i = 0; i < 10; i += 1) {
      expect(Math.abs(e[i * 16 + 12] ?? 9)).toBeLessThanOrEqual(0.015);
      expect(Math.abs(e[i * 16 + 14] ?? 9)).toBeLessThanOrEqual(0.015);
      expect(e[i * 16 + 13]).toBeCloseTo(i * 0.03, 6);
      // m[0] is cos(yaw): at most 0.3 rad of jitter
      expect(e[i * 16] ?? 0).toBeGreaterThanOrEqual(Math.cos(0.3) * 0.996 - 1e-6);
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

const BRIEF_ANCHORS: Record<string, Record<string, unknown>> = {
  "cookware:pot": {
    contents: [
      [0.08, 0.2, 0.08],
      [-0.08, 0.2, 0.08],
      [0.08, 0.2, -0.08],
      [-0.08, 0.2, -0.08],
    ],
    contentScale: 0.55,
    liquidRadius: 0.25,
    liquidY: 0.2,
    fx: [0, 0.3, 0],
    ring: [0, 0.75, 0],
  },
  "cookware:pan": {
    contents: [[-0.12, 0.03, 0]],
    contentScale: 0.75,
    liquidRadius: 0.25,
    liquidY: 0.022,
    fx: [-0.12, 0.1, 0],
    ring: [-0.12, 0.6, 0],
  },
  // Contents moved right of the brief's (+-0.08, 0.03, 0.02) so the opened lid does not cover them.
  "cookware:steamer": {
    contents: [
      [0.12, 0.03, 0],
      [0, 0.03, 0],
    ],
    contentScale: 0.65,
    fx: [0.1, 0.22, 0],
    ring: [0, 0.75, 0],
  },
  "container:plate": {
    contents: [
      [0, 0.025, 0],
      [0.12, 0.025, 0],
      [-0.12, 0.025, 0],
      [0, 0.025, 0.12],
      [0, 0.025, -0.12],
    ],
    contentScale: 0.6,
    liquidRadius: 0.2,
    liquidY: 0.026,
  },
  "container:bowl": {
    contents: [
      [0, 0.1, 0],
      [0.1, 0.13, 0],
      [-0.05, 0.13, 0.087],
      [-0.05, 0.13, -0.087],
    ],
    contentScale: 0.55,
    liquidRadius: 0.22,
    liquidY: 0.12,
  },
};

describe("anchor values", () => {
  it.each(Object.entries(BRIEF_ANCHORS))("%s keeps the specified anchors", (key, expected) => {
    const k = kit();
    expect(getModelMeta(k.registry.createSync(key))?.anchors).toEqual(expected);
    if (key !== "container:plate" && key !== "container:bowl") return;
    expect(getModelMeta(k.registry.createSync(`${key}:dirty`))?.anchors).toEqual(expected);
  });
  it("the extinguisher's fx is its nozzle tip, in front of and below the valve", () => {
    const k = kit();
    const fx = getModelMeta(k.registry.createSync("item:extinguisher"))?.anchors.fx;
    expect(fx?.[2]).toBeGreaterThan(0.12);
    expect(fx?.[1]).toBeLessThan(0.3);
  });
});

describe("extinguisher silhouette", () => {
  it.each([
    ["gold collar", PALETTE.gold, 0.39],
    ["steel valve", PALETTE.steel, 0.435],
  ] as const)("the %s stands clear of the red body", (_name, color, y) => {
    const mesh = kit().registry.createSync("item:extinguisher") as Mesh;
    mesh.updateMatrixWorld(true);
    // From the back left, clear of the hose and the nozzle.
    const from = new Vector3(-1, y, -1);
    const hit = new Raycaster(from, new Vector3(1, 0, 1).normalize()).intersectObject(mesh)[0];
    const colors = mesh.geometry.getAttribute("color");
    const seen = new Color().fromBufferAttribute(colors as BufferAttribute, hit?.face?.a ?? 0);
    expect(seen.getHex()).toBe(new Color(color).getHex());
  });
});

describe("liquid discs", () => {
  const RIM: Record<string, number> = {
    "cookware:pot": 0.27,
    "cookware:pan": 0.075,
    "cookware:steamer": 0.16,
  };
  it.each(Object.entries(RIM))(
    "%s: the disc sits at liquidY (one constant) and below the rim",
    (key, rim) => {
      const k = kit();
      const model = k.registry.createSync(key);
      const disc = model.getObjectByName("liquid") as Mesh;
      const liquidY = getModelMeta(model)?.anchors.liquidY;
      if (liquidY !== undefined) expect(disc.position.y).toBe(liquidY);
      const top = disc.position.y + (disc.geometry.boundingBox?.max.y ?? 0);
      expect(top).toBeLessThan(rim);
      expect(disc.position.y).toBeGreaterThan(0);
    },
  );
});

describe("steamer lid", () => {
  const lidBox = (model: Object3D): Box3 => {
    model.updateWorldMatrix(true, true);
    return new Box3().setFromObject(model.getObjectByName("lid") as Object3D, true);
  };

  it("is a named child and leans aside by default, leaving both contents in view and the model low", () => {
    const k = kit();
    const model = k.registry.createSync("cookware:steamer");
    expect(model.getObjectByName("lid")).toBeDefined();
    expect(lidBox(model).max.x).toBeLessThanOrEqual(-0.04);
    const { box } = measure(model);
    expect(box.max.y).toBeLessThanOrEqual(0.35);
    expect(box.min.y).toBeGreaterThanOrEqual(-0.005);
    for (const [x] of getModelMeta(model)?.anchors.contents ?? []) expect(x).toBeGreaterThan(-0.04);
  });

  it("closes over the basket, hiding the contents, and reopens to the same pose", () => {
    const k = kit();
    const model = k.registry.createSync("cookware:steamer");
    const open = lidBox(model).clone();
    setSteamerLid(model, false);
    const closed = lidBox(model);
    expect((closed.min.x + closed.max.x) / 2).toBeCloseTo(0, 6);
    for (const [x, , z] of getModelMeta(model)?.anchors.contents ?? []) {
      expect(x).toBeGreaterThan(closed.min.x);
      expect(x).toBeLessThan(closed.max.x);
      expect(z).toBeGreaterThan(closed.min.z);
      expect(z).toBeLessThan(closed.max.z);
    }
    setSteamerLid(model, false);
    expect(lidBox(model).max.x).toBeCloseTo(closed.max.x, 9);
    setSteamerLid(model, true);
    expect(lidBox(model).max.x).toBeCloseTo(open.max.x, 9);
    expect(measure(model).box.max.y).toBeLessThanOrEqual(0.35);
  });

  it("moves one instance only and is a no-op on other models", () => {
    const k = kit();
    const a = k.registry.createSync("cookware:steamer");
    const b = k.registry.createSync("cookware:steamer");
    setSteamerLid(a, false);
    expect(lidBox(b).max.x).toBeLessThanOrEqual(-0.04);
    expect(() => setSteamerLid(k.registry.createSync("cookware:pot"), false)).not.toThrow();
  });
});

describe("stack cost and look", () => {
  const stackTris = (kind: "plate" | "bowl", dirty: boolean, n: number): number => {
    const k = kit();
    const mesh = createStackMesh(
      k,
      kind,
      dirty,
      kind === "plate" ? 10 : 8,
      kind === "plate" ? 0.03 : 0.06,
    );
    setStackCounts(mesh, { plates: n, bowls: n });
    return triangleCount(mesh);
  };

  it("10 clean plates and 8 clean bowls stay under 1800 triangles", () => {
    expect(stackTris("plate", false, 10)).toBeLessThanOrEqual(1800);
    expect(stackTris("bowl", false, 8)).toBeLessThanOrEqual(1800);
  });

  it("the full dirty stack (10 plates and 8 bowls) stays under 3500", () => {
    const k = kit();
    const stack = k.registry.createSync("item:dirty-stack");
    setStackCounts(stack, { plates: 10, bowls: 8 });
    expect(triangleCount(stack)).toBeLessThanOrEqual(3500);
  });

  it("keeps the silhouette height of a stack of full pieces", () => {
    const k = kit();
    for (const [kind, step, top] of [
      ["plate", 0.03, 0.055],
      ["bowl", 0.06, 0.18],
    ] as const) {
      for (const dirty of [false, true]) {
        for (const n of [1, 2, 3, kind === "plate" ? 10 : 8]) {
          const mesh = createStackMesh(k, kind, dirty, kind === "plate" ? 10 : 8, step);
          setStackCounts(mesh, { plates: n, bowls: n });
          expect(measure(mesh).box.max.y).toBeCloseTo((n - 1) * step + top, 3);
        }
      }
    }
  });

  it("draws one full piece on top of rim-only pieces, and 0 draws nothing", () => {
    const k = kit();
    const mesh = createStackMesh(k, "plate", false, 10, 0.03);
    setStackCounts(mesh, { plates: 4, bowls: 0 });
    const top = mesh.getObjectByName("stack-plate-top") as InstancedMesh;
    expect(top.geometry).toBe(plateGeometry(k, false));
    expect(mesh.geometry).toBe(k.geometries.peek("container:plate:rim"));
    expect(top.count).toBe(1);
    setStackCounts(mesh, { plates: 1, bowls: 0 });
    expect(mesh.geometry).toBe(plateGeometry(k, false));
    expect(top.count).toBe(0);
    setStackCounts(mesh, { plates: 0, bowls: 0 });
    expect(mesh.visible).toBe(false);
    expect(triangleCount(mesh)).toBe(0);
  });

  it("never tints the top piece and alternates the tint downwards, at every count", () => {
    const k = kit();
    const red = (m: InstancedMesh, i: number): number => {
      const c = new Color();
      m.getColorAt(i, c);
      return c.r;
    };
    for (const [kind, capacity, step] of [
      ["plate", 10, 0.03],
      ["bowl", 8, 0.06],
    ] as const) {
      for (const dirty of [false, true]) {
        const mesh = createStackMesh(k, kind, dirty, capacity, step);
        for (let n = 1; n <= capacity; n += 1) {
          setStackCounts(mesh, { plates: n, bowls: n });
          const top = mesh.getObjectByName(`stack-${kind}-top`) as InstancedMesh;
          expect(red(n === 1 ? mesh : top, 0), `${kind} ${n}: top tinted`).toBe(1);
          for (let i = 0; i < n; i += 1) {
            expect(red(mesh, i)).toBeCloseTo((n - 1 - i) % 2 === 1 ? 0.85 : 1, 6);
            if (i + 1 < n) expect(red(mesh, i)).not.toBeCloseTo(red(mesh, i + 1), 3);
          }
        }
      }
    }
  });

  it("pins draw calls: default dirty stack 3, full dirty stack 4 (recorded exception), clean stacks 2", () => {
    const k = kit();
    const stack = k.registry.createSync("item:dirty-stack");
    expect(measure(stack).drawCalls).toBeLessThanOrEqual(3);
    setStackCounts(stack, { plates: 10, bowls: 8 });
    expect(measure(stack).drawCalls).toBeLessThanOrEqual(4);
    for (const kind of ["plate", "bowl"] as const) {
      const mesh = createStackMesh(k, kind, false, 10, 0.03);
      for (const n of [1, 5, 10]) {
        setStackCounts(mesh, { plates: n, bowls: n });
        expect(measure(mesh).drawCalls).toBeLessThanOrEqual(2);
      }
    }
  });
});
