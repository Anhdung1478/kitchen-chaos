// Core's own game data for tests: stable when the real content is re-tuned. Typed with the
// content types, so a renamed content field fails typecheck. Fixture levels need not satisfy the
// content data invariants (contracts §2.6), only the content schemas.
//
// Every exported fixture is deep-frozen: a test or simulation step that writes into one throws a
// TypeError (ES modules run in strict mode) instead of silently changing every later test. Copy
// first (withMenu, withLevel, or a spread of the part you change).
import type {
  CookwareDef,
  DifficultyProfile,
  IngredientDef,
  LevelDef,
  MapSymbolDef,
  RecipeDef,
  StationType,
  StationTypeDef,
  Tuning,
} from "@kc/game-content";

/** Freezes `value` and everything reachable from it; returns it with its type unchanged. */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

export const FIXTURE_TUNING: Readonly<Tuning> = deepFreeze({
  chefRadius: 0.35,
  walkSpeed: 4.2,
  acceleration: 40,
  dashSpeed: 11,
  dashSeconds: 0.15,
  dashCooldownSeconds: 0.6,
  chefPushFraction: 0.5,
  targetRange: 1.1,
  targetHalfAngleDeg: 60,
  dropReach: 0.75,
  extinguisherRange: 2.0,
  throwSpeed: 8,
  throwRange: 5,
  catchRadius: 0.5,
  burnWarnSeconds: 4,
  burnSeconds: 8,
  igniteSeconds: 6,
  fireSpreadSeconds: 10,
  extinguishSeconds: 1.5,
  dirtyReturnSeconds: 7,
  washSeconds: 2.5,
  equipmentRespawnSeconds: 3,
  countdownSeconds: 3,
  secondOrderDelaySeconds: 3,
  repeatRecipeWeightFactor: 0.35,
  disconnectDropSeconds: 3,
  walkerRadius: 0.3,
  walkerPushMax: 0.12,
  carSpeed: 7,
  carWarnSeconds: 2,
  carHitMargin: 0.2,
  knockoutSeconds: 2,
  plankTurnSeconds: 0.8,
  rumbleSeconds: 3,
  emberFallSeconds: 1.5,
  emberStaggerSeconds: 0.4,
  floorFireSeconds: 30,
  tipHigh: 12,
  tipMid: 8,
  tipLow: 4,
  maxCombo: 4,
  expiryPenalty: 10,
});

export const FIXTURE_MAP_SYMBOLS: Readonly<Record<string, MapSymbolDef>> = deepFreeze({
  "#": { kind: "tile", tile: "wall" },
  ".": { kind: "tile", tile: "floor" },
  "~": { kind: "tile", tile: "water" },
  "=": { kind: "tile", tile: "gangplank" },
  ":": { kind: "tile", tile: "road" },
  H: { kind: "tile", tile: "gate" },
  "+": { kind: "tile", tile: "plank" },
  "1": { kind: "spawn", spawnIndex: 0 },
  "2": { kind: "spawn", spawnIndex: 1 },
  "3": { kind: "spawn", spawnIndex: 2 },
  "4": { kind: "spawn", spawnIndex: 3 },
  C: { kind: "station", station: "counter" },
  X: { kind: "station", station: "counter", extinguisher: true },
  B: { kind: "station", station: "board" },
  U: { kind: "station", station: "stove", cookware: "pot" },
  F: { kind: "station", station: "stove", cookware: "pan" },
  M: { kind: "station", station: "stove", cookware: "steamer" },
  S: { kind: "station", station: "stove" },
  G: { kind: "station", station: "grill" },
  K: { kind: "station", station: "sink" },
  R: { kind: "station", station: "dish-rack" },
  P: { kind: "station", station: "plate-stack" },
  W: { kind: "station", station: "bowl-stack" },
  D: { kind: "station", station: "dirty-return" },
  O: { kind: "station", station: "serving-window" },
  T: { kind: "station", station: "trash" },
});

function stationType(type: StationType, holdsItem: boolean, flammable: boolean): StationTypeDef {
  return { type, nameKey: `station.${type}`, holdsItem, flammable };
}

