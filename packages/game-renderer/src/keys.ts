import { BREAD_FILLINGS, DISH_COMPONENTS, DISH_TABLE, type DishId } from "./dishes/table";

export const INGREDIENT_IDS = [
  "bread",
  "pork",
  "cucumber",
  "carrot",
  "onion",
  "rice",
  "egg",
  "soup-bones",
  "rice-noodles",
  "beef",
  "herbs",
  "rice-paper",
  "shrimp",
  "lettuce",
  "wheat-noodles",
  "chicken",
  "potato",
  "curry-block",
] as const;
export type IngredientId = (typeof INGREDIENT_IDS)[number];
export const INGREDIENT_STATES = ["raw", "chopped", "cooked", "burnt"] as const;
export type IngredientState = (typeof INGREDIENT_STATES)[number];
export const COOK_METHODS = ["boil", "fry", "grill", "steam"] as const;
export type CookMethod = (typeof COOK_METHODS)[number];
export const COOKWARE_IDS = ["pot", "pan", "steamer"] as const;
export type CookwareId = (typeof COOKWARE_IDS)[number];
export const CONTAINER_IDS = ["plate", "bowl"] as const;
export type ContainerId = (typeof CONTAINER_IDS)[number];
export const EQUIPMENT_IDS = ["extinguisher", "dirty-stack"] as const;
export type EquipmentId = (typeof EQUIPMENT_IDS)[number];
export const STATION_TYPES = [
  "counter",
  "crate",
  "board",
  "stove",
  "grill",
  "sink",
  "dish-rack",
  "plate-stack",
  "bowl-stack",
  "dirty-return",
  "serving-window",
  "trash",
] as const;
export type StationType = (typeof STATION_TYPES)[number];
export const TILE_TYPES = ["floor", "wall", "water", "gangplank", "road", "gate", "plank"] as const;
export type TileType = (typeof TILE_TYPES)[number];
/** Every dish of DISH_TABLE (dishes/table.ts), in its order: by family, small dishes first. */
export type RecipeId = DishId;
export const RECIPE_IDS = Object.keys(DISH_TABLE) as readonly RecipeId[];
/**
 * The looks a level can have (game-content's LevelTheme): a kitchen, light and decoration each. A level
 * names its look in its data; nothing here goes by level id.
 */
export const LEVEL_THEMES = [
  "starter-kitchen",
  "night-market",
  "floating-restaurant",
  "busy-street",
  "sky-balloons",
  "volcano-rim",
  "test-kitchen",
] as const;
export type LevelTheme = (typeof LEVEL_THEMES)[number];
/** The people who walk through a street kitchen (game-content's WalkerLook). */
export const WALKER_LOOKS = ["shopper", "porter", "tourist"] as const;
export type WalkerLook = (typeof WALKER_LOOKS)[number];
/** What drives on a road (game-content's VehicleId). */
export const VEHICLE_IDS = ["van", "scooter"] as const;
export type VehicleId = (typeof VEHICLE_IDS)[number];
/** What a volcano throws at a kitchen: the falling rock, its shadow and the burning tile. */
export const HAZARD_IDS = ["ember", "shadow", "floor-fire"] as const;
export type HazardId = (typeof HAZARD_IDS)[number];
/** Things of a level that move or signal and are no station or tile. */
export const PROP_IDS = ["car-sign", "turning-plank"] as const;
export type PropId = (typeof PROP_IDS)[number];
export const CHEF_IDS = ["tomato", "basil", "blueberry", "mango", "taro", "peach"] as const;
export type ChefId = (typeof CHEF_IDS)[number];
export const SLOT_COLORS = ["coral", "sky", "lime", "sun"] as const;
export type SlotColor = (typeof SLOT_COLORS)[number];
export type SlotIndex = 0 | 1 | 2 | 3;

/** One visual look of an ingredient. "cooked:<method>" exists only where the look differs by method. */
export type IngredientLook = "raw" | "chopped" | "cooked" | `cooked:${CookMethod}` | "burnt";

