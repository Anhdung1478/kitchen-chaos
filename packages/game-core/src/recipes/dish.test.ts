import type { ContainerKind, RecipeComponent, RecipeDef } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { setContentSource, type ContentSource } from "../content";
import type { Order } from "../orders";
import { createRng, type Rng } from "../rng";
import { FIXTURE_RECIPES } from "../testing/fixtures";
import { FIXTURE_CONTENT, useFixtureContent } from "../testing/content";
import { isExactDish, isValidPartial, matchOrder } from "./dish";
import type { Component, Dish } from "./types";

useFixtureContent();

const c = (ingredient: string, state: Component["state"], method: Component["method"] = null) =>
  ({ ingredient, state, method }) satisfies Component;
const recipe = (id: string): RecipeDef => {
  const found = FIXTURE_RECIPES.find((r) => r.id === id);
  if (found === undefined) throw new Error(`no fixture recipe ${id}`);
  return found;
};
const friedRice = recipe("fried-rice");
const bananaMenu = [recipe("fried-rice"), recipe("banh-mi")];
const FRIED_RICE = [
  c("rice", "cooked", "boil"),
  c("egg", "cooked", "fry"),
  c("carrot", "chopped"),
  c("onion", "chopped"),
];

/** A recipe built for a test; id and numbers are irrelevant to matching. */
function testRecipe(
  id: string,
  components: RecipeComponent[],
  container: ContainerKind = "plate",
): RecipeDef {
  return { ...friedRice, id, nameKey: `recipe.${id}`, container, components };
}

/** Reference answer: tries every assignment of recipe components to dish components. */
function bruteForceSubMultiset(contents: Component[], components: RecipeComponent[]): boolean {
  const match = (i: number, used: boolean[]): boolean => {
    const item = contents[i];
    if (item === undefined) return true;
    return components.some((r, j) => {
      if (used[j] === true || r.ingredient !== item.ingredient || r.state !== item.state)
        return false;
      if (r.method !== undefined && r.method !== item.method) return false;
      const next = [...used];
      next[j] = true;
      return match(i + 1, next);
    });
  };
  return match(0, []);
}

describe("isValidPartial", () => {
  it("empty contents: any menu recipe using the container", () => {
    expect(isValidPartial([], "plate", bananaMenu)).toBe(true);
    expect(isValidPartial([], "bowl", bananaMenu)).toBe(false);
    expect(isValidPartial([], "bowl", [...bananaMenu, recipe("ramen")])).toBe(true);
  });

  it("single components", () => {
    expect(isValidPartial([c("carrot", "chopped")], "plate", bananaMenu)).toBe(true);
    expect(isValidPartial([c("carrot", "raw")], "plate", bananaMenu)).toBe(false);
    expect(isValidPartial([c("rice", "cooked", "boil")], "plate", bananaMenu)).toBe(true);
    expect(isValidPartial([c("rice", "cooked", "fry")], "plate", bananaMenu)).toBe(false);
  });

  it("a component twice is too many", () => {
    expect(
      isValidPartial([c("carrot", "chopped"), c("carrot", "chopped")], "plate", bananaMenu),
    ).toBe(false);
  });

  it("components of two different recipes do not mix", () => {
    expect(
      isValidPartial(
        [c("bread", "cooked", "grill"), c("rice", "cooked", "boil")],
        "plate",
        bananaMenu,
      ),
    ).toBe(false);
  });

  it("all four fried-rice components are valid; a fifth item is not", () => {
    expect(isValidPartial(FRIED_RICE, "plate", bananaMenu)).toBe(true);
    expect(isValidPartial([...FRIED_RICE, c("onion", "chopped")], "plate", bananaMenu)).toBe(false);
  });

  it("burnt food is never valid", () => {
    expect(isValidPartial([c("egg", "burnt", "fry")], "plate", bananaMenu)).toBe(false);
    expect(
      isValidPartial([c("carrot", "chopped"), c("egg", "burnt", "fry")], "plate", bananaMenu),
    ).toBe(false);
  });

  it("raw food where the recipe needs it cooked is not valid", () => {
    expect(isValidPartial([c("rice", "raw")], "plate", bananaMenu)).toBe(false);
    expect(isValidPartial([c("bread", "raw")], "plate", bananaMenu)).toBe(false);
  });

  it("the wrong container is not valid", () => {
    expect(isValidPartial([c("egg", "cooked", "boil")], "plate", bananaMenu)).toBe(false);
    expect(isValidPartial([c("egg", "cooked", "boil")], "plate", [recipe("ramen")])).toBe(false);
    expect(isValidPartial([c("egg", "cooked", "boil")], "bowl", [recipe("ramen")])).toBe(true);
    expect(isValidPartial([c("carrot", "chopped")], "bowl", bananaMenu)).toBe(false);
  });

  it("an empty menu accepts nothing", () => {
    expect(isValidPartial([], "plate", [])).toBe(false);
  });
});

