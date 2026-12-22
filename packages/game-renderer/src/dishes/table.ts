import type { ContainerId, CookMethod, IngredientId, IngredientState } from "../keys";

/** What a dish is put together from: an ingredient in the state (and method) its recipe asks for. */
export interface DishComponent {
  readonly ingredient: IngredientId;
  readonly state: IngredientState;
  readonly method?: CookMethod;
}

/** The components by short name. Two names for the egg, because a fried and a boiled one are different food. */
export const DISH_COMPONENTS = {
  bread: { ingredient: "bread", state: "cooked", method: "grill" },
  pork: { ingredient: "pork", state: "cooked", method: "grill" },
  "fried-egg": { ingredient: "egg", state: "cooked", method: "fry" },
  "boiled-egg": { ingredient: "egg", state: "cooked", method: "boil" },
  rice: { ingredient: "rice", state: "cooked", method: "boil" },
  broth: { ingredient: "soup-bones", state: "cooked", method: "boil" },
  "rice-noodles": { ingredient: "rice-noodles", state: "cooked", method: "boil" },
  "wheat-noodles": { ingredient: "wheat-noodles", state: "cooked", method: "boil" },
  chicken: { ingredient: "chicken", state: "cooked", method: "boil" },
  potato: { ingredient: "potato", state: "cooked", method: "boil" },
  "boiled-carrot": { ingredient: "carrot", state: "cooked", method: "boil" },
  curry: { ingredient: "curry-block", state: "cooked", method: "boil" },
  shrimp: { ingredient: "shrimp", state: "cooked", method: "steam" },
  paper: { ingredient: "rice-paper", state: "raw" },
  beef: { ingredient: "beef", state: "chopped" },
  herbs: { ingredient: "herbs", state: "chopped" },
  lettuce: { ingredient: "lettuce", state: "chopped" },
  cucumber: { ingredient: "cucumber", state: "chopped" },
  carrot: { ingredient: "carrot", state: "chopped" },
  onion: { ingredient: "onion", state: "chopped" },
} as const satisfies Readonly<Record<string, DishComponent>>;
export type DishComponentName = keyof typeof DISH_COMPONENTS;

/** The families, the container each is served in, and the components every one of its dishes has. */
export const DISH_FAMILIES = {
  "banh-mi": { container: "plate", base: ["bread"] },
  rice: { container: "plate", base: ["rice"] },
  pho: { container: "bowl", base: ["broth", "rice-noodles"] },
  rolls: { container: "plate", base: ["paper"] },
  ramen: { container: "bowl", base: ["broth", "wheat-noodles"] },
  curry: { container: "plate", base: ["rice", "curry"] },
} as const satisfies Readonly<
  Record<string, { container: ContainerId; base: readonly DishComponentName[] }>
>;
export type DishFamily = keyof typeof DISH_FAMILIES;

export interface DishEntry {
  readonly family: DishFamily;
  /** What the dish has besides the base of its family. */
  readonly with: readonly DishComponentName[];
}

/**
 * Every dish: its family and what it has besides the family's base. This is the only list of dishes in the package:
 * RECIPE_IDS, the model keys, the registrations and the gallery follow from it. A new variant whose components its
 * family's builder already knows is one line here.
 */
