import { listLevels, listRecipes, type CookMethod } from "@kc/game-content";

export interface RecipeCardInfo {
  recipeId: string;
  container: "plate" | "bowl";
  components: readonly {
    def: string;
    state: "raw" | "chopped" | "cooked";
    method: CookMethod | null;
  }[];
  levels: readonly string[];
}

/** One card per recipe (registry order); `levels` are the kitchens (test kitchen excluded) whose menu has it. */
export function recipeCards(): RecipeCardInfo[] {
  const levels = listLevels();
  return listRecipes().map((r) => ({
    recipeId: r.id,
    container: r.container,
    components: r.components.map((c) => ({
      def: c.ingredient,
      state: c.state,
      method: c.method ?? null,
    })),
    levels: levels.filter((l) => l.menu.includes(r.id)).map((l) => l.id),
  }));
}
