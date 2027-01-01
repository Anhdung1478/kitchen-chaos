import { Mesh, type BufferGeometry, type Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { bowlGeometry, lacquerBowlGeometry, plateGeometry } from "../cookware/containers";
import { linearRgb, triangleCount } from "../geometry";
import { RECIPE_IDS, type RecipeId } from "../keys";
import { createRendererKit, type RendererKit } from "../kit";
import { getModelMeta } from "../meta";
import { tones, type Rgb } from "../paint";
import { FOOD } from "../style/palette";
import { PAINT_EGG, PAINT_PORK } from "../style/paint-proteins";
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
import { componentRanges } from "./serve";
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
  "banh-mi-pork": 2549,
  "banh-mi-egg": 2102,
  "banh-mi-pork-lettuce": 2973,
  "banh-mi-pork-cucumber": 2632,
  "banh-mi-egg-cucumber": 2222,
  "banh-mi-veggie": 2367,
  "banh-mi": 3313,
  "banh-mi-pork-egg": 2750,
  "rice-egg": 1850,
  "rice-pork": 2523,
  "fried-rice-carrot": 3302,
  "fried-rice-onion": 2597,
  "rice-pork-cucumber": 3060,
  "fried-rice": 3298,
  "rice-pork-egg": 2977,
  "pho-plain": 2003,
  "pho-beef": 2867,
  "pho-chicken": 2610,
  "pho-bo": 3044,
  "pho-chicken-herbs": 2787,
  "rolls-shrimp": 2157,
  "rolls-shrimp-lettuce": 2793,
  "rolls-veggie": 2528,
  "rolls-pork": 2412,
  "spring-rolls": 3261,
  "rolls-pork-noodles": 2880,
  "ramen-plain": 2339,
  "ramen-egg": 3023,
  "ramen-chicken": 3079,
  "ramen-shrimp": 3206,
  ramen: 3421,
  "ramen-shrimp-egg": 3259,
  "curry-plain": 1987,
  "curry-chicken": 2614,
  "curry-potato": 2584,
  "curry-rice": 3036,
  "curry-veggie": 2938,
};
const GROWTH = 1.1;
/** The dishes stand between rice with a fried egg (1850) and a full bowl of ramen (3421): the one in the middle has 2787. */
const MEDIAN_CEILING = 2850;

function child(dish: Object3D, name: string): Mesh {
  const found = dish.getObjectByName(name);
  if (!(found instanceof Mesh)) throw new Error(`no ${name} mesh`);
  return found;
}

type Marked = Exclude<DishComponentName, "broth">;
/** Every component that is part of a food mesh. */
const MARKED = (Object.keys(DISH_COMPONENTS) as DishComponentName[]).filter(
  (c): c is Marked => c !== "broth",
);

type Pixel = ReturnType<typeof takePicture>[number];
type Seen = NonNullable<Pixel>;
/** A picture of a model at the size of an order card's icon, and which component each pixel of its food shows. */
interface Icon {
  readonly pixels: readonly Pixel[];
  /** The component of a pixel; undefined beside the food. */
  readonly component: (pixel: Pixel) => DishComponentName | undefined;
  /** The pixels that show a component. */
  readonly of: (component: DishComponentName) => readonly Seen[];
}

/** An order card's icon: 56 pixels wide, the plate (0.67 tiles) and a small margin inside. */
const ICON_PX = 56;
const ICON_SPAN = 0.78;

