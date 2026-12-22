import { listLevels, listRecipes } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { recipeCards, recipeFamilies } from "./recipeCards";

describe("recipeCards", () => {
  it("has one card per recipe of the content, in registry order (37 today)", () => {
    const cards = recipeCards();
    expect(cards.map((c) => c.recipeId)).toEqual(listRecipes().map((r) => r.id));
    expect(cards).toHaveLength(listRecipes().length);
    expect(cards).toHaveLength(37);
  });

  it("groups the cards into the six families, each with one container", () => {
    const families = recipeFamilies();
    expect(families.map((f) => f.family)).toEqual([
      "banh-mi",
      "rice",
      "pho",
      "rolls",
      "ramen",
      "curry",
    ]);
    expect(families.flatMap((f) => f.cards)).toEqual(recipeCards());
    for (const f of families) {
      for (const card of f.cards) {
        expect(listRecipes().find((r) => r.id === card.recipeId)?.family).toBe(f.family);
        expect(card.container).toBe(f.container);
      }
    }
  });

  it("lists the kitchens whose menu has the dish, without the test kitchen", () => {
    const cards = recipeCards();
    expect(cards.find((c) => c.recipeId === "banh-mi")?.levels).toEqual(["night-market"]);
    expect(cards.find((c) => c.recipeId === "banh-mi-pork")?.levels).toEqual(["starter-kitchen"]);
    for (const card of cards) {
      expect(card.levels).not.toContain("test-kitchen");
      expect(card.levels).toEqual(
        listLevels()
          .filter((l) => l.menu.includes(card.recipeId))
          .map((l) => l.id),
      );
    }
  });

  it("gives the container and every component with its state and method", () => {
    const ramen = recipeCards().find((c) => c.recipeId === "ramen");
    expect(ramen?.container).toBe("bowl");
    for (const card of recipeCards()) {
      const recipe = listRecipes().find((r) => r.id === card.recipeId);
      expect(card.container).toBe(recipe?.container);
      expect(card.components).toEqual(
        (recipe?.components ?? []).map((c) => ({
          def: c.ingredient,
          state: c.state,
          method: c.method ?? null,
        })),
      );
    }
  });
});
