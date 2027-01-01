import { Mesh, Vector3, type BufferGeometry, type Object3D } from "three";
import { describe, expect, it } from "vitest";
import { INGREDIENT_LOOKS, type IngredientId } from "../../keys";
import { createRendererKit, type RendererKit } from "../../kit";
import { getModelMeta } from "../../meta";
import { mix, type Rgb } from "../../paint";
import { expectIngredientFamily, measure } from "../../testing/model-assertions";
import { OWN_VESSEL } from "../common";
import { registerProteins } from "../proteins/register";
import { GRILL_BARS, loaf, SLASHES } from "./paint/bread";
import { CURRY, curryBlock, currySauce } from "./paint/curry";
import { BREAD, NOODLE, noodleNest, RICE, RICE_PAPER, riceMound } from "./paint";
import { riceSkein, wheatBrick } from "./paint/noodles";
import { ricePaperStack } from "./paint/rice-paper";
import { riceSack } from "./paint/rice";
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

/** Tighter than BUDGETS.ingredient (1500): the largest look today is 1375 (burnt wheat noodles), so growth shows up here first. */
const TRIANGLE_CEILING = 1400;

const key = (id: IngredientId, look: string): string => `ingredient:${id}:${look}`;

/** A look as the kitchen shows it: food from a pot without the bowl or pot of its own that its picture has. */
function foodOf(kit: RendererKit, id: IngredientId, look: string): Object3D {
  const model = kit.registry.createSync(key(id, look));
  model.getObjectByName(OWN_VESSEL)?.removeFromParent();
  return model;
}

function sizeOf(kit: RendererKit, id: IngredientId, look: string): [number, number, number] {
  const { size } = measure(foodOf(kit, id, look));
  return [size.x, size.y, size.z];
}