/** The food geometry says which of its triangles are whose (`componentRanges`), the picture which triangle is in front. */
function iconOf(model: Object3D): Icon {
  const pixels = takePicture(model, ICON_PX, ICON_SPAN);
  const ranges = componentRanges(child(model, "food").geometry);
  const component: Icon["component"] = (pixel) => {
    if (pixel === null || pixel.mesh === "container") return undefined;
    if (pixel.mesh === "broth") return "broth";
    return ranges.find(({ from, to }) => pixel.triangle >= from && pixel.triangle < to)?.component;
  };
  return {
    pixels,
    component,
    of: (wanted) =>
      pixels.filter((pixel): pixel is Seen => pixel !== null && component(pixel) === wanted),
  };
}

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
/** How far two colours are from each other to the eye. */
function apart(one: readonly Vec3[], other: readonly Vec3[]): number {
  const [a, b] = [lab(one), lab(other)];
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

const EGG = tones(PAINT_EGG);
const PORK = tones(PAINT_PORK);
/**
 * The small part that names a component: without its yolk an egg is a white patch, without its marks pork is a slab. A
 * pixel of the component shows it when its colour is nearer to one of `own` than to any colour of the `rest`.
 */
const DETAILS: Partial<
  Record<DishComponentName, { readonly own: readonly Rgb[]; readonly rest: readonly Rgb[] }>
> = {
  "fried-egg": {
    own: [EGG.yolk, EGG.yolkRim, EGG.yolkTop],
    rest: [EGG.white, EGG.whiteWarm, EGG.cream, EGG.crisp, EGG.brown, EGG.burnt],
  },
  "boiled-egg": {
    own: [EGG.yolkChalk, EGG.yolkSet, EGG.yolkSoft],
    rest: [EGG.boiledFace, EGG.boiledSkin, EGG.boiledShade],
  },
  pork: {
    own: [PORK.char],
    rest: [PORK.sear, PORK.roastDeep, PORK.roast, PORK.roastLight, PORK.crackle, PORK.crust],
  },
  shrimp: {
    own: [linearRgb(FOOD.shrimp.cookedStripe)],
    rest: [linearRgb(FOOD.shrimp.cooked), linearRgb(FOOD.shrimp.cookedTail)],
  },
};
function showsDetail(pixel: Seen, { own, rest }: NonNullable<(typeof DETAILS)["pork"]>): boolean {
  const nearest = (colours: readonly Rgb[]): number =>
    Math.min(...colours.map((c) => apart(pixel.corners, [c])));
  return nearest(own) < nearest(rest);
}
/** The least of such a detail: a dot of about 3.5 x 3.5 pixels, the size of a full stop that can still be seen. */
const MIN_DETAIL = 12;

/** What is green: no dish without one of `GREENS` may have any, whatever it says of its triangles. */
const isGreen = ([, a, b]: Vec3): boolean => a < -18 && b > 8;
const GREENS: readonly DishComponentName[] = ["lettuce", "cucumber", "herbs"];

/** Whether the rice of a dish is fried: then its vegetables are small dice all over it. */
const isFried = (recipe: RecipeId): boolean =>
  dishComponents(recipe).some((c) => c === "carrot" || c === "onion") &&
  DISH_TABLE[recipe].family === "rice";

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
    const icon = iconOf(kit().registry.createSync(key(recipe)));
    for (const component of dishComponents(recipe)) {
      const seen = icon.of(component);
      expect(seen.length, `${recipe}: visible pixels of ${component}`).toBeGreaterThanOrEqual(
        MIN_PIXELS,
      );
      const detail = DETAILS[component];
      if (detail === undefined) continue;
      const dots = seen.filter((pixel) => showsDetail(pixel, detail)).length;
      expect(dots, `${recipe}: visible detail of ${component}`).toBeGreaterThanOrEqual(MIN_DETAIL);
    }
  });

  it("shows nothing it does not have", () => {
    const model = kit().registry.createSync(key(recipe));
    expectOnlyComponents(model, dishComponents(recipe));
  });
});

/** Every triangle of the food belongs to one of these components, every one of them has some, and no green comes from elsewhere. */
function expectOnlyComponents(model: Object3D, components: readonly DishComponentName[]): void {
  const food = child(model, "food").geometry;
  const ranges = componentRanges(food);
  let at = 0;
  for (const { from, to } of ranges) {
    expect(from).toBe(at);
    expect(to).toBeGreaterThan(from);
    at = to;
  }
  expect(at).toBe(triangleCount(food));
  expect([...new Set(ranges.map((r) => r.component))].sort()).toEqual(
    components.filter((c) => c !== "broth").sort(),
  );
  if (components.some((c) => GREENS.includes(c))) return;
  const color = food.getAttribute("color");
  for (let i = 0; i < color.count; i += 1) {
    const rgb: Vec3 = [color.getX(i), color.getY(i), color.getZ(i)];
    if (isGreen(lab([rgb]))) expect.fail(`a green vertex: ${rgb.join(" ")}`);
  }
}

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
    const other = iconOf(k.registry.createSync(key(without)));
    const icon = iconOf(k.registry.createSync(key(dish)));
    // Noodles in a roll are white on white paper and a white plate, in life too: there the patch alone has to do.
    const anyColor = added === "rice-noodles" && DISH_TABLE[dish].family === "rolls";
    const patch = icon.pixels.filter((pixel, i) => {
      if (pixel === null || icon.component(pixel) !== added) return false;
      const there = other.pixels[i];
      if (anyColor || there === null || there === undefined) return true;
      return apart(pixel.corners, there.corners) >= MIN_COLOR;
    }).length;
    expect(patch, `${dish}: clear pixels of ${added}`).toBeGreaterThanOrEqual(
      isFried(dish) ? MIN_DICED : MIN_PATCH,
    );
  });
});

describe("what names a dish at a glance", () => {
  const seen = (recipe: RecipeId, component: DishComponentName): number =>
    iconOf(kit().registry.createSync(key(recipe))).of(component).length;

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
        .filter((c) => c !== "rice")
        .reduce((sum, c) => sum + seen(recipe, c), 0);
      expect(curry).toBeGreaterThan(seen(recipe, "rice") * 1.5);
    },
  );
});

const breadKey = (state: "cooked" | "burnt", set: readonly DishComponentName[]): string =>
  `filled-bread:${state}:${set.map((name) => DISH_COMPONENTS[name].ingredient).join("+")}`;
/** The largest filled bread, the one with pork, cucumber and a heap of carrot, measures 2977. */
const BREAD_TRIANGLES = 3000;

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
      const icon = iconOf(model);
      const components: readonly DishComponentName[] = ["bread", ...set];
      for (const component of components) {
        expect(icon.of(component).length, `visible pixels of ${component}`).toBeGreaterThanOrEqual(
          MIN_PIXELS,
        );
      }
      expectOnlyComponents(model, components);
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
    // What of it the player sees: amber against a pale, milky tan.
    const colour = (id: RecipeId): Vec3[] =>
      iconOf(k.registry.createSync(key(id)))
        .of("broth")
        .flatMap((pixel) => pixel.corners);
    // A lighter or darker shade of the same would be 10.
    expect(apart(colour("pho-bo"), colour("ramen"))).toBeGreaterThan(15);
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
