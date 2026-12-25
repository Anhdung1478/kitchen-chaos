import { COOKWARE } from "./cookware";
import { deepFreeze } from "./freeze";
import { INGREDIENTS } from "./ingredients";
import { RecipeDefSchema, parseList } from "./schema";
import type { CookMethod, RecipeComponent, RecipeDef, RecipeFamily, StationType } from "./schema";

const raw = (ingredient: string): RecipeComponent => ({ ingredient, state: "raw" });
const chopped = (ingredient: string): RecipeComponent => ({ ingredient, state: "chopped" });
const cooked = (ingredient: string, method: CookMethod): RecipeComponent => ({
  ingredient,
  state: "cooked",
  method,
});

const bread = cooked("bread", "grill");
const pork = cooked("pork", "grill");
const eggF = cooked("egg", "fry");
const eggB = cooked("egg", "boil");
const rice = cooked("rice", "boil");
const broth = cooked("soup-bones", "boil");
const riceNoodles = cooked("rice-noodles", "boil");
const wheatNoodles = cooked("wheat-noodles", "boil");
const chickenB = cooked("chicken", "boil");
const potatoB = cooked("potato", "boil");
const carrotB = cooked("carrot", "boil");
const curry = cooked("curry-block", "boil");
const shrimp = cooked("shrimp", "steam");
const paper = raw("rice-paper");
const beef = chopped("beef");
const herbs = chopped("herbs");
const lettuce = chopped("lettuce");
const cucumber = chopped("cucumber");
const carrot = chopped("carrot");
const onion = chopped("onion");

/** Whether making the component takes a board: it is chopped, or chopped before it is cooked. */
function needsBoard({ ingredient, state, method }: RecipeComponent): boolean {
  if (state !== "cooked") return state === "chopped";
  const transitions = INGREDIENTS.find((i) => i.id === ingredient)?.transitions ?? [];
  return transitions.some((t) => t.via === method && t.from === "chopped");
}

type Row = [
  id: string,
  components: RecipeComponent[],
  baseScore: number,
  deadlineSeconds: number,
  difficulty: RecipeDef["difficulty"],
];

/** The recipes of one family; the stations and cookware of each follow from its components. */
function familyOf(family: RecipeFamily, container: RecipeDef["container"], rows: Row[]) {
  return rows.map(([id, components, baseScore, deadlineSeconds, difficulty]): RecipeDef => {
    const methods = components.flatMap((c) => c.method ?? []);
    const stations: StationType[] = ["crate"];
    if (components.some(needsBoard)) stations.push("board");
    if (methods.some((m) => m !== "grill")) stations.push("stove");
    if (methods.includes("grill")) stations.push("grill");
    stations.push(`${container}-stack`, "serving-window");
    return {
      id,
      family,
      nameKey: `recipe.${id}`,
      icon: `dish:${id}`,
      container,
      components,
      baseScore,
      deadlineSeconds,
      difficulty,
      stations,
      cookware: COOKWARE.filter((c) => methods.includes(c.method)).map((c) => c.id),
    };
  });
}

const recipes: RecipeDef[] = [
  ...familyOf("banh-mi", "plate", [
    ["banh-mi-pork", [bread, pork], 12, 32.5, 1],
    ["banh-mi-egg", [bread, eggF], 10, 25, 1],
    ["banh-mi-pork-lettuce", [bread, pork, lettuce], 20, 40, 2],
    ["banh-mi-pork-cucumber", [bread, pork, cucumber], 20, 40, 2],
    ["banh-mi-egg-cucumber", [bread, eggF, cucumber], 15, 35, 2],
    ["banh-mi-veggie", [bread, cucumber, lettuce], 17, 35, 2],
    ["banh-mi", [bread, pork, cucumber, carrot], 28, 50, 3],
    ["banh-mi-pork-egg", [bread, pork, eggF, lettuce], 28, 47.5, 3],
  ]),
  ...familyOf("rice", "plate", [
    ["rice-egg", [rice, eggF], 10, 27.5, 1],
    ["rice-pork", [rice, pork], 12, 32.5, 1],
    ["fried-rice-carrot", [rice, eggF, carrot], 17, 37.5, 2],
    ["fried-rice-onion", [rice, eggF, onion], 17, 37.5, 2],
    ["rice-pork-cucumber", [rice, pork, cucumber], 20, 42.5, 2],
    ["fried-rice", [rice, eggF, carrot, onion], 25, 45, 3],
    ["rice-pork-egg", [rice, pork, eggF, cucumber], 28, 47.5, 3],
  ]),
  ...familyOf("pho", "bowl", [
    ["pho-plain", [broth, riceNoodles], 10, 25, 1],
    ["pho-beef", [broth, riceNoodles, beef], 17, 35, 2],
    ["pho-chicken", [broth, riceNoodles, chickenB], 17, 35, 2],
    ["pho-bo", [broth, riceNoodles, beef, herbs], 28, 47.5, 3],
    ["pho-chicken-herbs", [broth, riceNoodles, chickenB, herbs], 25, 45, 3],
  ]),
  ...familyOf("rolls", "plate", [
    ["rolls-shrimp", [paper, shrimp], 10, 25, 1],
    ["rolls-shrimp-lettuce", [paper, shrimp, lettuce], 15, 35, 2],
    ["rolls-veggie", [paper, lettuce, cucumber], 15, 30, 1],
    ["rolls-pork", [paper, pork, lettuce], 17, 35, 2],
    ["spring-rolls", [paper, shrimp, lettuce, riceNoodles], 22, 40, 2],
    ["rolls-pork-noodles", [paper, pork, lettuce, riceNoodles], 25, 42.5, 3],
  ]),
  ...familyOf("ramen", "bowl", [
    ["ramen-plain", [broth, wheatNoodles], 10, 27.5, 1],
    ["ramen-egg", [broth, wheatNoodles, eggB], 15, 30, 1],
    ["ramen-chicken", [broth, wheatNoodles, chickenB], 17, 37.5, 2],
    ["ramen-shrimp", [broth, wheatNoodles, shrimp], 17, 37.5, 2],
    ["ramen", [broth, wheatNoodles, eggB, chickenB], 22, 42.5, 2],
    ["ramen-shrimp-egg", [broth, wheatNoodles, shrimp, eggB], 22, 40, 2],
  ]),
  ...familyOf("curry", "plate", [
    ["curry-plain", [rice, curry], 10, 27.5, 1],
    ["curry-chicken", [rice, curry, chickenB], 17, 37.5, 2],
    ["curry-potato", [rice, curry, potatoB], 17, 37.5, 2],
    ["curry-rice", [rice, curry, chickenB, potatoB], 28, 47.5, 3],
    ["curry-veggie", [rice, curry, potatoB, carrotB], 28, 47.5, 3],
  ]),
];

export const RECIPES: readonly RecipeDef[] = deepFreeze(
  parseList(RecipeDefSchema, recipes, "recipe"),
);