export const INGREDIENT_LOOKS: Readonly<Record<IngredientId, readonly IngredientLook[]>> = {
  bread: ["raw", "cooked", "burnt"],
  pork: ["raw", "chopped", "cooked", "burnt"],
  cucumber: ["raw", "chopped", "burnt"],
  carrot: ["raw", "chopped", "cooked", "burnt"],
  onion: ["raw", "chopped", "burnt"],
  rice: ["raw", "cooked", "burnt"],
  egg: ["raw", "cooked", "cooked:fry", "cooked:boil", "burnt"],
  "soup-bones": ["raw", "cooked", "burnt"],
  "rice-noodles": ["raw", "cooked", "burnt"],
  beef: ["raw", "chopped", "burnt"],
  herbs: ["raw", "chopped", "burnt"],
  "rice-paper": ["raw", "burnt"],
  shrimp: ["raw", "cooked", "burnt"],
  lettuce: ["raw", "chopped", "burnt"],
  "wheat-noodles": ["raw", "cooked", "burnt"],
  chicken: ["raw", "chopped", "cooked", "burnt"],
  potato: ["raw", "chopped", "cooked", "burnt"],
  "curry-block": ["raw", "cooked", "burnt"],
};

/** Bread that holds fillings is grilled, or burnt with them. */
export type FilledBreadState = "cooked" | "burnt";
const FILLED_BREAD_STATES = ["cooked", "burnt"] as const satisfies readonly FilledBreadState[];
/** Every set of fillings that has a model, each in the order of the ids. */
const FILLING_SETS: readonly (readonly IngredientId[])[] = BREAD_FILLINGS.map((set) =>
  set.map((name) => DISH_COMPONENTS[name].ingredient),
);

export type ModelKey = string;
export type ModelFamily =
  | "chef"
  | "ingredient"
  | "filled-bread"
  | "plated-bread"
  | "cookware"
  | "container"
  | "item"
  | "dish"
  | "station"
  | "tile"
  | "walker"
  | "vehicle"
  | "hazard"
  | "prop"
  | "env";
export type ParsedModelKey =
  | { readonly family: "chef"; readonly chef: ChefId }
  | {
      readonly family: "ingredient";
      readonly ingredient: IngredientId;
      readonly state: IngredientState;
      readonly method: CookMethod | null;
    }
  | {
      readonly family: "filled-bread" | "plated-bread";
      readonly state: FilledBreadState;
      readonly fillings: readonly IngredientId[];
    }
  | { readonly family: "cookware"; readonly cookware: CookwareId }
  | { readonly family: "container"; readonly container: ContainerId; readonly dirty: boolean }
  | { readonly family: "item"; readonly item: EquipmentId }
  | { readonly family: "dish"; readonly recipe: RecipeId }
  | { readonly family: "station"; readonly station: StationType }
  | { readonly family: "tile"; readonly tile: TileType }
  | { readonly family: "walker"; readonly look: WalkerLook }
  | { readonly family: "vehicle"; readonly vehicle: VehicleId }
  | { readonly family: "hazard"; readonly hazard: HazardId }
  | { readonly family: "prop"; readonly prop: PropId }
  | { readonly family: "env"; readonly theme: LevelTheme };

function isOneOf<T extends string>(list: readonly T[], value: string | undefined): value is T {
  return value !== undefined && (list as readonly string[]).includes(value);
}

