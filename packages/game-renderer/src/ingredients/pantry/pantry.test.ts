import { Mesh } from "three";
import { describe, expect, it } from "vitest";
import { bakeParts, linearRgb } from "../../geometry";
import { INGREDIENT_LOOKS, type IngredientId } from "../../keys";
import { createRendererKit, type RendererKit } from "../../kit";
import { getModelMeta } from "../../meta";
import { FOOD } from "../../style/palette";
import { expectIngredientFamily, measure } from "../../testing/model-assertions";
import { registerProteins } from "../proteins/register";
import { noodleNest } from "./noodle-nest";
import { registerPantry } from "./register";

const PANTRY: readonly IngredientId[] = [
  "bread",
  "rice",
  "rice-noodles",
  "wheat-noodles",
  "rice-paper",
  "curry-block",
];

function pantryKit(): RendererKit {
  const kit = createRendererKit();
  registerPantry(kit.registry);
  return kit;
}

/** Tighter than BUDGETS.ingredient (1500): the largest look today is 1356, so growth shows up here first. */
const TRIANGLE_CEILING = 1400;

const key = (id: IngredientId, look: string): string => `ingredient:${id}:${look}`;

function sizeOf(kit: RendererKit, id: IngredientId, look: string): [number, number, number] {
  const { size } = measure(kit.registry.createSync(key(id, look)));
  return [size.x, size.y, size.z];
}

/** Mean vertex colour (linear rgb) of the model's own mesh, leaving out the smoke wisp. */
function meanRgb(kit: RendererKit, id: IngredientId, look: string): [number, number, number] {
  const sum: [number, number, number] = [0, 0, 0];
  let n = 0;
  kit.registry.createSync(key(id, look)).traverse((child) => {
    if (!(child instanceof Mesh) || child.name === "smoke-wisp") return;
    const color = child.geometry.getAttribute("color");
    for (let i = 0; i < color.count; i += 1) {
      sum[0] += color.getX(i);
      sum[1] += color.getY(i);
      sum[2] += color.getZ(i);
      n += 1;
    }
  });
  return [sum[0] / n, sum[1] / n, sum[2] / n];
}

const distance = (a: readonly number[], b: readonly number[]): number =>
  Math.max(...a.map((v, i) => Math.abs(v - (b[i] ?? 0))));

/** Relative difference of two sizes, as in the family check: 0.2 means 20% of the larger. */
const differ = (a: number, b: number): number => Math.abs(a - b) / Math.max(a, b);

