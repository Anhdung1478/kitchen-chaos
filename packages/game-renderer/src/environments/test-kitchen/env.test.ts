import { Box3, Mesh } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { triangleCount } from "../../geometry";
import { createRendererKit, type RendererKit } from "../../kit";
import { getModelMeta } from "../../meta";
import { BUDGETS } from "../../style/proportions";
import { layoutFromAscii } from "../ascii-layout";
import { expectEnvRespectsGrid } from "../env-guard";
import { LEVEL_FIXTURES } from "../fixtures";
import { buildLevel } from "../level-builder";

const kits: RendererKit[] = [];
const kit = (): RendererKit => {
  const k = createRendererKit();
  kits.push(k);
  return k;
};
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const fixture = LEVEL_FIXTURES["test-kitchen"];
const layout = layoutFromAscii("test-kitchen", fixture.rows, fixture.crates);

describe("env:test-kitchen", () => {
  it("is registered, fresh and tagged as an env", () => {
    const k = kit();
    expect(k.registry.isBlockout("env:test-kitchen")).toBe(false);
    const a = k.registry.createSync("env:test-kitchen", { theme: "test-kitchen", layout });
    expect(a).not.toBe(k.registry.createSync("env:test-kitchen", { layout }));
    expect(getModelMeta(a)).toMatchObject({
      key: "env:test-kitchen",
      family: "env",
      blockout: false,
    });
  });

  it("is the apron ground only, flat below the floor", () => {
    const env = kit().registry.createSync("env:test-kitchen", { layout });
    const meshes: Mesh[] = [];
    env.traverse((o) => {
      if (o instanceof Mesh) meshes.push(o);
    });
    expect(meshes.map((m) => m.name)).toEqual(["env-ground"]);
    const box = new Box3().setFromObject(env);
    expect(box.max.y).toBeCloseTo(-0.05);
    expect(box.min.x).toBeCloseTo(-8);
    expect(box.max.z).toBeCloseTo(layout.height + 8);
    expectEnvRespectsGrid(env, layout);
    expect(triangleCount(env)).toBeLessThanOrEqual(BUDGETS.env.triangles ?? Infinity);
  });

  it("falls back to the fixture layout", () => {
    const env = kit().registry.createSync("env:test-kitchen");
    expect(new Box3().setFromObject(env).max.x).toBeCloseTo(layout.width + 8);
  });

  it("keeps buildLevel within the level limits, measuring everything but station handles and gangplanks", () => {
    const k = kit();
    const level = buildLevel(k, layout);
    let calls = 0;
    let tris = 0;
    for (const child of level.root.children) {
      if (child.name === "stations" || child.name === "live") continue;
      child.traverse((o) => {
        if (o instanceof Mesh && o.visible) {
          calls += 1;
          tris += triangleCount(o);
        }
      });
    }
    expect(calls).toBeLessThanOrEqual(BUDGETS.levelStatic.drawCalls);
    expect(tris).toBeLessThanOrEqual(BUDGETS.levelStatic.triangles ?? Infinity);
    expect(level.stats.drawCalls).toBeLessThanOrEqual(BUDGETS.levelStatic.drawCalls);
    level.dispose();
  });
});
