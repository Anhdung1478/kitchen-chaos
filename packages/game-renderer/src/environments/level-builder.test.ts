import {
  BoxGeometry,
  Color,
  DataTexture,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Points,
  Raycaster,
  Vector3,
  type BufferAttribute,
  type BufferGeometry,
  type Material,
  type Object3D,
} from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getStackCounts, setStackCounts } from "../cookware/stacks";
import { triangleCount } from "../geometry";
import { LEVEL_THEMES, type StationType } from "../keys";
import { createRendererKit, type RendererKit } from "../kit";
import { getModelMeta, isDynamic, markDynamic } from "../meta";
import { setHeatActive } from "../stations/heat";
import { floorGeometry, THEME_SHAPES } from "../stations/tiles";
import { captureConsole } from "../testing/model-assertions";
import type { LevelLayout } from "../types";
import { layoutFromAscii } from "./ascii-layout";
import { expectEnvRespectsGrid } from "./env-guard";
import { facingYaw, inferFacing } from "./facing";
import { fixtureLayoutOf, LEVEL_FIXTURES } from "./fixtures";
import { buildLevel, tileToWorld, type LevelView } from "./level-builder";
import { findWaterPlanes, markWaterPlane } from "./water-plane";

const kits: RendererKit[] = [];
function kit(): RendererKit {
  const k = createRendererKit();
  kits.push(k);
  return k;
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const layoutOf = fixtureLayoutOf;

/** Visible draw calls under `object`. */
function drawCalls(object: Object3D): number {
  let n = 0;
  const walk = (o: Object3D): void => {
    if (!o.visible) return;
    if (o instanceof Mesh && !(o instanceof InstancedMesh && o.count === 0)) n += 1;
    for (const child of o.children) walk(child);
  };
  walk(object);
  return n;
}

const stationOf = (layout: LevelLayout, type: StationType, index = 0): number => {
  const found = layout.stations.filter((s) => s.type === type)[index];
  if (found === undefined) throw new Error(`no ${type}`);
  return found.id;
};

const staticGroup = (level: LevelView): Group => {
  const group = level.root.getObjectByName("static");
  if (!(group instanceof Group)) throw new Error("no static group");
  return group;
};

const floorOf = (level: LevelView): Mesh => {
  const floor = level.root.getObjectByName("floor");
  if (!(floor instanceof Mesh)) throw new Error("no floor");
  return floor as Mesh;
};

describe("tileToWorld", () => {
  it("is the centre of the cell at floor height", () => {
    expect(tileToWorld(5, 4).toArray()).toEqual([5.5, 0, 4.5]);
    const out = new Vector3();
    expect(tileToWorld(0, 0, out)).toBe(out);
    expect(out.toArray()).toEqual([0.5, 0, 0.5]);
  });
});

describe.each(LEVEL_THEMES)("buildLevel %s", (id) => {
  it("stays within the static budget (24 draw calls, 180,000 triangles), silently", () => {
    const k = kit();
    const console = captureConsole();
    let level: LevelView;
    try {
      level = buildLevel(k, layoutOf(id));
    } finally {
      console.restore();
    }
    expect(console.warnings).toEqual([]);
    expect(level.stats.drawCalls).toBeLessThanOrEqual(24);
    expect(level.stats.triangles).toBeLessThanOrEqual(180_000);
    const envLive = level.root.getObjectByName("env-live");
    if (envLive === undefined) throw new Error("no env-live group");
    // The floating restaurant's water plane is budgeted on its own and left out of the stats.
    // At most one water plane per level: none on the ground, one on the water, sky and lava may have one.
    const planes = findWaterPlanes(level.root);
    const around = THEME_SHAPES[id].surroundings;
    expect(planes.length).toBeLessThanOrEqual(around === "ground" ? 0 : 1);
    if (around === "water") expect(planes.length).toBe(1);
    const water = planes[0];
    if (water !== undefined) expect(water.parent).toBe(envLive);
    const waterCalls = water === undefined ? 0 : 1;
    const waterTriangles = water === undefined ? 0 : triangleCount(water.geometry);
    // Every old kitchen has lamps: two calls for all their light. The test kitchen has none, and a new theme may
    // have them.
    const pools = level.root.getObjectByName("light-pools")?.children.length ?? 0;
    if (["starter-kitchen", "night-market", "floating-restaurant"].includes(id))
      expect(pools).toBe(2);
    else expect(id === "test-kitchen" ? [0] : [0, 2]).toContain(pools);
    expect(level.stats.drawCalls).toBe(
      drawCalls(staticGroup(level)) + 1 + drawCalls(envLive) - waterCalls + pools,
    );
    expect(level.stats.triangles).toBe(
      triangleCount(staticGroup(level)) +
        triangleCount(envLive) -
        waterTriangles +
        triangleCount(floorOf(level)),
    );
  });

  it("keeps dynamic parts live: each station handle draws little at rest, nothing dynamic is merged", () => {
    const k = kit();
    const layout = layoutOf(id);
    const level = buildLevel(k, layout);
    for (const s of layout.stations) {
      const handle = level.station(s.id);
      expect(drawCalls(handle), `${s.type} ${s.id}`).toBeLessThanOrEqual(4);
      handle.traverse((o) => {
        if (o !== handle && o instanceof Mesh) {
          let marked = false;
          for (let p: Object3D | null = o; p !== null && p !== handle; p = p.parent)
            marked ||= isDynamic(p);
          expect(marked, `${s.type} ${s.id}: ${o.name}`).toBe(true);
        }
      });
    }
    staticGroup(level).traverse((o) => {
      expect(o instanceof InstancedMesh).toBe(false);
      expect(isDynamic(o)).toBe(false);
    });
  });

  it("resolves every station id with station() and stationProxy(), with the station's transform and meta", () => {
    const k = kit();
    const layout = layoutOf(id);
    const level = buildLevel(k, layout);
    level.root.updateMatrixWorld(true);
    for (const s of layout.stations) {
      const handle = level.station(s.id);
      expect(getModelMeta(handle)?.key).toBe(`station:${s.type}`);
      expect(handle.position.toArray()).toEqual(tileToWorld(s.x, s.y).toArray());
      expect(handle.rotation.y).toBeCloseTo(facingYaw(inferFacing(layout, s.x, s.y)), 6);
      const proxy = level.stationProxy(s.id);
      expect(level.stationProxy(s.id)).toBe(proxy);
      expect(proxy.parent).toBeNull();
      expect(proxy.matrixAutoUpdate).toBe(false);
      expect(proxy.matrixWorld.equals(handle.matrixWorld)).toBe(true);
      expect(getModelMeta(proxy)?.key).toBe(`station:${s.type}`);
      expect(triangleCount(proxy)).toBeGreaterThan(triangleCount(handle));
    }
    expect(() => level.station(9999)).toThrow(/station 9999/);
    expect(() => level.stationProxy(9999)).toThrow(/station 9999/);
  });

  it("is deterministic", () => {
    const k = kit();
    const a = staticGroup(buildLevel(k, layoutOf(id)));
    const b = staticGroup(buildLevel(k, layoutOf(id)));
    expect(a.children.length).toBe(b.children.length);
    a.children.forEach((child, i) => {
      const ga = (child as Mesh).geometry;
      const gb = (b.children[i] as Mesh).geometry;
      expect(Array.from(ga.getAttribute("position").array)).toEqual(
        Array.from(gb.getAttribute("position").array),
      );
    });
  });
});

describe("buildLevel layers", () => {
  /** The kind of tile the floor shows on each cell, "" where it has none: found by the corners of both kinds. */
  const tilesOf = (level: LevelView, layout: LevelLayout, k: RendererKit): string[] => {
    const cornersOf = (geometry: BufferGeometry, x: number, y: number): string[] => {
      const p = new Vector3();
      const colour = new Color();
      const at = geometry.getAttribute("position");
      const paint = geometry.getAttribute("color");
      return Array.from({ length: at.count }, (_, i) => {
        p.fromBufferAttribute(at, i);
        colour.fromBufferAttribute(paint as BufferAttribute, i);
        return [p.x + x, p.y, p.z + y, colour.r, colour.g, colour.b]
          .map((v) => (Math.round(v * 1000) / 1000 + 0).toFixed(3))
          .join();
      });
    };
    const laid = new Set(cornersOf(floorOf(level).geometry, 0, 0));
    return layout.tiles.map((_, i) => {
      const [x, y] = [(i % layout.width) + 0.5, Math.floor(i / layout.width) + 0.5];
      const kinds = [false, true].filter((alternate) =>
        cornersOf(floorGeometry(k, layout.theme, alternate), x, y).every((c) => laid.has(c)),
      );
      expect(kinds.length).toBeLessThanOrEqual(1);
      return kinds.map((alternate) => (alternate ? "B" : "A")).join("");
    });
  };

  it.each(["starter-kitchen", "floating-restaurant"] as const)(
    "%s: lays a checker floor in one mesh over floor and station cells, on a deck under the walls too",
    (theme) => {
      const k = kit();
      const layout = layoutOf(theme);
      const level = buildLevel(k, layout);
      const floor = floorOf(level);
      expect(floor.receiveShadow).toBe(true);
      // It would darken itself.
      expect(floor.castShadow).toBe(false);
      const covered = layout.tiles.map(
        (t) => t === "floor" || (theme === "floating-restaurant" && t === "wall"),
      );
      expect(tilesOf(level, layout, k)).toEqual(
        covered.map((yes, i) =>
          yes ? (((i % layout.width) + Math.floor(i / layout.width)) % 2 === 0 ? "A" : "B") : "",
        ),
      );
      const count = (kind: number): number =>
        covered.filter(
          (yes, i) => yes && ((i % layout.width) + Math.floor(i / layout.width)) % 2 === kind,
        ).length;
      expect(triangleCount(floor)).toBe(
        count(0) * triangleCount(floorGeometry(k, theme, false)) +
          count(1) * triangleCount(floorGeometry(k, theme, true)),
      );
    },
  );

  it("builds walls tall at the back, middling at the sides, low at the front", () => {
    const k = kit();
    // An empty environment, so only the walls stand near the edges.
    k.registry.register("env:starter-kitchen", () => new Group(), { replace: true, mode: "fresh" });
    const layout = layoutOf("starter-kitchen");
    const level = buildLevel(k, layout);
    let back = 0;
    let side = 0;
    let front = 0;
    const v = new Vector3();
    for (const child of staticGroup(level).children) {
      const pos = (child as Mesh).geometry.getAttribute("position");
      for (let i = 0; i < pos.count; i += 1) {
        v.fromBufferAttribute(pos, i);
        if (v.z < 1 - 0.05) back = Math.max(back, v.y);
        else if (v.z > layout.height - 1 + 0.05) front = Math.max(front, v.y);
        else if (
          v.z > 1.05 &&
          v.z < layout.height - 1.05 &&
          (v.x < 1 - 0.05 || v.x > layout.width - 1 + 0.05)
        )
          side = Math.max(side, v.y);
      }
    }
    expect(back).toBeCloseTo(1.3, 3);
    expect(side).toBeCloseTo(0.9, 3);
    expect(front).toBeCloseTo(0.28, 3);
  });

  it("keeps the front railing low where a deck of the floating restaurant ends before the last row", () => {
    // The left deck ends at row 3; its side columns keep their height.
    const rows = ["####~~~", "#..#~~~", "#..#~~~", "####~##", "~~~~#.#", "~~~~###"];
    const level = buildLevel(kit(), layoutFromAscii("floating-restaurant", rows, {}));
    const highest = (x: number, y: number): number => {
      let top = 0;
      const v = new Vector3();
      for (const child of staticGroup(level).children) {
        const pos = (child as Mesh).geometry.getAttribute("position");
        for (let i = 0; i < pos.count; i += 1) {
          v.fromBufferAttribute(pos, i);
          if (Math.floor(v.x) === x && Math.floor(v.z) === y) top = Math.max(top, v.y);
        }
      }
      return top;
    };
    for (const x of [0, 1, 2, 3]) expect(highest(x, 3), `front ${x}`).toBeCloseTo(0.28, 3);
    for (const y of [1, 2]) expect(highest(3, y), `side ${y}`).toBeCloseTo(0.55, 3);
    expect(highest(1, 0)).toBeCloseTo(0.55, 3);
  });

  it("bounds the grid: 1.3 high, 0.55 on the floating restaurant", () => {
    const k = kit();
    const starter = buildLevel(k, layoutOf("starter-kitchen"));
    expect(starter.bounds.min.toArray()).toEqual([0, 0, 0]);
    expect(starter.bounds.max.toArray()).toEqual([14, 1.3, 10]);
    const floating = buildLevel(k, layoutOf("floating-restaurant"));
    expect(floating.bounds.max.toArray()).toEqual([17, 0.55, 10]);
  });

  it("honours an explicit facing", () => {
    const k = kit();
    const base = layoutOf("starter-kitchen");
    const target = base.stations.find((s) => s.x === 5 && s.y === 4);
    if (target === undefined) throw new Error("no counter at (5,4)");
    const layout: LevelLayout = {
      ...base,
      stations: base.stations.map((s) => (s.id === target.id ? { ...s, facing: 2 } : s)),
    };
    const level = buildLevel(k, layout);
    expect(level.station(target.id).rotation.y).toBeCloseTo(Math.PI, 6);
  });
});

describe("buildLevel anchors and dynamic parts", () => {
  it("puts the item anchor of the counter at (5,4) at (5.5, 0.62, 4.5) and its ring above", () => {
    const k = kit();
    const layout = layoutOf("starter-kitchen");
    const counter = layout.stations.find((s) => s.x === 5 && s.y === 4);
    expect(counter?.type).toBe("counter");
    const level = buildLevel(k, layout);
    const anchor = level.itemAnchor(counter?.id ?? 0);
    expect(anchor.distanceTo(new Vector3(5.5, 0.62, 4.5))).toBeLessThan(0.001);
    const out = new Vector3();
    expect(level.ringAnchor(counter?.id ?? 0, out)).toBe(out);
    expect(out.distanceTo(new Vector3(5.5, 1.15, 4.5))).toBeLessThan(0.001);
  });

  it("rotates offset anchors with the station: board (1,4) east, serving window (6,1) south and north", () => {
    const k = kit();
    const layout = layoutOf("starter-kitchen");
    const level = buildLevel(k, layout);
    const at = (x: number, y: number): number => {
      const s = layout.stations.find((st) => st.x === x && st.y === y);
      if (s === undefined) throw new Error(`no station at (${x}, ${y})`);
      return s.id;
    };
    const board = at(1, 4);
    expect(level.station(board).rotation.y).toBeCloseTo(Math.PI / 2, 6);
    expect(level.itemAnchor(board).distanceTo(new Vector3(1.5, 0.66, 4.54))).toBeLessThan(0.001);
    const hatch = at(6, 1);
    expect(level.station(hatch).rotation.y).toBeCloseTo(0, 6);
    expect(level.itemAnchor(hatch).distanceTo(new Vector3(6.5, 0.62, 1.58))).toBeLessThan(0.001);
    expect(level.ringAnchor(hatch).distanceTo(new Vector3(6.5, 1.15, 1.7))).toBeLessThan(0.001);
    const facingNorth: LevelLayout = {
      ...layout,
      stations: layout.stations.map((s) => (s.id === hatch ? { ...s, facing: 2 } : s)),
    };
    const turned = buildLevel(k, facingNorth);
    expect(turned.itemAnchor(hatch).distanceTo(new Vector3(6.5, 0.62, 1.42))).toBeLessThan(0.001);
  });

  it("follows the root's transform", () => {
    const k = kit();
    const layout = layoutOf("starter-kitchen");
    const level = buildLevel(k, layout);
    level.root.position.set(-7, 0, -5);
    const counter = layout.stations.find((s) => s.x === 5 && s.y === 4);
    expect(
      level.itemAnchor(counter?.id ?? 0).distanceTo(new Vector3(-1.5, 0.62, -0.5)),
    ).toBeLessThan(0.001);
  });

  it("drives the plate stack and the stove heat through the station handles", () => {
    const k = kit();
    const layout = layoutOf("starter-kitchen");
    const level = buildLevel(k, layout);
    const plates = level.station(stationOf(layout, "plate-stack"));
    expect(getStackCounts(plates)).toEqual({ plates: 4, bowls: 0 });
    setStackCounts(plates, { plates: 2, bowls: 0 });
    expect(getStackCounts(plates)).toEqual({ plates: 2, bowls: 0 });
    const stove = level.station(stationOf(layout, "stove"));
    const heat = stove.getObjectByName("heat");
    expect(heat?.visible).toBe(false);
    setHeatActive(stove, true);
    expect(heat?.visible).toBe(true);
  });

  it("moves the floating restaurant's planks with setGangplank; a no-op elsewhere", () => {
    const k = kit();
    const level = buildLevel(k, layoutOf("floating-restaurant"));
    const gangplank = level.root.getObjectByName("tile:gangplank");
    const plank = gangplank?.getObjectByName("plank");
    expect(plank).toBeDefined();
    expect(gangplank?.position.toArray()).toEqual([8.5, 0, 5.5]);
    expect(plank?.position.x).toBe(0);
    level.setGangplank(0.5, false);
    expect(plank?.position.x).toBeCloseTo(0.49, 6);
    // Its posts always stand there and are part of the scenery.
    expect(gangplank?.getObjectByName("frame")).toBeUndefined();
    const down = new Raycaster(new Vector3(8.04, 5, 5.04), new Vector3(0, -1, 0));
    level.root.updateMatrixWorld(true);
    expect(down.intersectObject(staticGroup(level))[0]?.point.y).toBeGreaterThan(0.1);
    expect(() => buildLevel(k, layoutOf("starter-kitchen")).setGangplank(0, true)).not.toThrow();
  });
});

describe("buildLevel road, gates and planks", () => {
  /** The tile models a level asks for, with how each is turned. */
  const tilesOf = (layout: LevelLayout): { key: string; yaw: number; x: number; z: number }[] => {
    const k = kit();
    const create = vi.spyOn(k.registry, "createSync");
    buildLevel(k, layout);
    return create.mock.calls.flatMap(([key], i) => {
      const made = create.mock.results[i]?.value as Object3D;
      return /^tile:(road|gate|plank)$/.test(key)
        ? [{ key, yaw: made.rotation.y, x: made.position.x, z: made.position.z }]
        : [];
    });
  };
  const count = (tiles: readonly { key: string }[], key: string): number =>
    tiles.filter((t) => t.key === key).length;

  it("draws each road cell, road in the gates at a lane's ends and a gate in the others", () => {
    const tiles = tilesOf(layoutOf("busy-street"));
    // Two lanes of 15 road cells and 2 gates each; a walkers' gate in the back and the front wall, two at the pavement.
    expect(count(tiles, "tile:road")).toBe(2 * 17);
    expect(count(tiles, "tile:gate")).toBe(4);
    expect(tiles.find((t) => t.key === "tile:gate" && t.x === 0.5)?.yaw).toBeCloseTo(Math.PI / 2);
  });

  it("turns the road of a lane along y", () => {
    const layout = layoutFromAscii(
      "busy-street",
      ["#H#", "#:#", "#H#"],
      {},
      {
        lanes: [{ axis: "y", at: 1, direction: 1, vehicle: "van" }],
      },
    );
    const tiles = tilesOf(layout);
    expect(tiles.map((t) => [t.key, t.yaw])).toEqual([
      ["tile:road", Math.PI / 2],
      ["tile:road", Math.PI / 2],
      ["tile:road", Math.PI / 2],
    ]);
  });

  it("draws each plank cell, and no water quad where the environment draws the drop", () => {
    const layout = layoutOf("sky-balloons");
    const tiles = tilesOf(layout);
    expect(count(tiles, "tile:plank")).toBe(layout.tiles.filter((t) => t === "plank").length);
    const k = kit();
    const create = vi.spyOn(k.registry, "createSync");
    buildLevel(k, layout);
    expect(create.mock.calls.filter(([key]) => key === "tile:water")).toHaveLength(0);
  });
});

/** FNV-1a over text. */
function hashOf(parts: readonly string[]): string {
  let h = 0x811c9dc5;
  for (const part of parts) {
    for (let i = 0; i < part.length; i += 1) h = Math.imul(h ^ part.charCodeAt(i), 0x01000193);
    h = Math.imul(h ^ 59, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** To four decimals, so that the last bits of a sine do not count. */
const numbers = (values: ArrayLike<number>): string =>
  Array.from(values, (v) => Math.round(v * 1e4)).join();

const colour = (value: unknown): string => (value instanceof Color ? numbers(value.toArray()) : "");

/** A material by what it shows: its kind, colours and switches, and a shader's uniforms. */
function lookOf(material: Material): string {
  const m = material as Material & Partial<Record<string, unknown>>;
  const fields = ["color", "emissive"].map((key) => colour(m[key]));
  const settings = ["roughness", "metalness", "emissiveIntensity"].map((key) => String(m[key]));
  const uniforms = Object.entries((m["uniforms"] ?? {}) as Record<string, { value: unknown }>).map(
    ([key, { value }]) => {
      if (value instanceof Color) return `${key}=${colour(value)}`;
      if (typeof value === "number") return `${key}=${numbers([value])}`;
      if (value instanceof DataTexture) return `${key}=${numbers(value.image.data ?? [])}`;
      const vector = value as { toArray?: () => number[] };
      return `${key}=${vector.toArray ? numbers(vector.toArray()) : ""}`;
    },
  );
  return [
    m.type,
    m.name,
    m.vertexColors,
    m.transparent,
    numbers([m.opacity]),
    m.blending,
    m.depthWrite,
    m.side,
    m.toneMapped,
    ...fields,
    ...settings,
    ...uniforms,
  ].join("|");
}

/** Everything a kitchen is drawn from: where each thing stands, its geometry and its material. */
function lookOfLevel(level: LevelView): string {
  const parts: string[] = [];
  level.root.updateMatrixWorld(true);
  level.root.traverse((o) => {
    parts.push(`${o.visible} ${o.castShadow} ${o.receiveShadow}`, numbers(o.matrixWorld.elements));
    if (o instanceof InstancedMesh) {
      parts.push(String(o.count), numbers(o.instanceMatrix.array));
      if (o.instanceColor !== null) parts.push(numbers(o.instanceColor.array));
    }
    if (!(o instanceof Mesh) && !(o instanceof Points)) return;
    const geometry = o.geometry as BufferGeometry;
    for (const name of Object.keys(geometry.attributes).sort()) {
      parts.push(name, numbers(geometry.getAttribute(name).array));
    }
    if (geometry.index !== null) parts.push(numbers(geometry.index.array));
    for (const material of [o.material].flat() as Material[]) parts.push(lookOf(material));
  });
  return hashOf(parts);
}

describe("buildLevel of the old kitchens", () => {
  // Measured with taller piles of dishes and a higher faucet. A change here is a change of their look:
  // only a task that means to change one of these kitchens may write new numbers.
  it.each([
    ["starter-kitchen", 7, 77_619, "24744e58"],
    ["night-market", 13, 91_672, "04bcf7b7"],
    ["floating-restaurant", 11, 119_813, "d7927cfc"],
    ["test-kitchen", 3, 21_373, "ae1e62e9"],
  ] as const)("%s looks as before", (theme, drawCalls_, triangles, hash) => {
    const level = buildLevel(kit(), layoutOf(theme));
    expect(level.stats).toEqual({ drawCalls: drawCalls_, triangles });
    expect(lookOfLevel(level)).toBe(hash);
  });
});

describe("buildLevel environment", () => {
  it("passes the layout to env:<level>, merges its static meshes and keeps its dynamic children live", () => {
    const k = kit();
    const layout = layoutOf("test-kitchen");
    const factory = vi.fn((ctx: { kit: RendererKit; variant: { layout: LevelLayout | null } }) => {
      const env = new Group();
      const backdrop = new Mesh(
        k.geometries.get("test|env-box", () => new BoxGeometry(1, 1, 1)),
        ctx.kit.materials.satin,
      );
      backdrop.position.set(-3, 0.5, 2);
      env.add(backdrop);
      const lamp = new Mesh(
        k.geometries.get("test|env-lamp", () => new BoxGeometry(0.2, 0.2, 0.2)),
        ctx.kit.materials.unlit,
      );
      lamp.name = "lamp";
      lamp.position.set(4, 2, -1);
      markDynamic(lamp);
      env.add(lamp);
      return env;
    });
    k.registry.register("env:test-kitchen", factory, { replace: true, mode: "fresh" });
    const level = buildLevel(k, layout);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(factory.mock.calls[0]?.[0].variant.layout).toBe(layout);
    const lamp = level.root.getObjectByName("lamp");
    expect(lamp).toBeDefined();
    level.root.updateMatrixWorld(true);
    expect(
      new Vector3().setFromMatrixPosition(lamp?.matrixWorld ?? new Matrix4()).toArray(),
    ).toEqual([4, 2, -1]);
    const satin = staticGroup(level).children.find(
      (c) => (c as Mesh).material === k.materials.satin,
    ) as Mesh;
    const box = satin.geometry.boundingBox;
    expect(box?.min.x).toBeCloseTo(-3.5, 5);
  });
});

describe("buildLevel environment stats", () => {
  it("counts the environment's live scenery (an InstancedMesh) in stats", () => {
    const k = kit();
    const layout = layoutOf("test-kitchen");
    k.registry.register("env:test-kitchen", () => new Group(), { replace: true, mode: "fresh" });
    const bare = buildLevel(k, layout).stats;
    const geometry = k.geometries.get("test|env-instanced", () => new BoxGeometry(0.2, 0.2, 0.2));
    k.registry.register(
      "env:test-kitchen",
      (ctx) => {
        const env = new Group();
        const bulbs = new InstancedMesh(geometry, ctx.kit.materials.unlit, 5);
        for (let i = 0; i < 5; i += 1)
          bulbs.setMatrixAt(i, new Matrix4().makeTranslation(i, 2, -1));
        env.add(bulbs);
        return env;
      },
      { replace: true, mode: "fresh" },
    );
    const level = buildLevel(k, layout);
    expect(level.root.getObjectByName("env-live")?.children).toHaveLength(1);
    expect(level.stats.drawCalls).toBe(bare.drawCalls + 1);
    expect(level.stats.triangles).toBe(bare.triangles + 5 * triangleCount(geometry));
  });

  it("leaves out only the one marked water mesh: not a namesake, not the mesh's children", () => {
    const k = kit();
    const layout = layoutOf("test-kitchen");
    k.registry.register("env:test-kitchen", () => new Group(), { replace: true, mode: "fresh" });
    const bare = buildLevel(k, layout).stats;
    const box = k.geometries.get("test|env-water-box", () => new BoxGeometry(0.2, 0.2, 0.2));
    const quad = k.geometries.get("test|env-water-quad", () => new PlaneGeometry(0.2, 0.2));
    k.registry.register(
      "env:test-kitchen",
      (ctx) => {
        const env = new Group();
        // Named like the water but not marked: counted.
        const namesake = new Mesh(box, ctx.kit.materials.unlit);
        namesake.name = "env-water";
        markDynamic(namesake);
        // Marked: left out; its child is not the water and is counted.
        const water = new Mesh(quad, ctx.kit.materials.unlit);
        water.add(new Mesh(quad, ctx.kit.materials.unlit));
        markWaterPlane(water);
        markDynamic(water);
        env.add(namesake, water);
        return env;
      },
      { replace: true, mode: "fresh" },
    );
    const level = buildLevel(k, layout);
    expect(findWaterPlanes(level.root)).toHaveLength(1);
    expect(level.stats.drawCalls).toBe(bare.drawCalls + 2);
    expect(level.stats.triangles).toBe(bare.triangles + triangleCount(box) + triangleCount(quad));
  });
});

describe("LevelView.dispose", () => {
  it("disposes the merged geometries once, removes the root and un-tracks itself", () => {
    const k = kit();
    const untracks: ReturnType<typeof vi.fn>[] = [];
    const own = k.own.bind(k);
    vi.spyOn(k, "own").mockImplementation((resource) => {
      const untrack = vi.fn(own(resource));
      untracks.push(untrack);
      return untrack;
    });
    const level = buildLevel(k, layoutOf("starter-kitchen"));
    const scene = new Group();
    scene.add(level.root);
    const disposed = new Map<BufferGeometry, number>();
    const merged = staticGroup(level).children.map((c) => (c as Mesh).geometry);
    for (const g of merged)
      g.addEventListener("dispose", () => disposed.set(g, (disposed.get(g) ?? 0) + 1));
    level.dispose();
    expect(level.root.parent).toBeNull();
    // The level itself and the light of its lamps.
    expect(untracks).toHaveLength(2);
    for (const untrack of untracks) expect(untrack).toHaveBeenCalledTimes(1);
    for (const g of merged) expect(disposed.get(g)).toBe(1);
    level.dispose();
    k.dispose();
    for (const g of merged) expect(disposed.get(g)).toBe(1);
  });

  it("is disposed by kit.dispose() when the caller never disposes it", () => {
    const k = kit();
    const level = buildLevel(k, layoutOf("test-kitchen"));
    const g = (staticGroup(level).children[0] as Mesh).geometry;
    let count = 0;
    g.addEventListener("dispose", () => (count += 1));
    k.dispose();
    expect(count).toBe(1);
  });
});

describe("expectEnvRespectsGrid", () => {
  const layout = layoutOf("starter-kitchen");
  const box = (k: RendererKit, x: number, y: number, z: number): Mesh => {
    const mesh = new Mesh(
      k.geometries.get("test|unit", () => new BoxGeometry(1, 1, 1)),
      k.materials.matte,
    );
    mesh.position.set(x, y, z);
    return mesh;
  };

  it("rejects a 1 x 1 x 1 box standing on a floor cell", () => {
    const k = kit();
    const env = new Group();
    env.add(box(k, 3.5, 0.5, 3.5));
    expect(() => expectEnvRespectsGrid(env, layout)).toThrow(/intrudes on cell \(3, 3\)/);
  });

  it("rejects an instance on a floor cell", () => {
    const k = kit();
    const env = new Group();
    const mesh = new InstancedMesh(
      k.geometries.get("test|unit", () => new BoxGeometry(1, 1, 1)),
      k.materials.matte,
      2,
    );
    mesh.setMatrixAt(0, new Matrix4().makeTranslation(-3, 0.5, 0));
    mesh.setMatrixAt(1, new Matrix4().makeTranslation(5.5, 0.5, 5.5));
    env.add(mesh);
    expect(() => expectEnvRespectsGrid(env, layout)).toThrow(/cell \(5, 5\)/);
  });

  it("accepts meshes outside the grid, over walls only, high above, or flat on the ground", () => {
    const k = kit();
    const env = new Group();
    env.add(box(k, -2, 0.5, 4)); // outside
    env.add(box(k, 0.5, 0.5, 4.5)); // on a wall cell
    env.add(box(k, 6, 2.5, 5)); // above
    const plane = new Mesh(
      k.geometries.get("test|plane", () => new PlaneGeometry(14, 10)),
      k.materials.liquid,
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(7, -0.2, 5);
    env.add(plane);
    expect(() => expectEnvRespectsGrid(env, layout)).not.toThrow();
  });

  it("and so does one with a dish rack beside its sink and dishes in every pile", () => {
    const { rows, crates } = LEVEL_FIXTURES["starter-kitchen"];
    const layout = layoutFromAscii(
      "starter-kitchen",
      rows.map((row) => row.replace("CKC", "RKC")),
      crates,
    );
    expect(layout.stations.filter((s) => s.type === "dish-rack")).toHaveLength(1);
    const level = buildLevel(kit(), layout);
    for (const s of layout.stations) setStackCounts(level.station(s.id), { plates: 3, bowls: 2 });
    expect(lookOfLevel(level)).toBe("808788dd");
  });
});
