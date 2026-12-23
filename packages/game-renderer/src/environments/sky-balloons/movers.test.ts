import { Box3, type Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { createRendererKit, type RendererKit } from "../../kit";
import { getModelMeta } from "../../meta";
import type { PlankPose } from "../../types";
import { fixtureLayoutOf } from "../fixtures";
import { buildLevel, type LevelView } from "../level-builder";

const kits: RendererKit[] = [];
function level(): { kit: RendererKit; view: LevelView } {
  const kit = createRendererKit();
  kits.push(kit);
  return { kit, view: buildLevel(kit, fixtureLayoutOf("sky-balloons")) };
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const planks = (view: LevelView): Object3D[] =>
  (view.root.getObjectByName("movers")?.children ?? []).filter(
    (o) => getModelMeta(o)?.key === "prop:turning-plank",
  );
const rest: PlankPose = { angle: 0, joined: true, warning: false };

describe("the turning planks", () => {
  it("lays one at each pivot, hidden until it gets a pose, and turns it by the angle", () => {
    const { view } = level();
    const all = planks(view);
    expect(all.map((p) => [p.position.x, p.position.z])).toEqual([
      [6.5, 4.5],
      [10.5, 4.5],
      [7.5, 8.5],
    ]);
    expect(all.map((p) => p.visible)).toEqual([false, false, false]);
    view.setPlanks([rest, { ...rest, angle: Math.PI / 2 }]);
    expect(all.map((p) => p.visible)).toEqual([true, true, false]);
    view.root.updateMatrixWorld(true);
    // Three tiles from the pivot: east of (6, 4), then south of (10, 4).
    const deck = (i: number): Box3 =>
      new Box3().setFromObject(all[i]?.getObjectByName("deck") as Object3D);
    expect(deck(0).min.x).toBeCloseTo(6, 1);
    expect(deck(0).max.x).toBeCloseTo(9, 1);
    expect(deck(1).min.z).toBeCloseTo(4, 1);
    expect(deck(1).max.z).toBeCloseTo(7, 1);
  });

  it("closes the far end while it joins nothing, and blinks the lamp while it warns", () => {
    const { kit, view } = level();
    const [plank] = planks(view);
    const stop = plank?.getObjectByName("stop");
    const lamp = plank?.getObjectByName("lamp");
    view.setPlanks([{ ...rest, joined: false }]);
    expect(stop?.visible).toBe(true);
    view.setPlanks([{ ...rest, warning: true }]);
    expect(stop?.visible).toBe(false);
    expect(lamp?.visible).toBe(true);
    kit.update(0.3, null);
    view.setPlanks([{ ...rest, warning: true }]);
    expect(lamp?.visible).toBe(false);
  });
});
