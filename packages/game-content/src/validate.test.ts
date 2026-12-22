import { describe, expect, it } from "vitest";
import { INGREDIENTS } from "./ingredients";
import { RECIPES } from "./recipes";
import { ALL_LEVELS } from "./levels";
import { validateContent, type ContentSet } from "./validate";
import type { RecipeDef } from "./schema";

const real: ContentSet = { ingredients: INGREDIENTS, recipes: RECIPES, levels: ALL_LEVELS };

function ramenWith(component: RecipeDef["components"][number]): RecipeDef {
  const ramen = RECIPES.find((r) => r.id === "ramen") as RecipeDef;
  const components = ramen.components.map((c, i) => (i === 2 ? component : c));
  return { ...ramen, components };
}
function withRecipe(recipe: RecipeDef): ContentSet {
  return { ...real, recipes: RECIPES.map((r) => (r.id === recipe.id ? recipe : r)) };
}

describe("validateContent", () => {
  it("accepts the real content", () => {
    expect(() => validateContent(real)).not.toThrow();
  });

  it("names an unknown ingredient in a component", () => {
    const set = withRecipe(ramenWith({ ingredient: "chikn", state: "raw" }));
    expect(() => validateContent(set)).toThrow(
      'recipe "ramen" component 3: unknown ingredient "chikn"',
    );
  });

  it("names a cook method the ingredient does not support", () => {
    const set = withRecipe(ramenWith({ ingredient: "chicken", state: "cooked", method: "fry" }));
    expect(() => validateContent(set)).toThrow(
      'recipe "ramen" component 3: chicken cannot be cooked by "fry"',
    );
  });

  it("names an ingredient that cannot be chopped", () => {
    const set = withRecipe(ramenWith({ ingredient: "rice-paper", state: "chopped" }));
    expect(() => validateContent(set)).toThrow(
      'recipe "ramen" component 3: rice-paper cannot be chopped',
    );
  });

  it("names an unknown menu recipe", () => {
    const levels = ALL_LEVELS.map((l) =>
      l.id === "night-market" ? { ...l, menu: [...l.menu, "pho"] } : l,
    );
    expect(() => validateContent({ ...real, levels })).toThrow(
      'level "night-market": unknown recipe "pho" in menu',
    );
  });

  it("names a crate with an unknown ingredient", () => {
    const levels = ALL_LEVELS.map((l) =>
      l.id === "night-market" ? { ...l, crates: { ...l.crates, q: "meat" } } : l,
    );
    expect(() => validateContent({ ...real, levels })).toThrow(
      'level "night-market": crate "q" has unknown ingredient "meat"',
    );
  });

  it("names two recipes with the same container and contents, in any order", () => {
    const ramen = RECIPES.find((r) => r.id === "ramen") as RecipeDef;
    const twin = { ...ramen, id: "ramen-twin", components: [...ramen.components].reverse() };
    expect(() => validateContent({ ...real, recipes: [...RECIPES, twin] })).toThrow(
      'recipe "ramen-twin": same container and contents as recipe "ramen"',
    );
  });

  it("allows the same contents in the other container, or one ingredient twice", () => {
    const ramen = RECIPES.find((r) => r.id === "ramen") as RecipeDef;
    const onPlate: RecipeDef = { ...ramen, id: "ramen-plate", family: "rice", container: "plate" };
    const [first, second] = ramen.components as [
      RecipeDef["components"][number],
      RecipeDef["components"][number],
    ];
    const doubled = [first, second, second];
    const two = { ...ramen, id: "ramen-two", components: [first, second, first] };
    const other = { ...ramen, id: "ramen-other", components: doubled };
    expect(() =>
      validateContent({ ...real, recipes: [...RECIPES, onPlate, two, other] }),
    ).not.toThrow();
  });

  it("names a family whose recipes do not share one container", () => {
    const ramen = RECIPES.find((r) => r.id === "ramen") as RecipeDef;
    const set = withRecipe({ ...ramen, container: "plate" });
    expect(() => validateContent(set)).toThrow(
      'recipe "ramen": family "ramen" uses a bowl, not a plate',
    );
  });

  it("rejects duplicate level and recipe ids", () => {
    const first = ALL_LEVELS[0];
    if (!first) throw new Error("no levels");
    expect(() => validateContent({ ...real, levels: [...ALL_LEVELS, first] })).toThrow(
      'duplicate level id "starter-kitchen"',
    );
    const r = RECIPES[0] as RecipeDef;
    expect(() => validateContent({ ...real, recipes: [...RECIPES, r] })).toThrow(
      `duplicate recipe id "${r.id}"`,
    );
  });
});
