import { listLevels, UPCOMING_LEVELS } from "@kc/game-content";
import {
  InstancedMesh,
  Mesh,
  Raycaster,
  Vector3,
  type Material,
  type Object3D,
  type Texture,
} from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { triangleCount } from "../../geometry";
import type { IngredientId } from "../../keys";
import { createRendererKit, type RendererKit } from "../../kit";
import { getModelMeta } from "../../meta";
import { CAMERA_ELEVATION_DEG } from "../../scene/camera";
import { BUDGETS } from "../../style/proportions";
import { captureConsole } from "../../testing/model-assertions";
import type { LevelLayout } from "../../types";
import { layoutFromAscii } from "../ascii-layout";
import { expectEnvRespectsGrid } from "../env-guard";
import { fixtureLayoutOf } from "../fixtures";
import { buildLevel } from "../level-builder";
import { findWaterPlanes } from "../water-plane";
import { volcanoRimPools } from "./env";
import { ringPlan } from "./ring";
import { crackParts } from "./rocks";

const kits: RendererKit[] = [];
const kit = (): RendererKit => {
  const k = createRendererKit();
  kits.push(k);
  return k;
};
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const fixture = fixtureLayoutOf("volcano-rim");
const create = (k: RendererKit, layout: LevelLayout = fixture): Object3D =>
  k.registry.createSync("env:volcano-rim", { theme: "volcano-rim", layout });

function drawables(root: Object3D): Mesh[] {
  const found: Mesh[] = [];
  root.traverseVisible((o) => {
    if (o instanceof Mesh) found.push(o);
  });
  return found;
}

/** Every stage of the chapter, whether it is open yet or not. */
const STAGES = [...listLevels(), ...UPCOMING_LEVELS]
  .filter((l) => l.theme === "volcano-rim")
  .map(
    (l) =>
      [l.id, layoutFromAscii(l.theme, l.grid, l.crates as Record<string, IngredientId>)] as const,
  );

/** Towards the game's camera, from anywhere. */
const ELEVATION = (CAMERA_ELEVATION_DEG * Math.PI) / 180;
const TO_CAMERA = new Vector3(0, Math.sin(ELEVATION), Math.cos(ELEVATION));

/** The cells where something of `env` lies between the camera and a chef standing there. */
function hiddenCells(env: Object3D, layout: LevelLayout): string[] {
  env.updateMatrixWorld(true);
  // Sprites of light hide nothing.
  const solid = drawables(env).filter((m) => !(m.material as Material).transparent);
  for (const mesh of solid) if (mesh instanceof InstancedMesh) mesh.computeBoundingSphere();
  const ray = new Raycaster();
  const from = new Vector3();
  const hidden: string[] = [];
  layout.tiles.forEach((tile, i) => {
    if (tile === "wall") return;
    const [x, y] = [i % layout.width, Math.floor(i / layout.width)];
    for (const dx of [0.1, 0.5, 0.9]) {
      for (const height of [0.05, 0.6, 1.1, 1.4]) {
        ray.set(from.set(x + dx, height, y + 0.5), TO_CAMERA);
        const hit = ray.intersectObjects(solid, false)[0];
        if (hit !== undefined) hidden.push(`${hit.object.name} over (${x}, ${y})`);
      }
    }
  });
  return hidden;
}

describe("env:volcano-rim", () => {
  it("is registered, fresh, and tagged as an env", () => {
    const k = kit();
    const a = create(k);
    expect(create(k)).not.toBe(a);
    expect(getModelMeta(a)).toMatchObject({
      key: "env:volcano-rim",
      family: "env",
      blockout: false,
    });
    expect(triangleCount(k.registry.createSync("env:volcano-rim"))).toBeGreaterThan(0);
  });

  it("stays within the environment budget, the lava left out", () => {
    const env = create(kit());
    const lava = findWaterPlanes(env);
    expect(lava.map((m) => m.name)).toEqual(["env-lava"]);
    expect(triangleCount(env) - triangleCount(lava[0] as Mesh)).toBeLessThanOrEqual(
      BUDGETS.env.triangles ?? Infinity,
    );
    expect(drawables(env).length).toBeLessThanOrEqual(BUDGETS.env.drawCalls);
  });

  it("builds the same scenery for the same layout", () => {
    const look = (): string[] =>
      drawables(create(kit())).map((m) => {
        const at = m.geometry.getAttribute("position").array;
        return `${m.name}:${at.length}:${Array.from(at).reduce((sum, v, i) => sum + v * (i % 7), 0)}`;
      });
    expect(look()).toEqual(look());
  });

  it("builds anew for a level that has lava where another has wall", () => {
    const k = kit();
    // The back left corner carries a lamp when it is a wall.
    const open: LevelLayout = {
      ...fixture,
      tiles: fixture.tiles.map((tile, i) => (i === 0 ? "water" : tile)),
    };
    const lampsAt = (layout: LevelLayout): number[] => {
      const glass = create(k, layout).getObjectByName("env-lamp-glass-back");
      if (!(glass instanceof Mesh)) throw new Error("no lamps");
      return Array.from(glass.geometry.getAttribute("position").array);
    };
    const closed = lampsAt(fixture);
    expect(lampsAt(open).length).toBeLessThan(closed.length);
    expect(lampsAt(fixture)).toEqual(closed);
  });

  it("keeps its cracks on the floor, off the lava and the walls", () => {
    const [part] = crackParts(fixture);
    if (part?.shape.kind !== "geometry") throw new Error("no cracks");
    const at = part.shape.geometry.getAttribute("position");
    expect(at.count).toBeGreaterThan(100);
    for (let i = 0; i < at.count; i += 1) {
      const cell = Math.floor(at.getZ(i)) * fixture.width + Math.floor(at.getX(i));
      expect(fixture.tiles[cell]).toBe("floor");
      expect(at.getY(i)).toBeLessThanOrEqual(0.001);
    }
  });
});

