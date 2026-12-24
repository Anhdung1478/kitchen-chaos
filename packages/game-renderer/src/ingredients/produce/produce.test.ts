import { Mesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { linearRgb } from "../../geometry";
import { createRendererKit, type RendererKit } from "../../kit";
import { INGREDIENT_LOOKS, type IngredientId } from "../../keys";
import { getModelMeta } from "../../meta";
import { FOOD } from "../../style/palette";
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

/** Tighter than BUDGETS.ingredient (1500): the largest look today is 1356, so growth shows up here first. */
const TRIANGLE_CEILING = 1400;

const key = (id: IngredientId, look: string): string => `ingredient:${id}:${look}`;

interface Mean {
  r: number;
  g: number;
  b: number;
  lum: number;
}

function meanColor(kit: RendererKit, id: IngredientId, look: string): Mean {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  kit.registry.createSync(key(id, look)).traverse((child) => {
    if (!(child instanceof Mesh) || child.name === "smoke-wisp") return;
    const color = child.geometry.getAttribute("color");
    for (let i = 0; i < color.count; i += 1) {
      r += color.getX(i);
      g += color.getY(i);
      b += color.getZ(i);
      n += 1;
    }
  });
  const lum = measure(kit.registry.createSync(key(id, look))).meanLuminance;
  return { r: r / n, g: g / n, b: b / n, lum };
}

const rounded = (rgb: readonly number[]): string => rgb.map((v) => v.toFixed(3)).join();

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

  it("keeps every look under a ceiling tighter than the family budget", () => {
    const kit = produceKit();
    for (const id of PRODUCE) {
      for (const look of INGREDIENT_LOOKS[id]) {
        const triangles = measure(kit.registry.createSync(key(id, look))).triangles;
        expect(triangles, key(id, look)).toBeLessThanOrEqual(TRIANGLE_CEILING);
      }
    }
    kit.dispose();
  });

  it("centres every look on x and z", () => {
    const kit = produceKit();
    for (const id of PRODUCE) {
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

  it("declares the piece counts of the brief", () => {
    const kit = produceKit();
    const counts: [IngredientId, number][] = [
      ["carrot", 5],
      ["cucumber", 6],
      ["onion", 10],
      ["lettuce", 7],
      ["herbs", 32],
      ["potato", 4],
    ];
    for (const [id, pieces] of counts) {
      expect(getModelMeta(kit.registry.createSync(key(id, "chopped")))?.pieces, id).toBe(pieces);
    }
    kit.dispose();
  });

  it("keeps the height caps of the brief", () => {
    const kit = produceKit();
    const caps: [IngredientId, string, number][] = [
      ["herbs", "chopped", 0.08],
      ["onion", "chopped", 0.06],
      ["potato", "chopped", 0.25],
      ["onion", "raw", 0.38],
      ["herbs", "raw", 0.16],
      ["carrot", "chopped", 0.2],
    ];
    for (const [id, look, cap] of caps) {
      const height = measure(kit.registry.createSync(key(id, look))).size.y;
      expect(height, key(id, look)).toBeLessThanOrEqual(cap);
    }
    kit.dispose();
  });

  it("uses matte for raw and chopped, glossy for cooked", () => {
    const kit = produceKit();
    for (const id of PRODUCE) {
      for (const look of INGREDIENT_LOOKS[id].filter((l) => l !== "burnt")) {
        const wanted = look === "cooked" ? kit.materials.glossy : kit.materials.matte;
        const materials = [...measure(kit.registry.createSync(key(id, look))).materials];
        expect(materials, key(id, look)).toEqual([wanted]);
      }
    }
    kit.dispose();
  });

  it("tells chopped, cooked and burnt apart by colour", () => {
    const kit = produceKit();
    const mean = (id: IngredientId, look: string): Mean => meanColor(kit, id, look);
    for (const id of ["carrot", "potato"] as const) {
      const chopped = mean(id, "chopped");
      const cooked = mean(id, "cooked");
      const burnt = mean(id, "burnt");
      expect(cooked.lum, `${id} cooked darker than chopped`).toBeLessThan(chopped.lum * 0.85);
      expect(burnt.lum, `${id} burnt darker than cooked`).toBeLessThan(cooked.lum * 0.3);
      // Still warm food colours: red over green over blue.
      expect(cooked.r > cooked.g && cooked.g > cooked.b, `${id} cooked is warm`).toBe(true);
    }
    // Carrot stays orange (red far above green); potato stays golden (green close to red).
    const carrot = mean("carrot", "cooked");
    const potato = mean("potato", "cooked");
    expect(carrot.g / carrot.r).toBeLessThan(0.45);
    expect(potato.g / potato.r).toBeGreaterThan(carrot.g / carrot.r + 0.05);
    kit.dispose();
  });

  it("pins the state colours of cucumber, onion, lettuce and herbs", () => {
    const kit = produceKit();
    // [id, chopped luminance relative to raw: min, max]
    const expected: [IngredientId, number, number][] = [
      ["cucumber", 1.6, 4],
      ["onion", 1.3, 5],
      ["lettuce", 0.5, 5],
      ["herbs", 0.5, 5],
    ];
    for (const [id, low, high] of expected) {
      const raw = meanColor(kit, id, "raw");
      const chopped = meanColor(kit, id, "chopped");
      const burnt = meanColor(kit, id, "burnt");
      const ratio = chopped.lum / raw.lum;
      expect(ratio, `${id} chopped/raw luminance`).toBeGreaterThan(low);
      expect(ratio, `${id} chopped/raw luminance`).toBeLessThan(high);
      const apart = Math.hypot(chopped.r - raw.r, chopped.g - raw.g, chopped.b - raw.b);
      expect(apart, `${id} chopped differs from raw`).toBeGreaterThan(0.02);
      expect(burnt.lum, `${id} burnt is dark`).toBeLessThan(0.05);
      expect(burnt.lum, `${id} burnt darker than raw`).toBeLessThan(raw.lum * 0.4);
    }
    kit.dispose();
  });

  it("makes the raw carrot long and the chopped carrot five pieces, lower than it is wide", () => {
    const kit = produceKit();
    expect(measure(kit.registry.createSync(key("carrot", "raw"))).size.x).toBeGreaterThanOrEqual(
      0.44,
    );
    const chopped = kit.registry.createSync(key("carrot", "chopped"));
    expect(getModelMeta(chopped)?.pieces).toBe(5);
    const { x, y } = measure(chopped).size;
    expect(y).toBeLessThanOrEqual(x / 2);
    kit.dispose();
  });

  it("keeps what names the carrot, potato and lettuce in every state", () => {
    const kit = produceKit();
    const { carrot, potato, lettuce } = FOOD;
    for (const [id, look, hexes] of [
      ["carrot", "raw", [carrot.leaf]],
      ["carrot", "chopped", [carrot.leaf, carrot.core]],
      ["carrot", "cooked", [carrot.leaf, carrot.cookedCore]],
      ["carrot", "burnt", [carrot.burntLeaf, carrot.burntCore]],
      ["potato", "raw", [potato.eye]],
      ["potato", "chopped", [potato.eye, potato.raw, potato.flesh]],
      ["potato", "cooked", [potato.eye, potato.cookedSkin, potato.cooked]],
      ["potato", "burnt", [potato.burntFlesh]],
      ["lettuce", "raw", [lettuce.rib, lettuce.outer]],
      ["lettuce", "chopped", [lettuce.rib, lettuce.raw]],
      ["lettuce", "burnt", [lettuce.burntRib]],
    ] as const) {
      const colors: Set<string> = new Set();
      kit.registry.createSync(key(id, look)).traverse((child) => {
        if (!(child instanceof Mesh)) return;
        const color = child.geometry.getAttribute("color");
        for (let i = 0; i < color.count; i += 1) {
          colors.add(rounded([color.getX(i), color.getY(i), color.getZ(i)]));
        }
      });
      for (const hex of hexes) {
        expect(colors.has(rounded(linearRgb(hex))), `${key(id, look)} ${hex.toString(16)}`).toBe(
          true,
        );
      }
    }
    kit.dispose();
  });

  /** The triangles of a look that have this colour: their area, middle height and mean normal. */
  function facing(id: IngredientId, look: string, hex: number) {
    const kit = produceKit();
    const mean = new Vector3();
    let [area, height, count] = [0, 0, 0];
    kit.registry.createSync(key(id, look)).traverse((child) => {
      if (!(child instanceof Mesh) || child.name === "smoke-wisp") return;
      const [position, color] = [
        child.geometry.getAttribute("position"),
        child.geometry.getAttribute("color"),
      ];
      const wanted = rounded(linearRgb(hex));
      for (let i = 0; i < position.count; i += 3) {
        if (rounded([color.getX(i), color.getY(i), color.getZ(i)]) !== wanted) continue;
        const [a, b, c] = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(position, i + k));
        if (!a || !b || !c) continue;
        const cross = b.clone().sub(a).cross(c.clone().sub(a));
        mean.addScaledVector(cross, 0.5);
        height += ((a.y + b.y + c.y) / 3) * (cross.length() / 2);
        area += cross.length() / 2;
        count += 1;
      }
    });
    kit.dispose();
    return { area, count, height: height / area, normal: mean.normalize() };
  }

  it("turns the cut end of the raw cucumber to the camera, which looks down from the front", () => {
    const camera = new Vector3(0, Math.sin((55 * Math.PI) / 180), Math.cos((55 * Math.PI) / 180));
    const cut = facing("cucumber", "raw", FOOD.cucumber.cut);
    const seeds = facing("cucumber", "raw", FOOD.cucumber.cutRing);
    expect(cut.normal.dot(camera)).toBeGreaterThan(0.6);
    expect(cut.area).toBeGreaterThan(0.01);
    expect(seeds.normal.dot(cut.normal)).toBeGreaterThan(0.99);
    // Dark skin and pale stripes are both plain to see.
    const [dark, pale] = [FOOD.cucumber.raw, FOOD.cucumber.stripe].map(
      (hex) => facing("cucumber", "raw", hex).area,
    );
    expect((pale ?? 0) / (dark ?? 1)).toBeGreaterThan(0.4);
    expect((pale ?? 0) / (dark ?? 1)).toBeLessThan(1);
  });

  it("gives the raw onion a paper neck above its bulb, dark lines and roots under it", () => {
    const { raw: bulbHigh, line, neck, root } = FOOD.onion;
    const lines = facing("onion", "raw", line);
    expect(lines.count).toBeGreaterThan(8 * 16);
    expect(facing("onion", "raw", neck).height).toBeGreaterThan(lines.height + 0.08);
    expect(facing("onion", "raw", root).height).toBeLessThan(lines.height - 0.05);
    expect(facing("onion", "chopped", bulbHigh).count).toBeGreaterThan(0);
  });

  it("spreads the raw herbs into a fan of large leaves in two greens, tied with a pale string", () => {
    const { raw, leafLight, string, burntLeaf } = FOOD.herbs;
    // Leaves seen from above: more than a third of a tile square, most of the bunch.
    const leaves = [raw, leafLight].map((hex) => facing("herbs", "raw", hex));
    for (const leaf of leaves) expect(leaf.area).toBeGreaterThan(0.05);
    expect(facing("herbs", "raw", string).count).toBeGreaterThan(20);
    expect(facing("herbs", "burnt", burntLeaf).count).toBe(
      leaves.reduce((sum, leaf) => sum + leaf.count, 0),
    );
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