export const FIXTURE_STATION_TYPES: Readonly<Record<StationType, StationTypeDef>> = deepFreeze({
  counter: stationType("counter", true, true),
  crate: stationType("crate", true, false),
  board: stationType("board", true, true),
  stove: stationType("stove", true, true),
  grill: stationType("grill", true, true),
  sink: stationType("sink", false, false),
  "dish-rack": stationType("dish-rack", false, false),
  "plate-stack": stationType("plate-stack", true, false),
  "bowl-stack": stationType("bowl-stack", true, false),
  "dirty-return": stationType("dirty-return", false, false),
  "serving-window": stationType("serving-window", false, false),
  trash: stationType("trash", false, false),
});

export const FIXTURE_INGREDIENTS: readonly IngredientDef[] = deepFreeze([
  {
    id: "bread",
    nameKey: "ingredient.bread",
    transitions: [{ via: "grill", from: "raw", to: "cooked", seconds: 5 }],
  },
  {
    id: "pork",
    nameKey: "ingredient.pork",
    transitions: [
      { via: "chop", from: "raw", to: "chopped", seconds: 2 },
      { via: "grill", from: "chopped", to: "cooked", seconds: 8 },
    ],
  },
  {
    id: "cucumber",
    nameKey: "ingredient.cucumber",
    transitions: [{ via: "chop", from: "raw", to: "chopped", seconds: 1.5 }],
  },
  {
    id: "carrot",
    nameKey: "ingredient.carrot",
    transitions: [
      { via: "chop", from: "raw", to: "chopped", seconds: 1.5 },
      { via: "boil", from: "chopped", to: "cooked", seconds: 6 },
    ],
  },
  {
    id: "onion",
    nameKey: "ingredient.onion",
    transitions: [{ via: "chop", from: "raw", to: "chopped", seconds: 1.5 }],
  },
  {
    id: "rice",
    nameKey: "ingredient.rice",
    transitions: [{ via: "boil", from: "raw", to: "cooked", seconds: 10 }],
  },
  {
    id: "egg",
    nameKey: "ingredient.egg",
    transitions: [
      { via: "fry", from: "raw", to: "cooked", seconds: 6 },
      { via: "boil", from: "raw", to: "cooked", seconds: 7 },
    ],
  },
  {
    id: "soup-bones",
    nameKey: "ingredient.soup-bones",
    cookedNameKey: "ingredient.soup-bones.cooked",
    transitions: [{ via: "boil", from: "raw", to: "cooked", seconds: 12 }],
  },
  {
    id: "rice-noodles",
    nameKey: "ingredient.rice-noodles",
    transitions: [{ via: "boil", from: "raw", to: "cooked", seconds: 6 }],
  },
  {
    id: "beef",
    nameKey: "ingredient.beef",
    transitions: [{ via: "chop", from: "raw", to: "chopped", seconds: 2.5 }],
  },
  {
    id: "herbs",
    nameKey: "ingredient.herbs",
    transitions: [{ via: "chop", from: "raw", to: "chopped", seconds: 1 }],
  },
  { id: "rice-paper", nameKey: "ingredient.rice-paper", transitions: [] },
  {
    id: "shrimp",
    nameKey: "ingredient.shrimp",
    transitions: [{ via: "steam", from: "raw", to: "cooked", seconds: 8 }],
  },
  {
    id: "lettuce",
    nameKey: "ingredient.lettuce",
    transitions: [{ via: "chop", from: "raw", to: "chopped", seconds: 1.5 }],
  },
  {
    id: "wheat-noodles",
    nameKey: "ingredient.wheat-noodles",
    transitions: [{ via: "boil", from: "raw", to: "cooked", seconds: 8 }],
  },
  {
    id: "chicken",
    nameKey: "ingredient.chicken",
    transitions: [
      { via: "chop", from: "raw", to: "chopped", seconds: 2.5 },
      { via: "boil", from: "chopped", to: "cooked", seconds: 9 },
    ],
  },
  {
    id: "potato",
    nameKey: "ingredient.potato",
    transitions: [
      { via: "chop", from: "raw", to: "chopped", seconds: 2 },
      { via: "boil", from: "chopped", to: "cooked", seconds: 9 },
    ],
  },
  {
    id: "curry-block",
    nameKey: "ingredient.curry-block",
    cookedNameKey: "ingredient.curry-block.cooked",
    transitions: [{ via: "boil", from: "raw", to: "cooked", seconds: 6 }],
  },
]);