describe("isExactDish", () => {
  const permutations: number[][] = [
    [0, 1, 2, 3],
    [3, 2, 1, 0],
    [2, 0, 3, 1],
  ];

  it.each(permutations)("the four fried-rice components on a plate, order %j", (...order) => {
    const contents = order.map((i) => FRIED_RICE[i] as Component);
    expect(isExactDish({ container: "plate", contents }, friedRice)).toBe(true);
  });

  it("not on a bowl", () => {
    expect(isExactDish({ container: "bowl", contents: FRIED_RICE }, friedRice)).toBe(false);
  });

  it("not with three of the four, nor with five", () => {
    expect(isExactDish({ container: "plate", contents: FRIED_RICE.slice(0, 3) }, friedRice)).toBe(
      false,
    );
    expect(
      isExactDish(
        { container: "plate", contents: [...FRIED_RICE, c("onion", "chopped")] },
        friedRice,
      ),
    ).toBe(false);
  });

  it("not with a burnt egg or a wrongly cooked egg", () => {
    const swap = (egg: Component) =>
      [FRIED_RICE[0], egg, FRIED_RICE[2], FRIED_RICE[3]] as Component[];
    expect(
      isExactDish({ container: "plate", contents: swap(c("egg", "burnt", "fry")) }, friedRice),
    ).toBe(false);
    expect(
      isExactDish({ container: "plate", contents: swap(c("egg", "cooked", "boil")) }, friedRice),
    ).toBe(false);
    expect(isExactDish({ container: "plate", contents: swap(c("egg", "raw")) }, friedRice)).toBe(
      false,
    );
  });

  it("a recipe with two chopped carrots needs two", () => {
    const twoCarrots = testRecipe("two-carrots", [
      { ingredient: "carrot", state: "chopped" },
      { ingredient: "carrot", state: "chopped" },
    ]);
    const dish = (n: number): Dish => ({
      container: "plate",
      contents: Array.from({ length: n }, () => c("carrot", "chopped")),
    });
    expect(isExactDish(dish(2), twoCarrots)).toBe(true);
    expect(isExactDish(dish(1), twoCarrots)).toBe(false);
    expect(isExactDish(dish(3), twoCarrots)).toBe(false);
  });

  it("an empty dish is exact only for an empty recipe", () => {
    expect(isExactDish({ container: "plate", contents: [] }, friedRice)).toBe(false);
  });
});

describe("matching is a real bipartite matching, not first-fit", () => {
  // A accepts rice cooked by any method, B only by boil. Dish: one boiled, one fried rice.
  const any: RecipeComponent = { ingredient: "rice", state: "cooked" };
  const boilOnly: RecipeComponent = { ingredient: "rice", state: "cooked", method: "boil" };
  const boiled = c("rice", "cooked", "boil");
  const fried = c("rice", "cooked", "fry");

  it("items listed in an unlucky order (first-fit over items fails)", () => {
    const r = testRecipe("wild-first", [any, boilOnly]);
    // first-fit: boiled takes `any`, fried then has nothing left
    expect(isExactDish({ container: "plate", contents: [boiled, fried] }, r)).toBe(true);
    expect(isExactDish({ container: "plate", contents: [fried, boiled] }, r)).toBe(true);
    expect(isValidPartial([boiled, fried], "plate", [r])).toBe(true);
    expect(isValidPartial([fried, boiled], "plate", [r])).toBe(true);
  });

  it("components listed in an unlucky order (first-fit over components fails)", () => {
    const r = testRecipe("wild-first", [any, boilOnly]);
    // first-fit over components: `any` takes boiled, boilOnly then finds no unused boiled rice
    expect(isExactDish({ container: "plate", contents: [boiled, fried] }, r)).toBe(true);
    const flipped = testRecipe("strict-first", [boilOnly, any]);
    expect(isExactDish({ container: "plate", contents: [boiled, fried] }, flipped)).toBe(true);
    expect(isExactDish({ container: "plate", contents: [fried, boiled] }, flipped)).toBe(true);
  });

  it("a three-step augmenting path", () => {
    // d0 {A,B}, d1 {A}, d2 {B,C}... built from methods: each dish item fits a set of recipe slots
    const a: RecipeComponent = { ingredient: "x", state: "cooked" }; // any x
    const b: RecipeComponent = { ingredient: "x", state: "cooked", method: "boil" };
    const cc: RecipeComponent = { ingredient: "x", state: "cooked", method: "fry" };
    const r = testRecipe("chain", [a, b, cc]);
    const xBoil = c("x", "cooked", "boil");
    const xFry = c("x", "cooked", "fry");
    const xGrill = c("x", "cooked", "grill");
    // xGrill only fits `a`; xBoil fits a,b; xFry fits a,c. First-fit gives xBoil->a, xFry->c, xGrill fails.
    expect(isExactDish({ container: "plate", contents: [xBoil, xFry, xGrill] }, r)).toBe(true);
    expect(isExactDish({ container: "plate", contents: [xGrill, xBoil, xFry] }, r)).toBe(true);
    // two grilled cannot both use `a`
    expect(isExactDish({ container: "plate", contents: [xBoil, xGrill, xGrill] }, r)).toBe(false);
  });

  it("a real deficit is still reported", () => {
    const r = testRecipe("wild-first", [any, boilOnly]);
    expect(isExactDish({ container: "plate", contents: [fried, fried] }, r)).toBe(false);
    expect(isValidPartial([fried, fried], "plate", [r])).toBe(false);
  });
});

