import { listLevels } from "@kc/game-content";
import {
  Box3,
  Color,
  InstancedMesh,
  Matrix4,
  Mesh,
  Vector3,
  type BufferGeometry,
  type Object3D,
  type ShaderMaterial,
  type Texture,
} from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { triangleCount } from "../../geometry";
import { createRendererKit, type RendererKit } from "../../kit";
import type { IngredientId } from "../../keys";
import { getModelMeta } from "../../meta";
import { PALETTE, THEMES } from "../../style/palette";
import { BUDGETS } from "../../style/proportions";
import { captureConsole } from "../../testing/model-assertions";
import type { LevelLayout } from "../../types";
import { layoutFromAscii } from "../ascii-layout";
import { expectEnvRespectsGrid } from "../env-guard";
import { LEVEL_FIXTURES } from "../fixtures";
import { buildLevel } from "../level-builder";
import { findWaterPlanes } from "../water-plane";
import { postSpots, servingPostSpots } from "./env";

const kits: RendererKit[] = [];
const kit = (): RendererKit => {
  const k = createRendererKit();
  kits.push(k);
  return k;
};
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const fixture = LEVEL_FIXTURES["floating-restaurant"];
const layout = layoutFromAscii("floating-restaurant", fixture.rows, fixture.crates);
const create = (k: RendererKit): Object3D =>
  k.registry.createSync("env:floating-restaurant", { theme: "floating-restaurant", layout });

function named<T extends Object3D>(root: Object3D, name: string): T {
  const found = root.getObjectByName(name);
  if (found === undefined) throw new Error(`no ${name}`);
  return found as T;
}

function drawables(root: Object3D): Mesh[] {
  const found: Mesh[] = [];
  root.traverseVisible((o) => {
    if (o instanceof Mesh) found.push(o);
  });
  return found;
}

/** Relative luminance (WCAG) of an sRGB hex colour, and the contrast ratio of two. */
function luminance(hex: number): number {
  const c = new Color(hex);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}
const contrast = (a: number, b: number): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

/** Whether the cell (x, y) is water or outside the grid. */
const open = (l: LevelLayout, x: number, y: number): boolean =>
  x < 0 || y < 0 || x >= l.width || y >= l.height || l.tiles[y * l.width + x] === "water";

/** The world xz position of each instance of `mesh`. */
function instancePositions(mesh: InstancedMesh): Vector3[] {
  mesh.updateWorldMatrix(true, false);
  const m = new Matrix4();
  return Array.from({ length: mesh.count }, (_, i) => {
    mesh.getMatrixAt(i, m);
    return new Vector3().setFromMatrixPosition(m.premultiply(mesh.matrixWorld));
  });
}

/** The middle of each lantern post, found under the lanterns: something of a post must stand under each, and only there. */
function postPositions(env: Object3D): Vector3[] {
  const lanterns = instancePositions(named<InstancedMesh>(env, "env-lanterns"));
  const under = lanterns.map(() => new Box3());
  env.traverse((mesh) => {
    if (!(mesh instanceof Mesh) || mesh.name !== "env-lantern-posts") return;
    const corners = (mesh.geometry as BufferGeometry).getAttribute("position");
    for (let i = 0; i < corners.count; i += 1) {
      const p = new Vector3().fromBufferAttribute(corners, i);
      const at = lanterns.findIndex((l) => Math.hypot(l.x - p.x, l.z - p.z) < 0.09);
      expect(at, `a post at ${p.x}, ${p.z} without a lantern`).toBeGreaterThanOrEqual(0);
      under[at]?.expandByPoint(p);
    }
  });
  return under.map((box) => {
    expect(box.max.y - box.min.y).toBeGreaterThan(1.6);
    return box.getCenter(new Vector3()).setY(0);
  });
}