export const FIXTURE_COOKWARE: readonly CookwareDef[] = deepFreeze([
  { id: "pot", nameKey: "cookware.pot", method: "boil", capacity: 4 },
  { id: "pan", nameKey: "cookware.pan", method: "fry", capacity: 1 },
  { id: "steamer", nameKey: "cookware.steamer", method: "steam", capacity: 2 },
]);

export const FIXTURE_RECIPES: readonly RecipeDef[] = deepFreeze([
  {
    id: "banh-mi",
    family: "banh-mi",
    nameKey: "recipe.banh-mi",
    icon: "dish:banh-mi",
    container: "plate",
    components: [
      { ingredient: "bread", state: "cooked", method: "grill" },
      { ingredient: "pork", state: "cooked", method: "grill" },
      { ingredient: "cucumber", state: "chopped" },
      { ingredient: "carrot", state: "chopped" },
    ],
    baseScore: 20,
    deadlineSeconds: 75,
    difficulty: 1,
    stations: ["crate", "board", "grill", "plate-stack", "serving-window"],
    cookware: [],
  },
  {
    id: "fried-rice",
    family: "rice",
    nameKey: "recipe.fried-rice",
    icon: "dish:fried-rice",
    container: "plate",
    components: [
      { ingredient: "rice", state: "cooked", method: "boil" },
      { ingredient: "egg", state: "cooked", method: "fry" },
      { ingredient: "carrot", state: "chopped" },
      { ingredient: "onion", state: "chopped" },
    ],
    baseScore: 20,
    deadlineSeconds: 80,
    difficulty: 1,
    stations: ["crate", "board", "stove", "plate-stack", "serving-window"],
    cookware: ["pot", "pan"],
  },
  {
    id: "pho-bo",
    family: "pho",
    nameKey: "recipe.pho-bo",
    icon: "dish:pho-bo",
    container: "bowl",
    components: [
      { ingredient: "soup-bones", state: "cooked", method: "boil" },
      { ingredient: "rice-noodles", state: "cooked", method: "boil" },
      { ingredient: "beef", state: "chopped" },
      { ingredient: "herbs", state: "chopped" },
    ],
    baseScore: 25,
    deadlineSeconds: 90,
    difficulty: 2,
    stations: ["crate", "board", "stove", "bowl-stack", "serving-window"],
    cookware: ["pot"],
  },
  {
    id: "spring-rolls",
    family: "rolls",
    nameKey: "recipe.spring-rolls",
    icon: "dish:spring-rolls",
    container: "plate",
    components: [
      { ingredient: "rice-paper", state: "raw" },
      { ingredient: "shrimp", state: "cooked", method: "steam" },
      { ingredient: "lettuce", state: "chopped" },
      { ingredient: "rice-noodles", state: "cooked", method: "boil" },
    ],
    baseScore: 25,
    deadlineSeconds: 90,
    difficulty: 2,
    stations: ["crate", "board", "stove", "plate-stack", "serving-window"],
    cookware: ["pot", "steamer"],
  },
  {
    id: "ramen",
    family: "ramen",
    nameKey: "recipe.ramen",
    icon: "dish:ramen",
    container: "bowl",
    components: [
      { ingredient: "soup-bones", state: "cooked", method: "boil" },
      { ingredient: "wheat-noodles", state: "cooked", method: "boil" },
      { ingredient: "egg", state: "cooked", method: "boil" },
      { ingredient: "chicken", state: "cooked", method: "boil" },
    ],
    baseScore: 30,
    deadlineSeconds: 100,
    difficulty: 3,
    stations: ["crate", "board", "stove", "bowl-stack", "serving-window"],
    cookware: ["pot"],
  },
  {
    id: "curry-rice",
    family: "curry",
    nameKey: "recipe.curry-rice",
    icon: "dish:curry-rice",
    container: "plate",
    components: [
      { ingredient: "rice", state: "cooked", method: "boil" },
      { ingredient: "chicken", state: "cooked", method: "boil" },
      { ingredient: "potato", state: "cooked", method: "boil" },
      { ingredient: "curry-block", state: "cooked", method: "boil" },
    ],
    baseScore: 25,
    deadlineSeconds: 100,
    difficulty: 3,
    stations: ["crate", "board", "stove", "plate-stack", "serving-window"],
    cookware: ["pot"],
  },
]);

