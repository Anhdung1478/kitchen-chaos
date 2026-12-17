import {
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { describe, expect, it } from "vitest";
import {
  bakeParts,
  buildShape,
  charredCopy,
  createGeometryCache,
  createPrng,
  deform,
  linearRgb,
  meanLuminance,
  normalizeGeometry,
  recolor,
  transformed,
  triangleCount,
  type ShapeSpec,
} from "./geometry.js";

const attrNames = (g: BufferGeometry): string[] => Object.keys(g.attributes).sort();
const colorAt = (g: BufferGeometry, i: number): number[] => {
  const c = g.getAttribute("color");
  return [c.getX(i), c.getY(i), c.getZ(i)];
};
const whiteBox = (): BufferGeometry =>
  bakeParts([{ shape: { kind: "roundedBox", size: [1, 1, 1], radius: 0.05 }, color: 0xffffff }]);

describe("normalizeGeometry", () => {
  it("gives non-indexed geometry with exactly position, normal, uv, color", () => {
    const capsule = new CapsuleGeometry(0.3, 0.4, 4, 12, 1);
    expect(capsule.index).not.toBeNull();
    capsule.setAttribute("extra", capsule.getAttribute("uv").clone());
    const n = normalizeGeometry(capsule);
    expect(n.index).toBeNull();
    expect(attrNames(n)).toEqual(["color", "normal", "position", "uv"]);
    expect(colorAt(n, 0)).toEqual([1, 1, 1]);
  });

  it("keeps an existing colour attribute", () => {
    const red = bakeParts([{ shape: { kind: "sphere", radius: 1 }, color: 0xff0000 }]);
    expect(
      colorAt(
        deform(red, (p) => p),
        0,
      ),
    ).toEqual([1, 0, 0]);
  });

  it("adds missing uv and normals", () => {
    const g = new BufferGeometry();
    g.setAttribute("position", new BoxGeometry(1, 1, 1).toNonIndexed().getAttribute("position"));
    const n = normalizeGeometry(g);
    expect(attrNames(n)).toEqual(["color", "normal", "position", "uv"]);
  });

  it("clears groups", () => {
    expect(normalizeGeometry(new BoxGeometry(1, 1, 1)).groups).toHaveLength(0);
  });
});

describe("createGeometryCache", () => {
  it("builds once per id and normalises", () => {
    const cache = createGeometryCache();
    let calls = 0;
    const build = (): BufferGeometry => {
      calls += 1;
      return new CapsuleGeometry(0.3, 0.4, 4, 12, 1);
    };
    const a = cache.get("a", build);
    expect(cache.get("a", build)).toBe(a);
    expect(calls).toBe(1);
    expect(a.index).toBeNull();
    expect(attrNames(a)).toEqual(["color", "normal", "position", "uv"]);
    expect(a.boundingBox).not.toBeNull();
    expect(a.boundingSphere).not.toBeNull();
    expect(cache.peek("a")).toBe(a);
    expect(cache.peek("b")).toBeUndefined();
  });

  it("counts triangles and disposes each geometry", () => {
    const cache = createGeometryCache();
    const a = cache.get("a", () => new BoxGeometry(1, 1, 1));
    cache.get("b", () => new BoxGeometry(1, 1, 1));
    let fired = 0;
    a.addEventListener("dispose", () => (fired += 1));
    expect(cache.stats()).toEqual({ entries: 2, created: 2, disposed: 0, triangles: 24 });
    cache.dispose();
    cache.dispose();
    expect(fired).toBe(1);
    expect(cache.stats().disposed).toBe(2);
  });
});

describe("buildShape", () => {
  const specs: ShapeSpec[] = [
    { kind: "roundedBox", size: [1, 1, 1], radius: 0.05 },
    { kind: "capsule", radius: 0.3, length: 0.4 },
    { kind: "sphere", radius: 0.5 },
    { kind: "cylinder", radiusTop: 0.5, radiusBottom: 0.5, height: 1 },
    {
      kind: "lathe",
      points: [
        [0.1, 0],
        [0.3, 0.2],
        [0.1, 0.4],
      ],
    },
    {
      kind: "tube",
      points: [
        [0, 0, 0],
        [0, 0.5, 0.1],
        [0, 1, 0],
      ],
      radius: 0.1,
    },
    {
      kind: "extrude",
      outline: [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      depth: 0.2,
      bevel: 0.02,
    },
    { kind: "torus", radius: 0.5, tube: 0.05 },
    { kind: "icosahedron", radius: 0.5 },
    { kind: "geometry", geometry: new BoxGeometry(1, 1, 1) },
  ];
  it.each(specs.map((s) => [s.kind, s] as const))("%s is normalised and white", (_k, spec) => {
    const g = buildShape(spec);
    expect(g.index).toBeNull();
    expect(attrNames(g)).toEqual(["color", "normal", "position", "uv"]);
    expect(colorAt(g, 0)).toEqual([1, 1, 1]);
    expect(triangleCount(g)).toBeGreaterThan(0);
  });

  it("uses the SEGMENTS defaults", () => {
    expect(triangleCount(buildShape({ kind: "roundedBox", size: [1, 1, 1], radius: 0.08 }))).toBe(
      300,
    );
    expect(triangleCount(buildShape({ kind: "roundedBox", size: [1, 0.1, 1], radius: 0.02 }))).toBe(
      triangleCount(new RoundedBoxGeometry(1, 0.1, 1, 1, 0.02)),
    );
    expect(triangleCount(buildShape({ kind: "sphere", radius: 1 }))).toBe(16 * 12 * 2 - 32);
  });

  it("tapers a tube towards radiusEnd", () => {
    const g = buildShape({
      kind: "tube",
      points: [
        [0, 0, 0],
        [0, 1, 0],
      ],
      radius: 0.2,
      radiusEnd: 0.05,
      tubularSegments: 4,
    });
    const pos = g.getAttribute("position");
    let startR = 0;
    let endR = 0;
    for (let i = 0; i < pos.count; i += 1) {
      const r = Math.hypot(pos.getX(i), pos.getZ(i));
      if (Math.abs(pos.getY(i)) < 1e-6) startR = Math.max(startR, r);
      if (Math.abs(pos.getY(i) - 1) < 1e-6) endR = Math.max(endR, r);
    }
    expect(startR).toBeCloseTo(0.2, 4);
    expect(endR).toBeCloseTo(0.05, 4);
  });
});

describe("bakeParts", () => {
  it("merges mixed indexed and non-indexed shapes", () => {
    const parts = [
      { shape: { kind: "roundedBox", size: [1, 1, 1], radius: 0.05 }, color: 0xffffff },
      { shape: { kind: "capsule", radius: 0.3, length: 0.4 }, color: 0xffffff },
      {
        shape: {
          kind: "lathe",
          points: [
            [0.1, 0],
            [0.3, 0.2],
            [0.1, 0.4],
          ],
        },
        color: 0xffffff,
      },
    ] as const;
    const baked = bakeParts(parts);
    const sum = parts.reduce((n, p) => n + triangleCount(buildShape(p.shape)), 0);
    expect(triangleCount(baked)).toBe(sum);
    expect(baked.index).toBeNull();
    expect(attrNames(baked)).toEqual(["color", "normal", "position", "uv"]);
  });

  it("throws a named error for no parts", () => {
    expect(() => bakeParts([])).toThrow(/bakeParts/);
  });

  it("writes linear vertex colours", () => {
    const g = bakeParts([{ shape: { kind: "sphere", radius: 1 }, color: 0xff0000 }]);
    for (let i = 0; i < g.getAttribute("color").count; i += 1) {
      expect(colorAt(g, i)).toEqual([1, 0, 0]);
    }
  });

  it("colours only the cylinder caps with capColor", () => {
    const g = bakeParts([
      {
        shape: { kind: "cylinder", radiusTop: 1, radiusBottom: 1, height: 2 },
        color: 0xff0000,
        capColor: 0x0000ff,
      },
    ]);
    const pos = g.getAttribute("position");
    let caps = 0;
    let sides = 0;
    for (let i = 0; i < pos.count; i += 1) {
      const onCap =
        Math.abs(Math.abs(pos.getY(i)) - 1) < 1e-6 && Math.hypot(pos.getX(i), pos.getZ(i)) < 0.999;
      const isBlue = colorAt(g, i)[2] === 1;
      if (isBlue) caps += 1;
      else sides += 1;
      if (onCap) expect(isBlue).toBe(true);
    }
    expect(caps).toBeGreaterThan(0);
    expect(sides).toBeGreaterThan(0);
    expect(g.groups).toHaveLength(0);
  });

  it("applies a y gradient from bottom to top", () => {
    const g = bakeParts([
      {
        shape: { kind: "sphere", radius: 1 },
        color: 0x00ff00,
        gradient: { axis: "y", from: 0xff0000, to: 0x0000ff },
      },
    ]);
    const pos = g.getAttribute("position");
    let bottom = 0;
    let top = 0;
    for (let i = 0; i < pos.count; i += 1) {
      if (pos.getY(i) < pos.getY(bottom)) bottom = i;
      if (pos.getY(i) > pos.getY(top)) top = i;
    }
    expect(colorAt(g, bottom)).toEqual([1, 0, 0]);
    expect(colorAt(g, top)).toEqual([0, 0, 1]);
  });

  it("applies position, rotation and scale", () => {
    const g = bakeParts([
      {
        shape: { kind: "geometry", geometry: new BoxGeometry(1, 1, 1) },
        color: 0xffffff,
        position: [0, 5, 0],
        scale: 2,
      },
    ]);
    g.computeBoundingBox();
    expect(g.boundingBox?.min.y).toBeCloseTo(4);
    expect(g.boundingBox?.max.y).toBeCloseTo(6);
  });
});

describe("recolor, deform and transformed", () => {
  it("returns new geometries and leaves the input alone", () => {
    const g = whiteBox();
    const r = recolor(g, ([x], p, i) => [x * 0.5, p[1] > 0 ? 1 : 0, i % 2]);
    expect(r).not.toBe(g);
    expect(colorAt(g, 0)).toEqual([1, 1, 1]);
    expect(colorAt(r, 0)[0]).toBe(0.5);
    const d = deform(g, ([x, y, z]) => [x, y * 2, z]);
    d.computeBoundingBox();
    g.computeBoundingBox();
    expect(d.boundingBox?.max.y).toBeCloseTo((g.boundingBox?.max.y ?? 0) * 2);
    const t = transformed(g, { position: [1, 0, 0] });
    t.computeBoundingBox();
    expect(t.boundingBox?.min.x).toBeCloseTo(0.5);
  });

  it("recomputes normals that stay unit length", () => {
    const d = deform(whiteBox(), ([x, y, z]) => [x * 1.5, y, z]);
    const n = d.getAttribute("normal");
    for (let i = 0; i < n.count; i += 1) {
      expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 4);
    }
  });
});

describe("charredCopy", () => {
  it("is nearly black, 0.8 as tall and not wider than the original", () => {
    const box = whiteBox();
    const charred = charredCopy(box, 3);
    expect(meanLuminance(charred)).toBeLessThanOrEqual(0.05);
    box.computeBoundingBox();
    charred.computeBoundingBox();
    const height = (g: BufferGeometry): number =>
      (g.boundingBox?.max.y ?? 0) - (g.boundingBox?.min.y ?? 0);
    expect(height(charred)).toBeCloseTo(height(box) * 0.8, 4);
    expect(charred.boundingBox?.min.y).toBeCloseTo(box.boundingBox?.min.y ?? 0, 5);
  });

  it("keeps a faint hue of the original colour", () => {
    const share = (color: number, wins: (c: number[]) => boolean): number => {
      const g = charredCopy(
        bakeParts([{ shape: { kind: "roundedBox", size: [1, 1, 1], radius: 0.05 }, color }]),
        2,
      );
      expect(meanLuminance(g)).toBeLessThanOrEqual(0.05);
      const n = g.getAttribute("color").count;
      let hits = 0;
      for (let i = 0; i < n; i += 1) if (wins(colorAt(g, i))) hits += 1;
      return hits / n;
    };
    expect(share(0xff0000, (c) => (c[0] ?? 0) > (c[1] ?? 0))).toBeGreaterThan(0.9);
    expect(share(0x00ff00, (c) => (c[1] ?? 0) > (c[0] ?? 0))).toBeGreaterThan(0.8);
  });

  it("is deterministic per seed", () => {
    const a = charredCopy(whiteBox(), 5).getAttribute("color").array;
    const b = charredCopy(whiteBox(), 5).getAttribute("color").array;
    expect(Array.from(a)).toEqual(Array.from(b));
  });
});

describe("meanLuminance and triangleCount", () => {
  it("measures white and grey boxes", () => {
    expect(meanLuminance(whiteBox())).toBeCloseTo(1, 2);
    const grey = bakeParts([
      { shape: { kind: "roundedBox", size: [1, 1, 1], radius: 0.05 }, color: 0x808080 },
    ]);
    expect(Math.abs(meanLuminance(grey) - 0.216)).toBeLessThan(0.01);
  });

  it("skips smoke-wisp objects and dynamic children", () => {
    const material = new MeshBasicMaterial();
    const root = new Group();
    root.add(new Mesh(charredCopy(whiteBox(), 1), material));
    const wisp = new Mesh(whiteBox(), material);
    wisp.name = "smoke-wisp";
    const dynamic = new Mesh(whiteBox(), material);
    dynamic.userData["kc"] = { dynamic: true };
    root.add(wisp, dynamic);
    expect(meanLuminance(root)).toBeLessThanOrEqual(0.05);
    expect(triangleCount(root)).toBeGreaterThan(0);
  });

  it("counts instances and skips invisible meshes", () => {
    const material = new MeshBasicMaterial();
    const box = new BoxGeometry(1, 1, 1);
    const instanced = new InstancedMesh(box, material, 10);
    expect(triangleCount(instanced)).toBe(120);
    instanced.count = 4;
    expect(triangleCount(instanced)).toBe(48);
    const hidden = new Mesh(box, material);
    hidden.visible = false;
    expect(triangleCount(hidden)).toBe(0);
    const group = new Group();
    group.visible = false;
    group.add(new Mesh(box, material));
    expect(triangleCount(group)).toBe(0);
  });

  it("counts known geometries", () => {
    expect(triangleCount(new RoundedBoxGeometry(1, 1, 1, 2, 0.08))).toBe(300);
    const capsule = new CapsuleGeometry(0.3, 0.4, 4, 12, 1);
    capsule.computeBoundingBox();
    const box = capsule.boundingBox;
    expect((box?.max.y ?? 0) - (box?.min.y ?? 0)).toBeCloseTo(1.0, 5);
  });
});

describe("createPrng and linearRgb", () => {
  it("repeats for a seed and stays in [0, 1)", () => {
    const run = (): number[] => {
      const next = createPrng(1);
      return Array.from({ length: 5 }, next);
    };
    expect(run()).toEqual(run());
    for (const v of run()) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("converts sRGB hex to linear", () => {
    expect(linearRgb(0xff0000)).toEqual([1, 0, 0]);
    expect(linearRgb(0x808080)[0]).toBeCloseTo(0.2158, 3);
  });
});

describe("smooth normals after deform", () => {
  type V = [number, number, number];
  const read = (g: BufferGeometry, name: "position" | "normal", i: number): V => {
    const a = g.getAttribute(name);
    return [a.getX(i), a.getY(i), a.getZ(i)];
  };
  const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  const ellipsoid = (): BufferGeometry =>
    deform(new IcosahedronGeometry(1, 2), ([x, y, z]) => [x * 1.3, y * 0.8, z * 1.1]);

  it("keeps unit normals that point outward and differ between faces", () => {
    const g = ellipsoid();
    const distinct = new Set<string>();
    for (let i = 0; i < g.getAttribute("position").count; i += 1) {
      const n = read(g, "normal", i);
      expect(Math.hypot(...n)).toBeCloseTo(1, 4);
      expect(dot(n, read(g, "position", i))).toBeGreaterThan(0);
      distinct.add(n.map((c) => c.toFixed(2)).join(","));
    }
    expect(distinct.size).toBeGreaterThan(20);
  });

  it("gives coincident vertices of a smooth shape the same normal", () => {
    const g = ellipsoid();
    const first = new Map<string, V>();
    for (let i = 0; i < g.getAttribute("position").count; i += 1) {
      const id = read(g, "position", i)
        .map((c) => Math.round(c * 1e4))
        .join(",");
      const n = read(g, "normal", i);
      const seen = first.get(id);
      if (seen) {
        expect(n[0]).toBeCloseTo(seen[0], 4);
        expect(n[1]).toBeCloseTo(seen[1], 4);
        expect(n[2]).toBeCloseTo(seen[2], 4);
      } else first.set(id, n);
    }
  });

  it("matches the normals of a Three.js box, so the sign convention is right", () => {
    const original = normalizeGeometry(new BoxGeometry(1, 2, 3));
    const again = deform(original, (p) => p);
    for (let i = 0; i < original.getAttribute("position").count; i += 1) {
      const a = read(original, "normal", i);
      const b = read(again, "normal", i);
      for (let k = 0; k < 3; k += 1) expect(Math.abs((a[k] ?? 0) - (b[k] ?? 0))).toBeLessThan(1e-4);
    }
  });

  it("keeps hard edges on a charred box: at least six distinct outward normals (the lumps tilt the faces)", () => {
    const g = charredCopy(new BoxGeometry(1, 1, 1), 7);
    const centre: V = [0, 0, 0];
    g.computeBoundingBox();
    const box = g.boundingBox;
    centre[0] = ((box?.min.x ?? 0) + (box?.max.x ?? 0)) / 2;
    centre[1] = ((box?.min.y ?? 0) + (box?.max.y ?? 0)) / 2;
    centre[2] = ((box?.min.z ?? 0) + (box?.max.z ?? 0)) / 2;
    const sides = new Set<string>();
    for (let i = 0; i < g.getAttribute("position").count; i += 1) {
      const n = read(g, "normal", i);
      const p = read(g, "position", i);
      expect(dot(n, [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]])).toBeGreaterThan(0);
      sides.add(n.map((c) => c.toFixed(2)).join(","));
    }
    expect(sides.size).toBeGreaterThanOrEqual(6);
    // Hard edges: every corner keeps one normal per face meeting there (a smoothed box has one per corner).
    const atCorner = new Map<string, Set<string>>();
    for (let i = 0; i < g.getAttribute("position").count; i += 1) {
      const corner = read(g, "position", i)
        .map((c) => c.toFixed(3))
        .join(",");
      const set = atCorner.get(corner) ?? new Set<string>();
      set.add(
        read(g, "normal", i)
          .map((c) => c.toFixed(2))
          .join(","),
      );
      atCorner.set(corner, set);
    }
    expect(atCorner.size).toBeLessThanOrEqual(8);
    for (const normals of atCorner.values()) expect(normals.size).toBeGreaterThanOrEqual(3);
  });
});