export const DISH_TABLE = {
  "banh-mi-pork": { family: "banh-mi", with: ["pork"] },
  "banh-mi-egg": { family: "banh-mi", with: ["fried-egg"] },
  "banh-mi-pork-lettuce": { family: "banh-mi", with: ["pork", "lettuce"] },
  "banh-mi-pork-cucumber": { family: "banh-mi", with: ["pork", "cucumber"] },
  "banh-mi-egg-cucumber": { family: "banh-mi", with: ["fried-egg", "cucumber"] },
  "banh-mi-veggie": { family: "banh-mi", with: ["cucumber", "lettuce"] },
  "banh-mi": { family: "banh-mi", with: ["pork", "cucumber", "carrot"] },
  "banh-mi-pork-egg": { family: "banh-mi", with: ["pork", "fried-egg", "lettuce"] },

  "rice-egg": { family: "rice", with: ["fried-egg"] },
  "rice-pork": { family: "rice", with: ["pork"] },
  "fried-rice-carrot": { family: "rice", with: ["fried-egg", "carrot"] },
  "fried-rice-onion": { family: "rice", with: ["fried-egg", "onion"] },
  "rice-pork-cucumber": { family: "rice", with: ["pork", "cucumber"] },
  "fried-rice": { family: "rice", with: ["fried-egg", "carrot", "onion"] },
  "rice-pork-egg": { family: "rice", with: ["pork", "fried-egg", "cucumber"] },

  "pho-plain": { family: "pho", with: [] },
  "pho-beef": { family: "pho", with: ["beef"] },
  "pho-chicken": { family: "pho", with: ["chicken"] },
  "pho-bo": { family: "pho", with: ["beef", "herbs"] },
  "pho-chicken-herbs": { family: "pho", with: ["chicken", "herbs"] },

  "rolls-shrimp": { family: "rolls", with: ["shrimp"] },
  "rolls-shrimp-lettuce": { family: "rolls", with: ["shrimp", "lettuce"] },
  "rolls-veggie": { family: "rolls", with: ["lettuce", "cucumber"] },
  "rolls-pork": { family: "rolls", with: ["pork", "lettuce"] },
  "spring-rolls": { family: "rolls", with: ["shrimp", "lettuce", "rice-noodles"] },
  "rolls-pork-noodles": { family: "rolls", with: ["pork", "lettuce", "rice-noodles"] },

  "ramen-plain": { family: "ramen", with: [] },
  "ramen-egg": { family: "ramen", with: ["boiled-egg"] },
  "ramen-chicken": { family: "ramen", with: ["chicken"] },
  "ramen-shrimp": { family: "ramen", with: ["shrimp"] },
  ramen: { family: "ramen", with: ["boiled-egg", "chicken"] },
  "ramen-shrimp-egg": { family: "ramen", with: ["shrimp", "boiled-egg"] },

  "curry-plain": { family: "curry", with: [] },
  "curry-chicken": { family: "curry", with: ["chicken"] },
  "curry-potato": { family: "curry", with: ["potato"] },
  "curry-rice": { family: "curry", with: ["chicken", "potato"] },
  "curry-veggie": { family: "curry", with: ["potato", "boiled-carrot"] },
} as const satisfies Readonly<Record<string, DishEntry>>;
export type DishId = keyof typeof DISH_TABLE;

/** Every component of a dish: the base of its family first, then its own. */
export function dishComponents(dish: DishId): readonly DishComponentName[] {
  const entry: DishEntry = DISH_TABLE[dish];
  return [...DISH_FAMILIES[entry.family].base, ...entry.with];
}

/** The dishes of every family, in table order. */
export function dishFamilies(): readonly {
  readonly family: DishFamily;
  readonly dishes: readonly DishId[];
}[] {
  const ids = Object.keys(DISH_TABLE) as DishId[];
  return (Object.keys(DISH_FAMILIES) as DishFamily[]).map((family) => ({
    family,
    dishes: ids.filter((id) => DISH_TABLE[id].family === family),
  }));
}

/**
 * Every set of fillings that bread can hold in some kitchen: the parts of what a banh mi has besides its bread, one
 * filling at least. Each set in the order of its ingredients' ids, the smallest sets first. They follow from the
 * table: a new banh mi brings its own.
 */
export const BREAD_FILLINGS: readonly (readonly DishComponentName[])[] = breadFillings();

function breadFillings(): DishComponentName[][] {
  const sets = new Map<string, DishComponentName[]>();
  for (const { family, with: fillings } of Object.values(DISH_TABLE) as DishEntry[]) {
    if (family !== "banh-mi") continue;
    for (let mask = 1; mask < 1 << fillings.length; mask += 1) {
      const id = (name: DishComponentName): string => DISH_COMPONENTS[name].ingredient;
      const set = fillings.filter((_, i) => (mask & (1 << i)) !== 0);
      set.sort((a, b) => (id(a) < id(b) ? -1 : 1));
      sets.set(set.join(), set);
    }
  }
  return [...sets.values()].sort((a, b) => a.length - b.length);
}
