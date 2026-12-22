import type { IngredientDef, LevelDef, RecipeDef } from "./schema";

export interface ContentSet {
  ingredients: readonly IngredientDef[];
  recipes: readonly RecipeDef[];
  levels: readonly LevelDef[];
}

function checkUnique(kind: string, ids: readonly string[]): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) throw new Error(`duplicate ${kind} id "${id}"`);
    seen.add(id);
  }
}

function checkRecipe(recipe: RecipeDef, ingredients: ReadonlyMap<string, IngredientDef>): void {
  recipe.components.forEach((c, i) => {
    const where = `recipe "${recipe.id}" component ${i + 1}`;
    const ing = ingredients.get(c.ingredient);
    if (!ing) throw new Error(`${where}: unknown ingredient "${c.ingredient}"`);
    const hasChop = ing.transitions.some((t) => t.via === "chop");
    if (c.state === "chopped" && !hasChop) throw new Error(`${where}: ${ing.id} cannot be chopped`);
    if (c.state === "cooked") {
      const via = c.method;
      const ok = ing.transitions.some(
        (t) => t.via === via && (t.from === "raw" || (t.from === "chopped" && hasChop)),
      );
      if (!ok) throw new Error(`${where}: ${ing.id} cannot be cooked by "${String(via)}"`);
    }
  });
}

/** A plate of the same things must name one dish, and a family is served one way. */
function checkRecipeSet(recipes: readonly RecipeDef[]): void {
  const byContents = new Map<string, string>();
  const containers = new Map<string, string>();
  for (const { id, family, container, components } of recipes) {
    const parts = components.map((c) => `${c.ingredient}:${c.state}:${c.method ?? ""}`).sort();
    const key = `${container}|${parts.join("|")}`;
    const twin = byContents.get(key);
    if (twin !== undefined) {
      throw new Error(`recipe "${id}": same container and contents as recipe "${twin}"`);
    }
    byContents.set(key, id);
    const shared = containers.get(family) ?? container;
    if (shared !== container) {
      throw new Error(`recipe "${id}": family "${family}" uses a ${shared}, not a ${container}`);
    }
    containers.set(family, container);
  }
}

function checkLevel(
  level: LevelDef,
  recipeIds: ReadonlySet<string>,
  ingredients: ReadonlyMap<string, IngredientDef>,
): void {
  for (const id of level.menu) {
    if (!recipeIds.has(id)) throw new Error(`level "${level.id}": unknown recipe "${id}" in menu`);
  }
  for (const [letter, ingredient] of Object.entries(level.crates)) {
    if (!ingredients.has(ingredient)) {
      throw new Error(
        `level "${level.id}": crate "${letter}" has unknown ingredient "${ingredient}"`,
      );
    }
  }
}

/** Cross-reference check of the content registries. Throws an Error naming the bad entry. */
export function validateContent(content: ContentSet): void {
  checkUnique(
    "recipe",
    content.recipes.map((r) => r.id),
  );
  checkUnique(
    "level",
    content.levels.map((l) => l.id),
  );
  const ingredients = new Map(content.ingredients.map((i) => [i.id, i]));
  const recipeIds = new Set(content.recipes.map((r) => r.id));
  for (const recipe of content.recipes) checkRecipe(recipe, ingredients);
  checkRecipeSet(content.recipes);
  for (const level of content.levels) checkLevel(level, recipeIds, ingredients);
}