describe("matchOrder", () => {
  const order = (id: number, recipeId: string): Order => ({
    id,
    recipeId,
    spawnTick: id,
    durationTicks: 100,
    expiresAtTick: id + 100,
  });
  const friedRiceDish: Dish = { container: "plate", contents: FRIED_RICE };

  it("picks the first matching order in array order", () => {
    const orders = [order(1, "banh-mi"), order(2, "fried-rice"), order(3, "fried-rice")];
    expect(matchOrder(friedRiceDish, orders)).toBe(orders[1]);
  });

  it("the array order is the tie-break between orders of the same recipe", () => {
    const orders = [order(3, "fried-rice"), order(2, "fried-rice")];
    expect(matchOrder(friedRiceDish, orders)?.id).toBe(3);
    expect(matchOrder(friedRiceDish, [...orders].reverse())?.id).toBe(2);
  });

  it("returns null for a wrong dish and for no orders", () => {
    const wrong: Dish = { container: "plate", contents: FRIED_RICE.slice(0, 3) };
    expect(matchOrder(wrong, [order(1, "banh-mi"), order(2, "fried-rice")])).toBeNull();
    expect(matchOrder(friedRiceDish, [])).toBeNull();
  });

  it("a dish on the wrong container matches nothing", () => {
    expect(
      matchOrder({ container: "bowl", contents: FRIED_RICE }, [order(1, "fried-rice")]),
    ).toBeNull();
  });

  it("several recipes the dish satisfies: the first order in array order wins", () => {
    const loose = testRecipe("loose-rice", [{ ingredient: "rice", state: "cooked" }]);
    const strict = testRecipe("strict-rice", [
      { ingredient: "rice", state: "cooked", method: "boil" },
    ]);
    const extra = [loose, strict];
    const source: ContentSource = {
      ...FIXTURE_CONTENT,
      recipe: (id) => extra.find((r) => r.id === id) ?? FIXTURE_CONTENT.recipe(id),
    };
    setContentSource(source);
    const dish: Dish = { container: "plate", contents: [c("rice", "cooked", "boil")] };
    const looseOrder = order(1, "loose-rice");
    const strictOrder = order(2, "strict-rice");
    expect(matchOrder(dish, [looseOrder, strictOrder])).toBe(looseOrder);
    expect(matchOrder(dish, [strictOrder, looseOrder])).toBe(strictOrder);
    const friedDish: Dish = { container: "plate", contents: [c("rice", "cooked", "fry")] };
    expect(matchOrder(friedDish, [strictOrder, looseOrder])).toBe(looseOrder);
  });
});