// ---- levels ------------------------------------------------------------------------------------

/** A profile with the given fields over the defaults every fixture level shares. */
function profile(fields: Partial<DifficultyProfile>): DifficultyProfile {
  return {
    orderInterval: 20,
    maxActiveOrders: 3,
    recipeWeights: {},
    deadlineMultiplier: 1,
    starThresholds: [20, 40, 60],
    plateCount: 0,
    bowlCount: 0,
    extraStations: [],
    ...fields,
  };
}

/**
 * An open room for movement and collision tests. Station ids: 1 C (3,3). Spawns (2,2), (4,2),
 * (2,4), (4,4).
 *
 * Lacks (deliberately; it cannot complete its menu): every crate, board, stove, grill and piece of
 * cookware; plate and bowl stacks (plateCount and bowlCount are 0); the serving window, sink,
 * dirty-return, trash and extinguisher. Its one fried-rice order can never be served.
 */
export const LEVEL_OPEN: LevelDef = deepFreeze({
  id: "fx-open",
  nameKey: "level.fx-open",
  grid: [
    "#######", // y 0
    "#.....#", // y 1
    "#.1.2.#", // y 2
    "#..C..#", // y 3
    "#.3.4.#", // y 4
    "#.....#", // y 5
    "#######", // y 6
  ],
  crates: {},
  menu: ["fried-rice"],
  durationSeconds: 5,
  profiles: {
    "1": profile({ recipeWeights: { "fried-rice": 1 } }),
    "2": profile({ recipeWeights: { "fried-rice": 1 } }),
    "3": profile({ recipeWeights: { "fried-rice": 1 } }),
    "4": profile({ recipeWeights: { "fried-rice": 1 } }),
  },
  environment: [],
  theme: "test-kitchen",
  testOnly: true,
});

const KITCHEN_WEIGHTS = { "fried-rice": 2, "banh-mi": 1, ramen: 1 };
const KITCHEN_BASE = {
  recipeWeights: KITCHEN_WEIGHTS,
  starThresholds: [20, 60, 100] as [number, number, number],
  plateCount: 3,
  bowlCount: 2,
};

/**
 * A full kitchen: every station type, one stove of each cookware, an empty stove, a grill and an
 * extinguisher. Station ids: 1 r (1,1), 2 e (2,1), 3 c (3,1), 4 o (4,1), 5 k (5,1), 6 O (6,1), 7 P (7,1),
 * 8 W (8,1), 9 B (1,3), 10 C (4,3), 11 C (5,3), 12 U (8,3), 13 B (1,4), 14 C (4,4), 15 C (5,4),
 * 16 F (8,4), 17 G (1,5), 18 M (8,5), 19 R (1,7), 20 K (2,7), 21 D (3,7), 22 T (4,7), 23 X (5,7),
 * 24 b (6,7), 25 u (7,7), 26 S (8,7). Spawns (1,2), (8,2), (1,6), (8,6).
 *
 * Lacks (deliberately; it cannot complete its menu): crates for soup-bones, wheat-noodles and
 * chicken, so ramen can never be cooked; only fried-rice (rice, egg, carrot, onion) and banh-mi
 * (bread, pork, cucumber, carrot) can.
 */
