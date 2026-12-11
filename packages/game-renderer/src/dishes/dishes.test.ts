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
import { clipHalf, tint } from "./compose";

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
const BOWLS: readonly RecipeId[] = ["pho-bo", "ramen"];

/** Triangle ceilings: the measured count plus about 10 %, so growth shows up here before it reaches BUDGETS.dish (5000). */
const CEILING: Readonly<Record<RecipeId, number>> = {
  "banh-mi": 3800,
  "fried-rice": 1700,
  "pho-bo": 4300,
  "spring-rolls": 4400,
  ramen: 4600,
  "curry-rice": 4800,
};

function child(dish: Object3D, name: string): Mesh {
  const found = dish.getObjectByName(name);
  if (!(found instanceof Mesh)) throw new Error(`no ${name} mesh`);
  return found;
}

/** Number of vertices whose colour is `hex` (linear rgb within 2e-3). */
function vertices(geometry: BufferGeometry, hex: number): number {
  const [r, g, b] = linearRgb(hex);
  const color = geometry.getAttribute("color");
  let n = 0;
  for (let i = 0; i < color.count; i += 1) {
    if (
      Math.abs(color.getX(i) - r) < 2e-3 &&
      Math.abs(color.getY(i) - g) < 2e-3 &&
      Math.abs(color.getZ(i) - b) < 2e-3
    ) {
      n += 1;
    }
  }
  return n;
}

/** The colours each dish must show (food mesh unless it is a broth colour), by name, so no part can vanish. */
const PARTS: Readonly<Record<RecipeId, Readonly<Record<string, number>>>> = {
  "banh-mi": {
    "grilled bread": FOOD.bread.cooked,
    crumb: FOOD.bread.slash,
    "grill marks": FOOD.bread.grillMark,
    pork: FOOD.pork.cooked,
    cucumber: FOOD.cucumber.raw,
    "cucumber ends": FOOD.cucumber.flesh,
    carrot: FOOD.carrot.raw,
    herbs: FOOD.herbs.raw,
  },
  "fried-rice": {
    "egg yolk": FOOD.egg.yolk,
    "egg white": FOOD.egg.white,
    "carrot dice": FOOD.carrot.raw,
    "onion bits": FOOD.onion.raw,
    "herb flecks": FOOD.herbs.fleck,
  },
  "pho-bo": {
    "rice noodles": FOOD["rice-noodles"].cooked,
    beef: FOOD.beef.slice,
    "beef rim": FOOD.beef.sliceEdge,
    herbs: FOOD.herbs.mound,
  },
  "spring-rolls": {
    wrapper: FOOD["rice-paper"].raw,
    shrimp: FOOD.shrimp.cooked,
    "shrimp stripe": FOOD.shrimp.cookedStripe,
    lettuce: FOOD.lettuce.raw,
    "lettuce heart": FOOD.lettuce.inner,
  },
  ramen: {
    "wheat noodles": FOOD["wheat-noodles"].cooked,
    "egg white": FOOD.egg.boiledWhite,
    "egg yolk": FOOD.egg.boiledYolk,
    chicken: FOOD.chicken.cooked,
  },
  "curry-rice": {
    rice: FOOD.rice.cooked,
    potato: FOOD.potato.cooked,
    carrot: FOOD.carrot.cookedFlesh,
    chicken: FOOD.chicken.cooked,
  },
};

const MIN_VERTICES = 12;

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
    expect(metrics.drawCalls).toBeLessThanOrEqual(3);
    expect(metrics.triangles).toBeLessThanOrEqual(CEILING[recipe]);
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

  it("uses the shared plate or bowl geometry", () => {
    const k = kit();
    const model = k.registry.createSync(key(recipe));
    const expected = BOWLS.includes(recipe) ? bowlGeometry(k, false) : plateGeometry(k, false);
    const other = BOWLS.includes(recipe) ? plateGeometry(k, false) : bowlGeometry(k, false);
    expect(child(model, "container").geometry).toBe(expected);
    expect(child(model, "container").geometry).not.toBe(other);
    expect(child(model, "container").material).toBe(k.materials.glossy);
  });

  it("shows every part it must show", () => {
    const model = kit().registry.createSync(key(recipe));
    const food = child(model, "food").geometry;
    for (const [name, hex] of Object.entries(PARTS[recipe])) {
      expect(vertices(food, hex), `${recipe}: ${name}`).toBeGreaterThanOrEqual(MIN_VERTICES);
    }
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
    const inner = BOWLS.includes(recipe) ? bowlInner : plateInner;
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

describe("the six dishes", () => {
  it("are pairwise distinct", () => {
    const k = kit();
    const signatures = RECIPE_IDS.map(
      (recipe) => measure(k.registry.createSync(key(recipe))).signature,
    );
    expect(new Set(signatures).size).toBe(RECIPE_IDS.length);
  });

  /** Mean vertex colour (linear rgb) of everything the dish puts on its container. */
  function meanColor(k: RendererKit, recipe: RecipeId): [number, number, number] {
    const model = k.registry.createSync(key(recipe));
    const sum: [number, number, number] = [0, 0, 0];
    let n = 0;
    for (const name of ["food", "broth"]) {
      const mesh = model.getObjectByName(name);
      if (!(mesh instanceof Mesh)) continue;
      const color = mesh.geometry.getAttribute("color");
      for (let i = 0; i < color.count; i += 1) {
        sum[0] += color.getX(i);
        sum[1] += color.getY(i);
        sum[2] += color.getZ(i);
        n += 1;
      }
    }
    return [sum[0] / n, sum[1] / n, sum[2] / n];
  }
  const gap = (a: readonly number[], b: readonly number[]): number =>
    Math.max(...a.map((v, i) => Math.abs(v - (b[i] ?? 0))));

  it("tell the two noodle soups and the two rice dishes apart by colour", () => {
    const k = kit();
    expect(gap(meanColor(k, "pho-bo"), meanColor(k, "ramen"))).toBeGreaterThan(0.03);
    expect(gap(meanColor(k, "fried-rice"), meanColor(k, "curry-rice"))).toBeGreaterThan(0.03);
  });

  it("show a soup as a broth mesh and nothing else does", () => {
    const k = kit();
    for (const recipe of RECIPE_IDS) {
      const broth = k.registry.createSync(key(recipe)).getObjectByName("broth");
      expect(broth instanceof Mesh, recipe).toBe(BOWLS.includes(recipe));
      if (broth instanceof Mesh) expect(broth.material).toBe(k.materials.liquid);
    }
  });

  it("give pho and ramen a different broth", () => {
    const k = kit();
    const colour = (recipe: RecipeId): number =>
      vertices(
        child(k.registry.createSync(key(recipe)), "broth").geometry,
        FOOD["soup-bones"].broth,
      );
    expect(colour("pho-bo")).toBeGreaterThan(100);
    expect(colour("ramen")).toBe(0);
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
});
