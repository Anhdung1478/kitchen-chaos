import { listLevels, listRecipes, type CookMethod, type RecipeFamily } from "@kc/game-content";

export interface RecipeCardInfo {
  recipeId: string;
  family: RecipeFamily;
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
    family: r.family,
    container: r.container,
    components: r.components.map((c) => ({
      def: c.ingredient,
      state: c.state,
      method: c.method ?? null,
    })),
    levels: levels.filter((l) => l.menu.includes(r.id)).map((l) => l.id),
  }));
}

export interface RecipeFamilyGroup {
  family: RecipeFamily;
  /** A family is served in one container (a content check). */
  container: "plate" | "bowl";
  cards: RecipeCardInfo[];
}

/** The cards by family, in the order the families first appear in the registry. */
export function recipeFamilies(): RecipeFamilyGroup[] {
  const groups = new Map<RecipeFamily, RecipeFamilyGroup>();
  for (const card of recipeCards()) {
    const group = groups.get(card.family);
    if (group) group.cards.push(card);
    else groups.set(card.family, { family: card.family, container: card.container, cards: [card] });
  }
  return [...groups.values()];
}
