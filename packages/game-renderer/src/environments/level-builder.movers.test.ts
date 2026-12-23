import {
  BoxGeometry,
  Group,
  InstancedMesh,
  MeshBasicMaterial,
  Vector3,
  type Object3D,
} from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LEVEL_THEMES } from "../keys";
import { createRendererKit, type RendererKit } from "../kit";
import type { MoversFactory, ThemeMovers } from "../scene/theme-movers";
import { captureConsole } from "../testing/model-assertions";
import type { CarPose, EruptionPose, LevelLayout, PlankPose, WalkerPose } from "../types";
import { fixtureLayoutOf } from "./fixtures";
import { buildLevel, type LevelView } from "./level-builder";

/**
 * Constructions of maths classes and typed arrays, as fx/fx-alloc.test.ts counts them (what that cannot see, such as
 * literals and closures, is left to review). The classes are replaced for every module that imports "three".
 */
const tally = vi.hoisted(() => {
  const counts = new Map<string, number>();
  return {
    counts,
    add(name: string): void {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    },
  };
});

vi.mock("three", async (importOriginal) => {
  const three = await importOriginal<typeof import("three")>();
  class Vector3 extends three.Vector3 {
    constructor(...args: ConstructorParameters<typeof three.Vector3>) {
      super(...args);
      tally.add("Vector3");
    }
  }
  class Quaternion extends three.Quaternion {
    constructor(...args: ConstructorParameters<typeof three.Quaternion>) {
      super(...args);
      tally.add("Quaternion");
    }
  }
  class Matrix4 extends three.Matrix4 {
    constructor() {
      super();
      tally.add("Matrix4");
    }
  }
  class Color extends three.Color {
    constructor(...args: ConstructorParameters<typeof three.Color>) {
      super(...args);
      tally.add("Color");
    }
  }
  class Euler extends three.Euler {
    constructor(...args: ConstructorParameters<typeof three.Euler>) {
      super(...args);
      tally.add("Euler");
    }
  }
  return { ...three, Vector3, Quaternion, Matrix4, Color, Euler };
});

const TYPED_ARRAYS = [
  "Float32Array",
  "Float64Array",
  "Uint32Array",
  "Uint16Array",
  "Uint8Array",
  "Int32Array",
] as const;

/** Runs fn with every typed-array constructor counting into tally. */
function countingTypedArrays(fn: () => void): void {
  const global = globalThis as unknown as Record<string, unknown>;
  const originals = TYPED_ARRAYS.map((name) => [name, global[name]] as const);
  for (const [name, original] of originals) {
    global[name] = new Proxy(original as new (...args: unknown[]) => object, {
      construct(target, args, newTarget) {
        tally.add(name);
        return Reflect.construct(target, args, newTarget) as object;
      },
    });
  }
  try {
    fn();
  } finally {
    for (const [name, original] of originals) global[name] = original;
  }
}

/** The movers every level of this file was built with, in the order they were made. */
const made = vi.hoisted((): { movers: unknown[] } => ({ movers: [] }));
const recording = vi.hoisted(() => (factory: MoversFactory): MoversFactory => (...args) => {
  const movers = factory(...args);
  made.movers.push(movers);
  return movers;
});

vi.mock("./busy-street/movers.js", async (importOriginal) => {
  const own = await importOriginal<typeof import("./busy-street/movers")>();
  return { ...own, createBusyStreetMovers: recording(own.createBusyStreetMovers) };
});
vi.mock("./sky-balloons/movers.js", async (importOriginal) => {
  const own = await importOriginal<typeof import("./sky-balloons/movers")>();
  return { ...own, createSkyBalloonsMovers: recording(own.createSkyBalloonsMovers) };
});
vi.mock("./volcano-rim/movers.js", async (importOriginal) => {
  const own = await importOriginal<typeof import("./volcano-rim/movers")>();
  return { ...own, createVolcanoRimMovers: recording(own.createVolcanoRimMovers) };
});

