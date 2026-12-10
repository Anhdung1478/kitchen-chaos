import { describe, expect, it } from "vitest";
import { createRendererKit, type RendererKit } from "../../kit";
import { INGREDIENT_LOOKS, type IngredientId } from "../../keys";
import { getModelMeta } from "../../meta";
import { BUDGETS } from "../../style/proportions";
import { expectIngredientFamily, measure } from "../../testing/model-assertions";
import { registerProduce } from "../produce/register";
import { registerProteins } from "./register";

const PROTEINS: readonly IngredientId[] = [
  "pork",
  "beef",
  "chicken",
  "shrimp",
  "egg",
  "soup-bones",
];

function proteinKit(): RendererKit {
  const kit = createRendererKit();
  registerProteins(kit.registry);
  return kit;
}

const key = (id: IngredientId, look: string): string => `ingredient:${id}:${look}`;

describe("protein family", () => {
  it("registers a real model for every look the content defines", () => {
    const kit = proteinKit();
    for (const id of PROTEINS) {
      for (const look of INGREDIENT_LOOKS[id]) {
        expect(kit.registry.isBlockout(key(id, look)), key(id, look)).toBe(false);
      }
    }
    kit.dispose();
  });

  for (const id of PROTEINS) {
    it(`${id} passes the ingredient family checks`, () => {
      const kit = proteinKit();
      expectIngredientFamily(
        kit,
        id,
        id === "egg" ? { exemptPairs: [["cooked", "cooked:boil"]] } : {},
      );
      kit.dispose();
    });
  }

  it("keeps every look within the triangle budget", () => {
    const kit = proteinKit();
    for (const id of PROTEINS) {
      for (const look of INGREDIENT_LOOKS[id]) {
        const triangles = measure(kit.registry.createSync(key(id, look))).triangles;
        expect(triangles, key(id, look)).toBeLessThanOrEqual(BUDGETS.ingredient.triangles ?? 0);
      }
    }
    kit.dispose();
  });

  it("puts soup-bones broth on the liquid layer and everything else on topping", () => {
    const kit = proteinKit();
    for (const id of PROTEINS) {
      for (const look of INGREDIENT_LOOKS[id]) {
        const expected = id === "soup-bones" && look === "cooked" ? "liquid" : "topping";
        expect(getModelMeta(kit.registry.createSync(key(id, look)))?.layer, key(id, look)).toBe(
          expected,
        );
      }
    }
    kit.dispose();
  });

  it("makes the fried egg wide and low against the tall raw egg", () => {
    const kit = proteinKit();
    const fry = measure(kit.registry.createSync(key("egg", "cooked:fry"))).size;
    const raw = measure(kit.registry.createSync(key("egg", "raw"))).size;
    expect(fry.x).toBeGreaterThanOrEqual(0.36);
    expect(fry.y).toBeLessThanOrEqual(0.1);
    expect(raw.y).toBeGreaterThanOrEqual(0.26);
    kit.dispose();
  });

  it("falls back to the cooked egg look for an unknown method", () => {
    const kit = proteinKit();
    const grill = kit.registry.createSync("ingredient:egg:cooked:grill");
    const cooked = kit.registry.createSync(key("egg", "cooked"));
    expect(measure(grill).signature).toBe(measure(cooked).signature);
    expect(getModelMeta(cooked)?.pieces).toBe(2);
    kit.dispose();
  });

  it("turns the shrimp at least 15% brighter when cooked", () => {
    const kit = proteinKit();
    const raw = measure(kit.registry.createSync(key("shrimp", "raw"))).meanLuminance;
    const cooked = measure(kit.registry.createSync(key("shrimp", "cooked"))).meanLuminance;
    expect(Math.abs(cooked - raw) / Math.max(cooked, raw)).toBeGreaterThanOrEqual(0.15);
    kit.dispose();
  });

  it("tells chicken nuggets from potato cubes", () => {
    const kit = proteinKit();
    registerProduce(kit.registry);
    const chicken = measure(kit.registry.createSync(key("chicken", "chopped"))).signature;
    const potato = measure(kit.registry.createSync(key("potato", "chopped"))).signature;
    expect(chicken).not.toBe(potato);
    kit.dispose();
  });

  it("tells the raw meats apart by shape", () => {
    const kit = proteinKit();
    const sizes = (["pork", "beef", "chicken", "shrimp"] as const).map((id) => {
      const s = measure(kit.registry.createSync(key(id, "raw"))).size;
      return `${s.x.toFixed(2)}x${s.y.toFixed(2)}x${s.z.toFixed(2)}`;
    });
    expect(new Set(sizes).size).toBe(4);
    kit.dispose();
  });

  it("builds the same shrimp in two fresh kits", () => {
    const read = (kit: RendererKit): number[] => {
      const object = kit.registry.createSync(key("shrimp", "cooked"));
      let found: number[] = [];
      object.traverse((child) => {
        const geometry = (
          child as { geometry?: { getAttribute(n: string): { array: ArrayLike<number> } } }
        ).geometry;
        if (geometry) found = Array.from(geometry.getAttribute("color").array);
      });
      return found;
    };
    const [a, b] = [proteinKit(), proteinKit()];
    expect(read(a).length).toBeGreaterThan(0);
    expect(read(a)).toEqual(read(b));
    a.dispose();
    b.dispose();
  });

  it("writes no 0x colour literal in the protein sources", () => {
    const files = import.meta.glob("./*.ts", { query: "?raw", import: "default", eager: true });
    const sources = Object.entries(files).filter(([name]) => !name.endsWith(".test.ts"));
    expect(sources.length).toBeGreaterThanOrEqual(8);
    for (const [name, source] of sources) {
      expect(String(source), name).not.toMatch(/0x[0-9a-fA-F]{3,8}/);
    }
  });
});
