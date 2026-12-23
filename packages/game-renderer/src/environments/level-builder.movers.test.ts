import { Group, InstancedMesh, type Object3D } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LEVEL_THEMES } from "../keys";
import { createRendererKit, type RendererKit } from "../kit";
import { captureConsole } from "../testing/model-assertions";
import type { CarPose, EruptionPose, LevelLayout, PlankPose, WalkerPose } from "../types";
import { fixtureLayoutOf } from "./fixtures";
import { buildLevel, type LevelView } from "./level-builder";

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
    "%s disposes every instanced mesh of its movers once and leaves the scene",
    (theme) => {
      const level = buildLevel(kit(), fixtureLayoutOf(theme));
      const scene = new Group();
      scene.add(level.root);
      moveAll(level, 2);
      const disposed: number[] = [];
      let instanced = 0;
      level.root.getObjectByName("movers")?.traverse((o) => {
        if (!(o instanceof InstancedMesh)) return;
        const i = instanced++;
        o.addEventListener("dispose", () => disposed.push(i));
      });
      level.dispose();
      level.dispose();
      expect(disposed).toHaveLength(instanced);
      expect(scene.children).toHaveLength(0);
    },
  );
});