export const LEVEL_KITCHEN: LevelDef = deepFreeze({
  id: "fx-kitchen",
  nameKey: "level.fx-kitchen",
  grid: [
    "##########", // y 0
    "#recokOPW#", // y 1
    "#1......2#", // y 2
    "#B..CC..U#", // y 3
    "#B..CC..F#", // y 4
    "#G......M#", // y 5
    "#3......4#", // y 6
    "#RKDTXbuS#", // y 7
    "##########", // y 8
  ],
  crates: { r: "rice", e: "egg", c: "carrot", o: "onion", k: "pork", b: "bread", u: "cucumber" },
  menu: ["fried-rice", "banh-mi", "ramen"],
  durationSeconds: 240,
  profiles: {
    "1": profile({ ...KITCHEN_BASE, recipeWeights: { ...KITCHEN_WEIGHTS } }),
    "2": profile({ ...KITCHEN_BASE, recipeWeights: { ...KITCHEN_WEIGHTS } }),
    "3": profile({
      ...KITCHEN_BASE,
      recipeWeights: { ...KITCHEN_WEIGHTS },
      maxActiveOrders: 4,
      extraStations: [{ x: 4, y: 3, symbol: "B" }],
    }),
    "4": profile({
      ...KITCHEN_BASE,
      recipeWeights: { ...KITCHEN_WEIGHTS },
      maxActiveOrders: 5,
      extraStations: [
        { x: 4, y: 3, symbol: "B" },
        { x: 5, y: 3, symbol: "G" },
      ],
    }),
  },
  environment: [],
  theme: "test-kitchen",
  testOnly: true,
});

/**
 * Two banks joined by a gangplank (the environment mechanic). Station ids: 1 X (1,1), 2 U (7,1),
 * 3 B (6,3), 4 k (1,4), 5 C (2,4), 6 P (7,4). Gangplank tile (4,2). Spawns (1,2), (7,2), (1,3),
 * (7,3).
 *
 * Lacks (deliberately; it cannot complete its menu): crates for bread, cucumber and carrot (pork is
 * the only crate), a grill, the serving window, sink, dirty-return, trash and a bowl stack. Its
 * banh-mi orders can never be served.
 */
export const LEVEL_WATER: LevelDef = deepFreeze({
  id: "fx-water",
  nameKey: "level.fx-water",
  grid: [
    "#########", // y 0
    "#X..~..U#", // y 1
    "#1..=..2#", // y 2
    "#3..~.B4#", // y 3
    "#kC.~..P#", // y 4
    "#########", // y 5
  ],
  crates: { k: "pork" },
  menu: ["banh-mi"],
  durationSeconds: 120,
  profiles: {
    "1": profile({ maxActiveOrders: 2, recipeWeights: { "banh-mi": 1 }, plateCount: 2 }),
    "2": profile({ maxActiveOrders: 2, recipeWeights: { "banh-mi": 1 }, plateCount: 2 }),
    "3": profile({ maxActiveOrders: 2, recipeWeights: { "banh-mi": 1 }, plateCount: 2 }),
    "4": profile({ maxActiveOrders: 2, recipeWeights: { "banh-mi": 1 }, plateCount: 2 }),
  },
  environment: [
    { id: "gangplank", extendedSeconds: 10, retractedSeconds: 8, startsExtended: true },
  ],
  theme: "test-kitchen",
  testOnly: true,
});

/** Copy of `level` with menu = recipeIds and, in every profile, recipeWeights = weights (default: 1 each). */
export function withMenu(
  level: LevelDef,
  recipeIds: string[],
  weights?: Record<string, number>,
): LevelDef {
  const recipeWeights = weights ?? Object.fromEntries(recipeIds.map((id) => [id, 1]));
  const p = level.profiles;
  return {
    ...level,
    menu: [...recipeIds],
    profiles: {
      "1": { ...p["1"], recipeWeights: { ...recipeWeights } },
      "2": { ...p["2"], recipeWeights: { ...recipeWeights } },
      "3": { ...p["3"], recipeWeights: { ...recipeWeights } },
      "4": { ...p["4"], recipeWeights: { ...recipeWeights } },
    },
  };
}

/** Copy of `level` with the given fields replaced (profiles replaced whole when given). */
export function withLevel(level: LevelDef, patch: Partial<LevelDef>): LevelDef {
  return { ...level, ...patch };
}