/** null for anything that is not a well-formed key with known ids. */
export function parseModelKey(key: string): ParsedModelKey | null {
  const parts = key.split(":");
  if (parts.some((part) => part === "")) return null;
  const [family, id, a, b] = parts;
  switch (family) {
    case "chef":
      return parts.length === 2 && isOneOf(CHEF_IDS, id) ? { family, chef: id } : null;
    case "ingredient": {
      if (!isOneOf(INGREDIENT_IDS, id) || !isOneOf(INGREDIENT_STATES, a)) return null;
      if (parts.length === 3) return { family, ingredient: id, state: a, method: null };
      if (parts.length === 4 && (a === "cooked" || a === "burnt") && isOneOf(COOK_METHODS, b)) {
        return { family, ingredient: id, state: a, method: b };
      }
      return null;
    }
    case "filled-bread":
    case "plated-bread": {
      if (parts.length !== 3 || !isOneOf(FILLED_BREAD_STATES, id)) return null;
      const fillings = FILLING_SETS.find((set) => set.join("+") === a);
      return fillings === undefined ? null : { family, state: id, fillings };
    }
    case "cookware":
      return parts.length === 2 && isOneOf(COOKWARE_IDS, id) ? { family, cookware: id } : null;
    case "container": {
      if (!isOneOf(CONTAINER_IDS, id)) return null;
      if (parts.length === 2) return { family, container: id, dirty: false };
      if (parts.length === 3 && a === "dirty") return { family, container: id, dirty: true };
      return null;
    }
    case "item":
      return parts.length === 2 && isOneOf(EQUIPMENT_IDS, id) ? { family, item: id } : null;
    case "dish":
      return parts.length === 2 && isOneOf(RECIPE_IDS, id) ? { family, recipe: id } : null;
    case "station":
      return parts.length === 2 && isOneOf(STATION_TYPES, id) ? { family, station: id } : null;
    case "tile":
      return parts.length === 2 && isOneOf(TILE_TYPES, id) ? { family, tile: id } : null;
    case "walker":
      return parts.length === 2 && isOneOf(WALKER_LOOKS, id) ? { family, look: id } : null;
    case "vehicle":
      return parts.length === 2 && isOneOf(VEHICLE_IDS, id) ? { family, vehicle: id } : null;
    case "hazard":
      return parts.length === 2 && isOneOf(HAZARD_IDS, id) ? { family, hazard: id } : null;
    case "prop":
      return parts.length === 2 && isOneOf(PROP_IDS, id) ? { family, prop: id } : null;
    case "env":
      return parts.length === 2 && isOneOf(LEVEL_THEMES, id) ? { family, theme: id } : null;
    default:
      return null;
  }
}

export function formatModelKey(parsed: ParsedModelKey): ModelKey {
  switch (parsed.family) {
    case "chef":
      return `chef:${parsed.chef}`;
    case "ingredient":
      return parsed.method === null
        ? `ingredient:${parsed.ingredient}:${parsed.state}`
        : `ingredient:${parsed.ingredient}:${parsed.state}:${parsed.method}`;
    case "filled-bread":
    case "plated-bread":
      return `${parsed.family}:${parsed.state}:${parsed.fillings.join("+")}`;
    case "cookware":
      return `cookware:${parsed.cookware}`;
    case "container":
      return parsed.dirty ? `container:${parsed.container}:dirty` : `container:${parsed.container}`;
    case "item":
      return `item:${parsed.item}`;
    case "dish":
      return `dish:${parsed.recipe}`;
    case "station":
      return `station:${parsed.station}`;
    case "tile":
      return `tile:${parsed.tile}`;
    case "walker":
      return `walker:${parsed.look}`;
    case "vehicle":
      return `vehicle:${parsed.vehicle}`;
    case "hazard":
      return `hazard:${parsed.hazard}`;
    case "prop":
      return `prop:${parsed.prop}`;
    case "env":
      return `env:${parsed.theme}`;
  }
}

/** [key, ...fallbacks]: "ingredient:x:cooked:<m>" gives ["ingredient:x:cooked:<m>", "ingredient:x:cooked"], likewise for burnt; others give [key]. */
export function fallbackKeys(key: ModelKey): readonly ModelKey[] {
  const parsed = parseModelKey(key);
  if (parsed?.family === "ingredient" && parsed.method !== null) {
    return [key, formatModelKey({ ...parsed, method: null })];
  }
  return [key];
}