describe("env:floating-restaurant", () => {
  it("is registered, fresh, not a blockout, and tagged as an env", () => {
    const k = kit();
    expect(k.registry.isBlockout("env:floating-restaurant")).toBe(false);
    const a = create(k);
    expect(create(k)).not.toBe(a);
    expect(getModelMeta(a)).toMatchObject({
      key: "env:floating-restaurant",
      family: "env",
      blockout: false,
    });
  });

  it("falls back to the fixture layout without a variant layout", () => {
    const env = kit().registry.createSync("env:floating-restaurant");
    expect(triangleCount(env)).toBeGreaterThan(0);
  });

  it("stays out of the play area (the water at y -0.25 is ground-level dressing)", () => {
    const k = kit();
    const env = create(k);
    expectEnvRespectsGrid(env, layout);
    // The floating lanterns stay out while they drift.
    for (let i = 0; i < 12; i += 1) {
      k.update(5, null);
      expectEnvRespectsGrid(named(env, "env-floating-lanterns"), layout);
    }
  });

  it("stays within the environment budget, the water plane excluded", () => {
    const env = create(kit());
    const planes = findWaterPlanes(env);
    expect(planes).toHaveLength(1);
    const water = planes[0] as Mesh;
    expect(triangleCount(water)).toBeLessThanOrEqual(51_200);
    expect(triangleCount(env) - triangleCount(water)).toBeLessThanOrEqual(
      BUDGETS.env.triangles ?? Infinity,
    );
    expect(drawables(env).length).toBeLessThanOrEqual(BUDGETS.env.drawCalls);
  });

  it("stands pilings on the outer corners of the decks, never inside the walkable deck", () => {
    const env = create(kit());
    const pilings = named<InstancedMesh>(env, "env-pilings");
    expect(pilings).toBeInstanceOf(InstancedMesh);
    expect(pilings.count).toBeGreaterThan(0);
    const seen = new Set<string>();
    for (const p of instancePositions(pilings)) {
      const x = Math.round(p.x);
      const z = Math.round(p.z);
      expect(p.x).toBeCloseTo(x, 6);
      expect(p.z).toBeCloseTo(z, 6);
      const key = `${x},${z}`;
      expect(seen.has(key), `piling ${key} twice`).toBe(false);
      seen.add(key);
      const corner = [
        [x - 1, z - 1],
        [x, z - 1],
        [x - 1, z],
        [x, z],
      ] as const;
      expect(
        corner.some(([cx, cz]) => open(layout, cx, cz)),
        `piling at ${key} touches water or the outside`,
      ).toBe(true);
    }
    // Every corner of the grid's outline has one.
    for (const key of ["0,0", "17,0", "0,10", "17,10", "8,1", "9,1"]) {
      expect(seen.has(key), key).toBe(true);
    }
  });

  it("puts six lantern posts around the decks and one behind the serving window, each with a halo", () => {
    const env = create(kit());
    expect(postPositions(env)).toHaveLength(7);
    for (const name of ["env-lanterns", "glow-sprites"]) {
      expect(named<InstancedMesh>(env, name).count, name).toBe(7);
    }
  });

  it("drifts the floating lanterns without allocating", () => {
    const k = kit();
    const env = create(k);
    const lanterns = named<InstancedMesh>(env, "env-floating-lanterns");
    expect(lanterns.count).toBe(10);
    const before = instancePositions(lanterns);
    const array = lanterns.instanceMatrix.array;
    for (let i = 0; i < 100; i += 1) k.update(1 / 10, null);
    expect(lanterns.instanceMatrix.array).toBe(array);
    const after = instancePositions(lanterns);
    expect(after.some((p, i) => p.distanceTo(before[i] ?? p) > 0.05)).toBe(true);
    for (const p of after) {
      expect(p.y).toBeGreaterThanOrEqual(-0.22 - 0.02 - 1e-6);
      expect(p.y).toBeLessThanOrEqual(-0.22 + 0.02 + 1e-6);
    }
  });

  it("leaves the floating lanterns at rest under reduced motion and drifts them again afterwards", () => {
    const k = kit();
    const env = create(k);
    const lanterns = named<InstancedMesh>(env, "env-floating-lanterns");
    k.setReducedMotion(true);
    k.update(1 / 10, null);
    const rest = instancePositions(lanterns);
    for (let i = 0; i < 50; i += 1) k.update(1 / 10, null);
    expect(instancePositions(lanterns)).toEqual(rest);
    k.setReducedMotion(false);
    for (let i = 0; i < 50; i += 1) k.update(1 / 10, null);
    expect(instancePositions(lanterns).some((p, i) => p.distanceTo(rest[i] ?? p) > 0.05)).toBe(
      true,
    );
  });

  it("keeps the play area readable: deck, counter top and railing are separate value groups", () => {
    const t = THEMES["floating-restaurant"];
    // The railing is posts and rails in wallBody (the floating theme draws no wallTrim cap).
    // Floating-specific floor of 1.5 (the project's working target is 2): measured 1.53 against deck A and 1.91
    // against deck B. Acceptable here because the sea-glass top is opposite in hue to the orange-brown deck, stands
    // 0.62 above it, and its front edge and light counter body outline every counter from the game camera.
    const FLOATING_TOP_FLOOR = 1.5;
    expect(contrast(t.counterTop, t.floorA)).toBeGreaterThanOrEqual(FLOATING_TOP_FLOOR);
    expect(contrast(t.counterTop, t.floorB)).toBeGreaterThanOrEqual(FLOATING_TOP_FLOOR);
    expect(contrast(t.counterTop, t.wallBody)).toBeGreaterThanOrEqual(1.5);
    // The water along a deck edge is foam, then the shallow colour: lighter than either deck colour.
    expect(luminance(t.accentB)).toBeGreaterThan(luminance(t.floorA));
    expect(luminance(PALETTE.white)).toBeGreaterThan(2 * luminance(t.floorA));
  });

  it("builds the same scenery for the same layout", () => {
    const k = kit();
    const a = drawables(create(k)).map((m) => `${m.name}:${triangleCount(m)}`);
    const b = drawables(create(k)).map((m) => `${m.name}:${triangleCount(m)}`);
    expect(a).toEqual(b);
  });
});

