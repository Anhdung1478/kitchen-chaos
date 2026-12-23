import type { Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { createRendererKit, type RendererKit } from "../../kit";
import { getModelMeta } from "../../meta";
import { fixtureLayoutOf } from "../fixtures";
import { buildLevel, type LevelView } from "../level-builder";

const kits: RendererKit[] = [];
function level(): { kit: RendererKit; view: LevelView } {
  const kit = createRendererKit();
  kits.push(kit);
  return { kit, view: buildLevel(kit, fixtureLayoutOf("busy-street")) };
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const shown = (view: LevelView, key: string): Object3D[] => {
  const found: Object3D[] = [];
  view.root.getObjectByName("movers")?.traverseVisible((o) => {
    if (getModelMeta(o)?.key === key) found.push(o);
  });
  return found;
};

describe("the walkers", () => {
  it("shows one model for each pose, where and as the pose says, and hides the rest", () => {
    const { view } = level();
    view.setWalkers([
      { look: "shopper", x: 3.5, y: 7.5, angle: 0, walked: 0 },
      { look: "porter", x: 8.5, y: 2, angle: Math.PI / 2, walked: 0 },
      { look: "shopper", x: 5, y: 7.5, angle: Math.PI, walked: 0 },
    ]);
    expect(shown(view, "walker:shopper")).toHaveLength(2);
    const [porter] = shown(view, "walker:porter");
    expect(porter?.position.toArray()).toEqual([8.5, 0, 2]);
    // Walking towards +z, as the model faces.
    expect(porter?.rotation.y).toBeCloseTo(0, 9);
    view.setWalkers([{ look: "tourist", x: 1, y: 1, angle: 0, walked: 0 }]);
    expect(shown(view, "walker:shopper")).toHaveLength(0);
    expect(shown(view, "walker:porter")).toHaveLength(0);
    expect(shown(view, "walker:tourist")).toHaveLength(1);
    view.setWalkers([]);
    expect(shown(view, "walker:tourist")).toHaveLength(0);
  });
});

describe("the cars and their signs", () => {
  it("shows one vehicle for each pose and hides the rest", () => {
    const { view } = level();
    view.setCars([
      { vehicle: "van", x: 3, y: 5.5, angle: 0 },
      { vehicle: "scooter", x: 9, y: 6.5, angle: Math.PI },
    ]);
    const [van] = shown(view, "vehicle:van");
    expect(van?.position.toArray()).toEqual([3, 0, 5.5]);
    expect(van?.rotation.y).toBeCloseTo(Math.PI / 2, 9);
    expect(shown(view, "vehicle:scooter")).toHaveLength(1);
    view.setCars([]);
    expect(shown(view, "vehicle:van")).toHaveLength(0);
    expect(shown(view, "vehicle:scooter")).toHaveLength(0);
  });

  it("stands a sign at each lane's entry, and blinks the lamps of a warned lane in turn", () => {
    const { kit, view } = level();
    const signs = shown(view, "prop:car-sign");
    expect(signs.map((s) => [s.position.x, s.position.z])).toEqual([
      [0.5, expect.closeTo(5.02, 9)],
      [16.5, expect.closeTo(6.02, 9)],
    ]);
    const lamps = () =>
      signs.map((s) => ["lamp-a", "lamp-b"].map((n) => s.getObjectByName(n)?.visible));
    expect(lamps()).toEqual([
      [false, false],
      [false, false],
    ]);
    view.setCarWarnings([true, false]);
    expect(lamps()).toEqual([
      [true, false],
      [false, false],
    ]);
    kit.update(0.3, null);
    view.setCarWarnings([true, false]);
    expect(lamps()[0]).toEqual([false, true]);
    view.setCarWarnings([false, false]);
    expect(lamps()[0]).toEqual([false, false]);
  });
});
