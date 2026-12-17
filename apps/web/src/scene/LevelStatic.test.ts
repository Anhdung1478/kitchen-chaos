import { getLevel } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import { buildLevel, createRendererKit, setModelMeta } from "@kc/game-renderer";
import { Object3D } from "three";
import { describe, expect, it } from "vitest";
import { levelLayoutFrom } from "./levelLayout";
import { countLevelBlockouts, freezeStatic } from "./LevelStatic";

describe("freezeStatic", () => {
  it("stops matrix updates on the level root, the floors and the merged statics only", () => {
    const kit = createRendererKit();
    const view = buildLevel(
      kit,
      levelLayoutFrom(loadLevel(getLevel("starter-kitchen"), 2), "starter-kitchen"),
    );
    freezeStatic(view);
    const frozen = [
      view.root,
      ...view.root.children.filter((c) => /^floor-|^static$/.test(c.name)),
    ];
    const merged = view.root.getObjectByName("static");
    expect(merged).toBeDefined();
    frozen.push(...(merged?.children ?? []));
    expect(frozen.length).toBeGreaterThan(3);
    for (const o of frozen) expect(o.matrixAutoUpdate, o.name).toBe(false);
    // Station handles hold live stacks and heat; they keep updating.
    expect(view.root.getObjectByName("stations")?.matrixAutoUpdate).toBe(true);
    expect(view.station(1).matrixAutoUpdate).toBe(true);
    view.dispose();
    kit.dispose();
  });
});

describe("countLevelBlockouts", () => {
  it("counts the placeholder models in a built level (none for the starter kitchen)", () => {
    const kit = createRendererKit();
    const view = buildLevel(
      kit,
      levelLayoutFrom(loadLevel(getLevel("starter-kitchen"), 2), "starter-kitchen"),
    );
    expect(countLevelBlockouts(view)).toBe(0);
    const stand = new Object3D();
    setModelMeta(stand, {
      key: "x:y",
      family: "env",
      blockout: true,
      anchors: {},
      footprint: [0.5, 0.5],
    });
    view.root.add(stand);
    expect(countLevelBlockouts(view)).toBe(1);
    view.dispose();
    kit.dispose();
  });
});