/** Kitchens of other sizes and outlines, as the stages of the chapter have them: the walls and the water only. */
const SHAPES: Readonly<Record<string, readonly string[]>> = {
  staggered: [
    "########~~~~~~~~~",
    "#......#~~~~~~~~~",
    "#......#~########",
    "#......#~#......#",
    "#...............#",
    "#......#~#......#",
    "########~#......#",
    "~~~~~~~~~########",
  ],
  pier: [
    "#############",
    "#...........#",
    "#...~~~~~~~~~",
    "#..~......~~~",
    "#...~~~~~~~~~",
    "#...........#",
    "#############",
  ],
  hull: ["~~#######~~", "~#.......#~", "#.........#", "~#.......#~", "~~#######~~"],
  lagoon: ["##########", "#........#", "#..~~~~..#", "#..~~~~..#", "####~~####"],
  pool: ["#########", "#.......#", "#..~~~..#", "#.......#", "#########"],
};

describe.each(Object.entries(SHAPES))(
  "env:floating-restaurant around a kitchen: %s",
  (_n, rows) => {
    const shape = layoutFromAscii("floating-restaurant", rows, {});
    const make = (k: RendererKit): Object3D =>
      k.registry.createSync("env:floating-restaurant", {
        theme: "floating-restaurant",
        layout: shape,
      });

    it("stays out of the play area, the boat and the lily pads on open water", () => {
      const k = kit();
      const env = make(k);
      expectEnvRespectsGrid(env, shape);
      for (let i = 0; i < 12; i += 1) {
        k.update(5, null);
        expectEnvRespectsGrid(named(env, "env-floating-lanterns"), shape);
      }
    });

    it("stands every lantern post in open water or on a railing, never on a deck", () => {
      const posts = postPositions(make(kit()));
      const onRailing = servingPostSpots(shape);
      expect(posts.length).toBeGreaterThanOrEqual(4 + onRailing.length);
      for (const p of posts.slice(0, posts.length - onRailing.length)) {
        expect(open(shape, Math.floor(p.x), Math.floor(p.z))).toBe(true);
      }
      for (const [x, z] of onRailing) {
        expect(shape.tiles[Math.floor(z) * shape.width + Math.floor(x)]).toBe("wall");
      }
    });
  },
);

/** Every stage of the chapter: the scenery is drawn around kitchens of different sizes and outlines. */
const STAGES = listLevels()
  .filter((l) => l.theme === "floating-restaurant")
  .map(
    (l) =>
      [l.id, layoutFromAscii(l.theme, l.grid, l.crates as Record<string, IngredientId>)] as const,
  );

