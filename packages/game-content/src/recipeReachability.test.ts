import { describe, expect, it } from "vitest";
import {
  findTransition,
  getContainer,
  getCookware,
  getIngredient,
  listLevels,
  listRecipes,
} from "./index";
import type {
  CookMethod,
  CookwareId,
  IngredientDef,
  RecipeComponent,
  RecipeDef,
  StationType,
} from "./index";

type Step = "chop" | CookMethod;

/** Alternative step lists that take the ingredient from raw to (state, method). */
function pathsTo(
  ing: IngredientDef,
  state: RecipeComponent["state"],
  method: CookMethod | null,
): Step[][] {
  const canChop = findTransition(ing, "raw", "chop") !== undefined;
  if (state === "raw") return [[]];
  if (state === "chopped") return canChop ? [["chop"]] : [];
  if (method === null) return [];
  const out: Step[][] = [];
  if (findTransition(ing, "raw", method) !== undefined) out.push([method]);
  if (canChop && findTransition(ing, "chopped", method) !== undefined) out.push(["chop", method]);
  return out;
}

const pathsOf = (c: RecipeComponent): Step[][] =>
  pathsTo(getIngredient(c.ingredient), c.state, c.method ?? null);

const COOKWARE_ORDER: CookwareId[] = ["pot", "pan", "steamer"];
const cookwareFor = (m: CookMethod): CookwareId | undefined =>
  COOKWARE_ORDER.find((id) => getCookware(id).method === m);

/** A step every alternative of the component needs. */
function needs(c: RecipeComponent, step: Step): boolean {
  const paths = pathsOf(c);
  return paths.length > 0 && paths.every((p) => p.includes(step));
}

/** RecipeDef.stations and .cookware derived from the components (track-content "Assumptions" 4). */
function derive(r: RecipeDef): { stations: StationType[]; cookware: CookwareId[] } {
  const methods = new Set(r.components.flatMap((c) => (c.state === "cooked" ? [c.method] : [])));
  const cookware = COOKWARE_ORDER.filter((id) => methods.has(getCookware(id).method));
  const stations: StationType[] = ["crate"];
  if (r.components.some((c) => needs(c, "chop"))) stations.push("board");
  if (cookware.length > 0) stations.push("stove");
  if (methods.has("grill")) stations.push("grill");
  stations.push(getContainer(r.container).stack, "serving-window");
  return { stations, cookware };
}

describe("recipe components are reachable", () => {
  for (const r of listRecipes()) {
    describe(r.id, () => {
      r.components.forEach((c, i) => {
        const label = `${r.id} component ${i + 1}: ${c.ingredient} ${c.state}${c.method ? `(${c.method})` : ""}`;

        it(`${label}: the ingredient exists and the state is reachable from raw`, () => {
          expect(() => getIngredient(c.ingredient), label).not.toThrow();
          expect(pathsOf(c), label).not.toEqual([]);
          if (c.state === "cooked") expect(c.method, label).toBeDefined();
          else expect(c.method, label).toBeUndefined();
        });

        it(`${label}: a cooked method is the via of a transition into cooked, with its full path`, () => {
          if (c.state !== "cooked" || c.method === undefined) return;
          const ing = getIngredient(c.ingredient);
          const into = ing.transitions.filter((t) => t.to === "cooked" && t.via === c.method);
          expect(into, label).not.toEqual([]);
          for (const t of into) {
            // The cooking step starts from raw, or from chopped and then chopping must exist first.
            if (t.from === "chopped")
              expect(findTransition(ing, "raw", "chop"), label).toBeDefined();
            else expect(t.from, label).toBe("raw");
          }
        });

        it(`${label}: the recipe lists the cookware its method needs`, () => {
          if (c.state !== "cooked" || c.method === undefined || c.method === "grill") return;
          const cw = cookwareFor(c.method);
          expect(cw, label).toBeDefined();
          expect(r.cookware, label).toContain(cw);
          expect(r.stations, label).toContain("stove");
        });
      });

      it("lists the stack of its container among its stations", () => {
        expect(r.stations).toContain(getContainer(r.container).stack);
      });

      it("has stations and cookware equal to the values derived from its components", () => {
        expect(derive(r)).toEqual({ stations: r.stations, cookware: r.cookware });
      });

      it("is on the menu of at least one real level", () => {
        const levels = listLevels().filter((l) => !l.testOnly && l.menu.includes(r.id));
        expect(levels.length).toBeGreaterThan(0);
      });
    });
  }

  it("has 4, 4, 4, 4, 4 and 5 components", () => {
    expect(listRecipes().map((r) => r.components.length)).toEqual([4, 4, 4, 4, 4, 5]);
  });
});

describe("pathsTo on the tricky cases", () => {
  const p = (id: string, state: RecipeComponent["state"], method: CookMethod | null): Step[][] =>
    pathsTo(getIngredient(id), state, method);

  it("finds exactly the expected paths", () => {
    expect(p("chicken", "cooked", "boil")).toEqual([["chop", "boil"]]);
    expect(p("pork", "cooked", "grill")).toEqual([["chop", "grill"]]);
    expect(p("egg", "cooked", "fry")).toEqual([["fry"]]);
    expect(p("egg", "cooked", "boil")).toEqual([["boil"]]);
    expect(p("bread", "cooked", "grill")).toEqual([["grill"]]);
    expect(p("carrot", "cooked", "boil")).toEqual([["chop", "boil"]]);
    expect(p("rice-paper", "raw", null)).toEqual([[]]);
  });

  it("finds no path where there is none", () => {
    expect(p("rice", "chopped", null)).toEqual([]);
    expect(p("egg", "cooked", "grill")).toEqual([]);
    expect(p("rice-paper", "chopped", null)).toEqual([]);
    expect(p("cucumber", "cooked", "boil")).toEqual([]);
  });
});
