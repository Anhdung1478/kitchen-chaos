import { getLevel, listLevels, TUNING, VEHICLES } from "@kc/game-content";
import {
  Box3,
  InstancedMesh,
  Matrix4,
  Vector3,
  type BufferAttribute,
  type Mesh,
  type Object3D,
} from "three";
import { afterEach, describe, expect, it } from "vitest";
import { VEHICLE_IDS, WALKER_LOOKS, type IngredientId, type VehicleId } from "../../keys";
import { createRendererKit, type RendererKit } from "../../kit";
import {
  expectDeterministic,
  expectModelMeta,
  expectNoNewResources,
  expectOnGround,
  expectWithinBudget,
  measure,
} from "../../testing/model-assertions";
import type { LevelLayout, WalkerPose } from "../../types";
import { layoutFromAscii } from "../ascii-layout";
import { fixtureLayoutOf } from "../fixtures";
import { buildLevel, type LevelView } from "../level-builder";
import { signParts } from "./car-sign";
import { CAPACITY, createBusyStreetMovers } from "./movers";
import { rigVehicle, rollWheels } from "./vehicles";
import { poseWalk, rigWalker } from "./walkers";

const theme = "busy-street";
const kits: RendererKit[] = [];
function kit(): RendererKit {
  const k = createRendererKit();
  kits.push(k);
  return k;
}
function level(layout: LevelLayout = fixtureLayoutOf(theme)): {
  kit: RendererKit;
  view: LevelView;
} {
  const k = kit();
  return { kit: k, view: buildLevel(k, layout) };
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

function instanced(view: LevelView, name: string): InstancedMesh {
  const found = view.root.getObjectByName("movers")?.getObjectByName(name);
  if (!(found instanceof InstancedMesh)) throw new Error(`no copies of "${name}"`);
  return found;
}
/** Where the copies of a mesh stand that are drawn now. */
function copies(view: LevelView, name: string): Matrix4[] {
  const mesh = instanced(view, name);
  expect(mesh.visible).toBe(mesh.count > 0);
  return Array.from({ length: mesh.count }, (_, i) => {
    const matrix = new Matrix4();
    mesh.getMatrixAt(i, matrix);
    return matrix;
  });
}
const placeOf = (matrix: Matrix4 | undefined): number[] =>
  new Vector3()
    .setFromMatrixPosition(matrix ?? new Matrix4())
    .toArray()
    .map((v) => Number(v.toFixed(3)));
function expectMatrix(actual: Matrix4 | undefined, expected: Matrix4): void {
  if (actual === undefined) throw new Error("no copy");
  actual.elements.forEach((v, i) => expect(v).toBeCloseTo(expected.elements[i] ?? NaN, 5));
}

describe("the models", () => {
  it.each([
    ...VEHICLE_IDS.map((id) => [`vehicle:${id}`, "vehicle"] as const),
    ["prop:car-sign", "prop"] as const,
  ])("%s is a real model on the ground, within its budget", (key, family) => {
    const k = kit();
    const model = k.registry.createSync(key, { theme });
    expectModelMeta(model, { key, family });
    expectOnGround(model);
    expectWithinBudget(model, family);
    expectNoNewResources(k, key, 3, { theme });
    expectDeterministic(key, { theme });
  });

  it.each(VEHICLE_IDS)("%s fills the box that knocks a chef out, and no more", (id) => {
    const { box } = measure(kit().registry.createSync(`vehicle:${id}`, { theme }));
    const { length, width } = VEHICLES[id];
    for (const [half, extents] of [
      [length / 2, [-box.min.z, box.max.z]],
      [width / 2, [-box.min.x, box.max.x]],
    ] as const) {
      for (const extent of extents) {
        expect(extent).toBeLessThanOrEqual(half + 0.001);
        expect(extent).toBeGreaterThan(half - 0.05);
      }
    }
  });

  it.each(VEHICLE_IDS)("the wheels of the %s roll forward without slipping, and stand", (id) => {
    const rig = rigVehicle(kit().registry.createSync(`vehicle:${id}`, { theme }), id);
    rollWheels(rig, 0);
    // Wheels as big as the axle is high stand on the road.
    expect(measure(rig.wheels).box.min.y).toBeCloseTo(0, 2);
    expect(rig.wheels.count).toBe(id === "van" ? 4 : 3);
    /** Where a point over a wheel's middle is, seen from there. */
    const top = (i: number): Vector3 => {
      const at = new Matrix4();
      rig.wheels.getMatrixAt(i, at);
      expect(new Vector3().setFromMatrixPosition(at).y).toBeCloseTo(rig.radius, 6);
      return new Vector3(0, 0.1, 0).applyMatrix4(at.setPosition(0, 0, 0));
    };
    for (let i = 0; i < rig.wheels.count; i += 1) {
      rollWheels(rig, 0);
      expect(top(i).toArray()).toEqual([0, expect.closeTo(0.1, 6), 0]);
      for (let again = 0; again < 2; again += 1) {
        rollWheels(rig, 0.02);
        // The model drives towards +z, and the top of a rolling wheel goes ahead of its middle.
        const { y, z } = top(i);
        expect(Math.atan2(z, y)).toBeCloseTo(0.02 / rig.radius, 6);
      }
    }
  });

  it("the sidecar's wheel is the scooter's, squeezed, and stands under its mudguard", () => {
    const { wheels } = rigVehicle(
      kit().registry.createSync("vehicle:scooter", { theme }),
      "scooter",
    );
    const widths = Array.from({ length: wheels.count }, (_, i) => {
      const at = new Matrix4();
      wheels.getMatrixAt(i, at);
      const box = new Box3().setFromBufferAttribute(
        wheels.geometry.getAttribute("position") as BufferAttribute,
      );
      const { x } = box.applyMatrix4(at).getSize(new Vector3());
      return [Number(at.elements[12]?.toFixed(3)), x];
    });
    // Each with the bar over its hub.
    expect(widths).toEqual([
      [0.17, expect.closeTo(0.095, 3)],
      [0.17, expect.closeTo(0.095, 3)],
      [-0.312, expect.closeTo(0.063, 3)],
    ]);
  });
});

describe("the walkers", () => {
  it("shows a copy for each pose, where and as the pose says, and hides the rest", () => {
    const { kit: k, view } = level();
    const poses: WalkerPose[] = [
      { look: "shopper", x: 3.5, y: 7.5, angle: 0, walked: 0.2 },
      { look: "porter", x: 8.5, y: 2, angle: Math.PI / 2, walked: 1.3 },
      { look: "shopper", x: 5, y: 7.5, angle: Math.PI, walked: 4 },
    ];
    view.setWalkers(poses);
    const porter = rigWalker(k.registry.createSync("walker:porter", { theme }), "porter");
    porter.root.position.set(8.5, 0, 2);
    // Walking towards +z, as the model faces.
    porter.root.rotation.y = 0;
    poseWalk(porter, 1.3);
    porter.root.updateMatrixWorld(true);
    expect(copies(view, "walker:porter|body")).toHaveLength(1);
    expectMatrix(copies(view, "walker:porter|body")[0], porter.body.matrixWorld);
    // His legs are alike and share a mesh; the limbs of the others carry different things.
    const legs = copies(view, "walker:porter|limbs-left");
    expect(legs).toHaveLength(2);
    expectMatrix(legs[0], porter.left.matrixWorld);
    expectMatrix(legs[1], porter.right.matrixWorld);
    for (const part of ["body", "limbs-left", "limbs-right"]) {
      expect(copies(view, `walker:shopper|${part}`)).toHaveLength(2);
      expect(copies(view, `walker:tourist|${part}`)).toHaveLength(0);
    }
    const [first, second] = copies(view, "walker:shopper|body").map(placeOf);
    expect([first?.[0], first?.[2]]).toEqual([3.5, 7.5]);
    expect([second?.[0], second?.[2]]).toEqual([5, 7.5]);

    view.setWalkers([]);
    expect(copies(view, "walker:shopper|body")).toHaveLength(0);
    expect(copies(view, "walker:porter|limbs-left")).toHaveLength(0);
  });

  it("walks by `walked` alone: not by the time, nor by the place", () => {
    const { kit: k, view } = level();
    const limbs = (x: number, walked: number): number[] => {
      view.setWalkers([{ look: "tourist", x, y: 7.5, angle: 0, walked }]);
      const [matrix] = copies(view, "walker:tourist|limbs-left");
      // The swing without the place.
      return matrix?.setPosition(0, matrix.elements[13] ?? 0, 0).toArray() ?? [];
    };
    const before = limbs(4, 0.3);
    k.update(0.7, null);
    expect(limbs(4, 0.3)).toEqual(before);
    expect(limbs(4, 0.4)).not.toEqual(before);
  });
});

describe("the cars and their signs", () => {
  it("shows a copy for each pose, its wheels turned by its way, and hides the rest", () => {
    const { kit: k, view } = level();
    view.setCars([
      { vehicle: "van", x: 3, y: 5.5, angle: 0 },
      { vehicle: "scooter", x: 9, y: 6.5, angle: Math.PI },
    ]);
    for (const [id, x, y, yaw, way] of [
      ["van", 3, 5.5, Math.PI / 2, 3],
      ["scooter", 9, 6.5, -Math.PI / 2, -9],
    ] as const) {
      const rig = rigVehicle(k.registry.createSync(`vehicle:${id}`, { theme }), id);
      rig.root.position.set(x, 0, y);
      rig.root.rotation.y = yaw;
      rollWheels(rig, way);
      rig.root.updateMatrixWorld(true);
      const bodies = copies(view, `vehicle:${id}|body`);
      expect(bodies).toHaveLength(1);
      expectMatrix(bodies[0], rig.body.matrixWorld);
      const wheels = copies(view, `vehicle:${id}|wheels`);
      expect(wheels).toHaveLength(rig.wheels.count);
      wheels.forEach((wheel, i) => {
        const own = new Matrix4();
        rig.wheels.getMatrixAt(i, own);
        expectMatrix(wheel, own.premultiply(rig.wheels.matrixWorld));
      });
    }
    view.setCars([]);
    expect(copies(view, "vehicle:van|body")).toHaveLength(0);
    expect(copies(view, "vehicle:scooter|wheels")).toHaveLength(0);
  });

  it.each([
    ["van", 0, 1, 0],
    ["van", Math.PI / 2, 0, 1],
    ["scooter", Math.PI, -1, 0],
    ["scooter", -Math.PI / 2, 0, -1],
  ] as const)(
    "turns the wheels of a %s forward at angle %d",
    (vehicle: VehicleId, angle, dx, dy) => {
      const { view } = level();
      // The point above the axle's middle: where it is ahead of the axle, along the way the car drives.
      const ahead = (distance: number): number => {
        view.setCars([{ vehicle, x: 5 + dx * distance, y: 5 + dy * distance, angle }]);
        const [matrix] = copies(view, `vehicle:${vehicle}|wheels`);
        if (matrix === undefined) throw new Error("no axle");
        const axle = new Vector3().setFromMatrixPosition(matrix);
        const top = new Vector3(0, 0.1, 0).applyMatrix4(matrix).sub(axle);
        return Math.atan2(top.x * dx + top.z * dy, top.y);
      };
      const start = ahead(0);
      // 0.04 tiles on, a turn of less than a third of a radian.
      const turned = Math.atan2(Math.sin(ahead(0.04) - start), Math.cos(ahead(0.04) - start));
      const { radius } = rigVehicle(
        kit().registry.createSync(`vehicle:${vehicle}`, { theme }),
        vehicle,
      );
      expect(turned).toBeCloseTo(0.04 / radius, 3);
    },
  );

  it("stands a sign beside each lane's entry, clear of every lane and of the walkers' gates", () => {
    const posts = (layout: LevelLayout): number[][] => {
      const k = kit();
      const { still } = createBusyStreetMovers(k, layout);
      const standing = still?.children ?? [];
      // They are part of the merged scenery: every corner of each is there.
      const scenery = buildLevel(k, layout).root.getObjectByName("static-matte") as Mesh;
      const corners = new Set<string>();
      const at = (mesh: Mesh, i: number): string =>
        new Vector3()
          .fromBufferAttribute(mesh.geometry.getAttribute("position"), i)
          .applyMatrix4(mesh.matrixWorld)
          .toArray()
          .map((v) => v.toFixed(3))
          .join();
      for (let i = 0; i < scenery.geometry.getAttribute("position").count; i += 1)
        corners.add(at(scenery, i));
      for (const post of standing as Mesh[]) {
        post.updateMatrixWorld();
        for (let i = 0; i < post.geometry.getAttribute("position").count; i += 1)
          expect(corners.has(at(post, i))).toBe(true);
      }
      return standing.map((post) => post.position.toArray());
    };
    expect(posts(fixtureLayoutOf(theme))).toEqual([
      [0.14, 0, 4.95],
      [16.86, 0, 7.05],
    ]);
    const twoWay = getLevel("two-way-street");
    const cars = twoWay.environment.find((e) => e.id === "cars");
    if (cars?.id !== "cars") throw new Error("no two-way-street");
    const crates = twoWay.crates as Readonly<Record<string, IngredientId>>;
    const layout = layoutFromAscii(theme, twoWay.grid, crates, { lanes: cars.lanes });
    expect(posts(layout)).toEqual([
      [7.95, 0, 0.14],
      [10.05, 0, 10.86],
    ]);
  });

  it("lights up well beyond the lamp box, within the budget of a prop", () => {
    const sign = kit().registry.createSync("prop:car-sign", { theme });
    const { lampA } = signParts(sign);
    lampA.visible = true;
    const { size } = measure(lampA);
    // At 48 pixels a tile, 29 of them; the box is 0.27 tiles high.
    expect(size.x).toBeGreaterThanOrEqual(0.6);
    expectWithinBudget(sign, "prop");
  });

  it("blinks the two lights of a sign in turn, only while its lane is lit", () => {
    const { kit: k, view } = level();
    const { lampA, lampB } = signParts(k.registry.createSync("prop:car-sign", { theme }));
    /** Which light of which sign shines: "0a" is the left one of the first. */
    const lit = (): string[] =>
      copies(view, "prop:car-sign|lamp-a").map((matrix) => {
        const [x = 0] = placeOf(matrix);
        const sign = x < 8 ? 0 : 1;
        const beside = x - (sign === 0 ? 0.14 : 16.86);
        return `${sign}${Math.abs(beside - lampA.position.x) < 0.01 ? "a" : ""}${Math.abs(beside - lampB.position.x) < 0.01 ? "b" : ""}`;
      });
    const seen: string[] = [];
    for (let i = 0; i < 120; i += 1) {
      k.update(1 / 60, null);
      view.setCarWarnings([true, false]);
      const [now, ...more] = lit();
      // One of the two at every moment, never both, and none of the other sign.
      expect(more).toEqual([]);
      expect(["0a", "0b"]).toContain(now);
      if (now !== undefined && seen[seen.length - 1] !== now) seen.push(now);
    }
    // Two seconds, the length of the warning: eight flashes, one lamp after the other.
    expect(seen.length).toBeGreaterThanOrEqual(8);
    expect(seen.length).toBeLessThanOrEqual(9);
    view.setCarWarnings([false, true]);
    expect(lit()).toHaveLength(1);
    expect(lit()[0]?.[0]).toBe("1");
    view.setCarWarnings([true, true]);
    expect(lit()).toHaveLength(2);
    view.setCarWarnings([false, false]);
    expect(lit()).toEqual([]);
    view.setCarWarnings([true]);
    view.setCarWarnings([]);
    expect(lit()).toEqual([]);
  });
});

describe("the pools", () => {
  const stages = listLevels().filter((l) => l.theme === theme);

  it("hold every walker and car of every stage at every moment of its match, with plenty to spare", () => {
    expect(stages).toHaveLength(5);
    let mostWalkers = 0;
    let mostCars = 0;
    for (const stage of stages) {
      const width = stage.grid[0]?.length ?? 0;
      for (let tick = 0; tick <= stage.durationSeconds * 60; tick += 6) {
        const t = tick / 60;
        const looks = new Map<string, number>();
        const lanes = new Map<number, number>();
        for (const mechanic of stage.environment) {
          if (mechanic.id === "walkers") {
            for (const route of mechanic.routes) {
              let length = 0;
              route.path.forEach((p, i) => {
                const q = route.path[i + 1];
                if (q !== undefined) length += Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
              });
              const s = t - route.offsetSeconds;
              for (let n = 0; n * route.everySeconds <= s; n += 1) {
                if ((s - n * route.everySeconds) * route.speed > length) continue;
                const look = route.looks[n % route.looks.length] ?? "";
                looks.set(look, (looks.get(look) ?? 0) + 1);
              }
            }
          } else if (mechanic.id === "cars") {
            mechanic.lanes.forEach((lane, i) => {
              const length = lane.axis === "x" ? width : stage.grid.length;
              const s = t - lane.offsetSeconds;
              for (let n = 0; n * lane.everySeconds <= s; n += 1) {
                if ((s - n * lane.everySeconds) * TUNING.carSpeed <= length + 4)
                  lanes.set(i, (lanes.get(i) ?? 0) + 1);
              }
            });
          }
        }
        mostWalkers = Math.max(mostWalkers, ...looks.values());
        mostCars = Math.max(mostCars, ...lanes.values());
      }
    }
    expect({ mostWalkers, mostCars }).toEqual({ mostWalkers: 2, mostCars: 1 });
    expect(CAPACITY).toEqual({ walkersPerLook: 12, carsPerLane: 4 });
  });

  it("makes as many as it says, and leaves out who comes after", () => {
    const { view } = level();
    const crowd = CAPACITY.walkersPerLook;
    view.setWalkers(
      Array.from({ length: 3 * crowd + 6 }, (_, i) => ({
        look: WALKER_LOOKS[i % 3] ?? "shopper",
        x: i,
        y: 2,
        angle: 0,
        walked: 0,
      })),
    );
    for (const look of WALKER_LOOKS)
      expect(copies(view, `walker:${look}|body`)).toHaveLength(crowd);
    view.setCars(
      Array.from({ length: CAPACITY.carsPerLane + 2 }, (_, i) => ({
        vehicle: "van",
        x: i,
        y: 2,
        angle: 0,
      })),
    );
    expect(copies(view, "vehicle:van|body")).toHaveLength(CAPACITY.carsPerLane);
    expect(copies(view, "vehicle:van|wheels")).toHaveLength(4 * CAPACITY.carsPerLane);
  });

  it("costs a frame at most 13 draw calls, however many are on the move", () => {
    const { view } = level();
    const movers = view.root.getObjectByName("movers");
    const meshes: Object3D[] = [];
    movers?.traverse((o) => {
      if (o instanceof InstancedMesh) meshes.push(o);
    });
    expect(movers?.children).toHaveLength(meshes.length);
    expect(meshes).toHaveLength(13);
  });
});