describe("seeded property test", () => {
  const INGREDIENTS = ["a", "b"];
  const SHAPES: { state: RecipeComponent["state"]; method: Component["method"] }[] = [
    { state: "raw", method: null },
    { state: "chopped", method: null },
    { state: "cooked", method: "boil" },
    { state: "cooked", method: "fry" },
  ];

  const pick = <T>(rng: Rng, list: readonly T[]): T => list[rng.int(list.length)] as T;
  const randomItem = (rng: Rng): Component => {
    if (rng.int(8) === 0) return c(pick(rng, INGREDIENTS), "burnt", pick(rng, ["fry", null]));
    const shape = pick(rng, SHAPES);
    return c(pick(rng, INGREDIENTS), shape.state, shape.method);
  };
  const randomRecipeComponent = (rng: Rng): RecipeComponent => {
    const shape = pick(rng, SHAPES);
    const base: RecipeComponent = { ingredient: pick(rng, INGREDIENTS), state: shape.state };
    if (shape.state !== "cooked") return base;
    // a wildcard method one time in three
    return rng.int(3) === 0 ? base : { ...base, method: shape.method ?? "boil" };
  };
  const randomRecipe = (rng: Rng, id: string): RecipeDef =>
    testRecipe(
      id,
      Array.from({ length: 1 + rng.int(4) }, () => randomRecipeComponent(rng)),
      pick(rng, ["plate", "bowl"] as const),
    );
  /** A dish that matches the recipe exactly: each component made concrete. */
  const concretise = (rng: Rng, r: RecipeDef): Component[] =>
    r.components.map((rc) =>
      c(
        rc.ingredient,
        rc.state,
        rc.method ?? (rc.state === "cooked" ? pick(rng, ["boil", "fry"] as const) : null),
      ),
    );
  const shuffle = <T>(rng: Rng, list: readonly T[]): T[] => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = rng.int(i + 1);
      [out[i], out[j]] = [out[j] as T, out[i] as T];
    }
    return out;
  };
  const permutations = <T>(list: readonly T[]): T[][] =>
    list.length <= 1
      ? [[...list]]
      : list.flatMap((item, i) =>
          permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [item, ...rest]),
        );

  it("answers do not depend on item order and agree with the invariants and a brute-force reference", () => {
    const rng = createRng(20240611);
    let exactCount = 0;
    for (let round = 0; round < 400; round++) {
      const menu = Array.from({ length: 1 + rng.int(3) }, (_, i) => randomRecipe(rng, `r${i}`));
      const target = pick(rng, menu);
      const contents =
        rng.int(2) === 0
          ? concretise(rng, target)
          : Array.from({ length: rng.int(6) }, () => randomItem(rng));
      const container = rng.int(5) === 0 ? pick(rng, ["plate", "bowl"] as const) : target.container;

      const partial = isValidPartial(contents, container, menu);
      const exact = menu.map((r) => isExactDish({ container, contents }, r));
      const orders: Order[] = menu.map((r, i) => ({
        id: i + 1,
        recipeId: r.id,
        spawnTick: 0,
        durationTicks: 1,
        expiresAtTick: 1,
      }));
      setContentSource({
        ...FIXTURE_CONTENT,
        recipe: (id) => menu.find((r) => r.id === id) ?? FIXTURE_CONTENT.recipe(id),
      });
      const matched = matchOrder({ container, contents }, orders)?.id ?? null;

      // reference
      const refPartial = menu.some(
        (r) =>
          r.container === container &&
          contents.length <= r.components.length &&
          bruteForceSubMultiset(contents, r.components),
      );
      expect(partial).toBe(refPartial);
      menu.forEach((r, i) => {
        const refExact =
          r.container === container &&
          contents.length === r.components.length &&
          bruteForceSubMultiset(contents, r.components);
        expect(exact[i]).toBe(refExact);
        if (exact[i] === true) expect(partial).toBe(true);
      });
      const firstExact = exact.indexOf(true);
      expect(matched).toBe(firstExact === -1 ? null : firstExact + 1);
      if (firstExact !== -1) exactCount++;

      // every permutation (and one random reversal of the order list) gives the same answers
      for (const perm of permutations(contents)) {
        expect(isValidPartial(perm, container, menu)).toBe(partial);
        menu.forEach((r, i) => {
          expect(isExactDish({ container, contents: perm }, r)).toBe(exact[i]);
        });
        expect(matchOrder({ container, contents: perm }, orders)?.id ?? null).toBe(matched);
      }
    }
    expect(exactCount).toBeGreaterThan(50);
  });

  it("exact dish: removing an item leaves a non-exact partial, adding an item leaves neither", () => {
    const rng = createRng(77);
    for (let round = 0; round < 300; round++) {
      const r = randomRecipe(rng, "solo");
      const contents = shuffle(rng, concretise(rng, r));
      const dish: Dish = { container: r.container, contents };
      expect(isExactDish(dish, r)).toBe(true);
      expect(isValidPartial(contents, r.container, [r])).toBe(true);

      for (let i = 0; i < contents.length; i++) {
        const fewer = contents.filter((_, j) => j !== i);
        expect(isValidPartial(fewer, r.container, [r])).toBe(true);
        expect(isExactDish({ container: r.container, contents: fewer }, r)).toBe(false);
      }
      for (let k = 0; k < 4; k++) {
        const more = [...contents, randomItem(rng)];
        expect(isValidPartial(more, r.container, [r])).toBe(false);
        expect(isExactDish({ container: r.container, contents: more }, r)).toBe(false);
      }
    }
  });
});
