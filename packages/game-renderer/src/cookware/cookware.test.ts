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
import { PALETTE } from "../style/palette";
import { setSteamerLid } from "./steamer";
import {
  bowlGeometry,
  bowlRimGeometry,
  lacquerBowlGeometry,
  plateGeometry,
  plateRimGeometry,
} from "./containers";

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
