import { listRecipes } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import type { ItemView } from "../entityView";
import { exactDish } from "./dishLookup";

const menu = listRecipes();
function it_(
  id: number,
  def: string,
  state: ItemView["state"],
  method: ItemView["method"] = null,
): ItemView {
  return {
    id,
    def,
    state,
    method,
    progress: 0,
    burn: 0,
    stack: null,
    loc: { t: "in", item: 99, index: id },
  };
}
const rice = it_(1, "rice", "cooked", "boil");
const egg = it_(2, "egg", "cooked", "fry");
const carrot = it_(3, "carrot", "chopped");
const onion = it_(4, "onion", "chopped");

describe("exactDish", () => {
  it("names fried rice whatever the order", () => {
    expect(exactDish("plate", [rice, egg, carrot, onion], menu)).toBe("fried-rice");
    expect(exactDish("plate", [onion, carrot, egg, rice], menu)).toBe("fried-rice");
  });
  it("is null with a component missing", () => {
    expect(exactDish("plate", [egg, carrot, onion], menu)).toBeNull();
  });
  it("is null for the right items on a bowl", () => {
    expect(exactDish("bowl", [rice, egg, carrot, onion], menu)).toBeNull();
  });
  it("is null when the egg was boiled and the recipe needs fry", () => {
    expect(
      exactDish("plate", [rice, it_(2, "egg", "cooked", "boil"), carrot, onion], menu),
    ).toBeNull();
  });
  it("is null for nothing, a non-ingredient content or an unknown def", () => {
    expect(exactDish("plate", [], menu)).toBeNull();
    expect(exactDish("plate", [rice, it_(5, "pot", null)], menu)).toBeNull();
    expect(exactDish("plate", [it_(5, "nonsense", null)], menu)).toBeNull();
  });
  it("names every recipe from its own components, in the order given", () => {
    for (const r of menu) {
      const contents = r.components.map((c, i) =>
        it_(i + 1, c.ingredient, c.state, c.method ?? null),
      );
      expect(exactDish(r.container, contents, menu), r.id).toBe(r.id);
    }
  });
  it("is null with an extra component or a wrong state", () => {
    expect(
      exactDish("plate", [rice, egg, carrot, onion, it_(5, "carrot", "chopped")], menu),
    ).toBeNull();
    expect(exactDish("plate", [it_(1, "rice", "raw"), egg, carrot, onion], menu)).toBeNull();
  });
  it("is null for a duplicate component standing in for a missing one", () => {
    expect(exactDish("plate", [rice, egg, carrot, it_(5, "carrot", "chopped")], menu)).toBeNull();
  });
});
