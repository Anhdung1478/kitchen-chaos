import { describe, expect, it } from "vitest";
import { createRendererKit, type RendererKit } from "../../kit";
import { INGREDIENT_LOOKS, type IngredientId } from "../../keys";
import { getModelMeta } from "../../meta";
import { BUDGETS } from "../../style/proportions";
import { expectIngredientFamily, measure } from "../../testing/model-assertions";
import { registerProduce } from "./register";

const PRODUCE: readonly IngredientId[] = [
  "carrot",
  "cucumber",
  "onion",
  "lettuce",
  "herbs",
  "potato",
];

function produceKit(): RendererKit {
  const kit = createRendererKit();
  registerProduce(kit.registry);
  return kit;
}

const key = (id: IngredientId, look: string): string => `ingredient:${id}:${look}`;

describe("produce family", () => {
  it("registers a real model for every look the content defines", () => {
    const kit = produceKit();
    for (const id of PRODUCE) {
      for (const look of INGREDIENT_LOOKS[id]) {
        expect(kit.registry.isBlockout(key(id, look)), key(id, look)).toBe(false);
      }
    }
    kit.dispose();
  });

  for (const id of PRODUCE) {
    it(`${id} passes the ingredient family checks`, () => {
      const kit = produceKit();
      expectIngredientFamily(kit, id);
      kit.dispose();
    });
  }

  it("keeps every look within the triangle budget", () => {
    const kit = produceKit();
    for (const id of PRODUCE) {
      for (const look of INGREDIENT_LOOKS[id]) {
        const triangles = measure(kit.registry.createSync(key(id, look))).triangles;
        expect(triangles, key(id, look)).toBeLessThanOrEqual(BUDGETS.ingredient.triangles ?? 0);
      }
    }
    kit.dispose();
  });

  it("makes the raw carrot long and the chopped carrot five flat pieces", () => {
    const kit = produceKit();
    expect(measure(kit.registry.createSync(key("carrot", "raw"))).size.x).toBeGreaterThanOrEqual(
      0.44,
    );
    const chopped = kit.registry.createSync(key("carrot", "chopped"));
    expect(getModelMeta(chopped)?.pieces).toBe(5);
    expect(measure(chopped).size.y).toBeLessThanOrEqual(0.08);
    kit.dispose();
  });

  it("cooks the carrot darker than the chopped carrot", () => {
    const kit = produceKit();
    const cooked = measure(kit.registry.createSync(key("carrot", "cooked"))).meanLuminance;
    const chopped = measure(kit.registry.createSync(key("carrot", "chopped"))).meanLuminance;
    expect(cooked).toBeLessThan(chopped);
    kit.dispose();
  });

  it("builds the same potato in two fresh kits", () => {
    const [a, b] = [produceKit(), produceKit()];
    const read = (kit: RendererKit): Float32Array => {
      const object = kit.registry.createSync(key("potato", "raw"));
      let found: Float32Array | null = null;
      object.traverse((child) => {
        const geometry = (
          child as { geometry?: { getAttribute(n: string): { array: ArrayLike<number> } } }
        ).geometry;
        if (geometry) found = Float32Array.from(geometry.getAttribute("position").array);
      });
      if (!found) throw new Error("no geometry");
      return found;
    };
    expect(Array.from(read(a))).toEqual(Array.from(read(b)));
    a.dispose();
    b.dispose();
  });

  it("shares one geometry between instances of the same look", () => {
    const kit = produceKit();
    const before = kit.geometries.stats().created;
    kit.registry.createSync(key("carrot", "raw"));
    const once = kit.geometries.stats().created;
    kit.registry.createSync(key("carrot", "raw"));
    expect(kit.geometries.stats().created).toBe(once);
    expect(once).toBeGreaterThan(before);
    kit.dispose();
  });

  it("writes no 0x colour literal in the produce sources", () => {
    const files = import.meta.glob("./*.ts", { query: "?raw", import: "default", eager: true });
    const sources = Object.entries(files).filter(([name]) => !name.endsWith(".test.ts"));
    expect(sources.length).toBeGreaterThanOrEqual(7);
    for (const [name, source] of sources) {
      expect(String(source), name).not.toMatch(/0x[0-9a-fA-F]{3,8}/);
    }
  });
});
