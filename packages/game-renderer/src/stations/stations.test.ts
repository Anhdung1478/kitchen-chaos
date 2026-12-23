import { Box3, InstancedMesh, Mesh, Raycaster, Vector3, type Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import {
  INGREDIENT_IDS,
  LEVEL_THEMES,
  STATION_TYPES,
  type LevelTheme,
  type StationType,
} from "../keys";
import { createRendererKit, type RendererKit } from "../kit";
import { linearRgb } from "../geometry";
import { getModelMeta, type ModelAnchors } from "../meta";
import { PALETTE } from "../style/palette";
import { DIMENSIONS } from "../style/proportions";
import {
  expectDeterministic,
  expectDistinctLooks,
  expectFitsFootprint,
  expectModelMeta,
  expectNoNewResources,
  expectOnGround,
  expectWithinBudget,
  measure,
} from "../testing/model-assertions";
import { fixtureLayout } from "../audit/helpers";
import { setStackCounts } from "../cookware/stacks";
import { buildLevel } from "../environments/level-builder";
import { createTargetHighlight } from "../overlays/highlight";
import { CRATE } from "./crate";
import { setHeatActive } from "./heat";
import { STATION_ICON_OUTLINES } from "./icons";

const kits: RendererKit[] = [];
function kit(): RendererKit {
  const k = createRendererKit();
  kits.push(k);
  return k;
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const station = (
  k: RendererKit,
  type: StationType,
  theme: LevelTheme = "starter-kitchen",
): Object3D => k.registry.createSync(`station:${type}`, { theme });

/** The anchors, as literals (the `fx` anchors are additions of this task, not in the brief). A station not listed here keeps the defaults: top [0, 0.62, 0], ring [0, 1.15, 0]. */
const ANCHORS: Readonly<Record<StationType, ModelAnchors>> = {
  counter: { top: [0, 0.62, 0], ring: [0, 1.15, 0], fx: [0, 0.64, 0] },
  crate: { top: [0, 0.64, 0], ring: [0, 1.15, 0] },
  board: { top: [-0.04, 0.66, 0], ring: [0, 1.15, 0], fx: [-0.04, 0.68, 0] },
  stove: { top: [0, 0.66, 0], ring: [0, 1.15, 0], fx: [0, 0.8, 0] },
  grill: { top: [0, 0.65, 0], ring: [0, 1.15, 0], fx: [0, 0.7, 0] },
  sink: { top: [0, 0.62, 0], ring: [0, 1.2, 0], fx: [0, 0.6, 0] },
  "plate-stack": { top: [0, 0.62, 0], ring: [0, 1.15, 0] },
  "bowl-stack": { top: [0, 0.62, 0], ring: [0, 1.15, 0] },
  "dirty-return": { top: [0, 0.65, 0.12], ring: [0, 1.15, 0] },
  "serving-window": { top: [0, 0.62, 0.08], ring: [0, 1.15, 0.2] },
  trash: { top: [0, 0.74, 0], ring: [0, 1.15, 0], fx: [0, 0.78, 0] },
};

/** Stations whose work surface is the shared counter top, and which fill their tile so neighbours join flush. */
const COUNTER_TOPPED: readonly StationType[] = [
  "counter",
  "board",
  "stove",
  "sink",
  "plate-stack",
  "bowl-stack",
  "dirty-return",
  "serving-window",
];

/** Mesh names that may be outlined by the target highlight: the silhouette only, never decals or effects. */
const OUTLINED = new Set([
  "body",
  "top",
  "steel",
  "lid-mesh",
  "stack-plate",
  "stack-plate-top",
  "stack-bowl",
  "stack-bowl-top",
]);

/** The measured half-extents of a model on x and z (its footprint, from the box, not from the metadata). */
const halfExtents = (model: Object3D): [number, number] => {
  const { box } = measure(model);
  return [Math.max(-box.min.x, box.max.x), Math.max(-box.min.z, box.max.z)];
};

const meshes = (root: Object3D): Mesh[] => {
  const out: Mesh[] = [];
  root.traverse((o) => {
    if (o instanceof Mesh) out.push(o);
  });
  return out;
};

const isDynamic = (object: Object3D): boolean => {
  const kc: unknown = object.userData["kc"];
  return typeof kc === "object" && kc !== null && "dynamic" in kc && kc.dynamic === true;
};

const child = (root: Object3D, name: string): Object3D => {
  const found = root.getObjectByName(name);
  if (found === undefined) throw new Error(`no child "${name}"`);
  return found;
};

describe.each(LEVEL_THEMES)("stations, %s", (theme) => {
  describe.each(STATION_TYPES)("station:%s", (type) => {
    it("is a real model in one tile, on the ground, under 1.6 and within the station budget", () => {
      const k = kit();
      const model = station(k, type, theme);
      expectModelMeta(model, { key: `station:${type}`, family: "station" });
      expectFitsFootprint(model, 0.5, 0.5, 1.6);
      expectOnGround(model);
      expectWithinBudget(model, "station");
      expectNoNewResources(k, `station:${type}`, 5, { theme });
    });

    it("is centred on its tile", () => {
      const { box } = measure(station(kit(), type, theme));
      expect(Math.abs(box.min.x + box.max.x), "x centre").toBeLessThanOrEqual(0.02);
      expect(Math.abs(box.min.z + box.max.z), "z centre").toBeLessThanOrEqual(0.02);
    });

    it("has the expected anchors", () => {
      const meta = getModelMeta(station(kit(), type, theme));
      expect(meta?.anchors).toEqual(ANCHORS[type]);
    });

    it("is deterministic", () => {
      expectDeterministic(`station:${type}`, { theme });
    });

    it("marks every dynamic child and outlines only its silhouette", () => {
      const model = station(kit(), type, theme);
      for (const name of [
        "heat",
        "water",
        "sink-dishes",
        "return-dishes",
        "stack-plate",
        "stack-bowl",
      ]) {
        const part = model.getObjectByName(name);
        if (part !== undefined) expect(isDynamic(part), name).toBe(true);
      }
      for (const mesh of meshes(model)) {
        const outlined = mesh.userData["noOutline"] !== true;
        expect(outlined, `${mesh.name} outlined`).toBe(OUTLINED.has(mesh.name));
      }
    });

    it("winds every triangle counter-clockwise about its normals", () => {
      const model = station(kit(), type, theme);
      const a = new Vector3();
      const b = new Vector3();
      const c = new Vector3();
      const n = new Vector3();
      // The crate pile is the ingredients' geometry, checked there.
      const own = meshes(model).filter((m) => !m.name.startsWith("pile-"));
      expect(own.length).toBeGreaterThan(0);
      for (const mesh of own) {
        const pos = mesh.geometry.getAttribute("position");
        const nor = mesh.geometry.getAttribute("normal");
        let wrong = 0;
        for (let i = 0; i + 2 < pos.count; i += 3) {
          a.fromBufferAttribute(pos, i);
          b.fromBufferAttribute(pos, i + 1).sub(a);
          c.fromBufferAttribute(pos, i + 2).sub(a);
          const face = b.cross(c);
          if (face.lengthSq() < 1e-14) continue;
          n.fromBufferAttribute(nor, i)
            .add(c.fromBufferAttribute(nor, i + 1))
            .add(a.fromBufferAttribute(nor, i + 2));
          if (face.dot(n) <= 0) wrong += 1;
        }
        expect(wrong, `${mesh.name}: triangles wound against their normals`).toBe(0);
      }
    });
  });

  it("gives the eleven stations eleven different looks", () => {
    const k = kit();
    expectDistinctLooks(
      Object.fromEntries(STATION_TYPES.map((type) => [type, station(k, type, theme)])),
    );
  });

  it("tops the counter stations at the shared counter height and fills the tile", () => {
    expect(DIMENSIONS.counterTop).toBe(0.62);
    // A ray straight down near the front-right corner, clear of boards, racks, burners and bells.
    const ray = new Raycaster(new Vector3(0.45, 3, 0.45), new Vector3(0, -1, 0));
    for (const type of COUNTER_TOPPED) {
      const model = station(kit(), type, theme);
      model.updateMatrixWorld(true);
      const hit = ray.intersectObject(model, true)[0];
      expect(hit?.point.y, `${type} work surface`).toBeCloseTo(0.62, 4);
      const { box: whole } = measure(model);
      expect([whole.min.x, whole.max.x, whole.min.z, whole.max.z], type).toEqual(
        [-0.5, 0.5, -0.5, 0.5].map((v) => expect.closeTo(v, 3)),
      );
    }
  });
});

describe("station silhouettes", () => {
  it("keep their height rules on every theme", () => {
    for (const theme of LEVEL_THEMES) {
      const k = kit();
      const height = (type: StationType): number => measure(station(k, type, theme)).box.max.y;
      expect(height("crate"), "crate").toBeLessThanOrEqual(0.7);
      expect(height("dirty-return"), "dirty-return").toBeGreaterThanOrEqual(1.0);
      expect(height("dirty-return"), "dirty-return").toBeLessThanOrEqual(1.15);
      expect(height("serving-window"), "serving-window").toBeGreaterThanOrEqual(1.4);
      expect(height("serving-window"), "serving-window").toBeLessThanOrEqual(1.55);
      const trashModel = station(k, "trash", theme);
      const [trashX, trashZ] = halfExtents(trashModel);
      expect(Math.max(trashX, trashZ), "trash half-extent").toBeLessThanOrEqual(0.35 + 1e-3);
      expect(getModelMeta(trashModel)?.footprint, "trash footprint meta").toEqual([
        expect.closeTo(trashX, 2),
        expect.closeTo(trashZ, 2),
      ]);
      expect(height("plate-stack"), "plate rack above bowl rack").toBeGreaterThan(
        height("bowl-stack"),
      );
    }
  });

  it("differ between themes for the counter", () => {
    const k = kit();
    expectDistinctLooks(
      Object.fromEntries(LEVEL_THEMES.map((theme) => [theme, station(k, "counter", theme)])),
    );
  });
});

describe("trash lid", () => {
  /** World point of the lid's front lip, on the side opposite the hinge. */
  const lip = (model: Object3D): Vector3 => {
    model.updateMatrixWorld(true);
    return child(model, "lid").localToWorld(new Vector3(0, 0, 0.68));
  };

  it("is a dynamic node named lid, hinged at the back of the rim, on the model and on a clone", () => {
    const k = kit();
    const original = station(k, "trash");
    for (const model of [original, original.clone(true)]) {
      const lid = child(model, "lid");
      expect(isDynamic(lid)).toBe(true);
      expect(lid.position.toArray()).toEqual([0, 0.585, -0.34]);
      expect(lid.rotation.x).toBeCloseTo(0, 9);
      const shut = lip(model);
      expect(shut.z).toBeCloseTo(0.34, 6);
      lid.rotation.x = -1;
      const open = lip(model);
      expect(open.y).toBeGreaterThan(shut.y + 0.5);
      expect(open.z).toBeLessThan(shut.z - 0.25);
      lid.rotation.x = 0;
    }
  });

  it("stays live in a built level: in the station's handle and in its outline proxy", () => {
    const k = kit();
    const layout = fixtureLayout("starter-kitchen");
    const level = buildLevel(k, layout);
    const id = layout.stations.find((s) => s.type === "trash")?.id ?? 0;
    const lid = child(level.station(id), "lid");
    expect(isDynamic(lid)).toBe(true);
    expect(lid.position.toArray()).toEqual([0, 0.585, -0.34]);
    const outlined = child(level.stationProxy(id), "lid");
    expect(outlined).not.toBe(lid);
    expect(outlined.position.toArray()).toEqual([0, 0.585, -0.34]);
  });

  it("is outlined, and the outline follows it when it opens", () => {
    const k = kit();
    const model = station(k, "trash");
    const highlight = createTargetHighlight(k);
    highlight.setTarget(model);
    const lid = child(model, "lid");
    const source = child(model, "lid-mesh") as Mesh;
    const hullOfLid = (): Mesh | undefined =>
      highlight.root.children
        .filter((c): c is Mesh => c instanceof Mesh && c.visible)
        .find(
          (c) => c.geometry.getAttribute("position") === source.geometry.getAttribute("position"),
        );
    expect(hullOfLid()).toBeDefined();
    lid.rotation.x = -1;
    k.update(1 / 60, null);
    expect(hullOfLid()?.matrixWorld.elements).toEqual(source.matrixWorld.elements);
    expect(hullOfLid()?.matrixWorld.elements[5]).toBeCloseTo(Math.cos(1), 6);
  });
});

describe("crate", () => {
  it("shows its ingredient and shares one template per ingredient", () => {
    const k = kit();
    const egg = k.registry.createSync("station:crate", { ingredient: "egg" });
    const carrot = k.registry.createSync("station:crate", { ingredient: "carrot" });
    expect(measure(egg).signature).not.toBe(measure(carrot).signature);
    const again = k.registry.createSync("station:crate", { ingredient: "egg" });
    expect(measure(again).signature).toBe(measure(egg).signature);
    expect(measure(k.registry.createSync("station:crate")).signature).toBe(
      measure(carrot).signature,
    );
  });

  it("shows a cream cloth between the heap and the planks, whatever the ingredient", () => {
    const k = kit();
    const cream = linearRgb(PALETTE.cream);
    const { heap, cloth, plank } = CRATE;
    // Where the cloth's height cuts the heap.
    const rise = (cloth.y - heap.top + heap.radius * heap.squash) / (heap.radius * heap.squash);
    const edge = heap.radius * Math.sqrt(1 - rise ** 2);
    expect(cloth.cream - edge).toBeGreaterThanOrEqual(0.06);
    expect(cloth.half).toBeLessThanOrEqual((plank.size[0] - 2 * plank.size[2]) / 2 + 1e-9);
    for (const ingredient of INGREDIENT_IDS) {
      const pile = child(k.registry.createSync("station:crate", { ingredient }), "pile-matte");
      const { position, color } = (pile as Mesh).geometry.attributes;
      let corners = 0;
      for (let i = 0; i < (position?.count ?? 0); i += 1) {
        const isCream = cream.every(
          (v, c) => Math.abs((color?.getComponent(i, c) ?? 0) - v) < 1e-3,
        );
        if (isCream && Math.abs((position?.getY(i) ?? 0) - cloth.y) < 1e-6) corners += 1;
      }
      expect(corners, ingredient).toBe(6);
    }
  });

  it("stays within budget and under 0.7 for every ingredient", () => {
    const k = kit();
    for (const ingredient of INGREDIENT_IDS) {
      const crate = k.registry.createSync("station:crate", { ingredient });
      expectWithinBudget(crate, "station");
      expect(measure(crate).box.max.y, ingredient).toBeLessThanOrEqual(0.7);
      expectFitsFootprint(crate, 0.5, 0.5, 0.7);
      const [crateX, crateZ] = halfExtents(crate);
      expect(getModelMeta(crate)?.footprint, `${ingredient} footprint meta`).toEqual([
        expect.closeTo(crateX, 2),
        expect.closeTo(crateZ, 2),
      ]);
    }
  });
});

describe("setHeatActive", () => {
  it("shows and hides the heat of the stove and the grill, and the water of the sink", () => {
    const k = kit();
    for (const [type, name] of [
      ["stove", "heat"],
      ["grill", "heat"],
      ["sink", "water"],
    ] as const) {
      const model = station(k, type);
      const part = child(model, name);
      expect(part.visible, `${type} starts off`).toBe(false);
      setHeatActive(model, true);
      expect(part.visible, `${type} on`).toBe(true);
      setHeatActive(model, false);
      expect(part.visible, `${type} off`).toBe(false);
    }
  });

  it("is a no-op on a station without heat", () => {
    const counter = station(kit(), "counter");
    const before = measure(counter).signature;
    expect(() => setHeatActive(counter, true)).not.toThrow();
    expect(measure(counter).signature).toBe(before);
  });

  it("changes one clone only", () => {
    const k = kit();
    const a = station(k, "stove");
    const b = station(k, "stove");
    setHeatActive(a, true);
    expect(child(a, "heat").visible).toBe(true);
    expect(child(b, "heat").visible).toBe(false);
  });

  it("keeps effects off the outline and water out of the shadow pass", () => {
    const k = kit();
    const water = child(station(k, "sink"), "water");
    expect(water).toBeInstanceOf(Mesh);
    expect((water as Mesh).castShadow).toBe(false);
    expect(water.userData["noOutline"]).toBe(true);
    expect(child(station(k, "stove"), "heat").userData["noOutline"]).toBe(true);
    expect(child(station(k, "grill"), "heat").userData["noOutline"]).toBe(true);
  });
});

describe("stacks on stations", () => {
  const count = (root: Object3D, name: string): number => {
    const mesh = child(root, name);
    if (!(mesh instanceof InstancedMesh)) throw new Error(`${name} is not instanced`);
    return mesh.count;
  };

  it("start with 4 plates, 3 bowls, and empty sink and dirty return", () => {
    const k = kit();
    expect(count(station(k, "plate-stack"), "stack-plate")).toBe(4);
    expect(count(station(k, "bowl-stack"), "stack-bowl")).toBe(3);
    expect(child(station(k, "sink"), "stack-plate").visible).toBe(false);
    expect(child(station(k, "dirty-return"), "stack-bowl").visible).toBe(false);
  });

  it("follow setStackCounts, one clone at a time", () => {
    const k = kit();
    const a = station(k, "plate-stack");
    const b = station(k, "plate-stack");
    setStackCounts(a, { plates: 3, bowls: 0 });
    expect(count(a, "stack-plate")).toBe(3);
    expect(count(b, "stack-plate")).toBe(4);
    const sink = station(k, "sink");
    setStackCounts(sink, { plates: 2, bowls: 1 });
    expect(count(sink, "stack-plate")).toBe(2);
    expect(count(sink, "stack-bowl")).toBe(1);
    expect(count(station(k, "sink"), "stack-plate")).toBe(0);
  });

  it("keep a full dirty return and a full sink within the static and stack budgets", () => {
    const k = kit();
    const dirty = station(k, "dirty-return");
    setStackCounts(dirty, { plates: 10, bowls: 8 });
    const sink = station(k, "sink");
    setStackCounts(sink, { plates: 6, bowls: 4 });
    setHeatActive(sink, true);
    // Static meshes (no `stack-` prefix) have the station budget; the live stack meshes are budgeted separately.
    for (const [name, model] of [
      ["dirty return", dirty],
      ["sink", sink],
    ] as const) {
      const all = meshes(model);
      const only = (stackMeshes: boolean): ReturnType<typeof measure> => {
        const was = all.map((m) => m.visible);
        all.forEach((m) => {
          m.visible = m.visible && m.name.startsWith("stack-") === stackMeshes;
        });
        const result = measure(model);
        all.forEach((m, i) => {
          m.visible = was[i] ?? true;
        });
        return result;
      };
      const statics = only(false);
      const stacks = only(true);
      expect(statics.triangles, `${name} static triangles`).toBeLessThanOrEqual(3500);
      expect(statics.drawCalls, `${name} static draw calls`).toBeLessThanOrEqual(5);
      expect(stacks.triangles, `${name} stack triangles`).toBeLessThanOrEqual(3500);
      expect(stacks.drawCalls, `${name} stack draw calls`).toBeLessThanOrEqual(4);
    }
  });
});

describe("icons", () => {
  const typesWithIcons = STATION_TYPES.filter((type) => STATION_ICON_OUTLINES[type] !== null);

  it("give nine station types an outline, and none to the counter and the crate", () => {
    expect(typesWithIcons).toHaveLength(9);
    expect(STATION_ICON_OUTLINES.counter).toBeNull();
    expect(STATION_ICON_OUTLINES.crate).toBeNull();
  });

  it("are simple polygons normalised to [-0.5, 0.5]", () => {
    for (const type of typesWithIcons) {
      const outline = STATION_ICON_OUTLINES[type] ?? [];
      expect(outline.length, type).toBeGreaterThanOrEqual(3);
      const xs = outline.map(([x]) => x);
      const ys = outline.map(([, y]) => y);
      const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      expect(span, `${type} span`).toBeCloseTo(1, 3);
      for (const v of [...xs, ...ys]) expect(Math.abs(v), type).toBeLessThanOrEqual(0.5 + 1e-4);
      expect(selfIntersections(outline), `${type} self-intersects`).toBe(0);
    }
  });

  it("are distinct shapes", () => {
    const shapes = new Set(
      typesWithIcons.map((type) => JSON.stringify(STATION_ICON_OUTLINES[type])),
    );
    expect(shapes.size).toBe(typesWithIcons.length);
  });

  it("sit on one icon mesh per station that has an outline, on every theme", () => {
    for (const theme of LEVEL_THEMES) {
      const k = kit();
      for (const type of STATION_TYPES) {
        const icons = meshes(station(k, type, theme)).filter((m) => m.name === "icon");
        expect(icons.length, `${theme} ${type}`).toBe(STATION_ICON_OUTLINES[type] === null ? 0 : 1);
      }
    }
  });

  it("stand proud of the face they are on, facing the front", () => {
    const k = kit();
    for (const type of typesWithIcons) {
      const model = station(k, type);
      const icon = child(model, "icon");
      const box = new Box3().setFromObject(icon, true);
      // The serving window's star is on the header, the others on the body front.
      const front = type === "serving-window" ? -0.39 : type === "trash" ? 0.3 : 0.46;
      expect(box.max.z, type).toBeGreaterThan(front);
    }
  });
});

describe("sources", () => {
  it("hold no colour literal and no Math.random", () => {
    const files = import.meta.glob("./*.ts", { query: "?raw", import: "default", eager: true });
    const sources = Object.entries(files).filter(([name]) => !name.endsWith(".test.ts"));
    expect(sources.length).toBeGreaterThanOrEqual(14);
    for (const [name, source] of sources) {
      expect(String(source), name).not.toMatch(/0x[0-9a-fA-F]{3,8}/);
      expect(String(source), name).not.toMatch(/["'`]#[0-9a-fA-F]{3,8}\b/);
      expect(String(source), name).not.toMatch(/rgba?\(/);
      expect(String(source), name).not.toMatch(/Math\.random/);
    }
  });
});

/** Proper crossings between non-adjacent edges of a closed polygon. */
function selfIntersections(points: readonly (readonly [number, number])[]): number {
  const n = points.length;
  const at = (i: number): readonly [number, number] =>
    points[((i % n) + n) % n] as readonly [number, number];
  const cross = (
    o: readonly [number, number],
    a: readonly [number, number],
    b: readonly [number, number],
  ): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  let found = 0;
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 2; j < n; j += 1) {
      if (i === 0 && j === n - 1) continue;
      const [p, q, r, s] = [at(i), at(i + 1), at(j), at(j + 1)];
      const d1 = cross(r, s, p);
      const d2 = cross(r, s, q);
      const d3 = cross(p, q, r);
      const d4 = cross(p, q, s);
      if (d1 * d2 < 0 && d3 * d4 < 0) found += 1;
    }
  }
  return found;
}
