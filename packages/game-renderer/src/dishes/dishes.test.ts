import { Mesh, type BufferGeometry, type Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { bowlGeometry, plateGeometry } from "../cookware/containers";
import { linearRgb, triangleCount } from "../geometry";
import { RECIPE_IDS, type RecipeId } from "../keys";
import { createRendererKit, type RendererKit } from "../kit";
import { getModelMeta } from "../meta";
import { FOOD, PALETTE } from "../style/palette";
import {
  expectDeterministic,
  expectFitsFootprint,
  expectModelMeta,
  expectNoNewResources,
  expectOnGround,
  expectWithinBudget,
  measure,
} from "../testing/model-assertions";
import { takePicture } from "../testing/picture";
import type { Vec3 } from "../types";
import { clipHalf, tint, withoutColor } from "./compose";
import {
  DISH_COMPONENTS,
  DISH_FAMILIES,
  DISH_TABLE,
  dishComponents,
  dishFamilies,
  type DishComponentName,
} from "./table";

const kits: RendererKit[] = [];
function kit(): RendererKit {
  const k = createRendererKit();
  kits.push(k);
  return k;
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const key = (recipe: RecipeId): string => `dish:${recipe}`;
const inBowl = (recipe: RecipeId): boolean =>
  DISH_FAMILIES[DISH_TABLE[recipe].family].container === "bowl";

/** Triangle ceilings: a little over what the dishes measure, so growth shows up before it reaches BUDGETS.dish (5000). */
const CEILING = 4700;
const MEDIAN_CEILING = 3300;

function child(dish: Object3D, name: string): Mesh {
  const found = dish.getObjectByName(name);
  if (!(found instanceof Mesh)) throw new Error(`no ${name} mesh`);
  return found;
}

const isColor = (rgb: Vec3, hex: number): boolean => {
  const want = linearRgb(hex);
  return want.every((v, i) => Math.abs(v - (rgb[i] ?? 0)) < 1e-3);
};

/** Number of vertices whose colour is `hex`. */
function vertices(geometry: BufferGeometry, hex: number): number {
  const color = geometry.getAttribute("color");
  let n = 0;
  for (let i = 0; i < color.count; i += 1) {
    if (isColor([color.getX(i), color.getY(i), color.getZ(i)], hex)) n += 1;
  }
  return n;
}

/** The colours only this component has, whatever the dish: a dish shows a component exactly when it shows these. */
const MARKS: Readonly<Record<Exclude<DishComponentName, "broth">, readonly number[]>> = {
  bread: [FOOD.bread.slash, FOOD.bread.raw, FOOD.bread.grillMark, FOOD.bread.cooked],
  pork: [FOOD.pork.cooked, FOOD.pork.cookedFat, FOOD.pork.grillMark],
  "fried-egg": [FOOD.egg.yolk, FOOD.egg.white, FOOD.egg.crisp],
  "boiled-egg": [FOOD.egg.boiledYolk, FOOD.egg.boiledWhite],
  rice: [FOOD.rice.cooked],
  "rice-noodles": [FOOD["rice-noodles"].cooked],
  "wheat-noodles": [FOOD["wheat-noodles"].cooked],
  chicken: [FOOD.chicken.served, FOOD.chicken.servedShade],
  potato: [FOOD.potato.served, FOOD.potato.cookedSkin],
  "boiled-carrot": [FOOD.carrot.served, FOOD.carrot.cooked],
  curry: [FOOD["curry-block"].sauce, FOOD["curry-block"].swirl],
  shrimp: [FOOD.shrimp.cookedStripe, FOOD.shrimp.cookedTail, FOOD.shrimp.cooked],
  paper: [FOOD["rice-paper"].raw],
  beef: [FOOD.beef.slice, FOOD.beef.sliceEdge],
  herbs: [FOOD.herbs.mound, FOOD.herbs.raw, FOOD.herbs.fleck, FOOD.herbs.stem],
  lettuce: [FOOD.lettuce.raw, FOOD.lettuce.inner],
  cucumber: [FOOD.cucumber.raw, FOOD.cucumber.flesh, FOOD.cucumber.seeds],
  carrot: [FOOD.carrot.raw],
  onion: [FOOD.onion.raw, FOOD.onion.flesh],
};
type Marked = keyof typeof MARKS;
const MARKED = Object.keys(MARKS) as Marked[];

/** Fried rice is golden, so it shows no plain rice colour. */
const isFried = (recipe: RecipeId): boolean =>
  dishComponents(recipe).some((c) => c === "carrot" || c === "onion") &&
  DISH_TABLE[recipe].family === "rice";

/** An order card's icon: 56 pixels wide, the plate (0.67 tiles) and a small margin inside. */
const ICON_PX = 56;
const ICON_SPAN = 0.78;
/** The least a component may cover of the 56 x 56 icon: about 5 x 5 pixels. */
const MIN_PIXELS = 24;

describe("the dish table", () => {
  it("has 37 dishes in six families: 8 with two components, 17 with three, 12 with four", () => {
    expect(RECIPE_IDS).toHaveLength(37);
    expect(dishFamilies().map(({ family, dishes }) => [family, dishes.length])).toEqual([
      ["banh-mi", 8],
      ["rice", 7],
      ["pho", 5],
      ["rolls", 6],
      ["ramen", 6],
      ["curry", 5],
    ]);
    const sizes = RECIPE_IDS.map((id) => dishComponents(id).length);
    expect([2, 3, 4].map((n) => sizes.filter((s) => s === n).length)).toEqual([8, 17, 12]);
  });

  it("repeats no component in a dish and no set of components in a container", () => {
    const contents = RECIPE_IDS.map((id) => {
      const parts = dishComponents(id);
      expect(new Set(parts).size, id).toBe(parts.length);
      return `${DISH_FAMILIES[DISH_TABLE[id].family].container}: ${[...parts].sort().join(" ")}`;
    });
    expect(new Set(contents).size).toBe(RECIPE_IDS.length);
  });
});

describe.each(RECIPE_IDS)("dish:%s", (recipe) => {
  it("is a real dish model that fits, stands on the ground and stays in budget", () => {
    const k = kit();
    const model = k.registry.createSync(key(recipe));
    expectModelMeta(model, { key: key(recipe), family: "dish", footprintSlack: 0.1 });
    expect(getModelMeta(model)?.footprint).toEqual([0.36, 0.36]);
    expect(getModelMeta(model)?.anchors).toEqual({});
    expectFitsFootprint(model, 0.36, 0.36, 0.4);
    expectOnGround(model);
    expectWithinBudget(model, "dish");
    const metrics = measure(model);
    expect(metrics.drawCalls).toBe(inBowl(recipe) ? 3 : 2);
    expect(metrics.triangles).toBeLessThanOrEqual(CEILING);
    expectNoNewResources(k, key(recipe));
  });

  it("is centred on its container", () => {
    const { box } = measure(kit().registry.createSync(key(recipe)));
    expect(Math.abs((box.min.x + box.max.x) / 2)).toBeLessThanOrEqual(0.01);
    expect(Math.abs((box.min.z + box.max.z) / 2)).toBeLessThanOrEqual(0.01);
  });

  it("is deterministic", () => {
    expectDeterministic(key(recipe));
  });

  it("uses the shared plate or bowl geometry, and a broth mesh only in a bowl", () => {
    const k = kit();
    const model = k.registry.createSync(key(recipe));
    const expected = inBowl(recipe) ? bowlGeometry(k, false) : plateGeometry(k, false);
    expect(child(model, "container").geometry).toBe(expected);
    expect(child(model, "container").material).toBe(k.materials.glossy);
    const broth = model.getObjectByName("broth");
    expect(broth instanceof Mesh).toBe(dishComponents(recipe).includes("broth"));
    if (broth instanceof Mesh) expect(broth.material).toBe(k.materials.liquid);
  });

  it("shows every component it has from the game camera, at the size of an order card's icon", () => {
    const picture = takePicture(kit().registry.createSync(key(recipe)), ICON_PX, ICON_SPAN);
    for (const component of dishComponents(recipe)) {
      const seen = picture.filter((pixel) => {
        if (pixel === null) return false;
        if (component === "broth") return pixel.mesh === "broth";
        if (pixel.mesh !== "food") return false;
        if (component === "rice" && isFried(recipe)) {
          return pixel.corners.every(
            (c) => !MARKED.some((m) => MARKS[m].some((h) => isColor(c, h))),
          );
        }
        return MARKS[component].some((hex) => pixel.corners.some((c) => isColor(c, hex)));
      }).length;
      expect(seen, `${recipe}: visible pixels of ${component}`).toBeGreaterThanOrEqual(MIN_PIXELS);
    }
  });

  it("shows nothing it does not have", () => {
    const food = child(kit().registry.createSync(key(recipe)), "food").geometry;
    const has = new Set<DishComponentName>(dishComponents(recipe));
    for (const component of MARKED) {
      if (has.has(component)) continue;
      for (const hex of MARKS[component]) {
        expect(vertices(food, hex), `${recipe} has no ${component}`).toBe(0);
      }
    }
    // The looks of the pantry that a dish never uses as they are.
    expect(vertices(food, FOOD.chicken.cooked)).toBe(0);
    expect(vertices(food, FOOD.potato.cooked)).toBe(0);
  });
});

/** Radius of the inside of the vessel at height y (the plate's rim at 0.045, the bowl's wall climbing to 0.18). */
function plateInner(y: number): number {
  if (y <= 0.025) return 0.26;
  return Math.min(0.3, 0.26 + ((y - 0.025) / 0.02) * 0.04);
}
function bowlInner(y: number): number {
  if (y <= 0.035) return 0.13;
  if (y <= 0.12) return 0.13 + ((y - 0.035) / 0.085) * 0.105;
  return Math.min(0.255, 0.235 + ((y - 0.12) / 0.06) * 0.02);
}

describe("the food stays inside its container", () => {
  // The broth is left out on purpose: its edge runs into the bowl wall, which hides it.
  it.each(RECIPE_IDS)("%s", (recipe) => {
    const model = kit().registry.createSync(key(recipe));
    const inner = inBowl(recipe) ? bowlInner : plateInner;
    const position = child(model, "food").geometry.getAttribute("position");
    let worst = -Infinity;
    for (let i = 0; i < position.count; i += 1) {
      worst = Math.max(
        worst,
        Math.hypot(position.getX(i), position.getZ(i)) - inner(position.getY(i)),
      );
    }
    expect(worst, `${recipe} food pokes out by ${worst}`).toBeLessThanOrEqual(0.005);
  });
});

describe("all dishes together", () => {
  it("have no two foods of the same geometry", () => {
    const k = kit();
    const signatures = RECIPE_IDS.map((recipe) => {
      const food = child(k.registry.createSync(key(recipe)), "food").geometry;
      return Array.from(food.getAttribute("position").array, (v) => v.toFixed(4)).join(",");
    });
    expect(new Set(signatures).size).toBe(RECIPE_IDS.length);
  });

  it("differ from every other dish of their family in at least a sixteenth of the icon's plate", () => {
    const k = kit();
    const mean = (corners: readonly Vec3[]): Vec3 => {
      const sum = (i: 0 | 1 | 2): number => corners.reduce((s, c) => s + c[i], 0) / 3;
      return [sum(0) ** (1 / 2.2), sum(1) ** (1 / 2.2), sum(2) ** (1 / 2.2)];
    };
    for (const { dishes } of dishFamilies()) {
      const pictures = dishes.map((id) => ({
        id,
        pixels: takePicture(k.registry.createSync(key(id)), ICON_PX, ICON_SPAN).map((pixel) =>
          pixel === null ? null : mean(pixel.corners),
        ),
      }));
      for (const [i, a] of pictures.entries()) {
        for (const b of pictures.slice(i + 1)) {
          let plate = 0;
          let different = 0;
          a.pixels.forEach((p, n) => {
            const q = b.pixels[n];
            if (p === null || q === null || q === undefined) return;
            plate += 1;
            if (Math.max(...p.map((v, c) => Math.abs(v - (q[c] ?? 0)))) > 0.12) different += 1;
          });
          expect(different / plate, `${a.id} against ${b.id}`).toBeGreaterThan(1 / 16);
        }
      }
    }
  });

  it("have a median well under the budget", () => {
    const k = kit();
    const sizes = RECIPE_IDS.map((id) => measure(k.registry.createSync(key(id))).triangles).sort(
      (a, b) => a - b,
    );
    expect(sizes[Math.floor(sizes.length / 2)]).toBeLessThanOrEqual(MEDIAN_CEILING);
  });

  it("are built only when asked for", () => {
    const k = kit();
    expect(RECIPE_IDS.filter((id) => k.geometries.peek(`dish:${id}:food`) !== undefined)).toEqual(
      [],
    );
    k.registry.createSync("dish:banh-mi-egg");
    expect(RECIPE_IDS.filter((id) => k.geometries.peek(`dish:${id}:food`) !== undefined)).toEqual([
      "banh-mi-egg",
    ]);
    for (const look of ["pork:cooked", "shrimp:cooked", "potato:cooked"]) {
      expect(k.geometries.peek(`ingredient:${look}`), look).toBeUndefined();
    }
  });

  it("share one broth per family of soup, and pho and ramen have a different one", () => {
    const k = kit();
    const broth = (id: RecipeId): BufferGeometry =>
      child(k.registry.createSync(key(id)), "broth").geometry;
    expect(broth("pho-plain")).toBe(broth("pho-bo"));
    expect(broth("ramen-plain")).toBe(broth("ramen"));
    expect(vertices(broth("pho-bo"), FOOD["soup-bones"].broth)).toBeGreaterThan(100);
    expect(vertices(broth("ramen"), FOOD["soup-bones"].broth)).toBe(0);
  });

  it("are released with the kit", () => {
    const k = createRendererKit();
    let disposed = 0;
    for (const id of RECIPE_IDS) {
      child(k.registry.createSync(key(id)), "food").geometry.addEventListener("dispose", () => {
        disposed += 1;
      });
    }
    k.dispose();
    expect(disposed).toBe(RECIPE_IDS.length);
    expect(k.geometries.stats().disposed).toBe(k.geometries.stats().created);
  });

  it("name components that are looks the renderer has", () => {
    for (const { ingredient, state } of Object.values(DISH_COMPONENTS)) {
      expect(kit().registry.resolve(`ingredient:${ingredient}:${state}`)).not.toBeNull();
    }
  });

  it("builds with no colour literal and no Math.random in the sources", () => {
    const files = import.meta.glob("./*.ts", { query: "?raw", import: "default", eager: true });
    const sources = Object.entries(files).filter(([name]) => !name.endsWith(".test.ts"));
    expect(sources.length).toBeGreaterThanOrEqual(10);
    for (const [name, source] of sources) {
      expect(String(source), name).not.toMatch(/0x[0-9a-fA-F]{3,8}/);
      expect(String(source), name).not.toMatch(/["'`]#[0-9a-fA-F]{3,8}\b/);
      expect(String(source), name).not.toMatch(/rgba?\(/);
      expect(String(source), name).not.toMatch(/Math\.random/);
    }
  });
});

describe("compose helpers", () => {
  it("clipHalf keeps part of the triangles on one side and the halves together hold them all", () => {
    const k = kit();
    k.registry.createSync("ingredient:shrimp:cooked");
    const shrimp = k.geometries.peek("ingredient:shrimp:cooked");
    if (shrimp === undefined) throw new Error("no shrimp");
    const low = clipHalf(shrimp, "x", "low");
    const high = clipHalf(shrimp, "x", "high");
    expect(triangleCount(low)).toBeGreaterThan(100);
    expect(triangleCount(high)).toBeGreaterThan(100);
    expect(triangleCount(low) + triangleCount(high)).toBe(triangleCount(shrimp));
  });

  it("tint moves only the colour it is given", () => {
    const k = kit();
    k.registry.createSync("ingredient:rice:cooked");
    const rice = k.geometries.peek("ingredient:rice:cooked");
    if (rice === undefined) throw new Error("no rice");
    const gold = tint(rice, FOOD.rice.cooked, PALETTE.gold, 0.5);
    expect(vertices(gold, FOOD.rice.cooked)).toBe(0);
    expect(vertices(gold, FOOD.herbs.fleck)).toBe(vertices(rice, FOOD.herbs.fleck));
  });

  it("withoutColor takes out one part of a baked model", () => {
    const k = kit();
    k.registry.createSync("ingredient:rice:cooked");
    const rice = k.geometries.peek("ingredient:rice:cooked");
    if (rice === undefined) throw new Error("no rice");
    const flecks = vertices(rice, FOOD.herbs.fleck);
    expect(flecks).toBeGreaterThan(0);
    const plain = withoutColor(rice, FOOD.herbs.fleck);
    expect(vertices(plain, FOOD.herbs.fleck)).toBe(0);
    expect(triangleCount(plain)).toBe(triangleCount(rice) - flecks / 3);
  });
});
