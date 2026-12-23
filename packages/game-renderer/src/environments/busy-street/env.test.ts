import { listLevels, UPCOMING_LEVELS, type LevelDef } from "@kc/game-content";
import { InstancedMesh, Mesh, Raycaster, Vector3, type Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { createRendererKit, type RendererKit } from "../../kit";
import { getModelMeta } from "../../meta";
import { CAMERA_ELEVATION_DEG } from "../../scene/camera";
import { BUDGETS } from "../../style/proportions";
import { captureConsole, expectSameModel, measure } from "../../testing/model-assertions";
import type { IngredientId } from "../../keys";
import type { LevelLayout } from "../../types";
import { layoutFromAscii } from "../ascii-layout";
import { expectEnvRespectsGrid } from "../env-guard";
import { fixtureLayoutOf } from "../fixtures";
import { buildLevel } from "../level-builder";
import { crossingsOf } from "./ground";
import { housesOf } from "./houses";

const kits: RendererKit[] = [];
function kit(): RendererKit {
  const k = createRendererKit();
  kits.push(k);
  return k;
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const STAGES = [...listLevels(), ...UPCOMING_LEVELS].filter((l) => l.theme === "busy-street");

function layoutOf(level: LevelDef): LevelLayout {
  const cars = level.environment.find((e) => e.id === "cars");
  return layoutFromAscii(
    "busy-street",
    level.grid,
    level.crates as Readonly<Record<string, IngredientId>>,
    cars?.id === "cars" ? { lanes: cars.lanes } : {},
  );
}

const create = (k: RendererKit, layout: LevelLayout): Object3D =>
  k.registry.createSync("env:busy-street", { theme: "busy-street", layout });

function partOf(root: Object3D, name: string): Mesh {
  const found = root.getObjectByName(name);
  if (!(found instanceof Mesh)) throw new Error(`no ${name}`);
  return found;
}

it("knows the five stages of the chapter", () => {
  expect(STAGES.map((l) => l.id)).toEqual([
    "street-corner",
    "crowded-pavement",
    "zebra-crossing",
    "two-way-street",
    "rush-hour",
  ]);
});

describe.each(STAGES.map((l) => [l.id, l] as const))("env:busy-street round %s", (_id, level) => {
  const layout = layoutOf(level);

  it("leaves the play field free, within its budget, silently", () => {
    const console_ = captureConsole();
    const env = create(kit(), layout);
    const { triangles, drawCalls } = measure(env);
    console_.restore();
    expect(console_.warnings).toEqual([]);
    expect(() => expectEnvRespectsGrid(env, layout)).not.toThrow();
    expect(triangles).toBeLessThanOrEqual(BUDGETS.env.triangles ?? 0);
    expect(drawCalls).toBeLessThanOrEqual(BUDGETS.env.drawCalls);
  });

  it("hides no chef from the game's camera: neither walls, gates and signs nor the street", () => {
    // Without its stations, which are not this theme's.
    const view = buildLevel(kit(), { ...layout, stations: [] });
    view.root.updateMatrixWorld(true);
    const solid: Object3D[] = [];
    view.root.traverseVisible((o) => {
      // Of the instanced meshes the floor lies under everything; the signs' posts stand.
      if (o instanceof InstancedMesh ? o.name === "prop:car-sign|post" : o instanceof Mesh)
        solid.push(o);
    });
    expect(solid).toHaveLength(layout.lanes === undefined ? 1 : 2);
    const elevation = (CAMERA_ELEVATION_DEG * Math.PI) / 180;
    const toCamera = new Vector3(0, Math.sin(elevation), Math.cos(elevation));
    const ray = new Raycaster();
    const hidden: string[] = [];
    layout.tiles.forEach((tile, i) => {
      if (tile !== "floor" && tile !== "road") return;
      const x = i % layout.width;
      const y = Math.floor(i / layout.width);
      if (layout.stations.some((s) => s.x === x && s.y === y)) return;
      for (const height of [0.15, 0.5, 0.95]) {
        ray.set(new Vector3(x + 0.5, height, y + 0.5), toCamera);
        const [hit] = ray.intersectObjects(solid, false);
        if (hit !== undefined) hidden.push(`(${x}, ${y}) at ${height} by ${hit.object.name}`);
      }
    });
    expect(hidden).toEqual([]);
  });

  it("leaves the road free all the way through the houses and the pavement", () => {
    const env = create(kit(), layout);
    env.updateMatrixWorld(true);
    const ray = new Raycaster();
    const down = new Vector3(0, -1, 0);
    for (const lane of layout.lanes ?? []) {
      const length = lane.axis === "x" ? layout.width : layout.height;
      for (let along = -3; along <= length + 3; along += 0.25) {
        for (const across of [0.06, 0.5, 0.94]) {
          const x = lane.axis === "x" ? along : lane.at + across;
          const z = lane.axis === "x" ? lane.at + across : along;
          // From above the vehicles, below the cables.
          ray.set(new Vector3(x, 2, z), down);
          const [hit] = ray.intersectObject(env, true);
          expect(hit?.point.y ?? 0, `${lane.axis} ${along} ${across}`).toBeLessThanOrEqual(0.001);
        }
      }
    }
  });
});

describe("env:busy-street", () => {
  it("is deterministic, and is made for the layout: two levels of one size differ", () => {
    const [a, b] = [kit(), kit()];
    const layout = fixtureLayoutOf("busy-street");
    expectSameModel(create(a, layout), create(b, layout));
    expect(getModelMeta(create(a, layout))?.blockout).toBe(false);
    const other: LevelLayout = {
      ...layout,
      lanes: [{ axis: "x", at: 5, direction: -1, vehicle: "van" }],
    };
    expect(partOf(create(a, other), "env-road-paint").geometry).not.toBe(
      partOf(create(a, layout), "env-road-paint").geometry,
    );
  });

  it("paints bars where the way between two opposite gates crosses a lane, and only there", () => {
    const at = (id: string): string[] => {
      const level = STAGES.find((l) => l.id === id);
      if (level === undefined) throw new Error(id);
      return crossingsOf(layoutOf(level)).map((c) => `${c.along},${c.lane.at}`);
    };
    expect(at("rush-hour")).toEqual(["8,5", "8,6"]);
    expect(at("street-corner")).toEqual([]);
    expect(at("zebra-crossing")).toEqual([]);
    expect(at("two-way-street")).toEqual([]);
  });

  it("keeps the paint clear of the road and flat", () => {
    const paint = partOf(create(kit(), fixtureLayoutOf("busy-street")), "env-road-paint");
    paint.geometry.computeBoundingBox();
    const box = paint.geometry.boundingBox;
    expect(box?.min.y).toBeGreaterThan(0.0005);
    expect(box?.max.y).toBeLessThanOrEqual(0.001);
  });

  it("has houses along the whole row but for the streets and alleys", () => {
    const layout = fixtureLayoutOf("busy-street");
    const houses = housesOf(layout);
    expect(houses.length).toBeGreaterThan(10);
    // The alley behind the back gate at column 8.
    for (const { x, width } of houses) {
      expect(x + width / 2 <= 8 || x - width / 2 >= 9).toBe(true);
      expect(width).toBeGreaterThan(1.5);
    }
  });
});
