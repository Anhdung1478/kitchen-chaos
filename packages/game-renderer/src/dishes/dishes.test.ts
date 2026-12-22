import { Mesh, type BufferGeometry, type Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { bowlGeometry, lacquerBowlGeometry, plateGeometry } from "../cookware/containers";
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
import { tint } from "./compose";
import {
  BREAD_FILLINGS,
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

/**
 * What each dish measures. A dish may grow by a tenth before this asks whether that was meant, long before
 * BUDGETS.dish (5000).
 */
const TRIANGLES: Readonly<Record<RecipeId, number>> = {
  "banh-mi-pork": 2896,
  "banh-mi-egg": 2216,
  "banh-mi-pork-lettuce": 3092,
  "banh-mi-pork-cucumber": 3576,
  "banh-mi-egg-cucumber": 2332,
  "banh-mi-veggie": 2236,
  "banh-mi": 3002,
  "banh-mi-pork-egg": 3168,
  "rice-egg": 1322,
  "rice-pork": 2430,
  "fried-rice-carrot": 3090,
  "fried-rice-onion": 1914,
  "rice-pork-cucumber": 2726,
  "fried-rice": 3294,
  "rice-pork-egg": 3018,
  "pho-plain": 2148,
  "pho-beef": 3348,
  "pho-chicken": 2812,
  "pho-bo": 3308,
  "pho-chicken-herbs": 3372,
  "rolls-shrimp": 3432,
  "rolls-shrimp-lettuce": 3960,
  "rolls-veggie": 2976,
  "rolls-pork": 3840,
  "spring-rolls": 4542,
  "rolls-pork-noodles": 4422,
  "ramen-plain": 2352,
  "ramen-egg": 2940,
  "ramen-chicken": 3016,
  "ramen-shrimp": 3564,
  ramen: 3604,
  "ramen-shrimp-egg": 3748,
  "curry-plain": 1474,
  "curry-chicken": 1878,
  "curry-potato": 2294,
  "curry-rice": 2526,
  "curry-veggie": 2598,
};
const GROWTH = 1.1;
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
  bread: [
    FOOD.bread.slash,
    FOOD.bread.crumb,
    FOOD.bread.raw,
    FOOD.bread.grillMark,
    FOOD.bread.cooked,
  ],
  pork: [FOOD.pork.served, FOOD.pork.servedFat, FOOD.pork.grillMark],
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
  herbs: [
    FOOD.herbs.choppedMound,
    FOOD.herbs.chopped,
    FOOD.herbs.choppedLight,
    FOOD.herbs.raw,
    FOOD.herbs.stem,
  ],
  lettuce: [FOOD.lettuce.raw, FOOD.lettuce.inner, FOOD.lettuce.outer],
  cucumber: [FOOD.cucumber.raw, FOOD.cucumber.flesh, FOOD.cucumber.seeds],
  carrot: [FOOD.carrot.raw],
  onion: [FOOD.onion.raw, FOOD.onion.flesh, FOOD.onion.served, FOOD.onion.servedEdge],
};
type Marked = keyof typeof MARKS;
const MARKED = Object.keys(MARKS) as Marked[];

/** Components painted with a gradient: every colour between these two is theirs too. */
const BLENDS: Partial<Record<Marked, readonly [number, number]>> = {
  lettuce: [FOOD.lettuce.raw, FOOD.lettuce.outer],
  shrimp: [FOOD.shrimp.cooked, FOOD.shrimp.cookedTail],
  chicken: [FOOD.chicken.servedShade, FOOD.chicken.served],
};

const isBetween = (rgb: Vec3, [a, b]: readonly [number, number]): boolean => {
  const from = linearRgb(a);
  const step = linearRgb(b).map((v, i) => v - (from[i] ?? 0));
  const along = step.reduce((s, d, i) => s + d * ((rgb[i] ?? 0) - (from[i] ?? 0)), 0);
  const t = Math.min(1, Math.max(0, along / step.reduce((s, d) => s + d * d, 0)));
  return step.every((d, i) => Math.abs((from[i] ?? 0) + d * t - (rgb[i] ?? 0)) < 1e-3);
};

type Pixel = ReturnType<typeof takePicture>[number];

/** Whether an icon's pixel shows this component. */
function isOf(pixel: Pixel, component: Marked): boolean {
  if (pixel?.mesh !== "food") return false;
  const blend = BLENDS[component];
  return pixel.corners.some(
    (c) =>
      MARKS[component].some((hex) => isColor(c, hex)) ||
      (blend !== undefined && isBetween(c, blend)),
  );
}

/** The small part that names a component: without its yolk an egg is a white patch, without its marks pork is a slab. */
const DETAILS: Partial<Record<DishComponentName, number>> = {
  "fried-egg": FOOD.egg.yolk,
  "boiled-egg": FOOD.egg.boiledYolk,
  pork: FOOD.pork.grillMark,
  shrimp: FOOD.shrimp.cookedStripe,
};
/** The least of such a detail: a dot of about 3.5 x 3.5 pixels, the size of a full stop that can still be seen. */
const MIN_DETAIL = 12;

/** Fried rice is golden, so it shows no plain rice colour. */
const isFried = (recipe: RecipeId): boolean =>
  dishComponents(recipe).some((c) => c === "carrot" || c === "onion") &&
  DISH_TABLE[recipe].family === "rice";

/** An order card's icon: 56 pixels wide, the plate (0.67 tiles) and a small margin inside. */
const ICON_PX = 56;
const ICON_SPAN = 0.78;
/** The least a component may cover of the 56 x 56 icon: about 5 x 5 pixels. */
const MIN_PIXELS = 24;
/**
 * What tells a dish from the same dish without one component must be a patch of at least 10 x 10 pixels, the size of the
 * smallest letter that is read at a glance, and of plainly another colour than what the other dish shows there: 20 units
 * of CIE L*a*b*, where 2 can just be told side by side and 10 is a lighter or darker shade of the same.
 */
const MIN_PATCH = 100;
const MIN_COLOR = 20;
/** Less for the vegetables in fried rice: small dice all over it, because larger pieces look like meat. */
const MIN_DICED = 60;

/** The mean colour of a pixel in CIE L*a*b* (D65). */
function lab(corners: readonly Vec3[]): Vec3 {
  const mean = (i: 0 | 1 | 2): number => corners.reduce((s, c) => s + c[i], 0) / corners.length;
  const [r, g, b] = [mean(0), mean(1), mean(2)];
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** Every dish that is another dish of its family and one component more. */
const STEPS = RECIPE_IDS.flatMap((dish) =>
  MARKED.filter((c) => dishComponents(dish).includes(c)).flatMap((added) => {
    const rest = dishComponents(dish).filter((c) => c !== added);
    return RECIPE_IDS.filter(
      (other) =>
        DISH_TABLE[other].family === DISH_TABLE[dish].family &&
        dishComponents(other).length === rest.length &&
        rest.every((c) => dishComponents(other).includes(c)),
    ).map((without) => ({ dish, added, without }));
  }),
);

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
    expect(metrics.triangles).toBeLessThanOrEqual(TRIANGLES[recipe] * GROWTH);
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

  it("uses the shared geometry of a plate or of its soup's bowl, and a broth mesh only in a bowl", () => {
    const k = kit();
    const model = k.registry.createSync(key(recipe));
    const bowl =
      DISH_TABLE[recipe].family === "ramen" ? lacquerBowlGeometry(k) : bowlGeometry(k, false);
    const expected = inBowl(recipe) ? bowl : plateGeometry(k, false);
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
        return isOf(pixel, component);
      }).length;
      expect(seen, `${recipe}: visible pixels of ${component}`).toBeGreaterThanOrEqual(MIN_PIXELS);
      const detail = DETAILS[component];
      if (detail === undefined) continue;
      const dots = picture.filter(
        (pixel) => pixel?.mesh === "food" && pixel.corners.some((c) => isColor(c, detail)),
      ).length;
      expect(dots, `${recipe}: visible detail of ${component}`).toBeGreaterThanOrEqual(MIN_DETAIL);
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

describe("a dish against the same dish without one component", () => {
  it("covers 30 pairs", () => {
    expect(STEPS).toHaveLength(30);
  });

  it.each(STEPS)("$dish shows its $added, which $without has not", ({ dish, added, without }) => {
    const k = kit();
    const other = takePicture(k.registry.createSync(key(without)), ICON_PX, ICON_SPAN);
    // Noodles in a roll are white on white paper and a white plate, in life too: there the patch alone has to do.
    const anyColor = added === "rice-noodles" && DISH_TABLE[dish].family === "rolls";
    const patch = takePicture(k.registry.createSync(key(dish)), ICON_PX, ICON_SPAN).filter(
      (pixel, i) => {
        if (pixel === null || !isOf(pixel, added)) return false;
        const there = other[i];
        if (anyColor || there === null || there === undefined) return true;
        const [a, b] = [lab(pixel.corners), lab(there.corners)];
        return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) >= MIN_COLOR;
      },
    ).length;
    expect(patch, `${dish}: clear pixels of ${added}`).toBeGreaterThanOrEqual(
      isFried(dish) ? MIN_DICED : MIN_PATCH,
    );
  });
});

describe("what names a dish at a glance", () => {
  const seen = (recipe: RecipeId, component: Marked): number =>
    takePicture(kit().registry.createSync(key(recipe)), ICON_PX, ICON_SPAN).filter((pixel) =>
      isOf(pixel, component),
    ).length;

  it.each(["banh-mi-pork-lettuce", "banh-mi-pork-egg", "banh-mi-veggie"] as const)(
    "%s shows a broad band of its lettuce, not only an edge",
    (recipe) => {
      expect(seen(recipe, "lettuce")).toBeGreaterThan(150);
    },
  );

  it("shows the pork of a banh mi beside its egg, not only what sticks out under it", () => {
    expect(seen("banh-mi-pork-egg", "pork")).toBeGreaterThan(120);
  });

  it.each(RECIPE_IDS.filter((id) => DISH_TABLE[id].family === "curry"))(
    "%s has more curry with what is in it than rice",
    (recipe) => {
      const curry = dishComponents(recipe)
        .filter((c): c is Marked => c !== "rice" && c !== "broth")
        .reduce((sum, c) => sum + seen(recipe, c), 0);
      expect(curry).toBeGreaterThan(seen(recipe, "rice") * 1.5);
    },
  );
});

const breadKey = (state: "cooked" | "burnt", set: readonly DishComponentName[]): string =>
  `filled-bread:${state}:${set.map((name) => DISH_COMPONENTS[name].ingredient).join("+")}`;
/** The largest filled bread measures 3216: a tenth more before this asks. */
const BREAD_TRIANGLES = 3540;

describe.each(BREAD_FILLINGS.map((set) => [set.join(" + "), set] as const))(
  "bread with %s, without a plate",
  (_name, set) => {
    it("is a real model like an ingredient's: on the ground, in the middle, within budget", () => {
      for (const state of ["cooked", "burnt"] as const) {
        const k = kit();
        const model = k.registry.createSync(breadKey(state, set));
        expectModelMeta(model, {
          key: breadKey(state, set),
          family: "filled-bread",
          footprintSlack: 0.1,
        });
        expectOnGround(model);
        expectWithinBudget(model, "filled-bread");
        const { box, triangles, drawCalls } = measure(child(model, "food"));
        expect(drawCalls).toBe(1);
        expect(triangles).toBeLessThanOrEqual(BREAD_TRIANGLES);
        expect(Math.abs(box.min.x + box.max.x)).toBeLessThanOrEqual(0.01);
        expect(Math.abs(box.min.z + box.max.z)).toBeLessThanOrEqual(0.01);
        // At the size of a loose ingredient (1.35) it stays on its tile.
        expect(box.max.x * 1.35).toBeLessThanOrEqual(0.36);
        expect(model.getObjectByName("container")).toBeUndefined();
        expectNoNewResources(k, breadKey(state, set));
      }
    });

    it("lies on a plate as the finished banh mi does, burnt too, within a dish's budget", () => {
      for (const state of ["cooked", "burnt"] as const) {
        const k = kit();
        const plated = breadKey(state, set).replace("filled-", "plated-");
        const model = k.registry.createSync(plated);
        expectModelMeta(model, { key: plated, family: "plated-bread", footprintSlack: 0.1 });
        expectOnGround(model);
        expectWithinBudget(model, "plated-bread");
        expect(child(model, "container").geometry).toBe(plateGeometry(k, false));
        expect(triangleCount(child(model, "food").geometry)).toBeLessThanOrEqual(BREAD_TRIANGLES);
        expectNoNewResources(k, plated);
        expectDeterministic(plated);
      }
    });

    it("is deterministic", () => {
      expectDeterministic(breadKey("cooked", set));
      expectDeterministic(breadKey("burnt", set));
    });

    it("shows its bread and every filling from the game camera, and nothing else", () => {
      const model = kit().registry.createSync(breadKey("cooked", set));
      const picture = takePicture(model, ICON_PX, ICON_SPAN);
      const food = child(model, "food").geometry;
      for (const component of MARKED) {
        if (component === "bread" || set.includes(component)) {
          const seen = picture.filter((pixel) => isOf(pixel, component)).length;
          expect(seen, `visible pixels of ${component}`).toBeGreaterThanOrEqual(MIN_PIXELS);
        } else {
          for (const hex of MARKS[component]) expect(vertices(food, hex), component).toBe(0);
        }
      }
    });
  },
);

describe("bread on a plate that has all the fillings of a dish", () => {
  const complete = dishFamilies().find((f) => f.family === "banh-mi")?.dishes ?? [];

  it.each(complete)("is the food of dish:%s", (id) => {
    const k = kit();
    const fillings = dishComponents(id)
      .filter((c) => c !== "bread")
      .map((c) => DISH_COMPONENTS[c].ingredient)
      .sort();
    const food = (modelKey: string): string =>
      Array.from(
        child(k.registry.createSync(modelKey), "food").geometry.getAttribute("position").array,
        (v) => v.toFixed(4),
      ).join(",");
    expect(food(`plated-bread:cooked:${fillings.join("+")}`)).toBe(food(key(id)));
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
    expect(vertices(broth("pho-bo"), FOOD["soup-bones"].amber)).toBeGreaterThan(100);
    expect(vertices(broth("ramen"), FOOD["soup-bones"].amber)).toBe(0);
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
  it("tint moves only the colour it is given", () => {
    const k = kit();
    k.registry.createSync("ingredient:rice:cooked");
    const rice = k.geometries.peek("ingredient:rice:cooked");
    if (rice === undefined) throw new Error("no rice");
    const gold = tint(rice, FOOD.rice.cooked, PALETTE.gold, 0.5);
    expect(vertices(gold, FOOD.rice.cooked)).toBe(0);
    expect(vertices(gold, FOOD.rice.cookedShade)).toBe(vertices(rice, FOOD.rice.cookedShade));
  });
});
