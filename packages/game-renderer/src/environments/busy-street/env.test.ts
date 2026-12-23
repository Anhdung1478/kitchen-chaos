import { listLevels, UPCOMING_LEVELS, type LevelDef } from "@kc/game-content";
import { Color, InstancedMesh, Mesh, Raycaster, Vector3, type Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { createRendererKit, type RendererKit } from "../../kit";
import { getModelMeta } from "../../meta";
import { CAMERA_ELEVATION_DEG } from "../../scene/camera";
import { BUDGETS } from "../../style/proportions";
import { captureConsole, expectSameModel, measure } from "../../testing/model-assertions";
import type { IngredientId } from "../../keys";
import type { LaneLayout, LevelLayout } from "../../types";
import { layoutFromAscii } from "../ascii-layout";
import { expectEnvRespectsGrid } from "../env-guard";
import { fixtureLayoutOf } from "../fixtures";
import { buildLevel } from "../level-builder";
import { crossingsOf } from "./ground";
import { housesOf } from "./houses";
import { COLORS } from "./palette";

const kits: RendererKit[] = [];
function kit(): RendererKit {
  const k = createRendererKit();
  kits.push(k);
  return k;
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

/** The spot `along` a lane and `across` it from its edge, at height `y`. */
const spot = (lane: LaneLayout, along: number, across: number, y: number): Vector3 =>
  lane.axis === "x"
    ? new Vector3(along, y, lane.at + across)
    : new Vector3(lane.at + across, y, along);
const lengthOf = (layout: LevelLayout, lane: LaneLayout): number =>
  lane.axis === "x" ? layout.width : layout.height;

type Paint = "roadPaint" | "arrowPaint" | "kerb";
/** The triangles of the road's paint, by colour. */
function paintOf(layout: LevelLayout): { color: Paint; corners: Vector3[] }[] {
  const { geometry } = partOf(create(kit(), layout), "env-road-paint");
  const position = geometry.getAttribute("position");
  const color = geometry.getAttribute("color");
  const triangles: { color: Paint; corners: Vector3[] }[] = [];
  for (let i = 0; i < position.count; i += 3) {
    const own = new Color().fromBufferAttribute(color, i);
    const name = (["roadPaint", "arrowPaint", "kerb"] as const).find((key) => {
      const { r, g, b } = new Color(COLORS[key]);
      return Math.abs(r - own.r) + Math.abs(g - own.g) + Math.abs(b - own.b) < 0.01;
    });
    if (name === undefined) throw new Error(`paint of no known colour ${own.getHexString()}`);
    const corners = [0, 1, 2].map((j) => new Vector3().fromBufferAttribute(position, i + j));
    triangles.push({ color: name, corners });
  }
  return triangles;
}
/** What colour the road is painted at a spot, seen from above. */
function painter(layout: LevelLayout): (at: Vector3) => Paint | null {
  const triangles = paintOf(layout);
  return ({ x, z }) => {
    const found = triangles.find(({ corners }) => {
      const sides = corners.map((p, i) => {
        const q = corners[(i + 1) % 3] ?? p;
        return (q.x - p.x) * (z - p.z) - (q.z - p.z) * (x - p.x);
      });
      return sides.every((s) => s >= 0) || sides.every((s) => s <= 0);
    });
    return found?.color ?? null;
  };
}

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

describe("the painted road", () => {
  const CASES = [
    ["zebra-crossing", [7]],
    ["two-way-street", [5, 5]],
    ["rush-hour", [8, 8]],
  ] as const;
  const layoutNamed = (id: string): LevelLayout => {
    const level = STAGES.find((l) => l.id === id);
    if (level === undefined) throw new Error(id);
    return layoutOf(level);
  };

  it("is in every stage that has cars", () => {
    const withRoad = STAGES.filter((l) => layoutOf(l).lanes !== undefined).map((l) => l.id);
    expect(withRoad).toEqual(CASES.map(([id]) => id));
    // The other two have no road to paint.
    for (const id of ["street-corner", "crowded-pavement"])
      expect(create(kit(), layoutNamed(id)).getObjectByName("env-road-paint")).toBeUndefined();
  });

  describe.each(CASES)("of %s", (id, cells) => {
    const layout = layoutNamed(id);
    const lanes = layout.lanes ?? [];
    const paintAt = painter(layout);

    it("has one crossing of three bars on each lane, between two cells of floor", () => {
      const striped = lanes.map((lane) =>
        Array.from({ length: lengthOf(layout, lane) }, (_, cell) => cell).filter((cell) =>
          [0.1, 0.5, 0.9].every((along) => {
            const bars = [1, 3, 5].map((n) => paintAt(spot(lane, cell + along, n / 6, 0)));
            const gaps = [2, 4].map((n) => paintAt(spot(lane, cell + along, n / 6, 0)));
            return bars.every((c) => c === "roadPaint") && gaps.every((c) => c === null);
          }),
        ),
      );
      expect(striped).toEqual(cells.map((cell) => [cell]));
      // Whoever crosses the whole road comes from floor and gets to floor.
      const first = lanes[0] as LaneLayout;
      const cell = cells[0];
      for (const across of [-0.5, lanes.length + 0.5]) {
        const { x, z } = spot(first, cell + 0.5, across, 0);
        expect(layout.tiles[Math.floor(z) * layout.width + Math.floor(x)]).toBe("floor");
      }
    });

    it("has two arrows on each lane that point the way its cars drive", () => {
      const corners = paintOf(layout)
        .filter((t) => t.color === "arrowPaint")
        .flatMap((t) => t.corners);
      for (const lane of lanes) {
        const own = corners
          .map(
            (p) =>
              (lane.axis === "x" ? [p.x, p.z - lane.at] : [p.z, p.x - lane.at]) as [number, number],
          )
          .filter(([, across]) => across > 0 && across < 1);
        // Only the tip of an arrow lies on the lane's middle, and only the barbs of its head lie so far from it.
        const tips = own.filter(([, across]) => Math.abs(across - 0.5) < 0.001);
        const barbs = own.filter(([, across]) => Math.abs(across - 0.5) > 0.1);
        expect(tips).toHaveLength(2);
        expect(barbs).toHaveLength(4);
        for (const [tip] of tips) {
          const head = barbs.filter(
            ([barb]) => (tip - barb) * lane.direction > 0.2 && Math.abs(tip - barb) < 0.6,
          );
          expect(head, `tip at ${tip}`).toHaveLength(2);
        }
      }
    });

    it("has dashes between two lanes, out to both ends of the street, and none on the crossing", () => {
      const [first, second] = lanes;
      if (first === undefined) throw new Error("no lane");
      const length = lengthOf(layout, first);
      const cell = cells[0];
      const dashed = (from: number, to: number): number => {
        let count = 0;
        for (let along = from; along < to; along += 0.05)
          if (paintAt(spot(first, along, 1, 0)) === "roadPaint") count += 1;
        return count / ((to - from) / 0.05);
      };
      if (second === undefined) {
        // One lane alone has a kerb line there.
        expect(dashed(0, length)).toBe(0);
        return;
      }
      expect(dashed(cell - 0.15, cell + 1.15)).toBe(0);
      for (const [from, to] of [
        [-3, 0],
        [0, cell - 1],
        [cell + 2, length],
        [length, length + 3],
      ] as const) {
        expect(dashed(from, to), `${from} to ${to}`).toBeGreaterThan(0.35);
        expect(dashed(from, to), `${from} to ${to}`).toBeLessThan(0.75);
      }
    });

    it("goes on beyond the gates, level with the road inside and between two kerbs", () => {
      const env = create(kit(), layout);
      env.updateMatrixWorld(true);
      const ray = new Raycaster();
      const heightAt = (lane: LaneLayout, along: number, across: number): number => {
        // From above the vehicles, below the cables.
        ray.set(spot(lane, along, across, 2), new Vector3(0, -1, 0));
        const [hit] = ray.intersectObject(env, true);
        if (hit === undefined) throw new Error(`no ground at ${along}, ${across}`);
        return hit.point.y;
      };
      const road = lanes[0] as LaneLayout;
      const length = lengthOf(layout, road);
      for (const along of [-3.3, -1.7, -0.2, length + 0.2, length + 1.7, length + 3.3]) {
        for (let across = 0.25; across < lanes.length; across += 0.25)
          expect(Math.abs(heightAt(road, along, across))).toBeLessThanOrEqual(0.001);
        for (const across of [-0.05, lanes.length + 0.05])
          expect(heightAt(road, along, across)).toBeCloseTo(0.025, 6);
        // The pavement lies lower.
        for (const across of [-0.2, lanes.length + 0.2])
          expect(heightAt(road, along, across)).toBeLessThan(-0.01);
      }
    });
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

  it("finds the crossings of walkers where the way between two opposite gates crosses a lane", () => {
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