describe("the wall round the kitchen", () => {
  it("shares its cells out: a lamp on every corner and every five tiles at the most, stones and boulders between", () => {
    const { lamps, stones, boulders } = ringPlan(fixture);
    const all = [...lamps, ...stones, ...boulders].map(({ x, z }) => `${x},${z}`);
    expect(new Set(all).size).toBe(all.length);
    for (const corner of ["0.5,0.5", "16.5,0.5", "0.5,10.5", "16.5,10.5"])
      expect(lamps.map(({ x, z }) => `${x},${z}`)).toContain(corner);
    const back = lamps.filter((l) => l.side === "back").map((l) => l.x);
    back.slice(1).forEach((x, i) => expect(x - (back[i] ?? 0)).toBeLessThanOrEqual(5));
    expect(stones.length).toBeGreaterThanOrEqual(8);
    expect(boulders.length).toBeGreaterThanOrEqual(8);
  });

  it("lights every walkable tile, at low quality too", () => {
    for (const [id, stage] of STAGES) {
      const pools = volcanoRimPools(stage);
      expect(pools.filter((p) => p.extra)).toEqual([]);
      stage.tiles.forEach((tile, i) => {
        if (tile !== "floor") return;
        const [x, z] = [(i % stage.width) + 0.5, Math.floor(i / stage.width) + 0.5];
        // The falloff of overlays/light-pool.ts.
        const light = pools.reduce((sum, p) => {
          const near = Math.max(0, 1 - ((p.x - x) ** 2 + (p.z - z) ** 2) / p.radius ** 2);
          return sum + p.strength * near * near;
        }, 0);
        expect(light, `${id} (${x}, ${z})`).toBeGreaterThan(0.03);
      });
    }
  });
});

describe.each(STAGES)("around %s", (_id, stage) => {
  it("leaves the play field free, hides no chef from the camera, and keeps the level's budget", () => {
    const k = kit();
    const env = create(k, stage);
    expectEnvRespectsGrid(env, stage);
    expect(hiddenCells(env, stage)).toEqual([]);
    const console_ = captureConsole();
    const level = buildLevel(k, stage);
    console_.restore();
    expect(console_.warnings).toEqual([]);
    expect(level.stats.drawCalls).toBeLessThanOrEqual(BUDGETS.levelStatic.drawCalls);
    expect(level.stats.triangles).toBeLessThanOrEqual(BUDGETS.levelStatic.triangles ?? Infinity);

    // The stones at the tops of their hops, and the glow at its largest.
    for (let i = 0; i < 10; i += 1) {
      k.time.value += 0.041;
      level.setEruption({ rumble: 1, shadows: [], fires: [] });
      const live = level.root.getObjectByName("env-live") as Object3D;
      expect(hiddenCells(live, stage)).toEqual([]);
    }
  });
});

it("has the five stages of the chapter to look at", () => {
  expect(STAGES).toHaveLength(5);
});

describe("the level's own resources", () => {
  it("releases the lava's shore texture once, and every updater and listener, with the level", () => {
    const k = kit();
    const live = { resources: 0, quality: 0, motion: 0 };
    const count = <T extends unknown[]>(
      key: keyof typeof live,
      register: (...args: T) => () => void,
    ) => {
      return (...args: T): (() => void) => {
        live[key] += 1;
        const off = register(...args);
        let on = true;
        return () => {
          if (on) live[key] -= 1;
          on = false;
          off();
        };
      };
    };
    const own = count("resources", k.own.bind(k));
    vi.spyOn(k, "own").mockImplementation(own);
    const onQuality = count("quality", k.onQualityChange.bind(k));
    vi.spyOn(k, "onQualityChange").mockImplementation(onQuality);
    const onMotion = count("motion", k.onReducedMotionChange.bind(k));
    vi.spyOn(k, "onReducedMotionChange").mockImplementation(onMotion);
    const level = buildLevel(k, fixture);
    const lava = findWaterPlanes(level.root)[0] as Mesh;
    const { uniforms } = lava.material as unknown as {
      uniforms: Record<string, { value: Texture }>;
    };
    const released = vi.fn();
    uniforms["uShore"]?.value.addEventListener("dispose", released);
    expect(live.motion).toBeGreaterThan(0);
    level.dispose();
    level.dispose();
    expect(released).toHaveBeenCalledTimes(1);
    expect(live).toEqual({ resources: 0, quality: 0, motion: 0 });
  });
});
