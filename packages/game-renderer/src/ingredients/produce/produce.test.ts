import { Mesh, Vector3, type BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { linearRgb } from "../../geometry";
import { createRendererKit, type RendererKit } from "../../kit";
import { INGREDIENT_LOOKS, type IngredientId } from "../../keys";
import { getModelMeta } from "../../meta";
import type { Rgb } from "../../paint";
import { CAMERA_ELEVATION_DEG } from "../../scene/camera";
import { FOOD, THEMES } from "../../style/palette";
import { expectIngredientFamily, measure } from "../../testing/model-assertions";
import { BOILED, CARROT, CUCUMBER, HERBS, LETTUCE, POTATO } from "./paint";
import { carrotChopped, carrotCooked, carrotRaw } from "./paint/carrot";
import { cucumberRaw } from "./paint/cucumber";
import { herbsRaw } from "./paint/herbs";
import { lettuceChopped, lettuceRaw } from "./paint/lettuce";
import { potatoChopped, potatoCooked, potatoRaw } from "./paint/potato";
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

/** Tighter than BUDGETS.ingredient (1500): the largest look is the burnt lettuce with its smoke, 1272, so growth shows up here first. */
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

const luminance = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * The mean luminance a look shows in play: every triangle counts by its area as the game camera sees it, from the
 * south and above, so undersides and far sides do not count. The colours are those of the built model, with its
 * painted light on them.
 */
function seenLuminance(kit: RendererKit, id: IngredientId, look: string): number {
  const elevation = (CAMERA_ELEVATION_DEG * Math.PI) / 180;
  const camera = new Vector3(0, Math.sin(elevation), Math.cos(elevation));
  const object = kit.registry.createSync(key(id, look));
  object.updateMatrixWorld(true);
  let light = 0;
  let area = 0;
  object.traverse((child) => {
    if (!(child instanceof Mesh)) return;
    const geometry = child.geometry as BufferGeometry;
    const position = geometry.getAttribute("position");
    const color = geometry.getAttribute("color");
    const count = geometry.index?.count ?? position.count;
    const corner = (i: number): number => geometry.index?.getX(i) ?? i;
    const point = (i: number): Vector3 =>
      new Vector3().fromBufferAttribute(position, i).applyMatrix4(child.matrixWorld);
    const lum = (i: number): number => luminance(color.getX(i), color.getY(i), color.getZ(i));
    for (let t = 0; t < count; t += 3) {
      const [ia, ib, ic] = [corner(t), corner(t + 1), corner(t + 2)];
      const a = point(ia);
      const seen = point(ib).sub(a).cross(point(ic).sub(a)).dot(camera) / 2;
      if (seen <= 0) continue;
      light += (seen * (lum(ia) + lum(ib) + lum(ic))) / 3;
      area += seen;
    }
  });
  return light / area;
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

  it("declares how many separate pieces each cut or cooked look shows", () => {
    const kit = produceKit();
    const counts: [IngredientId, string, number][] = [
      ["carrot", "chopped", 6],
      ["carrot", "cooked", 7],
      ["cucumber", "chopped", 7],
      ["onion", "chopped", 10],
      ["lettuce", "chopped", 7],
      ["herbs", "chopped", 16],
      ["potato", "chopped", 5],
      ["potato", "cooked", 8],
    ];
    for (const [id, look, pieces] of counts) {
      const meta = getModelMeta(kit.registry.createSync(key(id, look)));
      expect(meta?.pieces, key(id, look)).toBe(pieces);
    }
    kit.dispose();
  });

  it("keeps the height caps of the brief", () => {
    const kit = produceKit();
    const caps: [IngredientId, string, number][] = [
      ["herbs", "chopped", 0.15],
      ["onion", "chopped", 0.06],
      ["potato", "chopped", 0.26],
      ["onion", "raw", 0.38],
      ["herbs", "raw", 0.21],
      ["carrot", "chopped", 0.21],
      ["lettuce", "chopped", 0.08],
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
    // Boiling turns the carrot deeper and darker, and the potato a lighter butter yellow.
    expect(mean("carrot", "cooked").lum).toBeLessThan(mean("carrot", "chopped").lum * 0.85);
    expect(mean("potato", "cooked").lum).toBeGreaterThan(mean("potato", "chopped").lum * 1.15);
    for (const id of ["carrot", "potato"] as const) {
      const cooked = mean(id, "cooked");
      const burnt = mean(id, "burnt");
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

  it("shows the green food lighter than the night market's jade counter", () => {
    const kit = produceKit();
    const counter = luminance(...linearRgb(THEMES["night-market"].counterTop)) + 0.05;
    for (const id of ["herbs", "cucumber", "lettuce"] as const) {
      for (const look of ["raw", "chopped"]) {
        const ratio = (seenLuminance(kit, id, look) + 0.05) / counter;
        expect.soft(ratio, key(id, look)).toBeGreaterThanOrEqual(1.6);
      }
    }
    kit.dispose();
  });

  it("makes the raw carrot long and the chopped carrot six pieces, lower than it is wide", () => {
    const kit = produceKit();
    expect(measure(kit.registry.createSync(key("carrot", "raw"))).size.x).toBeGreaterThanOrEqual(
      0.44,
    );
    const chopped = kit.registry.createSync(key("carrot", "chopped"));
    expect(getModelMeta(chopped)?.pieces).toBe(6);
    const { x, y } = measure(chopped).size;
    expect(y).toBeLessThanOrEqual(x / 2);
    kit.dispose();
  });

  /** The vertex colours of a form as it is painted, before the painter's light changes them. */
  function painted(build: () => BufferGeometry): string[] {
    const geometry = build();
    const color = geometry.getAttribute("color");
    const out = Array.from({ length: color.count }, (_, i) =>
      rounded([color.getX(i), color.getY(i), color.getZ(i)]),
    );
    geometry.dispose();
    return out;
  }

  it("keeps what names the carrot, potato and lettuce in every fresh state", () => {
    const cases: [string, () => BufferGeometry, Rgb[]][] = [
      ["carrot raw", carrotRaw, [CARROT.stalk, CARROT.groove]],
      ["carrot chopped", carrotChopped, [CARROT.stalk, CARROT.heart, CARROT.core]],
      ["carrot cooked", carrotCooked, [BOILED.heart, BOILED.core]],
      ["potato raw", potatoRaw, [POTATO.eye]],
      ["potato chopped", potatoChopped, [POTATO.eye, POTATO.fleshRing]],
      ["potato cooked", potatoCooked, [POTATO.boiledLight, POTATO.boiledCrack]],
      ["lettuce raw", lettuceRaw, [LETTUCE.rib, LETTUCE.under]],
      ["lettuce chopped", lettuceChopped, [LETTUCE.rib]],
    ];
    for (const [name, build, wanted] of cases) {
      const colors = new Set(painted(build));
      for (const colour of wanted) {
        expect(colors.has(rounded(colour)), `${name} ${rounded(colour)}`).toBe(true);
      }
    }
  });

  it("burns each painted look from the shape of the look it had", () => {
    const kit = produceKit();
    const sources: [IngredientId, string][] = [
      ["carrot", "cooked"],
      ["cucumber", "raw"],
      ["lettuce", "raw"],
      ["herbs", "raw"],
      ["potato", "cooked"],
    ];
    for (const [id, from] of sources) {
      kit.registry.createSync(key(id, "burnt"));
      kit.registry.createSync(key(id, from));
      const count = (look: string): number | undefined =>
        kit.geometries.peek(key(id, look))?.getAttribute("position").count;
      expect(count(from), key(id, from)).toBeDefined();
      expect(count("burnt"), key(id, "burnt")).toBe(count(from));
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
    const geometry = cucumberRaw();
    const [position, color] = [geometry.getAttribute("position"), geometry.getAttribute("color")];
    const triangles = Array.from({ length: position.count / 3 }, (_, t) => {
      const [a, b, c] = [0, 1, 2].map((k) =>
        new Vector3().fromBufferAttribute(position, t * 3 + k),
      ) as [Vector3, Vector3, Vector3];
      const cross = b.clone().sub(a).cross(c.clone().sub(a));
      const first = rounded([color.getX(t * 3), color.getY(t * 3), color.getZ(t * 3)]);
      return {
        at: a,
        area: cross.length() / 2,
        normal: cross.normalize(),
        first,
      };
    });
    // The seeds lie on the cut face, so they tell where it is and where it looks.
    const seeds = triangles.filter((t) => t.first === rounded(CUCUMBER.seed));
    expect(seeds.length).toBeGreaterThan(20);
    const normal = seeds.reduce((sum, t) => sum.add(t.normal), new Vector3()).normalize();
    expect(normal.dot(camera)).toBeGreaterThan(0.6);
    const point = seeds[0]?.at ?? new Vector3();
    const face = triangles.filter(
      (t) => t.normal.dot(normal) > 0.95 && Math.abs(t.at.clone().sub(point).dot(normal)) < 0.01,
    );
    expect(face.reduce((sum, t) => sum + t.area, 0)).toBeGreaterThan(0.01);
    geometry.dispose();
    // Dark skin and pale stripes are both plain to see.
    const colors = painted(cucumberRaw).map((c) => c.split(",").map(Number));
    const near = (wanted: Rgb): number =>
      colors.filter((c) => Math.hypot(...wanted.map((v, k) => v - (c[k] ?? 0))) < 0.08).length;
    expect(near(CUCUMBER.stripe)).toBeGreaterThan(20);
    expect(near(CUCUMBER.deep)).toBeGreaterThan(20);
  });

  it("gives the raw onion a paper neck above its bulb, dark lines and roots under it", () => {
    const { raw: bulbHigh, line, neck, root } = FOOD.onion;
    const lines = facing("onion", "raw", line);
    expect(lines.count).toBeGreaterThan(8 * 16);
    expect(facing("onion", "raw", neck).height).toBeGreaterThan(lines.height + 0.08);
    expect(facing("onion", "raw", root).height).toBeLessThan(lines.height - 0.05);
    expect(facing("onion", "chopped", bulbHigh).count).toBeGreaterThan(0);
  });

  it("spreads the raw herbs into a fan of large leaves with pale midribs, tied with a string", () => {
    const colors = painted(herbsRaw);
    const count = (wanted: Rgb): number => colors.filter((c) => c === rounded(wanted)).length;
    // Nine leaves, each midrib ending in one pale tip of three corners.
    expect(count(HERBS.vein)).toBe(9 * 3);
    // Dark at the foot of the leaves.
    expect(count(HERBS.shade)).toBeGreaterThan(9);
    expect(count(HERBS.string)).toBeGreaterThan(5);
    expect(count(HERBS.stringShade)).toBeGreaterThan(5);
    // Most of the bunch is leaf seen from above: more than a third of a tile square.
    const geometry = herbsRaw();
    const position = geometry.getAttribute("position");
    const color = geometry.getAttribute("color");
    let up = 0;
    for (let i = 0; i < position.count; i += 3) {
      if (color.getY(i) <= color.getX(i)) continue;
      const [a, b, c] = [0, 1, 2].map((k) =>
        new Vector3().fromBufferAttribute(position, i + k),
      ) as [Vector3, Vector3, Vector3];
      const cross = b.clone().sub(a).cross(c.clone().sub(a));
      if (cross.y > 0) up += cross.y / 2;
    }
    expect(up).toBeGreaterThan(0.08);
    geometry.dispose();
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
    const files = {
      ...import.meta.glob("./*.ts", { query: "?raw", import: "default", eager: true }),
      ...import.meta.glob("./paint/*.ts", { query: "?raw", import: "default", eager: true }),
    };
    const sources = Object.entries(files).filter(([name]) => !name.endsWith(".test.ts"));
    expect(sources.length).toBeGreaterThanOrEqual(10);
    for (const [name, source] of sources) {
      expect(String(source), name).not.toMatch(/0x[0-9a-fA-F]{3,8}/);
    }
  });
});
