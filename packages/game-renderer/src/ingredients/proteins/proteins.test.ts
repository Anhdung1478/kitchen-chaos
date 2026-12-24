import { Mesh, type Object3D } from "three";
import { describe, expect, it } from "vitest";
import { linearRgb } from "../../geometry";
import { createRendererKit, type RendererKit } from "../../kit";
import { INGREDIENT_LOOKS, type IngredientId } from "../../keys";
import { getModelMeta } from "../../meta";
import { FOOD, PALETTE } from "../../style/palette";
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

/** Tighter than BUDGETS.ingredient (1500): the largest look today is 1140 (burnt soup-bones), so growth shows up here first. */
const TRIANGLE_CEILING = 1200;

const key = (id: IngredientId, look: string): string => `ingredient:${id}:${look}`;

interface Mean {
  r: number;
  g: number;
  b: number;
  lum: number;
}

function meshes(object: Object3D): Mesh[] {
  const found: Mesh[] = [];
  object.traverse((child) => {
    if (child instanceof Mesh && child.name !== "smoke-wisp") found.push(child);
  });
  return found;
}

function meanColor(kit: RendererKit, id: IngredientId, look: string): Mean {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  const object = kit.registry.createSync(key(id, look));
  for (const mesh of meshes(object)) {
    const color = mesh.geometry.getAttribute("color");
    for (let i = 0; i < color.count; i += 1) {
      r += color.getX(i);
      g += color.getY(i);
      b += color.getZ(i);
      n += 1;
    }
  }
  return { r: r / n, g: g / n, b: b / n, lum: measure(object).meanLuminance };
}

/** Whole triangles of the model whose three vertices all have this colour. */
function trianglesOfColor(kit: RendererKit, id: IngredientId, look: string, hex: number): number {
  const [r, g, b] = linearRgb(hex);
  let count = 0;
  for (const mesh of meshes(kit.registry.createSync(key(id, look)))) {
    const color = mesh.geometry.getAttribute("color");
    const hit = (i: number): boolean =>
      Math.abs(color.getX(i) - r) < 1e-3 &&
      Math.abs(color.getY(i) - g) < 1e-3 &&
      Math.abs(color.getZ(i) - b) < 1e-3;
    for (let t = 0; t < color.count / 3; t += 1) {
      if (hit(t * 3) && hit(t * 3 + 1) && hit(t * 3 + 2)) count += 1;
    }
  }
  return count;
}