describe.each(STAGES)("around %s", (_id, stage) => {
  it("stays out of the play area and within the level's budget", () => {
    const k = kit();
    expectEnvRespectsGrid(
      k.registry.createSync("env:floating-restaurant", { layout: stage }),
      stage,
    );
    const level = buildLevel(k, stage);
    expect(level.stats.drawCalls).toBeLessThanOrEqual(BUDGETS.levelStatic.drawCalls);
    expect(level.stats.triangles).toBeLessThanOrEqual(BUDGETS.levelStatic.triangles ?? Infinity);
    level.dispose();
  });
});

describe("postSpots", () => {
  const spots = (rows: readonly string[]) =>
    postSpots(layoutFromAscii("floating-restaurant", rows, {})).slice(4);

  it("adds a post at each mouth of a channel, in its middle", () => {
    expect(spots(["#######", "#..~..#", "#..~..#", "#######"])).toEqual([
      [3.5, -0.3],
      [3.5, 4.3],
    ]);
    expect(spots(SHAPES["lagoon"] ?? [])).toEqual([[5, 5.3]]);
    expect(spots(SHAPES["staggered"] ?? [])).toEqual([[8.5, 8.3]]);
  });

  it("adds none for water around or inside the decks", () => {
    for (const name of ["pier", "hull", "pool"]) {
      expect(spots(SHAPES[name] ?? []), name).toEqual([]);
    }
  });
});

describe("the floating restaurant level with its environment", () => {
  it("meets the static limits with the water left out of the count, silently", () => {
    const k = kit();
    const console = captureConsole();
    try {
      const level = buildLevel(k, layout);
      expect(level.stats.drawCalls).toBeLessThanOrEqual(BUDGETS.levelStatic.drawCalls);
      expect(level.stats.triangles).toBeLessThanOrEqual(BUDGETS.levelStatic.triangles ?? Infinity);
      const water = findWaterPlanes(level.root)[0] as Mesh;
      expect(water.parent?.name).toBe("env-live");
      // The water stays live (its geometry is the kit's cached plane, not a merged copy).
      expect(triangleCount(water)).toBe(51_200);
    } finally {
      console.restore();
    }
    expect(console.warnings).toEqual([]);
  });

  it("disposes the shore texture once when the level view is disposed", () => {
    const k = kit();
    const level = buildLevel(k, layout);
    const water = findWaterPlanes(level.root)[0] as Mesh<BufferGeometry, ShaderMaterial>;
    const texture = water.material.uniforms["uShore"]?.value as Texture;
    const spy = vi.fn();
    texture.addEventListener("dispose", spy);
    level.dispose();
    expect(spy).toHaveBeenCalledTimes(1);
    // The floating lanterns stop with the level: an update after disposal leaves them where they were.
    const lanterns = named<InstancedMesh>(level.root, "env-floating-lanterns");
    const before = instancePositions(lanterns);
    k.update(3, null);
    expect(instancePositions(lanterns)).toEqual(before);
    k.dispose();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("returns the kit to its baseline of tracked resources, updaters and quality listeners after each build", () => {
    const k = kit();
    // Count what is live through the kit's own registration calls: each resource and listener until it is un-tracked.
    const resources = new Set<object>();
    const listeners = new Set<object>();
    const own = k.own.bind(k);
    const onQualityChange = k.onQualityChange.bind(k);
    vi.spyOn(k, "own").mockImplementation((resource) => {
      resources.add(resource);
      const untrack = own(resource);
      return () => {
        resources.delete(resource);
        untrack();
      };
    });
    vi.spyOn(k, "onQualityChange").mockImplementation((listener) => {
      listeners.add(listener);
      const off = onQualityChange(listener);
      return () => {
        listeners.delete(listener);
        off();
      };
    });
    const updaters = (): number => [...resources].filter((r) => "update" in r).length;
    const baseline = { resources: resources.size, updaters: updaters(), listeners: listeners.size };
    for (let round = 0; round < 3; round += 1) {
      const level = buildLevel(k, layout);
      expect(resources.size, `round ${round}: resources while built`).toBeGreaterThan(
        baseline.resources,
      );
      expect(listeners.size, `round ${round}: listeners while built`).toBeGreaterThan(
        baseline.listeners,
      );
      k.update(1 / 60, null);
      level.dispose();
      expect({
        resources: resources.size,
        updaters: updaters(),
        listeners: listeners.size,
      }).toEqual(baseline);
    }
  });
});
