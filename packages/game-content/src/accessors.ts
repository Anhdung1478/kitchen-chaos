import { CHAPTERS } from "./chapters";
import { CHEFS } from "./chefs";
import { CONTAINERS, COOKWARE } from "./cookware";
import { INGREDIENTS } from "./ingredients";
import { ALL_LEVELS } from "./levels";
import { RECIPES } from "./recipes";
import type {
  ChefDef,
  ContainerDef,
  ContainerKind,
  CookwareDef,
  CookwareId,
  IngredientDef,
  ItemKind,
  ItemState,
  LevelDef,
  ProcessVia,
  RecipeDef,
  Transition,
} from "./schema";
import { validateContent } from "./validate";

validateContent({
  ingredients: INGREDIENTS,
  recipes: RECIPES,
  levels: ALL_LEVELS,
  chapters: CHAPTERS,
});

function indexBy<T>(items: readonly T[], key: (item: T) => string): ReadonlyMap<string, T> {
  return new Map(items.map((item) => [key(item), item]));
}

function need<T>(map: ReadonlyMap<string, T>, id: string, what: string): T {
  const found = map.get(id);
  if (found === undefined) throw new Error(`unknown ${what}: ${id}`);
  return found;
}

const LEVELS = indexBy(ALL_LEVELS, (l) => l.id);
/** The stages in campaign order, then the test levels. */
const ORDERED_LEVELS: readonly LevelDef[] = [
  ...CHAPTERS.flatMap((c) => c.stages.map((id) => need(LEVELS, id, "level"))),
  ...ALL_LEVELS.filter((l) => l.testOnly),
];
const RECIPE_MAP = indexBy(RECIPES, (r) => r.id);
const INGREDIENT_MAP = indexBy(INGREDIENTS, (i) => i.id);
const COOKWARE_MAP = indexBy(COOKWARE, (c) => c.id);
const CONTAINER_MAP = indexBy(CONTAINERS, (c) => c.id);
const CHEF_MAP = indexBy(CHEFS, (c) => c.id);

export function getLevel(id: string): LevelDef {
  return need(LEVELS, id, "level");
}
export function hasLevel(id: string): boolean {
  return LEVELS.has(id);
}
/** Levels for the map picker, in campaign order. test-kitchen only with { includeTest: true }. */
export function listLevels(opts?: { includeTest?: boolean }): LevelDef[] {
  return ORDERED_LEVELS.filter((l) => opts?.includeTest === true || !l.testOnly);
}
export function getRecipe(id: string): RecipeDef {
  return need(RECIPE_MAP, id, "recipe");
}
export function listRecipes(): RecipeDef[] {
  return [...RECIPES];
}
export function getIngredient(id: string): IngredientDef {
  return need(INGREDIENT_MAP, id, "ingredient");
}
export function listIngredients(): IngredientDef[] {
  return [...INGREDIENTS];
}
export function getCookware(id: CookwareId): CookwareDef {
  return need(COOKWARE_MAP, id, "cookware");
}
export function getContainer(id: ContainerKind): ContainerDef {
  return need(CONTAINER_MAP, id, "container");
}
export function getChef(id: string): ChefDef {
  return need(CHEF_MAP, id, "chef");
}
export function isChefId(id: string): boolean {
  return CHEF_MAP.has(id);
}

/** Kind of an ItemSnap.def / Item.def string. Throws on an unknown def. */
export function itemKindOf(def: string): ItemKind {
  if (INGREDIENT_MAP.has(def)) return "ingredient";
  if (COOKWARE_MAP.has(def)) return "cookware";
  if (CONTAINER_MAP.has(def)) return "container";
  if (def === "extinguisher") return "extinguisher";
  if (def === "dirty-stack") return "dirty-stack";
  throw new Error(`unknown item def: ${def}`);
}

/** The transition for (current state, via), if any. */
export function findTransition(
  ing: IngredientDef,
  from: ItemState,
  via: ProcessVia,
): Transition | undefined {
  return ing.transitions.find((t) => t.from === from && t.via === via);
}
