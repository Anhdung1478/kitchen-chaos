import { CHEFS } from "./chefs";
import { CONTAINERS, COOKWARE } from "./cookware";
import { INGREDIENTS } from "./ingredients";
import { ALL_LEVELS } from "./levels";
import { RECIPES } from "./recipes";
import { TileTypeSchema } from "./schema";
import type {
  ChefId,
  ContainerKind,
  CookMethod,
  CookwareId,
  IngredientId,
  ItemState,
  LevelTheme,
  RecipeId,
  StationType,
  TileType,
} from "./schema";
import { STATION_TYPES } from "./stations";

export function chefModelKey(id: ChefId): string {
  return `chef:${id}`;
}

/** Most specific first. A method key is only added for cooked/burnt with a method. */
export function ingredientModelKeys(
  id: IngredientId,
  state: ItemState,
  method: CookMethod | null,
): string[] {
  const base = `ingredient:${id}:${state}`;
  if ((state === "cooked" || state === "burnt") && method !== null) {
    return [`${base}:${method}`, base];
  }
  return [base];
}

export function cookwareModelKey(id: CookwareId): string {
  return `cookware:${id}`;
}

export function containerModelKey(id: ContainerKind, dirty: boolean): string {
  return dirty ? `container:${id}:dirty` : `container:${id}`;
}

export function equipmentModelKey(id: "extinguisher" | "dirty-stack"): string {
  return `item:${id}`;
}

export function dishModelKey(id: RecipeId): string {
  return `dish:${id}`;
}

export function stationModelKey(type: StationType): string {
  return `station:${type}`;
}

export function tileModelKey(type: TileType): string {
  return `tile:${type}`;
}

export function envModelKey(theme: LevelTheme): string {
  return `env:${theme}`;
}

/** Every key the content can ask for, without the optional method-specific keys. */
export function requiredModelKeys(): string[] {
  const keys: string[] = CHEFS.map((c) => chefModelKey(c.id));
  for (const ing of INGREDIENTS) {
    const chops = ing.transitions.some((t) => t.via === "chop");
    const cooks = ing.transitions.some((t) => t.via !== "chop");
    keys.push(...ingredientModelKeys(ing.id, "raw", null));
    if (chops) keys.push(...ingredientModelKeys(ing.id, "chopped", null));
    if (cooks) keys.push(...ingredientModelKeys(ing.id, "cooked", null));
    keys.push(...ingredientModelKeys(ing.id, "burnt", null));
  }
  keys.push(...COOKWARE.map((c) => cookwareModelKey(c.id)));
  for (const c of CONTAINERS) {
    keys.push(containerModelKey(c.id, false), containerModelKey(c.id, true));
  }
  keys.push(equipmentModelKey("extinguisher"), equipmentModelKey("dirty-stack"));
  keys.push(...RECIPES.map((r) => dishModelKey(r.id)));
  keys.push(...(Object.keys(STATION_TYPES) as StationType[]).map(stationModelKey));
  keys.push(...TileTypeSchema.options.map(tileModelKey));
  keys.push(...new Set(ALL_LEVELS.map((l) => envModelKey(l.theme))));
  return keys;
}