function buildAllModelKeys(): readonly ModelKey[] {
  const keys: ModelKey[] = [];
  for (const id of CHEF_IDS) keys.push(`chef:${id}`);
  for (const id of INGREDIENT_IDS) {
    for (const look of INGREDIENT_LOOKS[id]) keys.push(`ingredient:${id}:${look}`);
  }
  for (const family of ["filled-bread", "plated-bread"] as const) {
    for (const state of FILLED_BREAD_STATES) {
      for (const set of FILLING_SETS) keys.push(`${family}:${state}:${set.join("+")}`);
    }
  }
  for (const id of COOKWARE_IDS) keys.push(`cookware:${id}`);
  for (const id of CONTAINER_IDS) keys.push(`container:${id}`);
  for (const id of CONTAINER_IDS) keys.push(`container:${id}:dirty`);
  for (const id of EQUIPMENT_IDS) keys.push(`item:${id}`);
  for (const id of RECIPE_IDS) keys.push(`dish:${id}`);
  for (const id of STATION_TYPES) keys.push(`station:${id}`);
  for (const id of TILE_TYPES) keys.push(`tile:${id}`);
  for (const id of WALKER_LOOKS) keys.push(`walker:${id}`);
  for (const id of VEHICLE_IDS) keys.push(`vehicle:${id}`);
  for (const id of HAZARD_IDS) keys.push(`hazard:${id}`);
  for (const id of PROP_IDS) keys.push(`prop:${id}`);
  for (const id of LEVEL_THEMES) keys.push(`env:${id}`);
  return keys;
}

/**
 * Every model key: the 103 of id-registry.md that are no dish, one per dish of DISH_TABLE (37), and four per set of
 * bread fillings (15): grilled and burnt, without a plate and on one.
 */
export const ALL_MODEL_KEYS: readonly ModelKey[] = buildAllModelKeys();

/**
 * The key of bread holding these fillings, in any order: "filled-bread:<state>:<ids joined by +>". null when no dish
 * has them together, so that there is no model.
 */
export function filledBreadKey(
  state: FilledBreadState,
  fillings: readonly string[],
): ModelKey | null {
  return breadKey("filled-bread", state, fillings);
}

/** The same on a plate, for what is no finished dish of the kitchen: "plated-bread:<state>:<ids joined by +>". */
export function platedBreadKey(
  state: FilledBreadState,
  fillings: readonly string[],
): ModelKey | null {
  return breadKey("plated-bread", state, fillings);
}

function breadKey(
  family: "filled-bread" | "plated-bread",
  state: FilledBreadState,
  fillings: readonly string[],
): ModelKey | null {
  const key = `${family}:${state}:${[...fillings].sort().join("+")}`;
  return parseModelKey(key) === null ? null : key;
}

export interface ItemDescriptor {
  readonly def: string;
  readonly state?: IngredientState;
  readonly method?: CookMethod;
  readonly dirty?: boolean;
}

/** Maps an ItemSnap-like value to its key; null for an unknown def. */
export function modelKeyForItem(item: ItemDescriptor): ModelKey | null {
  const { def } = item;
  if (isOneOf(INGREDIENT_IDS, def)) {
    const state = item.state ?? "raw";
    const base = `ingredient:${def}:${state}`;
    if (state === "cooked" && item.method !== undefined) {
      const look: IngredientLook = `cooked:${item.method}`;
      if (INGREDIENT_LOOKS[def].includes(look)) return `${base}:${item.method}`;
    }
    return base;
  }
  if (isOneOf(COOKWARE_IDS, def)) return `cookware:${def}`;
  if (isOneOf(CONTAINER_IDS, def))
    return item.dirty === true ? `container:${def}:dirty` : `container:${def}`;
  if (isOneOf(EQUIPMENT_IDS, def)) return `item:${def}`;
  return null;
}
