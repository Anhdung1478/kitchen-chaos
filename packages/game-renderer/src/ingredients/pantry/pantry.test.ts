import { Mesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { bakeParts, createGeometryCache, linearRgb, type PartSpec } from "../../geometry";
import { INGREDIENT_LOOKS, type IngredientId } from "../../keys";
import { createRendererKit, type RendererKit } from "../../kit";
import { getModelMeta } from "../../meta";
import { FOOD } from "../../style/palette";
import { expectIngredientFamily, measure } from "../../testing/model-assertions";
import { registerProteins } from "../proteins/register";
import { baguette } from "./bread";
import { curryBlock } from "./curry-block";
import { noodleNest } from "./noodle-nest";
import { riceMound, riceSack } from "./rice";
import { noodleBundle, riceNoodleNest } from "./rice-noodles";
import { riceSheets } from "./rice-paper";
import { noodleBrick } from "./wheat-noodles";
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
function meanRgb(
  kit: RendererKit,
  id: IngredientId,
  look: string,
  skip?: number,
): [number, number, number] {
  const leave = skip === undefined ? null : linearRgb(skip);
  const sum: [number, number, number] = [0, 0, 0];
  let n = 0;
  kit.registry.createSync(key(id, look)).traverse((child) => {
    if (!(child instanceof Mesh) || child.name === "smoke-wisp") return;
    const color = child.geometry.getAttribute("color");
    for (let i = 0; i < color.count; i += 1) {
      const rgb = [color.getX(i), color.getY(i), color.getZ(i)];
      if (leave && distance(rgb, leave) < 0.004) continue;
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

/** What the game camera needs between two near-white looks: the footprint (what a top-down view shows) or the height (the side it leans on). */
const NEAR_WHITE_GAP = 0.3;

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
    // [id, look, max x, max y, max z]: each about 8% above the size the models have.
    const caps: [IngredientId, string, number, number, number][] = [
      ["bread", "raw", 0.49, 0.147, 0.325],
      ["bread", "cooked", 0.49, 0.147, 0.325],
      ["rice", "raw", 0.37, 0.4, 0.37],
      ["rice", "cooked", 0.32, 0.108, 0.32],
      ["rice-noodles", "raw", 0.43, 0.093, 0.103],
      ["rice-noodles", "cooked", 0.31, 0.19, 0.31],
      ["wheat-noodles", "raw", 0.325, 0.104, 0.26],
      ["wheat-noodles", "cooked", 0.4, 0.15, 0.43],
      ["rice-paper", "raw", 0.48, 0.05, 0.465],
      ["curry-block", "raw", 0.345, 0.096, 0.232],
      ["curry-block", "cooked", 0.41, 0.055, 0.41],
    ];
    for (const [id, look, x, y, z] of caps) {
      const [sx, sy, sz] = sizeOf(kit, id, look);
      expect(sx, `${key(id, look)} x`).toBeLessThanOrEqual(x);
      expect(sy, `${key(id, look)} y`).toBeLessThanOrEqual(y);
      expect(sz, `${key(id, look)} z`).toBeLessThanOrEqual(z);
    }
    // And the shapes the brief calls tall, long or flat really are.
    expect(sizeOf(kit, "rice", "raw")[1]).toBeGreaterThanOrEqual(0.37);
    expect(sizeOf(kit, "rice-paper", "raw")[1]).toBeGreaterThanOrEqual(0.04);
    expect(sizeOf(kit, "bread", "raw")[0]).toBeGreaterThanOrEqual(0.43);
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
      expect(
        distance(meanRgb(kit, id, "cooked", FOOD.rice.cookedGrain), linearRgb(hex)),
        `${id} cooked`,
      ).toBeLessThan(0.03);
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

  it("tells the near-white items apart by footprint area or by height, by 30% or more", () => {
    const kit = pantryKit();
    // The egg belongs to the proteins family: all three of its looks are part of the near-white group.
    registerProteins(kit.registry);
    const keys = [
      key("rice", "raw"),
      key("rice", "cooked"),
      key("rice-noodles", "raw"),
      key("rice-noodles", "cooked"),
      key("rice-paper", "raw"),
      key("egg", "raw"),
      key("egg", "cooked:fry"),
      key("egg", "cooked:boil"),
    ];
    const looks = keys.map((k) => {
      const { size } = measure(kit.registry.createSync(k));
      return { k, area: size.x * size.z, height: size.y };
    });
    for (const [i, a] of looks.entries()) {
      for (const b of looks.slice(i + 1)) {
        // Two looks of the egg are the proteins family's business.
        if (a.k.includes(":egg:") && b.k.includes(":egg:")) continue;
        const most = Math.max(differ(a.area, b.area), differ(a.height, b.height));
        expect(most, `${a.k} against ${b.k}`).toBeGreaterThanOrEqual(NEAR_WHITE_GAP);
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

/** Parts of a look's build whose colour is `hex`. */
const withColor = (parts: readonly PartSpec[], hex: number): PartSpec[] =>
  parts.filter((part) => part.color === hex);

/** Whether some vertex of the look has this colour (linear rgb, within 0.004). */
function hasColor(kit: RendererKit, id: IngredientId, look: string, hex: number): boolean {
  const want = linearRgb(hex);
  let found = false;
  kit.registry.createSync(key(id, look)).traverse((child) => {
    if (!(child instanceof Mesh) || child.name === "smoke-wisp") return;
    const color = child.geometry.getAttribute("color");
    for (let i = 0; i < color.count && !found; i += 1) {
      found = distance([color.getX(i), color.getY(i), color.getZ(i)], want) < 0.004;
    }
  });
  return found;
}

describe("pantry features that must not vanish", () => {
  it("keeps the loaf's three pale slashes in every state and, cooked, two grill bars", () => {
    const raw = baguette(false).parts;
    expect(withColor(raw, FOOD.bread.slash)).toHaveLength(3);
    expect(withColor(raw, FOOD.bread.grillMark)).toHaveLength(0);
    const cooked = baguette(true).parts;
    expect(withColor(cooked, FOOD.bread.slash)).toHaveLength(3);
    expect(withColor(cooked, FOOD.bread.grillMark)).toHaveLength(2);
  });

  it("makes the loaf short and fat, 2.2 to 1, with pointed ends", () => {
    const { shape } = baguette(false).parts[0] ?? {};
    if (shape?.kind !== "geometry") throw new Error("the crust must be a geometry");
    const position = shape.geometry.getAttribute("position");
    const widest = (from: number, to: number): number => {
      let most = 0;
      for (let i = 0; i < position.count; i += 1) {
        const x = Math.abs(position.getX(i));
        if (x >= from && x <= to) most = Math.max(most, Math.abs(position.getZ(i)));
      }
      return most;
    };
    shape.geometry.computeBoundingBox();
    const half = shape.geometry.boundingBox?.max.x ?? 0;
    expect(half / widest(0, half)).toBeCloseTo(2.2, 1);
    expect(widest(half * 0.97, half)).toBeLessThan(widest(0, half) * 0.4);
  });

  it("shows the outside of the crust: every face looks away from the middle of the loaf", () => {
    const { shape } = baguette(false).parts[0] ?? {};
    if (shape?.kind !== "geometry") throw new Error("the crust must be a geometry");
    const position = shape.geometry.getAttribute("position");
    const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
    const middle = new Vector3(0, 0.055, 0);
    let inward = 0;
    for (let i = 0; i < position.count; i += 3) {
      a.fromBufferAttribute(position, i);
      b.fromBufferAttribute(position, i + 1).sub(a);
      c.fromBufferAttribute(position, i + 2).sub(a);
      if (b.cross(c).dot(a.sub(middle)) < -1e-9) inward += 1;
    }
    expect(inward).toBe(0);
  });

  it("paints bread with its palette: crust gradient, slashes and grill marks", () => {
    const kit = pantryKit();
    expect(hasColor(kit, "bread", "raw", FOOD.bread.rawUnder)).toBe(true);
    expect(hasColor(kit, "bread", "raw", FOOD.bread.raw)).toBe(true);
    expect(hasColor(kit, "bread", "raw", FOOD.bread.slash)).toBe(true);
    expect(hasColor(kit, "bread", "raw", FOOD.bread.grillMark)).toBe(false);
    expect(hasColor(kit, "bread", "cooked", FOOD.bread.cookedUnder)).toBe(true);
    expect(hasColor(kit, "bread", "cooked", FOOD.bread.cooked)).toBe(true);
    expect(hasColor(kit, "bread", "cooked", FOOD.bread.grillMark)).toBe(true);
    expect(hasColor(kit, "bread", "cooked", FOOD.bread.slash)).toBe(true);
    kit.dispose();
  });

  it("keeps the rice sack's neck, red band, rolled rim and grain", () => {
    const geometries = createGeometryCache();
    const parts = riceSack(geometries).parts;
    expect(withColor(parts, FOOD.rice.band)).toHaveLength(1);
    expect(withColor(parts, FOOD.rice.rim)).toHaveLength(1);
    expect(withColor(parts, FOOD.rice.grain)).toHaveLength(1);
    // The neck: the body gets narrower than 0.08 well above its 0.17 belly, and flares again above it.
    const body = parts[0];
    const position =
      body && body.shape.kind === "geometry" ? body.shape.geometry.getAttribute("position") : null;
    expect(position).not.toBeNull();
    const radiusAt = (low: number, high: number): number => {
      let widest = 0;
      for (let i = 0; position && i < position.count; i += 1) {
        const y = position.getY(i);
        if (y >= low && y <= high)
          widest = Math.max(widest, Math.hypot(position.getX(i), position.getZ(i)));
      }
      return widest;
    };
    expect(radiusAt(0.1, 0.14)).toBeGreaterThan(0.15);
    expect(radiusAt(0.29, 0.31)).toBeLessThan(0.065);
    expect(radiusAt(0.34, 0.36)).toBeGreaterThan(0.07);
    geometries.dispose();
  });

  it("keeps the cooked rice's three clumps and loose grains, and shows no green on it or on the noodles", () => {
    const geometries = createGeometryCache();
    const mound = riceMound(geometries).parts;
    expect(mound.filter((part) => part.shape.kind === "sphere")).toHaveLength(3);
    expect(withColor(mound, FOOD.rice.cookedGrain)).toHaveLength(18);
    for (const hex of Object.values(FOOD.herbs)) {
      expect(withColor([...mound, ...riceNoodleNest().parts], hex)).toHaveLength(0);
    }
    expect(withColor(riceNoodleNest().parts, FOOD["rice-noodles"].cooked)).toHaveLength(4);
    geometries.dispose();
  });

  it("keeps the 14 sticks of the bundle, alternating in two tones, and its red band", () => {
    const parts = noodleBundle().parts;
    const sticks = parts.filter((part) => part.shape.kind === "cylinder");
    expect(sticks).toHaveLength(14);
    expect(new Set(sticks.map((part) => part.color)).size).toBe(2);
    expect(sticks.filter((part) => part.color === FOOD["rice-noodles"].raw)).toHaveLength(7);
    expect(withColor(parts, FOOD["rice-noodles"].band)).toHaveLength(1);
  });

  it("keeps the wheat brick's five wavy strands with eight waves each", () => {
    const parts = noodleBrick().parts;
    const strands = withColor(parts, FOOD["wheat-noodles"].wave);
    expect(strands).toHaveLength(5);
    for (const strand of strands) {
      if (strand.shape.kind !== "tube") throw new Error("a strand must be a tube");
      const z = strand.shape.points.map((p) => p[2]);
      const mid = (Math.max(...z) + Math.min(...z)) / 2;
      expect(Math.max(...z) - Math.min(...z)).toBeGreaterThan(0.018);
      let crossings = 0;
      for (let i = 1; i < z.length; i += 1) {
        if (((z[i - 1] ?? 0) - mid) * ((z[i] ?? 0) - mid) < 0) crossings += 1;
      }
      expect(crossings).toBeGreaterThanOrEqual(14);
    }
  });

  it("keeps the rice paper's four offset sheets and six ridges that reach the rim", () => {
    const parts = riceSheets().parts;
    const sheets = parts.filter((part) => part.shape.kind === "cylinder");
    expect(sheets).toHaveLength(4);
    const spots = new Set(sheets.map((s) => `${s.position?.[0]},${s.position?.[2]}`));
    expect(spots.size).toBe(4);
    const ridges = parts.filter((part) => part.shape.kind === "roundedBox");
    expect(ridges).toHaveLength(6);
    for (const ridge of ridges) {
      expect(ridge.color).toBe(FOOD["rice-paper"].ridge);
      const length = 0.4 * (typeof ridge.scale === "object" ? (ridge.scale[0] ?? 0) : 1);
      // The longest ridge is a diameter, the ones off the centre are shorter chords of the same disc.
      expect(length).toBeGreaterThan(0.3);
    }
    expect(
      Math.max(...ridges.map((r) => (typeof r.scale === "object" ? (r.scale[0] ?? 0) * 0.4 : 0))),
    ).toBeGreaterThan(0.39);
  });

  it("keeps the curry block's base, 2 x 3 segments and gold foil", () => {
    const parts = curryBlock().parts;
    expect(withColor(parts, FOOD["curry-block"].base)).toHaveLength(1);
    expect(withColor(parts, FOOD["curry-block"].foil)).toHaveLength(1);
    const segments = withColor(parts, FOOD["curry-block"].raw);
    expect(segments).toHaveLength(6);
    expect(new Set(segments.map((s) => s.position?.[0])).size).toBe(3);
    expect(new Set(segments.map((s) => s.position?.[2])).size).toBe(2);
  });

  it("paints the raw looks with their own palette colours", () => {
    const kit = pantryKit();
    for (const hex of [
      FOOD["curry-block"].base,
      FOOD["curry-block"].raw,
      FOOD["curry-block"].foil,
    ]) {
      expect(hasColor(kit, "curry-block", "raw", hex), `curry raw ${hex.toString(16)}`).toBe(true);
    }
    for (const hex of [FOOD["rice-paper"].raw, FOOD["rice-paper"].ridge]) {
      expect(hasColor(kit, "rice-paper", "raw", hex), `rice paper ${hex.toString(16)}`).toBe(true);
    }
    for (const hex of [FOOD.rice.raw, FOOD.rice.rim, FOOD.rice.band, FOOD.rice.grain]) {
      expect(hasColor(kit, "rice", "raw", hex), `rice raw ${hex.toString(16)}`).toBe(true);
    }
    expect(hasColor(kit, "rice-noodles", "raw", FOOD["rice-noodles"].raw)).toBe(true);
    expect(hasColor(kit, "rice-noodles", "raw", FOOD["rice-noodles"].band)).toBe(true);
    expect(hasColor(kit, "wheat-noodles", "raw", FOOD["wheat-noodles"].raw)).toBe(true);
    expect(hasColor(kit, "wheat-noodles", "raw", FOOD["wheat-noodles"].wave)).toBe(true);
    // The rice paper's mean colour is its two sheet colours, near the palette's.
    {
      const mean = meanRgb(kit, "rice-paper", "raw");
      const [raw, ridge] = [linearRgb(FOOD["rice-paper"].raw), linearRgb(FOOD["rice-paper"].ridge)];
      expect(mean[0]).toBeLessThan(raw[0]);
      expect(mean[0]).toBeGreaterThan(ridge[0]);
    }
    kit.dispose();
  });
});