/** Mean vertex colour (linear rgb) of the model's own mesh, leaving out the smoke wisp and its own vessel. */
function meanRgb(kit: RendererKit, id: IngredientId, look: string): [number, number, number] {
  const sum: [number, number, number] = [0, 0, 0];
  let n = 0;
  foodOf(kit, id, look).traverse((child) => {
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

/** What the game camera needs between two near-white looks: the footprint (what a top-down view shows) or the height (the side it leans on). */
const NEAR_WHITE_GAP = 0.3;
/** What tells two of them apart where their sizes do not: how far their red or green to blue ratios differ. */
const NEAR_WHITE_TINT = 0.1;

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
      ["bread", "raw", 0.5, 0.181, 0.274],
      ["bread", "cooked", 0.5, 0.182, 0.274],
      ["rice", "raw", 0.43, 0.4, 0.442],
      ["rice", "cooked", 0.34, 0.248, 0.343],
      ["rice-noodles", "raw", 0.5, 0.143, 0.391],
      ["rice-noodles", "cooked", 0.5, 0.112, 0.497],
      ["wheat-noodles", "raw", 0.48, 0.11, 0.403],
      ["wheat-noodles", "cooked", 0.476, 0.174, 0.451],
      ["rice-paper", "raw", 0.5, 0.123, 0.49],
      ["curry-block", "raw", 0.469, 0.12, 0.338],
      ["curry-block", "cooked", 0.426, 0.086, 0.426],
    ];
    for (const [id, look, x, y, z] of caps) {
      const [sx, sy, sz] = sizeOf(kit, id, look);
      expect(sx, `${key(id, look)} x`).toBeLessThanOrEqual(x);
      expect(sy, `${key(id, look)} y`).toBeLessThanOrEqual(y);
      expect(sz, `${key(id, look)} z`).toBeLessThanOrEqual(z);
    }
    // And the shapes the brief calls tall, long or flat really are.
    expect(sizeOf(kit, "rice", "raw")[1]).toBeGreaterThanOrEqual(0.37);
    expect(sizeOf(kit, "rice-paper", "raw")[1]).toBeGreaterThanOrEqual(0.09);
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
      const materials = [...measure(foodOf(kit, id, look)).materials];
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

  it("paints the cooked looks in their own colours", () => {
    const kit = pantryKit();
    // Rice and rice noodles are cool whites, wheat noodles a warm yellow, curry a brown orange.
    for (const id of ["rice", "rice-noodles"] as const) {
      const [r, , b] = meanRgb(kit, id, "cooked");
      expect(b, `${id} cooked`).toBeGreaterThan(r);
    }
    for (const id of ["wheat-noodles", "curry-block"] as const) {
      const [r, g, b] = meanRgb(kit, id, "cooked");
      expect(r, `${id} cooked`).toBeGreaterThan(g * 1.2);
      expect(g, `${id} cooked`).toBeGreaterThan(b * 2);
    }
    // Cooked bread is a toasted brown: darker than the raw loaf.
    const bread = measure(kit.registry.createSync(key("bread", "cooked"))).meanLuminance;
    const raw = measure(kit.registry.createSync(key("bread", "raw"))).meanLuminance;
    expect(bread).toBeLessThan(raw * 0.7);
    // Cooked rice is the whitest thing here: brighter than the sack, and than the cooked wheat noodles.
    for (const [id, look] of [
      ["rice", "raw"],
      ["wheat-noodles", "cooked"],
    ] as const) {
      expect(measure(foodOf(kit, "rice", "cooked")).meanLuminance).toBeGreaterThan(
        measure(kit.registry.createSync(key(id, look))).meanLuminance,
      );
    }
    kit.dispose();
  });

  it("tells the near-white items apart by footprint area or height by 30%, or by their tint", () => {
    const kit = pantryKit();
    // The egg belongs to the proteins family: all three of its looks are part of the near-white group.
    registerProteins(kit.registry);
    // Cooked rice is not one of them: it is seen in its blue bowl, or as part of a dish.
    const items: [IngredientId, string][] = [
      ["rice", "raw"],
      ["rice-noodles", "raw"],
      ["rice-noodles", "cooked"],
      ["rice-paper", "raw"],
      ["egg", "raw"],
      ["egg", "cooked:fry"],
      ["egg", "cooked:boil"],
    ];
    const looks = items.map(([id, look]) => {
      const [x, y, z] = sizeOf(kit, id, look);
      const [r, g, b] = meanRgb(kit, id, look);
      return { k: key(id, look), area: x * z, height: y, red: r / b, green: g / b };
    });
    for (const [i, a] of looks.entries()) {
      for (const b of looks.slice(i + 1)) {
        // Two looks of the egg are the proteins family's business; dry rice noodles are told from cooked ones by the band.
        if ([":egg:", ":rice-noodles:"].some((id) => a.k.includes(id) && b.k.includes(id))) {
          continue;
        }
        const shape = Math.max(differ(a.area, b.area), differ(a.height, b.height));
        // Rice paper lies as wide and flat as the noodles: its green-grey is what sets it apart.
        const tint = Math.max(differ(a.red, b.red), differ(a.green, b.green));
        expect(
          shape >= NEAR_WHITE_GAP || tint >= NEAR_WHITE_TINT,
          `${a.k} against ${b.k}: size ${shape.toFixed(2)}, tint ${tint.toFixed(2)}`,
        ).toBe(true);
      }
    }
    kit.dispose();
  });

  it("heaps the wheat nest at least 30% higher than the flat brick", () => {
    const kit = pantryKit();
    const brick = sizeOf(kit, "wheat-noodles", "raw");
    const nest = sizeOf(kit, "wheat-noodles", "cooked");
    expect(differ(nest[1], brick[1])).toBeGreaterThanOrEqual(0.3);
    kit.dispose();
  });

  it("builds the same noodle nest for the same seed and a different one for another", () => {
    const positions = (seed: number): number[] =>
      Array.from(noodleNest({ kind: "rice", seed }).getAttribute("position").array);
    expect(positions(41)).toEqual(positions(41));
    expect(positions(41)).not.toEqual(positions(42));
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
    const files = import.meta.glob("./**/*.ts", { query: "?raw", import: "default", eager: true });
    const sources = Object.entries(files).filter(([name]) => !name.endsWith(".test.ts"));
    expect(sources.length).toBeGreaterThanOrEqual(8);
    for (const [name, source] of sources) {
      expect(String(source), name).not.toMatch(/0x[0-9a-fA-F]{3,8}/);
    }
  });
});