const kits: RendererKit[] = [];
function kit(): RendererKit {
  const k = createRendererKit();
  kits.push(k);
  return k;
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const walkers = (n: number): WalkerPose[] =>
  Array.from({ length: n }, (_, i) => ({ look: "shopper", x: 2 + i, y: 3, angle: 0, walked: i }));
const cars = (n: number): CarPose[] =>
  Array.from({ length: n }, (_, i) => ({ vehicle: "van", x: 2 + i, y: 5.5, angle: 0 }));
const planks = (n: number): PlankPose[] =>
  Array.from({ length: n }, () => ({ angle: 0, joined: true, warning: false }));
const eruption = (n: number): EruptionPose => ({
  rumble: 1,
  shadows: Array.from({ length: n }, (_, i) => ({ x: 1 + i, y: 2, grown: 1 })),
  fires: Array.from({ length: n }, (_, i) => ({ x: 1 + i, y: 3 })),
});

function moveAll(level: LevelView, n: number): void {
  level.setWalkers(walkers(n));
  level.setCars(cars(n));
  level.setCarWarnings([true, true, true]);
  level.setPlanks(planks(n));
  level.setEruption(eruption(n));
}

/** Everything under the level: how many objects there are, and what each shows. */
function picture(level: LevelView): string[] {
  const lines: string[] = [];
  level.root.traverse((o: Object3D) => {
    const count = o instanceof InstancedMesh ? o.count : "";
    lines.push(`${o.name} ${o.visible} ${count} ${o.position.toArray().join(",")}`);
  });
  return lines;
}

describe.each(LEVEL_THEMES)("what moves in %s", (theme) => {
  it("is moved silently, and no setter makes anything after the level is built", () => {
    const k = kit();
    const level = buildLevel(k, fixtureLayoutOf(theme));
    const made = [
      vi.spyOn(k.registry, "createSync"),
      vi.spyOn(k.geometries, "get"),
      vi.spyOn(k.materials, "custom"),
    ];
    const objects = picture(level).length;
    const console_ = captureConsole();
    try {
      for (const n of [1, 3, 0, 2]) moveAll(level, n);
    } finally {
      console_.restore();
    }
    expect(console_.warnings).toEqual([]);
    for (const spy of made) expect(spy).not.toHaveBeenCalled();
    expect(picture(level)).toHaveLength(objects);
  });
});

describe.each(["busy-street", "sky-balloons", "volcano-rim"] as const)(
  "the setters of %s, every frame",
  (theme) => {
    it("construct no maths objects and no typed arrays as their lists grow and shrink", () => {
      const k = kit();
      const level = buildLevel(k, fixtureLayoutOf(theme));
      const looks = ["shopper", "porter", "tourist"] as const;
      // The lists are made beforehand: only what the setters build is counted.
      const loads = [1, 5, 12, 0, 3].map((n) => ({
        walkers: walkers(n).map((w, i) => ({ ...w, look: looks[i % 3] ?? "shopper" })),
        cars: cars(n).map((c, i) => ({ ...c, vehicle: i % 2 === 0 ? "van" : "scooter" }) as const),
        lit: [n % 2 === 1, n % 2 === 0],
        planks: planks(n).map((p) => ({ ...p, joined: n % 2 === 0, warning: n % 2 === 1 })),
        eruption: eruption(n),
      }));
      const run = (frames: number): void => {
        for (let frame = 0; frame < frames; frame += 1) {
          const load = loads[frame % loads.length];
          if (load === undefined) throw new Error("no load");
          k.time.value += 1 / 60;
          level.setWalkers(load.walkers);
          level.setCars(load.cars);
          level.setCarWarnings(load.lit);
          level.setPlanks(load.planks);
          level.setEruption(load.eruption);
        }
      };
      run(20);
      tally.counts.clear();
      countingTypedArrays(() => run(300));
      expect(Object.fromEntries(tally.counts)).toEqual({});
      // The counting works: a construction is seen.
      countingTypedArrays(() => {
        new Float32Array(1);
        new Vector3();
      });
      expect(Object.fromEntries(tally.counts)).toEqual({ Float32Array: 1, Vector3: 1 });
    });
  },
);

describe("a level without the thing", () => {
  it.each(["starter-kitchen", "night-market", "floating-restaurant", "test-kitchen"] as const)(
    "%s has nothing that moves, and every setter leaves it as it is",
    (theme) => {
      const level = buildLevel(kit(), fixtureLayoutOf(theme));
      expect(level.root.getObjectByName("movers")).toBeUndefined();
      const before = picture(level);
      moveAll(level, 3);
      expect(picture(level)).toEqual(before);
    },
  );

  it.each(["busy-street", "sky-balloons"] as const)(
    "%s without its lanes, gates and planks shows nothing",
    (theme) => {
      const full = fixtureLayoutOf(theme);
      const layout: LevelLayout = {
        theme: full.theme,
        width: full.width,
        height: full.height,
        stations: full.stations,
        tiles: full.tiles.map((t) => (t === "gate" ? "wall" : t)),
      };
      const level = buildLevel(kit(), layout);
      const movers = level.root.getObjectByName("movers");
      if (!(movers instanceof Group)) throw new Error("no movers");
      moveAll(level, 3);
      expect(movers.children).toHaveLength(0);
    },
  );
});

describe("disposing what moves", () => {
  it.each(["busy-street", "sky-balloons", "volcano-rim"] as const)(
    "%s calls its movers' dispose once, releases every pooled thing, hidden ones too, and leaves the scene",
    (theme) => {
      made.movers.length = 0;
      const level = buildLevel(kit(), fixtureLayoutOf(theme));
      const movers = made.movers[0] as ThemeMovers;
      expect(made.movers).toHaveLength(1);
      const own = movers.dispose?.bind(movers);
      const dispose = vi.fn(() => own?.());
      movers.dispose = dispose;

      const scene = new Group();
      scene.add(level.root);
      moveAll(level, 2);
      // Nothing on the move: the pools are hidden when the level goes.
      moveAll(level, 0);
      // A hidden instanced mesh deep in a hidden group, as a pooled model could hold one: not every theme has one.
      const probe = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 1);
      probe.visible = false;
      const holder = new Group();
      holder.visible = false;
      holder.add(probe);
      movers.root.add(holder);

      const pooled: Object3D[] = [];
      movers.root.traverse((o) => pooled.push(o));
      expect(pooled.some((o) => o !== holder && o !== probe && !o.visible)).toBe(true);
      const released = new Map<InstancedMesh, number>();
      for (const o of pooled) {
        if (!(o instanceof InstancedMesh)) continue;
        released.set(o, 0);
        o.addEventListener("dispose", () => released.set(o, (released.get(o) ?? 0) + 1));
      }

      level.dispose();
      level.dispose();

      expect(dispose).toHaveBeenCalledTimes(1);
      expect([...released.values()]).toEqual([...released.keys()].map(() => 1));
      expect(released.get(probe)).toBe(1);
      expect(scene.children).toHaveLength(0);
      for (const o of pooled) {
        let top = o;
        while (top.parent !== null) top = top.parent;
        expect(top).toBe(level.root);
      }
    },
  );
});