function geometryData(kit: RendererKit, id: IngredientId, look: string): number[] {
  const out: number[] = [];
  for (const mesh of meshes(kit.registry.createSync(key(id, look)))) {
    out.push(
      ...Array.from(mesh.geometry.getAttribute("position").array),
      ...Array.from(mesh.geometry.getAttribute("color").array),
    );
  }
  return out;
}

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

  it("keeps every look under a ceiling tighter than the family budget", () => {
    const kit = proteinKit();
    for (const id of PROTEINS) {
      for (const look of INGREDIENT_LOOKS[id]) {
        const triangles = measure(kit.registry.createSync(key(id, look))).triangles;
        expect(triangles, key(id, look)).toBeLessThanOrEqual(TRIANGLE_CEILING);
      }
    }
    kit.dispose();
  });

  it("centres every look on x and z", () => {
    const kit = proteinKit();
    for (const id of PROTEINS) {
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
    const kit = proteinKit();
    const counts: [IngredientId, string, number][] = [
      ["pork", "raw", 1],
      ["pork", "chopped", 3],
      ["pork", "cooked", 3],
      ["pork", "burnt", 3],
      ["beef", "raw", 1],
      ["beef", "chopped", 5],
      ["beef", "burnt", 1],
      ["chicken", "raw", 1],
      ["chicken", "chopped", 6],
      ["chicken", "cooked", 6],
      ["chicken", "burnt", 6],
      ["shrimp", "raw", 1],
      ["shrimp", "cooked", 1],
      ["shrimp", "burnt", 1],
      ["egg", "raw", 1],
      ["egg", "cooked", 2],
      ["egg", "cooked:fry", 1],
      ["egg", "cooked:boil", 2],
      ["egg", "burnt", 1],
      ["soup-bones", "raw", 1],
      ["soup-bones", "cooked", 1],
      ["soup-bones", "burnt", 1],
    ];
    for (const [id, look, pieces] of counts) {
      expect(getModelMeta(kit.registry.createSync(key(id, look)))?.pieces, key(id, look)).toBe(
        pieces,
      );
    }
    kit.dispose();
  });

  it("keeps the height caps of the brief", () => {
    const kit = proteinKit();
    const caps: [IngredientId, string, number][] = [
      ["pork", "raw", 0.12],
      ["pork", "chopped", 0.08],
      ["pork", "cooked", 0.08],
      ["beef", "raw", 0.12],
      ["beef", "chopped", 0.07],
      ["chicken", "raw", 0.26],
      ["shrimp", "raw", 0.14],
      ["shrimp", "cooked", 0.14],
      ["egg", "cooked:fry", 0.1],
      ["egg", "cooked:boil", 0.12],
      ["soup-bones", "raw", 0.18],
    ];
    for (const [id, look, cap] of caps) {
      const height = measure(kit.registry.createSync(key(id, look))).size.y;
      expect(height, key(id, look)).toBeLessThanOrEqual(cap);
    }
    expect(measure(kit.registry.createSync(key("chicken", "raw"))).size.x).toBeGreaterThanOrEqual(
      0.4,
    );
    kit.dispose();
  });

  it("uses matte for raw and chopped, glossy for cooked, liquid for the broth in its glossy pot", () => {
    const kit = proteinKit();
    for (const id of PROTEINS) {
      for (const look of INGREDIENT_LOOKS[id].filter((l) => l !== "burnt")) {
        const wanted =
          id === "soup-bones" && look === "cooked"
            ? [kit.materials.liquid, kit.materials.glossy]
            : look.startsWith("cooked")
              ? [kit.materials.glossy]
              : [kit.materials.matte];
        const materials = [...measure(kit.registry.createSync(key(id, look))).materials];
        expect(materials, key(id, look)).toEqual(wanted);
      }
    }
    kit.dispose();
  });

  it("tells the states of every protein apart by colour", () => {
    const kit = proteinKit();
    const mean = (id: IngredientId, look: string): Mean => meanColor(kit, id, look);
    for (const id of PROTEINS) {
      const burnt = mean(id, "burnt");
      expect(burnt.lum, `${id} burnt is dark`).toBeLessThan(0.05);
    }
    // pork: pink raw and chopped, a deeper pink on the grill
    const porkChopped = mean("pork", "chopped");
    const porkCooked = mean("pork", "cooked");
    expect(porkCooked.lum, "pork cooked darker than chopped").toBeLessThan(porkChopped.lum * 0.8);
    for (const pork of [porkChopped, porkCooked]) {
      expect(pork.r > pork.g && pork.g > pork.b, "pork is pink").toBe(true);
      expect(pork.b / pork.g, "pork is pink, not brown").toBeGreaterThan(0.75);
    }
    // beef: deep red raw, red chopped
    const beefRaw = mean("beef", "raw");
    expect(beefRaw.r, "beef raw is red").toBeGreaterThan(beefRaw.g * 1.5);
    expect(mean("beef", "chopped").r, "beef chopped is red").toBeGreaterThan(
      mean("beef", "chopped").g * 2,
    );
    // chicken: pale raw and chopped, golden cooked
    const chickenChopped = mean("chicken", "chopped");
    const chickenCooked = mean("chicken", "cooked");
    expect(chickenCooked.lum, "chicken cooked darker than chopped").toBeLessThan(
      chickenChopped.lum * 0.75,
    );
    expect(chickenCooked.g / chickenCooked.r, "chicken cooked golden").toBeLessThan(0.7);
    // shrimp: grey-pink raw, orange cooked
    const shrimpRaw = mean("shrimp", "raw");
    const shrimpCooked = mean("shrimp", "cooked");
    expect(shrimpRaw.g / shrimpRaw.r, "shrimp raw grey-pink").toBeGreaterThan(0.6);
    expect(shrimpCooked.g / shrimpCooked.r, "shrimp cooked orange").toBeLessThan(0.5);
    // egg: cream raw, white fried, pale boiled
    expect(mean("egg", "raw").lum, "egg raw is cream, darker than the white").toBeLessThan(
      mean("egg", "cooked:fry").lum * 0.8,
    );
    expect(mean("egg", "cooked:boil").lum, "boiled egg is pale").toBeGreaterThan(0.7);
    // soup-bones: bone-white raw, pale amber broth (with a bone in it and a cream rim round it)
    const bones = mean("soup-bones", "raw");
    const broth = mean("soup-bones", "cooked");
    expect(broth.lum, "broth darker than bone").toBeLessThan(bones.lum * 0.75);
    expect(broth.r > broth.g && broth.g > broth.b && broth.b / broth.r < 0.5, "broth amber").toBe(
      true,
    );
    kit.dispose();
  });

  it("keeps what names each protein in every state", () => {
    const kit = proteinKit();
    const { chicken, pork, egg } = FOOD;
    for (const [id, look, hex, least] of [
      ["chicken", "raw", chicken.bone, 100],
      ["chicken", "chopped", chicken.bone, 100],
      ["chicken", "cooked", chicken.bone, 100],
      ["chicken", "burnt", chicken.burntBone, 100],
      ["pork", "raw", pork.fat, 40],
      ["pork", "chopped", pork.fat, 60],
      ["pork", "cooked", pork.servedFat, 60],
      ["pork", "cooked", pork.grillMark, 60],
      ["pork", "burnt", pork.burntFat, 60],
      ["egg", "cooked:boil", egg.boiledYolk, 60],
      ["egg", "burnt", egg.burntYolk, 60],
    ] as const) {
      expect(trianglesOfColor(kit, id, look, hex), key(id, look)).toBeGreaterThanOrEqual(least);
    }
    // A plain egg: shell and highlight, no nest.
    const raw = measure(kit.registry.createSync(key("egg", "raw"))).triangles;
    const shell = trianglesOfColor(kit, "egg", "raw", egg.raw);
    expect(shell + trianglesOfColor(kit, "egg", "raw", egg.shine)).toBe(raw);
    kit.dispose();
  });

  it("keeps grilled pork the pink it has in a finished dish", () => {
    const kit = proteinKit();
    expect(trianglesOfColor(kit, "pork", "cooked", FOOD.pork.served)).toBeGreaterThan(100);
    expect(trianglesOfColor(kit, "pork", "cooked", FOOD.pork.raw)).toBe(0);
    kit.dispose();
  });

  it("shows the beef rim ring and the fried egg's crisp edge", () => {
    const kit = proteinKit();
    expect(trianglesOfColor(kit, "beef", "raw", FOOD.beef.rim)).toBeGreaterThan(50);
    expect(trianglesOfColor(kit, "beef", "raw", FOOD.beef.raw)).toBeGreaterThan(20);
    expect(trianglesOfColor(kit, "beef", "chopped", FOOD.beef.sliceEdge)).toBeGreaterThan(50);
    expect(trianglesOfColor(kit, "egg", "cooked:fry", FOOD.egg.crisp)).toBeGreaterThan(20);
    expect(trianglesOfColor(kit, "egg", "cooked:fry", FOOD.egg.white)).toBeGreaterThan(10);
    kit.dispose();
  });

  it("paints six body bands on the cooked shrimp and none on its head", () => {
    const kit = proteinKit();
    // 6 bands x 10 sides x 2 triangles.
    expect(trianglesOfColor(kit, "shrimp", "cooked", FOOD.shrimp.cookedStripe)).toBe(120);
    kit.dispose();
  });

  it("draws the raw shrimp as the cooked one in blue-grey: the same outline, two eyes, none of the reds", () => {
    const kit = proteinKit();
    const { band, rawTail, cooked, cookedStripe, cookedTail } = FOOD.shrimp;
    for (const hex of [band, rawTail, PALETTE.ink]) {
      expect(trianglesOfColor(kit, "shrimp", "raw", hex)).toBeGreaterThan(20);
    }
    for (const hex of [cooked, cookedStripe, cookedTail]) {
      expect(trianglesOfColor(kit, "shrimp", "raw", hex)).toBe(0);
    }
    const [a, b] = ["raw", "cooked"].map(
      (look) => measure(kit.registry.createSync(key("shrimp", look))).size,
    );
    expect(a && b && a.distanceTo(b)).toBeLessThan(0.002);
    kit.dispose();
  });

  it("makes the shrimp as large as the egg from above", () => {
    const kit = proteinKit();
    const [shrimp, egg] = (["shrimp", "egg"] as const).map(
      (id) => measure(kit.registry.createSync(key(id, "raw"))).size,
    );
    expect(shrimp?.x).toBeGreaterThanOrEqual(egg?.x ?? Infinity);
    expect(shrimp?.z).toBeGreaterThanOrEqual(egg?.z ?? Infinity);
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

  it("tells the raw shrimp from the cooked one by brightness too, by 15% or more", () => {
    const kit = proteinKit();
    const raw = measure(kit.registry.createSync(key("shrimp", "raw"))).meanLuminance;
    const cooked = measure(kit.registry.createSync(key("shrimp", "cooked"))).meanLuminance;
    expect(Math.abs(cooked - raw) / Math.max(cooked, raw)).toBeGreaterThanOrEqual(0.15);
    kit.dispose();
  });

  it("tells chopped chicken from chopped potato", () => {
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

  it("builds the same shrimp, fried egg and broth in two fresh kits", () => {
    const [a, b] = [proteinKit(), proteinKit()];
    for (const [id, look] of [
      ["shrimp", "cooked"],
      ["egg", "cooked:fry"],
      ["soup-bones", "cooked"],
    ] as const) {
      const first = geometryData(a, id, look);
      expect(first.length, key(id, look)).toBeGreaterThan(0);
      expect(first, key(id, look)).toEqual(geometryData(b, id, look));
    }
    a.dispose();
    b.dispose();
  });

  it("writes no colour literal and no Math.random in the protein sources", () => {
    const files = import.meta.glob("./*.ts", { query: "?raw", import: "default", eager: true });
    const sources = Object.entries(files).filter(([name]) => !name.endsWith(".test.ts"));
    expect(sources.length).toBeGreaterThanOrEqual(8);
    for (const [name, source] of sources) {
      expect(String(source), name).not.toMatch(/0x[0-9a-fA-F]{3,8}/);
      expect(String(source), name).not.toMatch(/["'`]#[0-9a-fA-F]{3,8}\b/);
      expect(String(source), name).not.toMatch(/rgba?\(/);
      expect(String(source), name).not.toMatch(/Math\.random/);
    }
  });
});
