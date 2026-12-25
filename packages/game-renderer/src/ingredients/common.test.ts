import { Mesh } from "three";
import { describe, expect, it } from "vitest";
import { createRendererKit } from "../kit";
import { linearRgb, triangleCount } from "../geometry";
import { getModelMeta } from "../meta";
import { measure } from "../testing/model-assertions";
import { burntModel, ingredientModel, pieces, registerIngredient } from "./common";
import { createBlockout } from "../blockout";
import { createModelRegistry, type ModelContext } from "../registry";
import { parseModelKey } from "../keys";

function contextFor(kit: ReturnType<typeof createRendererKit>, key: string): ModelContext {
  const parsed = parseModelKey(key);
  if (!parsed) throw new Error("bad key");
  return {
    key,
    parsed,
    variant: { theme: "starter-kitchen", ingredient: null, layout: null, joined: null },
    kit,
  };
}

const lowBox = () => ({
  parts: [
    {
      shape: { kind: "roundedBox", size: [0.2, 0.1, 0.2], radius: 0.02 } as const,
      color: 0xe9b872,
      position: [0, -0.1, 0] as const,
    },
  ],
  material: "matte" as const,
  layer: "base" as const,
  pieces: 1,
});

describe("ingredientModel", () => {
  it("grounds the geometry and sets the meta", () => {
    const kit = createRendererKit();
    const object = ingredientModel(contextFor(kit, "ingredient:bread:raw"), "bread", "raw", lowBox);
    expect(measure(object).box.min.y).toBeCloseTo(0, 5);
    expect(getModelMeta(object)).toMatchObject({
      family: "ingredient",
      layer: "base",
      pieces: 1,
      blockout: false,
      footprint: [0.25, 0.25],
    });
    kit.dispose();
  });

  it("reuses the cached geometry for the same look", () => {
    const kit = createRendererKit();
    const ctx = contextFor(kit, "ingredient:bread:raw");
    ingredientModel(ctx, "bread", "raw", lowBox);
    const before = kit.geometries.stats().created;
    ingredientModel(ctx, "bread", "raw", lowBox);
    expect(kit.geometries.stats().created).toBe(before);
    kit.dispose();
  });
});

describe("burntModel", () => {
  it("is near black, has a smoke wisp and copies pieces and layer", () => {
    const kit = createRendererKit();
    const object = burntModel(contextFor(kit, "ingredient:bread:burnt"), "bread", lowBox);
    const m = measure(object);
    expect(m.meanLuminance).toBeLessThanOrEqual(0.05);
    const wisp = object.getObjectByName("smoke-wisp") as Mesh;
    expect(wisp).toBeDefined();
    // The wisp is three rounded puffs in one mesh: 84 triangles and one draw call on top of the food's own mesh.
    expect(triangleCount(wisp.geometry)).toBe(84);
    let meshes = 0;
    object.traverse((o) => {
      if (o instanceof Mesh) meshes += 1;
    });
    expect(meshes).toBe(2);
    expect(getModelMeta(object)).toMatchObject({ layer: "base", pieces: 1 });
    expect(m.box.min.y).toBeCloseTo(0, 5);
    kit.dispose();
  });

  it("leaves the parts named as cues in their scorched colour", () => {
    const kit = createRendererKit();
    const [bone, ash] = [0xffffff, 0x5e564c];
    const twoParts = () => {
      const { parts, ...rest } = lowBox();
      return { ...rest, parts: [...parts, ...parts.map((part) => ({ ...part, color: bone }))] };
    };
    const object = burntModel(contextFor(kit, "ingredient:bread:burnt"), "bread", twoParts, [
      [bone, ash],
    ]);
    const color = (object.children[0] as Mesh).geometry.getAttribute("color");
    const [r] = linearRgb(ash);
    const painted = Array.from(
      { length: color.count },
      (_, i) => Math.abs(color.getX(i) - r) < 1e-3,
    );
    // The second box is the bone: all of it is ash, and nothing before it is painted.
    expect(painted.slice(color.count / 2).every(Boolean)).toBe(true);
    expect(painted.slice(0, color.count / 2).some(Boolean)).toBe(false);
    kit.dispose();
  });
});

describe("pieces", () => {
  it("places one copy per layout slot, with yaw and y offset", () => {
    const parts = pieces("fan5", () => [
      { shape: { kind: "icosahedron", radius: 0.02 }, color: 0xffffff },
    ]);
    expect(parts).toHaveLength(5);
    const stacked = pieces("pile6", () => [
      { shape: { kind: "icosahedron", radius: 0.02 }, color: 0xffffff },
    ]);
    expect(stacked[5]?.position?.[1]).toBeCloseTo(0.06, 5);
  });
});

describe("registerIngredient", () => {
  it("registers each look and refuses a look the ingredient does not have", () => {
    const kit = createRendererKit();
    // A registry without the built-in families, so the test does not depend on which ones have landed.
    const registry = createModelRegistry(() => kit, { blockout: createBlockout });
    const factory = (ctx: ModelContext) => ingredientModel(ctx, "cucumber", "raw", lowBox);
    expect(() => registerIngredient(registry, "cucumber", { cooked: factory })).toThrow();
    expect(() => registerIngredient(registry, "cucumber", { raw: undefined })).toThrow(
      /not a function/,
    );
    registerIngredient(registry, "cucumber", { raw: factory });
    expect(registry.isBlockout("ingredient:cucumber:raw")).toBe(false);
    expect(registry.isBlockout("ingredient:cucumber:chopped")).toBe(true);
    kit.dispose();
  });
});