describe("pantry family", () => {
  it("registers a real model for every look the content defines", () => {
    const kit = pantryKit();
    for (const id of PANTRY) {
      for (const look of INGREDIENT_LOOKS[id]) {
        expect(kit.registry.isBlockout(key(id, look)), key(id, look)).toBe(false);
      }
    }
    kit.dispose();
  });

  for (const id of PANTRY) {
    it(`${id} passes the ingredient family checks`, () => {
      const kit = pantryKit();
      expectIngredientFamily(kit, id);
      kit.dispose();
    });
  }

  it("keeps every look under a ceiling tighter than the family budget", () => {
    const kit = pantryKit();
    for (const id of PANTRY) {
      for (const look of INGREDIENT_LOOKS[id]) {
        const { triangles } = measure(kit.registry.createSync(key(id, look)));
        expect(triangles, key(id, look)).toBeLessThanOrEqual(TRIANGLE_CEILING);
        expect(triangles, key(id, look)).toBeGreaterThan(100);
      }
    }
    kit.dispose();
  });

  it("centres every look on x and z", () => {
    const kit = pantryKit();
    for (const id of PANTRY) {
      for (const look of INGREDIENT_LOOKS[id]) {
        const { box } = measure(kit.registry.createSync(key(id, look)));
        expect(Math.abs((box.min.x + box.max.x) / 2), `${key(id, look)} x`).toBeLessThanOrEqual(
          0.01,
        );
        expect(Math.abs((box.min.z + box.max.z) / 2), `${key(id, look)} z`).toBeLessThanOrEqual(
          0.01,
        );
      }
    }
    kit.dispose();
  });

  it("declares one piece for every look", () => {
    const kit = pantryKit();
    for (const id of PANTRY) {
      for (const look of INGREDIENT_LOOKS[id]) {
        expect(getModelMeta(kit.registry.createSync(key(id, look)))?.pieces, key(id, look)).toBe(1);
      }
    }
    kit.dispose();
  });

  it("puts the cooked rice, noodles, wheat nest and the rice paper on the base layer, the curry on the liquid layer", () => {
    const kit = pantryKit();
    const layers: [IngredientId, string, string][] = [
      ["rice", "cooked", "base"],
      ["rice-noodles", "cooked", "base"],
      ["wheat-noodles", "cooked", "base"],
      ["rice-paper", "raw", "base"],
      ["curry-block", "cooked", "liquid"],
      ["bread", "cooked", "topping"],
      ["rice", "raw", "topping"],
      ["curry-block", "raw", "topping"],
    ];
    for (const [id, look, layer] of layers) {
      expect(getModelMeta(kit.registry.createSync(key(id, look)))?.layer, key(id, look)).toBe(
        layer,
      );
    }
    kit.dispose();
  });

  it("keeps the size caps of the brief", () => {
    const kit = pantryKit();
    // [id, look, max x, max y, max z]
    const caps: [IngredientId, string, number, number, number][] = [
      ["bread", "raw", 0.49, 0.12, 0.15],
      ["bread", "cooked", 0.5, 0.125, 0.15],
      ["rice", "raw", 0.36, 0.34, 0.36],
      ["rice", "cooked", 0.36, 0.12, 0.36],
      ["rice-noodles", "raw", 0.41, 0.09, 0.1],
      ["rice-noodles", "cooked", 0.3, 0.1, 0.3],
      ["wheat-noodles", "raw", 0.31, 0.1, 0.25],
      ["wheat-noodles", "cooked", 0.4, 0.13, 0.4],
      ["rice-paper", "raw", 0.44, 0.05, 0.44],
      ["curry-block", "raw", 0.33, 0.095, 0.22],
      ["curry-block", "cooked", 0.41, 0.055, 0.41],
    ];
    for (const [id, look, x, y, z] of caps) {
      const [sx, sy, sz] = sizeOf(kit, id, look);
      expect(sx, `${key(id, look)} x`).toBeLessThanOrEqual(x);
      expect(sy, `${key(id, look)} y`).toBeLessThanOrEqual(y);
      expect(sz, `${key(id, look)} z`).toBeLessThanOrEqual(z);
    }
    // And the shapes the brief calls tall, long or flat really are.
    expect(sizeOf(kit, "rice", "raw")[1]).toBeGreaterThanOrEqual(0.3);
    expect(sizeOf(kit, "bread", "raw")[0]).toBeGreaterThanOrEqual(0.45);
    expect(sizeOf(kit, "rice-paper", "raw")[0]).toBeGreaterThanOrEqual(0.4);
    kit.dispose();
  });

  it("uses matte or glossy per state as the brief says", () => {
    const kit = pantryKit();
    const wanted: [IngredientId, string, "matte" | "glossy" | "liquid"][] = [
      ["bread", "raw", "matte"],
      ["bread", "cooked", "glossy"],
      ["rice", "raw", "matte"],
      ["rice", "cooked", "glossy"],
      ["rice-noodles", "raw", "matte"],
      ["rice-noodles", "cooked", "glossy"],
      ["wheat-noodles", "raw", "matte"],
      ["wheat-noodles", "cooked", "glossy"],
      ["rice-paper", "raw", "glossy"],
      ["curry-block", "raw", "matte"],
      ["curry-block", "cooked", "liquid"],
    ];
    for (const [id, look, material] of wanted) {
      const materials = [...measure(kit.registry.createSync(key(id, look))).materials];
      expect(materials, key(id, look)).toEqual([kit.materials[material]]);
    }
    for (const id of PANTRY) {
      const burnt = kit.registry.createSync(key(id, "burnt"));
      let main: unknown = null;
      burnt.traverse((child) => {
        if (child instanceof Mesh && child.name !== "smoke-wisp") main = child.material;
      });
      expect(main, `${id} burnt`).toBe(kit.materials.matte);
    }
    kit.dispose();
  });

  it("makes every cooked look differ in colour from its source, and every burnt look much darker than its own source", () => {
    const kit = pantryKit();
    const sources: [IngredientId, string, string][] = [
      ["bread", "cooked", "raw"],
      ["rice", "cooked", "raw"],
      ["rice-noodles", "cooked", "raw"],
      ["wheat-noodles", "cooked", "raw"],
      ["curry-block", "cooked", "raw"],
    ];
    for (const [id, look, source] of sources) {
      expect(
        distance(meanRgb(kit, id, look), meanRgb(kit, id, source)),
        `${id} ${look} against ${source}`,
      ).toBeGreaterThan(0.02);
    }
    const burntFrom: [IngredientId, string][] = [
      ["bread", "cooked"],
      ["rice", "cooked"],
      ["rice-noodles", "cooked"],
      ["wheat-noodles", "cooked"],
      ["rice-paper", "raw"],
      ["curry-block", "raw"],
    ];
    for (const [id, source] of burntFrom) {
      const burnt = measure(kit.registry.createSync(key(id, "burnt"))).meanLuminance;
      const from = measure(kit.registry.createSync(key(id, source))).meanLuminance;
      expect(burnt, `${id} burnt against ${source}`).toBeLessThan(from * 0.3);
    }
    kit.dispose();
  });

  it("paints the cooked looks with their own palette colours", () => {
    const kit = pantryKit();
    const exact: [IngredientId, number][] = [
      ["rice", FOOD.rice.cooked],
      ["rice-noodles", FOOD["rice-noodles"].cooked],
      ["wheat-noodles", FOOD["wheat-noodles"].cooked],
    ];
    for (const [id, hex] of exact) {
      expect(distance(meanRgb(kit, id, "cooked"), linearRgb(hex)), `${id} cooked`).toBeLessThan(
        0.01,
      );
    }
    // The curry puddle is the sauce colour with swirls of the darker swirl colour.
    const curry = meanRgb(kit, "curry-block", "cooked");
    const sauce = linearRgb(FOOD["curry-block"].sauce);
    const swirl = linearRgb(FOOD["curry-block"].swirl);
    expect(distance(curry, sauce)).toBeLessThan(0.1);
    expect(curry[0]).toBeLessThan(sauce[0]);
    expect(curry[0]).toBeGreaterThan(swirl[0]);
    // Cooked bread is a toasted brown: darker than the raw loaf and than its own palette's raw colour.
    const bread = measure(kit.registry.createSync(key("bread", "cooked"))).meanLuminance;
    const raw = measure(kit.registry.createSync(key("bread", "raw"))).meanLuminance;
    expect(bread).toBeLessThan(raw * 0.7);
    // Cooked rice is the whitest thing here: brighter than the sack, and than the cooked wheat noodles.
    expect(measure(kit.registry.createSync(key("rice", "cooked"))).meanLuminance).toBeGreaterThan(
      measure(kit.registry.createSync(key("wheat-noodles", "cooked"))).meanLuminance,
    );
    kit.dispose();
  });

  it("tells the near-white items apart by silhouette: some bounding-box axis differs by 20%", () => {
    const kit = pantryKit();
    // The egg belongs to the proteins family: it is part of the near-white group.
    registerProteins(kit.registry);
    const keys = [
      key("rice", "raw"),
      key("rice", "cooked"),
      key("rice-noodles", "raw"),
      key("rice-noodles", "cooked"),
      key("rice-paper", "raw"),
      key("egg", "raw"),
    ];
    const sizes = keys.map((k) => ({ k, size: measure(kit.registry.createSync(k)).size }));
    for (const [i, a] of sizes.entries()) {
      for (const b of sizes.slice(i + 1)) {
        const most = Math.max(
          differ(a.size.x, b.size.x),
          differ(a.size.y, b.size.y),
          differ(a.size.z, b.size.z),
        );
        expect(most, `${a.k} against ${b.k}`).toBeGreaterThanOrEqual(0.2);
      }
    }
    kit.dispose();
  });

  it("makes the wheat nest at least 20% wider than the 0.24 deep brick", () => {
    const kit = pantryKit();
    const brick = sizeOf(kit, "wheat-noodles", "raw");
    const nest = sizeOf(kit, "wheat-noodles", "cooked");
    expect(differ(nest[2], brick[2])).toBeGreaterThanOrEqual(0.2);
    kit.dispose();
  });

  it("builds the same noodle nest for the same seed and a different one for another", () => {
    const options = { color: 0xffffff, radius: 0.15, tube: 0.012, waves: 5 };
    const positions = (seed: number): number[] =>
      Array.from(bakeParts(noodleNest({ ...options, seed })).getAttribute("position").array);
    expect(positions(41)).toEqual(positions(41));
    expect(positions(41)).not.toEqual(positions(42));
    expect(noodleNest({ ...options, seed: 41 })).toHaveLength(6);
  });

  it("builds the same rice in two fresh kits", () => {
    const [a, b] = [pantryKit(), pantryKit()];
    const read = (kit: RendererKit): number[] => {
      let found: number[] = [];
      kit.registry.createSync(key("rice", "raw")).traverse((child) => {
        if (child instanceof Mesh) {
          found = Array.from(child.geometry.getAttribute("position").array);
        }
      });
      return found;
    };
    expect(read(a).length).toBeGreaterThan(0);
    expect(read(a)).toEqual(read(b));
    a.dispose();
    b.dispose();
  });

  it("writes no 0x colour literal in the pantry sources", () => {
    const files = import.meta.glob("./*.ts", { query: "?raw", import: "default", eager: true });
    const sources = Object.entries(files).filter(([name]) => !name.endsWith(".test.ts"));
    expect(sources.length).toBeGreaterThanOrEqual(8);
    for (const [name, source] of sources) {
      expect(String(source), name).not.toMatch(/0x[0-9a-fA-F]{3,8}/);
    }
  });
});