/** The places of the vertices of a painted (not yet lit) geometry whose colour is `want`. */
function placesOf(g: BufferGeometry, want: Rgb): Vector3[] {
  const position = g.getAttribute("position");
  const color = g.getAttribute("color");
  const found: Vector3[] = [];
  for (let i = 0; i < color.count; i += 1) {
    if (distance([color.getX(i), color.getY(i), color.getZ(i)], want) < 0.002) {
      found.push(new Vector3().fromBufferAttribute(position, i));
    }
  }
  return found;
}

/** How many separate groups the numbers fall into, where a step of more than `gap` starts a new one. */
function groups(values: readonly number[], gap: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.filter((v, i) => i === 0 || v - (sorted[i - 1] ?? v) > gap).length;
}

/** How many vertices of a painted geometry have a green cast. */
function greenVertices(g: BufferGeometry): number {
  const color = g.getAttribute("color");
  let n = 0;
  for (let i = 0; i < color.count; i += 1) {
    if (color.getY(i) > 1.15 * Math.max(color.getX(i), color.getZ(i))) n += 1;
  }
  return n;
}

describe("pantry features that must not vanish", () => {
  it("keeps the loaf's three pale slashes in every state and, grilled, four grill bars", () => {
    for (const finish of ["baked", "grilled"] as const) {
      const g = loaf(finish);
      const crumb = finish === "baked" ? BREAD.crumbLight : BREAD.toastCrumbLight;
      const slashes = placesOf(g, crumb).map((p) => p.x);
      expect(groups(slashes, 0.06), `${finish} slashes`).toBe(SLASHES.length);
      // The bars lie askew: they are counted along a narrow strip down the middle of the loaf.
      const bars = placesOf(g, BREAD.bar)
        .filter((p) => Math.abs(p.z) < 0.03)
        .map((p) => p.x);
      expect(groups(bars, 0.06), `${finish} bars`).toBe(
        finish === "grilled" ? GRILL_BARS.length : 0,
      );
    }
    expect(SLASHES).toHaveLength(3);
    expect(GRILL_BARS).toHaveLength(4);
  });

  it("makes the loaf short and fat, with narrow ends", () => {
    const g = loaf("baked");
    g.computeBoundingBox();
    const box = g.boundingBox;
    if (!box) throw new Error("no box");
    const size = box.getSize(new Vector3());
    expect(size.x / size.z).toBeGreaterThan(1.7);
    expect(size.x / size.z).toBeLessThan(2);
    const position = g.getAttribute("position");
    const wideAt = (low: number, high: number): number => {
      const z: number[] = [];
      for (let i = 0; i < position.count; i += 1) {
        const x = Math.abs(position.getX(i));
        if (x >= low && x <= high) z.push(position.getZ(i));
      }
      return Math.max(...z) - Math.min(...z);
    };
    expect(wideAt(box.max.x * 0.97, box.max.x)).toBeLessThan(wideAt(0, box.max.x) * 0.4);
    g.dispose();
  });

  it("paints bread with its palette: pale slashes, and toasted colours and near-black bars when grilled", () => {
    const [baked, grilled] = [loaf("baked"), loaf("grilled")];
    expect(placesOf(baked, BREAD.crumbLight).length).toBeGreaterThan(0);
    expect(placesOf(baked, BREAD.toastCrumbLight)).toHaveLength(0);
    expect(placesOf(grilled, BREAD.toastCrumbLight).length).toBeGreaterThan(0);
    expect(placesOf(grilled, BREAD.crumbLight)).toHaveLength(0);
    expect(placesOf(grilled, BREAD.bar).length).toBeGreaterThan(0);
  });

  it("keeps the rice sack open and tied: a wide mouth over a narrower neck, a red cord, white grains", () => {
    const g = riceSack();
    const position = g.getAttribute("position");
    const color = g.getAttribute("color");
    const radiusAt = (low: number, high: number): number => {
      let widest = 0;
      for (let i = 0; i < position.count; i += 1) {
        const y = position.getY(i);
        if (y >= low && y <= high)
          widest = Math.max(widest, Math.hypot(position.getX(i), position.getZ(i)));
      }
      return widest;
    };
    const neck = radiusAt(0.215, 0.228);
    expect(radiusAt(0.09, 0.13)).toBeGreaterThan(neck * 1.1);
    expect(radiusAt(0.255, 0.285)).toBeGreaterThan(neck * 1.05);
    // The cord: red all round the neck.
    const red: number[] = [];
    for (let i = 0; i < position.count; i += 1) {
      const y = position.getY(i);
      if (y > 0.205 && y < 0.24 && color.getX(i) > 2.5 * color.getY(i)) {
        red.push(Math.atan2(position.getZ(i), position.getX(i)));
      }
    }
    expect(new Set(red.map((a) => Math.round((a / Math.PI) * 4))).size).toBeGreaterThanOrEqual(8);
    // Every grain is a dab of six vertices.
    expect(placesOf(g, RICE.bright).length / 6).toBeGreaterThanOrEqual(35);
  });

  it("covers the cooked rice with grains that look up and out, and shows no green on it or on the noodles", () => {
    const mound = riceMound();
    const grains = placesOf(mound, RICE.bright);
    expect(grains.length / 6).toBeGreaterThanOrEqual(90);
    const normal = mound.getAttribute("normal");
    const color = mound.getAttribute("color");
    for (let i = 0; i < color.count; i += 1) {
      if (distance([color.getX(i), color.getY(i), color.getZ(i)], RICE.bright) < 0.002) {
        expect(normal.getY(i)).toBeGreaterThan(-0.5);
      }
    }
    expect(greenVertices(mound)).toBe(0);
    expect(greenVertices(noodleNest({ kind: "rice" }))).toBe(0);
  });

  it.each([
    ["dry", riceSkein],
    ["cooked", () => noodleNest({ kind: "rice" })],
  ] as const)("draws the %s rice noodles light on top and darker between", (_name, build) => {
    const g = build();
    const normal = g.getAttribute("normal");
    const color = g.getAttribute("color");
    const mean = (keep: (up: number) => boolean): number => {
      let sum = 0;
      let n = 0;
      for (let i = 0; i < color.count; i += 1) {
        if (!keep(normal.getY(i))) continue;
        sum += color.getX(i) + color.getY(i) + color.getZ(i);
        n += 1;
      }
      return sum / n;
    };
    expect(mean((up) => up > 0.8)).toBeGreaterThan(mean((up) => up < 0.5) * 1.1);
  });

  it("holds the dry rice noodles with one blue paper band, which the cooked ones have not", () => {
    const blue = (g: BufferGeometry): number[] => {
      const position = g.getAttribute("position");
      const color = g.getAttribute("color");
      const x: number[] = [];
      for (let i = 0; i < color.count; i += 1) {
        if (color.getZ(i) > 3 * color.getX(i)) x.push(position.getX(i));
      }
      return x;
    };
    expect(groups(blue(riceSkein()), 0.06)).toBe(1);
    expect(blue(noodleNest({ kind: "rice" }))).toHaveLength(0);
    expect(placesOf(riceSkein(), NOODLE.rice.dry.deep).length).toBeGreaterThan(0);
  });

  it("keeps the wheat brick's seven wavy noodles with five waves each", () => {
    const g = wheatBrick();
    const position = g.getAttribute("position");
    const uv = g.getAttribute("uv");
    // uv is (row across the brick, step along it): the odd rows are the ridges of the noodles.
    for (let ridge = 1; ridge <= 13; ridge += 2) {
      const at = new Map<number, number>();
      for (let i = 0; i < position.count; i += 1) {
        const along = uv.getY(i);
        if (uv.getX(i) === ridge && along >= 0 && along <= 20) at.set(along, position.getZ(i));
      }
      const z = [...at].sort(([a], [b]) => a - b).map(([, v]) => v);
      expect(z).toHaveLength(21);
      const mid = z.reduce((a, b) => a + b, 0) / z.length;
      expect(Math.max(...z) - Math.min(...z), `ridge ${ridge}`).toBeGreaterThan(0.015);
      let crossings = 0;
      for (let i = 1; i < z.length; i += 1) {
        if (((z[i - 1] ?? 0) - mid) * ((z[i] ?? 0) - mid) < 0) crossings += 1;
      }
      expect(crossings, `ridge ${ridge}`).toBeGreaterThanOrEqual(8);
    }
  });

  it("piles up five sheets of rice paper with bright rims, a woven imprint across the top one", () => {
    const g = ricePaperStack();
    const position = g.getAttribute("position");
    const color = g.getAttribute("color");
    const light = (i: number): number => (color.getX(i) + color.getY(i) + color.getZ(i)) / 3;
    // The rims of the four sheets under the top one, at their own heights.
    for (let k = 0; k < 4; k += 1) {
      let rim = 0;
      for (let i = 0; i < position.count; i += 1) {
        if (Math.abs(position.getY(i) - (k * 0.0135 + 0.0075)) < 1e-4 && light(i) > 0.7) rim += 1;
      }
      expect(rim, `sheet ${k}`).toBeGreaterThan(20);
    }
    // The imprint: darker lines high on the top sheet, from side to side and from front to back.
    const lines: Vector3[] = [];
    for (let i = 0; i < position.count; i += 1) {
      if (position.getY(i) > 0.062 && light(i) < 0.45) {
        lines.push(new Vector3().fromBufferAttribute(position, i));
      }
    }
    for (const axis of ["x", "z"] as const) {
      const values = lines.map((p) => p[axis]);
      expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.3);
    }
    expect(placesOf(g, RICE_PAPER.deep).length).toBeGreaterThan(0);
  });

  it("keeps the curry tablet's 4 x 2 squares and its foil on one end", () => {
    // Turned back square to the axes.
    const g = curryBlock().rotateY(0.2);
    const score = placesOf(g, mix(CURRY.rouxDeep, CURRY.rouxFoot, 0.8));
    // Across the middle of a square, only the scores that cross that line are left: five along, three across.
    const along = score.filter((p) => Math.abs(p.z - 0.027) < 0.006).map((p) => p.x);
    const across = score.filter((p) => Math.abs(p.x - 0.022) < 0.01).map((p) => p.z);
    expect(groups(along, 0.04)).toBe(5);
    expect(groups(across, 0.04)).toBe(3);
    // The foil is cool (more blue than red): it wraps the left end over the top, the right end is bare gold.
    const position = g.getAttribute("position");
    const color = g.getAttribute("color");
    let wrapped = 0;
    for (let i = 0; i < color.count; i += 1) {
      if (position.getY(i) < 0.08 || color.getZ(i) <= color.getX(i)) continue;
      expect(position.getX(i)).toBeLessThan(0);
      wrapped += 1;
    }
    expect(wrapped).toBeGreaterThan(0);
    expect(placesOf(g, CURRY.foilShade).length).toBeGreaterThan(0);
  });

  it("stirs cream into the curry sauce and leaves three squares of roux melting in it", () => {
    const triangles = (o: Parameters<typeof currySauce>[0]): number =>
      currySauce(o).getAttribute("position").count / 3;
    const bare = triangles({ cream: 0 });
    expect(triangles({})).toBeGreaterThan(bare);
    expect(triangles({ lumps: 3 })).toBe(
      triangles({}) + 3 * (triangles({ lumps: 1 }) - triangles({})),
    );
    expect(placesOf(currySauce({ lumps: 3 }), CURRY.rouxLight).length).toBeGreaterThan(0);
    expect(placesOf(currySauce(), CURRY.rouxLight)).toHaveLength(0);
  });
});
