import { listLevels, UPCOMING_LEVELS } from "@kc/game-content";
import {
  Box2,
  Box3,
  InstancedMesh,
  Mesh,
  Raycaster,
  ShaderMaterial,
  Vector2,
  Vector3,
  type Vector4,
  type Object3D,
} from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { triangleCount } from "../../geometry";
import type { IngredientId } from "../../keys";
import { createRendererKit, type RendererKit } from "../../kit";
import { getModelMeta } from "../../meta";
import { CAMERA_ELEVATION_DEG } from "../../scene/camera";
import { BUDGETS, DIMENSIONS } from "../../style/proportions";
import { captureConsole } from "../../testing/model-assertions";
import type { LevelLayout, QualityLevel } from "../../types";
import { layoutFromAscii } from "../ascii-layout";
import { expectEnvRespectsGrid } from "../env-guard";
import { fixtureLayoutOf } from "../fixtures";
import { buildLevel } from "../level-builder";
import { findWaterPlanes } from "../water-plane";
import { balloonSpots } from "./balloon";
import { findBaskets } from "./baskets";
import { SKY } from "./sky";

const kits: RendererKit[] = [];
function kit(quality: QualityLevel = "high"): RendererKit {
  const k = createRendererKit({ quality });
  kits.push(k);
  return k;
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const create = (k: RendererKit, layout: LevelLayout): Object3D =>
  k.registry.createSync("env:sky-balloons", { theme: "sky-balloons", layout });

const STAGES = [...listLevels(), ...UPCOMING_LEVELS]
  .filter((l) => l.theme === "sky-balloons")
  .map((l): [string, LevelLayout] => {
    const planks = l.environment.flatMap((e) => (e.id === "turning-planks" ? e.planks : []));
    return [
      l.id,
      layoutFromAscii(l.theme, l.grid, l.crates as Record<string, IngredientId>, { planks }),
    ];
  });

function named<T extends Object3D>(root: Object3D, name: string): T {
  const found = root.getObjectByName(name);
  if (found === undefined) throw new Error(`no ${name}`);
  return found as T;
}

const meshes = (root: Object3D): Mesh[] => {
  const found: Mesh[] = [];
  root.traverseVisible((o) => {
    if (o instanceof Mesh) found.push(o);
  });
  return found;
};

const ELEVATION = (CAMERA_ELEVATION_DEG * Math.PI) / 180;
const TO_CAMERA = new Vector3(0, Math.sin(ELEVATION), Math.cos(ELEVATION));

/** Points of a chef on every cell a chef can stand on: from the feet to over the hat, and as wide as the cell. */
function chefPoints(layout: LevelLayout): Vector3[] {
  const points: Vector3[] = [];
  layout.tiles.forEach((tile, i) => {
    const x = i % layout.width;
    const y = Math.floor(i / layout.width);
    if (tile !== "plank" && tile !== "floor") return;
    if (layout.stations.some((s) => s.x === x && s.y === y)) return;
    for (const dx of [0.1, 0.5, 0.9])
      for (const dz of [0.2, 0.8])
        for (const h of [0.05, 0.5, DIMENSIONS.chefHeight, 1.3])
          points.push(new Vector3(x + dx, h, y + dz));
  });
  return points;
}

/** The box each of the `count` envelopes fills on the screen: x, and the floor row that shows at the same place. */
function screenBoxes(env: Object3D, count: number): Box2[] {
  const position = named<Mesh>(env, "env-balloons").geometry.getAttribute("position");
  // One after another, all of the same shape.
  const each = position.count / count;
  expect(Number.isInteger(each)).toBe(true);
  return Array.from({ length: count }, (_, n) => {
    const box = new Box2();
    for (let i = n * each; i < (n + 1) * each; i += 1)
      box.expandByPoint(
        new Vector2(position.getX(i), position.getZ(i) - position.getY(i) / Math.tan(ELEVATION)),
      );
    return box;
  });
}

const overlapping = (boxes: readonly Box2[]): string[] =>
  boxes.flatMap((a, i) =>
    boxes.flatMap((b, j) => (j > i && a.intersectsBox(b) ? [`${i} and ${j}`] : [])),
  );

describe.each(STAGES)("env:sky-balloons round %s", (_id, layout) => {
  it("leaves the play field free", () => {
    expectEnvRespectsGrid(create(kit(), layout), layout);
  });

  it("hides no chef from the game camera", () => {
    const env = create(kit(), layout);
    env.updateMatrixWorld(true);
    // What lies flat on or under the floor cannot stand before a chef.
    const standing = meshes(env).filter((m) => new Box3().setFromObject(m).max.y > 0.002);
    expect(standing.map((m) => m.name)).toEqual(
      expect.arrayContaining(["env-balloons", "env-rigging-0", "env-rigging-1"]),
    );
    const ray = new Raycaster();
    const hits = (from: Vector3): boolean => {
      ray.set(from, TO_CAMERA);
      return ray.intersectObjects(standing, false).length > 0;
    };
    const hidden = chefPoints(layout).filter(hits);
    expect(hidden.map((p) => p.toArray())).toEqual([]);
    // The rays do find a balloon: a point behind each of them is hidden.
    for (const { ring } of balloonSpots(layout, findBaskets(layout))) {
      const behind = new Vector3(ring[0], ring[1] + 2, ring[2] - 1.2).addScaledVector(
        TO_CAMERA,
        -3,
      );
      expect(hits(behind)).toBe(true);
    }
  });

  it("stays within the budgets of an environment and of a level", () => {
    const k = kit();
    const env = create(k, layout);
    const planes = findWaterPlanes(env);
    expect(planes).toHaveLength(1);
    expect(triangleCount(planes[0] as Mesh)).toBeLessThanOrEqual(25_000);
    expect(triangleCount(env)).toBeLessThanOrEqual(BUDGETS.env.triangles ?? Infinity);
    expect(meshes(env).length).toBeLessThanOrEqual(BUDGETS.env.drawCalls);
    const level = buildLevel(k, layout);
    expect(level.stats.drawCalls).toBeLessThanOrEqual(BUDGETS.levelStatic.drawCalls);
    expect(level.stats.triangles).toBeLessThanOrEqual(BUDGETS.levelStatic.triangles ?? Infinity);
  });

  it("gives each basket a balloon of its own colours, tied outside the grid", () => {
    const baskets = findBaskets(layout);
    const spots = balloonSpots(layout, baskets);
    expect(spots).toHaveLength(baskets.length);
    for (const { ring, ties } of spots) {
      for (const [x, , z] of [ring, ...ties]) {
        expect(x < 0 || x > layout.width || z < 0).toBe(true);
      }
    }
    const colors = named<Mesh>(create(kit(), layout), "env-balloons").geometry.getAttribute(
      "color",
    );
    const seen = new Set<string>();
    for (let i = 0; i < colors.count; i += 1)
      seen.add([colors.getX(i), colors.getY(i), colors.getZ(i)].map((c) => c.toFixed(3)).join());
    expect(seen.size).toBe(2 * baskets.length);
  });

  it("hangs no balloon before another, as the game camera sees them", () => {
    const boxes = screenBoxes(create(kit(), layout), findBaskets(layout).length);
    expect(overlapping(boxes)).toEqual([]);
  });
});

describe("balloons behind the grid", () => {
  it("hang apart when their baskets are close together", () => {
    const layout = layoutFromAscii(
      "sky-balloons",
      ["~~~~~~~~~~~~", "~~~~..~.~~~~", "~~~~..~.~~~~", "~~~~~~~~~~~~"],
      {},
    );
    const baskets = findBaskets(layout);
    const spots = balloonSpots(layout, baskets);
    expect(spots.map((s) => s.side)).toEqual(["back", "back"]);
    expect(overlapping(screenBoxes(create(kit(), layout), 2))).toEqual([]);
    // Right behind the middles of these baskets they would overlap, and the check sees it.
    const env = create(kit(), layout);
    const { geometry } = named<Mesh>(env, "env-balloons");
    const position = geometry.getAttribute("position");
    const half = position.count / 2;
    for (let i = 0; i < position.count; i += 1) {
      const n = i < half ? 0 : 1;
      const basket = baskets[n];
      const middle = basket === undefined ? 0 : (basket.minX + basket.maxX) / 2;
      position.setX(i, position.getX(i) - (spots[n]?.ring[0] ?? 0) + middle);
    }
    expect(overlapping(screenBoxes(env, 2))).toEqual(["0 and 1"]);
  });
});

describe("env:sky-balloons", () => {
  it("was tried round the five stages of the chapter", () => {
    expect(STAGES).toHaveLength(5);
  });

  const layout = fixtureLayoutOf("sky-balloons");

  it("is registered fresh, not a blockout, and falls back to the fixture", () => {
    const k = kit();
    const env = create(k, layout);
    expect(create(k, layout)).not.toBe(env);
    expect(getModelMeta(env)).toMatchObject({ key: "env:sky-balloons", blockout: false });
    expect(triangleCount(k.registry.createSync("env:sky-balloons"))).toBeGreaterThan(0);
  });

  it("builds silently for a layout with no basket, no border and no planks", () => {
    const console_ = captureConsole();
    try {
      for (const rows of [
        ["~~~", "~~~"],
        ["...", "..."],
        ["#.#~#.#", "#.#~#.#"],
      ]) {
        const shape = layoutFromAscii("sky-balloons", rows, {});
        expectEnvRespectsGrid(create(kit(), shape), shape);
      }
    } finally {
      console_.restore();
    }
    expect(console_.warnings).toEqual([]);
  });

  it("lays the sky far below the baskets, not tone-mapped, and marks it as the level's one plane", () => {
    const sky = named<Mesh>(create(kit(), layout), "env-sky");
    const box = new Box3().setFromObject(sky);
    expect(box.min.y).toBe(SKY.y);
    // The clouds too: well below the lowest part of a basket.
    expect(box.max.y).toBeLessThanOrEqual(-6);
    expect((sky.material as ShaderMaterial).toneMapped).toBe(false);
  });

  it("drifts the clouds from Medium up, and holds them still at Low and under reduced motion", () => {
    const k = kit("high");
    const sky = named<Mesh>(create(k, layout), "env-sky");
    const material = (): ShaderMaterial => sky.material as ShaderMaterial;
    const drifting = material();
    expect(drifting.uniforms["uTime"]).toBe(k.time);
    expect(drifting.uniforms["uMotion"]?.value).toBe(1);
    k.setQuality("medium");
    expect(material()).toBe(drifting);
    k.setQuality("low");
    // The shader at Low knows no time at all.
    expect(material()).not.toBe(drifting);
    expect(material().uniforms).not.toHaveProperty("uTime");
    expect(material().vertexShader).not.toContain("uTime");
    k.setQuality("high");
    k.setReducedMotion(true);
    expect(material().uniforms["uMotion"]?.value).toBe(0);
    expect(material().vertexShader).toContain("uTime * uMotion");
    k.setReducedMotion(false);
    expect(material().uniforms["uMotion"]?.value).toBe(1);
  });

  it("flickers the flames, but not at Low nor under reduced motion", () => {
    const k = kit("high");
    const fire = named<InstancedMesh>(create(k, layout), "env-flames");
    const look = (): string => {
      k.update(0.21, null);
      return Array.from(fire.instanceMatrix.array).join();
    };
    expect(fire.count).toBe(3);
    expect(look()).not.toBe(look());
    k.setQuality("low");
    expect(look()).toBe(look());
    k.setQuality("high");
    k.setReducedMotion(true);
    expect(look()).toBe(look());
  });

  it("throws no shadow of a balloon on the kitchen", () => {
    const level = buildLevel(kit(), layout);
    expect(named<Mesh>(level.root, "env-balloons").castShadow).toBe(false);
  });

  it("lets go of its flames and its listeners with the level", () => {
    const k = kit();
    const onQualityChange = k.onQualityChange.bind(k);
    let listeners = 0;
    vi.spyOn(k, "onQualityChange").mockImplementation((listener) => {
      listeners += 1;
      const off = onQualityChange(listener);
      return () => {
        listeners -= 1;
        off();
      };
    });
    const level = buildLevel(k, layout);
    expect(listeners).toBeGreaterThan(0);
    const fire = named<InstancedMesh>(level.root, "env-flames");
    const gone = vi.fn();
    fire.addEventListener("dispose", gone);
    level.dispose();
    level.dispose();
    expect(gone).toHaveBeenCalledTimes(1);
    const before = Array.from(fire.instanceMatrix.array);
    k.update(0.3, null);
    expect(Array.from(fire.instanceMatrix.array)).toEqual(before);
    expect(listeners).toBe(0);
  });
});

describe("the clouds", () => {
  it("leave open sky between them, and every puff keeps inside the field it wraps round in", () => {
    const layout = fixtureLayoutOf("sky-balloons");
    const { geometry } = named<Mesh>(create(kit(), layout), "env-sky");
    const uv = geometry.getAttribute("uv");
    const position = geometry.getAttribute("position");
    const middles = new Set<number>();
    for (let i = 6; i < position.count; i += 1) {
      middles.add(uv.getX(i));
      expect(Math.abs(uv.getX(i))).toBeLessThanOrEqual(SKY.field.width / 2);
      expect(uv.getY(i)).toBeGreaterThan(0);
    }
    expect(middles.size).toBe(SKY.near.clouds + SKY.far.clouds);
    // A cloud is gone before it leaves the field on one side and comes back on the other.
    expect(SKY.field.fadeTo).toBeLessThan(SKY.field.width / 2);
  });

  it("throws the shadow of each basket on them", () => {
    const layout = fixtureLayoutOf("sky-balloons");
    const sky = named<Mesh>(create(kit(), layout), "env-sky");
    const boxes = (sky.material as ShaderMaterial).uniforms["uBaskets"]?.value as Vector4[];
    expect(boxes.slice(0, 3).map((b) => b.toArray())).toEqual(
      findBaskets(layout).map((b) => [b.minX, b.minZ, b.maxX, b.maxZ]),
    );
  });
});
