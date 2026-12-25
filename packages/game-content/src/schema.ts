import { z } from "zod";
import { PLAYER_COUNTS } from "@kc/shared";
import type { DifficultyProfile, PlayerCount, TileOverride } from "@kc/shared";
export type { DifficultyProfile, TileOverride };

// ---- ids -----------------------------------------------------------------
/** Open sets: adding one is a data-only change. Values from id-registry.md. */
export type IngredientId = string;
export type RecipeId = string;
export type LevelId = string;
export type ChefId = string;

/** Closed sets: adding a member is an engine change. */
export type ItemState = "raw" | "chopped" | "cooked" | "burnt";
export type CookMethod = "boil" | "fry" | "grill" | "steam";
export type PrepAction = "chop" | "wash" | "spray";
/** What drives a transition: chopping on a board, or a cooking method on heat. */
export type ProcessVia = "chop" | CookMethod;
export type CookwareId = "pot" | "pan" | "steamer";
export type ContainerKind = "plate" | "bowl";
export type EquipmentId = "extinguisher" | "dirty-stack";
export type ItemKind = "ingredient" | "cookware" | "container" | "extinguisher" | "dirty-stack";
export type StationType =
  | "counter"
  | "crate"
  | "board"
  | "stove"
  | "grill"
  | "sink"
  | "dish-rack"
  | "plate-stack"
  | "bowl-stack"
  | "dirty-return"
  | "serving-window"
  | "trash";
export type TileType = "floor" | "wall" | "water" | "gangplank" | "road" | "gate" | "plank";
export type EnvMechanicId = "gangplank" | "walkers" | "cars" | "turning-planks" | "eruption";
export type VehicleId = "van" | "scooter";
export type SlotColorId = "coral" | "sky" | "lime" | "sun";

// ---- ingredients ---------------------------------------------------------
export interface Transition {
  via: ProcessVia;
  from: "raw" | "chopped";
  /** "chopped" when via is "chop"; "cooked" for every cook method. */
  to: "chopped" | "cooked";
  seconds: number;
}

export interface IngredientDef {
  id: IngredientId;
  nameKey: string; // "ingredient.<id>"
  /** Name of the cooked state when it differs (Broth, Curry sauce): "ingredient.<id>.cooked". */
  cookedNameKey?: string;
  /**
   * Allowed transitions. Each (from, via) pair appears at most once. The list is empty for
   * "used as is" (rice paper). Burning is not listed: the TUNING burn timings apply to every ingredient.
   */
  transitions: Transition[];
}

// ---- equipment -----------------------------------------------------------
export interface CookwareDef {
  id: CookwareId;
  nameKey: string; // "cookware.<id>"  (new i18n id, §9)
  method: CookMethod; // pot: boil, pan: fry, steamer: steam
  capacity: number; // pot: 4, pan: 1, steamer: 2
}

export interface ContainerDef {
  id: ContainerKind;
  nameKey: string; // "container.<id>" (new i18n id, §9)
  stack: "plate-stack" | "bowl-stack";
}

// ---- stations ------------------------------------------------------------
export interface StationTypeDef {
  type: StationType;
  nameKey: string; // "station.<type>"
  /** Holds at most one item on top: counter, crate, board, stove, grill. */
  holdsItem: boolean;
  /** Can catch fire: counter, board, stove, grill. */
  flammable: boolean;
}

/** How one map character becomes a tile and, possibly, a station (§2.2). */
export type MapSymbolDef =
  | { kind: "tile"; tile: TileType } // '#', '.', '~', '=', ':', 'H', '+'
  | { kind: "spawn"; spawnIndex: 0 | 1 | 2 | 3 } // '1'..'4': a floor tile that is also a spawn
  | {
      kind: "station";
      station: Exclude<StationType, "crate">; // crates come from lowercase letters
      cookware?: CookwareId; // 'U', 'F', 'M'
      extinguisher?: true; // 'X'
    };

// ---- recipes -------------------------------------------------------------
export interface RecipeComponent {
  ingredient: IngredientId;
  state: "raw" | "chopped" | "cooked";
  /** Required cooking method. Recipes give it for every "cooked" component and leave it out otherwise. */
  method?: CookMethod;
}

/** The kind of dish a recipe is a variant of. All recipes of a family share its container. */
export type RecipeFamily = "banh-mi" | "rice" | "pho" | "rolls" | "ramen" | "curry";

export interface RecipeDef {
  id: RecipeId;
  family: RecipeFamily;
  nameKey: string; // "recipe.<id>"
  icon: string; // model key of the finished dish: "dish:<id>"
  container: ContainerKind;
  components: RecipeComponent[]; // 2 to 4; a multiset: the order carries no meaning
  baseScore: number;
  deadlineSeconds: number; // before deadlineMultiplier
  difficulty: 1 | 2 | 3;
  stations: StationType[]; // station types needed, e.g. ["crate", "board", "grill", "plate-stack", "serving-window"]
  cookware: CookwareId[]; // cookware needed (deduplicated), e.g. ["pot", "pan"]
}

// ---- chefs ---------------------------------------------------------------
export type HatStyle = "tall" | "puffy" | "bandana" | "beret" | "tall-leaf" | "headband";
export type FaceStyle =
  "round-eyes" | "sleepy-eyes" | "big-smile" | "freckles" | "glasses" | "rosy-cheeks";

export interface ChefDef {
  id: ChefId;
  nameKey: string; // "chef.<id>"
  uniformColor: string; // "#rrggbb"
  hat: HatStyle;
  face: FaceStyle;
}

export interface SlotColorDef {
  id: SlotColorId;
  slot: 0 | 1 | 2 | 3;
  color: string; // "#rrggbb"
}

// ---- environment mechanics (one union member per mechanic) ---------------
export interface GangplankDef {
  id: "gangplank";
  extendedSeconds: number; // 10
  retractedSeconds: number; // 8
  startsExtended: boolean; // true
}

export type WalkerLook = "shopper" | "porter" | "tourist";
export interface WalkerRoute {
  /** The tiles where the route starts, turns and ends, at least 2; each leg is straight along x or y. */
  path: { x: number; y: number }[];
  speed: number; // tiles per second, more than 0, at most 3
  everySeconds: number; // a new walker starts this often
  offsetSeconds: number; // the first one starts this long after play begins; 0 or more
  looks: WalkerLook[]; // walker n looks like looks[n % looks.length]
}
export interface WalkersDef {
  id: "walkers";
  routes: WalkerRoute[];
}

export interface CarLane {
  axis: "x" | "y"; // the direction the lane runs in
  at: number; // its row (axis x) or column (axis y)
  direction: 1 | -1; // 1 = towards larger x or y
  everySeconds: number;
  offsetSeconds: number; // at least carWarnSeconds + 3
  vehicle: VehicleId;
}
export interface CarsDef {
  id: "cars";
  lanes: CarLane[];
}

export type Direction = "N" | "E" | "S" | "W"; // N = y - 1
export interface TurningPlank {
  pivot: { x: number; y: number }; // a plank tile next to a basket floor tile
  length: 2 | 3; // tiles, the pivot tile included
  /** 2 to 4; neighbours in the list, and last to first, differ by a quarter turn. */
  directions: Direction[];
}
export interface TurningPlanksDef {
  id: "turning-planks";
  restSeconds: number;
  planks: TurningPlank[];
}

export interface EruptionDef {
  id: "eruption";
  firstSeconds: number; // at least 15
  everySeconds: number; // at least 36: longer than a floor fire and the fall of the embers
  embers: [number, number, number, number]; // per eruption for 1, 2, 3, 4 players; 1 to 10 each
}
export type EnvMechanicDef = GangplankDef | WalkersDef | CarsDef | TurningPlanksDef | EruptionDef;

// ---- themes and chapters -------------------------------------------------
/** A chapter's look: kitchen, light, decoration and menu colours. Adding one is a renderer change. */
export const ThemeIdSchema = z.enum([
  "starter-kitchen",
  "night-market",
  "floating-restaurant",
  "busy-street",
  "sky-balloons",
  "volcano-rim",
]);
export type ThemeId = z.infer<typeof ThemeIdSchema>;
/** What a level may look like: a chapter theme, or the plain grey of the test-only kitchen. */
export const LevelThemeSchema = z.enum([...ThemeIdSchema.options, "test-kitchen"]);
export type LevelTheme = z.infer<typeof LevelThemeSchema>;

export interface ChapterDef {
  id: ThemeId; // also the chapter's theme
  nameKey: string; // "chapter.<id>"
  stages: readonly LevelId[]; // in playing order
}

// ---- levels --------------------------------------------------------------
export interface LevelDef {
  id: LevelId;
  nameKey: string; // "level.<id>"
  theme: LevelTheme; // the look; never taken from the id
  /** ASCII rows, top to bottom. All rows have the same length. Symbols are listed in §2.2. */
  grid: string[];
  /** Crate legend: lowercase letter → ingredient. Every lowercase letter in grid or extraStations is a key here. */
  crates: Record<string, IngredientId>;
  menu: RecipeId[];
  durationSeconds: number; // of play: 180 to 330 in the campaign
  profiles: Record<`${PlayerCount}`, DifficultyProfile>; // one per player count
  environment: EnvMechanicDef[]; // at most one entry per mechanic id
  testOnly: boolean; // true only for "test-kitchen"
}

// ---- tuning --------------------------------------------------------------
export interface Tuning {
  // movement (game-design §2)
  chefRadius: number; // 0.35 tiles
  walkSpeed: number; // 4.2 tiles/s
  acceleration: number; // 40 tiles/s², used both to speed up and to slow down
  dashSpeed: number; // 11 tiles/s
  dashSeconds: number; // 0.15  → 9 ticks
  dashCooldownSeconds: number; // 0.6   → 36 ticks, counted from the tick the dash starts
  chefPushFraction: number; // 0.5: share of the overlap between two chefs removed each tick
  // targeting (game-design §2)
  targetRange: number; // 1.1 tiles, from chef centre to tile centre
  targetHalfAngleDeg: number; // 60: the largest angle allowed between facing and the direction to the target
  dropReach: number; // 0.75: the floor tile "in front" contains centre + facing × dropReach
  extinguisherRange: number; // 2.0 tiles
  // throwing (game-design §5)
  throwSpeed: number; // 8 tiles/s
  throwRange: number; // 5 tiles
  catchRadius: number; // 0.5 tiles, from catcher centre to item
  // heat and fire (game-design §3, §4)
  burnWarnSeconds: number; // 4
  burnSeconds: number; // 8
  igniteSeconds: number; // 6, counted after burnSeconds, while on heat
  fireSpreadSeconds: number; // 10
  extinguishSeconds: number; // 1.5
  // dishes and equipment (game-design §4)
  dirtyReturnSeconds: number; // 7
  washSeconds: number; // 2.5 per dish
  equipmentRespawnSeconds: number; // 3
  // match flow (game-design §7, network-protocol §3–4)
  countdownSeconds: number; // 3
  secondOrderDelaySeconds: number; // 3
  repeatRecipeWeightFactor: number; // 0.35: weight multiplier for the recipe that was drawn last
  disconnectDropSeconds: number; // 3
  // walkers and cars (milestone 12)
  walkerRadius: number; // 0.3 tiles
  walkerPushMax: number; // 0.12 tiles: the most a walker moves a chef in one tick
  carSpeed: number; // 7 tiles/s, every vehicle
  carWarnSeconds: number; // 2: the sign blinks this long before a car
  carHitMargin: number; // 0.2: a chef is hit when their centre is inside the car's box grown by this
  knockoutSeconds: number; // 2: from the hit to standing at the spawn
  // turning planks and eruptions (milestone 12)
  plankTurnSeconds: number; // 0.8: one quarter turn
  rumbleSeconds: number; // 3: rumble before an eruption
  emberFallSeconds: number; // 1.5: from the shadow to the landing
  emberStaggerSeconds: number; // 0.4: between two embers of one eruption
  floorFireSeconds: number; // 30: a floor fire burns out alone
  // scoring (game-design §7)
  tipHigh: number; // 12 (more than 2/3 of the time left)
  tipMid: number; // 8  (more than 1/3 left)
  tipLow: number; // 4
  maxCombo: number; // 4
  expiryPenalty: number; // 10
}

// ============================================================================
// zod schemas (strict: unknown keys are errors)
// ============================================================================

const kebab = z.string().regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/, "must be lowercase kebab-case");
const hexColor = z.string().regex(/^#[0-9a-f]{6}$/, "must be a lowercase #rrggbb colour");

export const ItemStateSchema = z.enum(["raw", "chopped", "cooked", "burnt"]);
export const CookMethodSchema = z.enum(["boil", "fry", "grill", "steam"]);
export const ProcessViaSchema = z.enum(["chop", "boil", "fry", "grill", "steam"]);
export const CookwareIdSchema = z.enum(["pot", "pan", "steamer"]);
export const ContainerKindSchema = z.enum(["plate", "bowl"]);
export const StationTypeSchema = z.enum([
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
]);
export const TileTypeSchema = z.enum([
  "floor",
  "wall",
  "water",
  "gangplank",
  "road",
  "gate",
  "plank",
]);

export const TransitionSchema = z
  .strictObject({
    via: ProcessViaSchema,
    from: z.enum(["raw", "chopped"]),
    to: z.enum(["chopped", "cooked"]),
    seconds: z.number().positive(),
  })
  .superRefine((t, ctx) => {
    if ((t.to === "chopped") !== (t.via === "chop")) {
      ctx.addIssue({
        code: "custom",
        message: 'to must be "chopped" exactly when via is "chop"',
        path: ["to"],
      });
    }
    if (t.via === "chop" && t.from !== "raw") {
      ctx.addIssue({ code: "custom", message: "chop must start from raw", path: ["from"] });
    }
  });

export const IngredientDefSchema = z
  .strictObject({
    id: kebab,
    nameKey: z.string(),
    cookedNameKey: z.string().optional(),
    transitions: z.array(TransitionSchema),
  })
  .superRefine((d, ctx) => {
    if (d.nameKey !== `ingredient.${d.id}`) {
      ctx.addIssue({
        code: "custom",
        message: `nameKey must be "ingredient.${d.id}"`,
        path: ["nameKey"],
      });
    }
    if (d.cookedNameKey !== undefined && d.cookedNameKey !== `ingredient.${d.id}.cooked`) {
      ctx.addIssue({
        code: "custom",
        message: `cookedNameKey must be "ingredient.${d.id}.cooked"`,
        path: ["cookedNameKey"],
      });
    }
    const seen = new Set<string>();
    d.transitions.forEach((t, index) => {
      const key = `${t.from}/${t.via}`;
      if (seen.has(key)) {
        ctx.addIssue({
          code: "custom",
          message: `duplicate transition ${key}`,
          path: ["transitions", index],
        });
      }
      seen.add(key);
    });
  });

const COOKWARE_METHOD = { pot: "boil", pan: "fry", steamer: "steam" } as const;

export const CookwareDefSchema = z
  .strictObject({
    id: CookwareIdSchema,
    nameKey: z.string(),
    method: CookMethodSchema,
    capacity: z.number().int().min(1),
  })
  .superRefine((d, ctx) => {
    if (d.nameKey !== `cookware.${d.id}`) {
      ctx.addIssue({
        code: "custom",
        message: `nameKey must be "cookware.${d.id}"`,
        path: ["nameKey"],
      });
    }
    if (d.method !== COOKWARE_METHOD[d.id]) {
      ctx.addIssue({
        code: "custom",
        message: `method for ${d.id} must be "${COOKWARE_METHOD[d.id]}"`,
        path: ["method"],
      });
    }
  });

const CONTAINER_STACK = { plate: "plate-stack", bowl: "bowl-stack" } as const;

export const ContainerDefSchema = z
  .strictObject({
    id: ContainerKindSchema,
    nameKey: z.string(),
    stack: z.enum(["plate-stack", "bowl-stack"]),
  })
  .superRefine((d, ctx) => {
    if (d.nameKey !== `container.${d.id}`) {
      ctx.addIssue({
        code: "custom",
        message: `nameKey must be "container.${d.id}"`,
        path: ["nameKey"],
      });
    }
    if (d.stack !== CONTAINER_STACK[d.id]) {
      ctx.addIssue({
        code: "custom",
        message: `stack for ${d.id} must be "${CONTAINER_STACK[d.id]}"`,
        path: ["stack"],
      });
    }
  });

export const StationTypeDefSchema = z
  .strictObject({
    type: StationTypeSchema,
    nameKey: z.string(),
    holdsItem: z.boolean(),
    flammable: z.boolean(),
  })
  .superRefine((d, ctx) => {
    if (d.nameKey !== `station.${d.type}`) {
      ctx.addIssue({
        code: "custom",
        message: `nameKey must be "station.${d.type}"`,
        path: ["nameKey"],
      });
    }
    if (d.flammable && !d.holdsItem) {
      ctx.addIssue({
        code: "custom",
        message: "flammable implies holdsItem",
        path: ["flammable"],
      });
    }
  });

export const MapSymbolDefSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("tile"), tile: TileTypeSchema }),
  z.strictObject({
    kind: z.literal("spawn"),
    spawnIndex: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  }),
  z.strictObject({
    kind: z.literal("station"),
    station: StationTypeSchema.exclude(["crate"]),
    cookware: CookwareIdSchema.optional(),
    extinguisher: z.literal(true).optional(),
  }),
]);

export const RecipeComponentSchema = z
  .strictObject({
    ingredient: kebab,
    state: z.enum(["raw", "chopped", "cooked"]),
    method: CookMethodSchema.optional(),
  })
  .superRefine((c, ctx) => {
    if (c.state === "cooked" && c.method === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "cooked component needs a method",
        path: ["method"],
      });
    }
    if (c.state !== "cooked" && c.method !== undefined) {
      ctx.addIssue({
        code: "custom",
        message: "method is only allowed on cooked components",
        path: ["method"],
      });
    }
  });

function checkNoDuplicates(
  values: readonly string[],
  field: string,
  ctx: z.core.$RefinementCtx,
): void {
  const seen = new Set<string>();
  values.forEach((value, index) => {
    if (seen.has(value)) {
      ctx.addIssue({
        code: "custom",
        message: `duplicate entry ${value}`,
        path: [field, index],
      });
    }
    seen.add(value);
  });
}

export const RecipeFamilySchema = z.enum(["banh-mi", "rice", "pho", "rolls", "ramen", "curry"]);

export const RecipeDefSchema = z
  .strictObject({
    id: kebab,
    family: RecipeFamilySchema,
    nameKey: z.string(),
    icon: z.string(),
    container: ContainerKindSchema,
    components: z.array(RecipeComponentSchema).min(2).max(4),
    baseScore: z.number().int().positive(),
    deadlineSeconds: z.number().positive(),
    difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    stations: z.array(StationTypeSchema),
    cookware: z.array(CookwareIdSchema),
  })
  .superRefine((d, ctx) => {
    if (d.nameKey !== `recipe.${d.id}`) {
      ctx.addIssue({
        code: "custom",
        message: `nameKey must be "recipe.${d.id}"`,
        path: ["nameKey"],
      });
    }
    if (d.icon !== `dish:${d.id}`) {
      ctx.addIssue({ code: "custom", message: `icon must be "dish:${d.id}"`, path: ["icon"] });
    }
    checkNoDuplicates(d.stations, "stations", ctx);
    checkNoDuplicates(d.cookware, "cookware", ctx);
  });

export const ChefDefSchema = z
  .strictObject({
    id: kebab,
    nameKey: z.string(),
    uniformColor: hexColor,
    hat: z.enum(["tall", "puffy", "bandana", "beret", "tall-leaf", "headband"]),
    face: z.enum(["round-eyes", "sleepy-eyes", "big-smile", "freckles", "glasses", "rosy-cheeks"]),
  })
  .superRefine((d, ctx) => {
    if (d.nameKey !== `chef.${d.id}`) {
      ctx.addIssue({
        code: "custom",
        message: `nameKey must be "chef.${d.id}"`,
        path: ["nameKey"],
      });
    }
  });

export const SlotColorDefSchema = z.strictObject({
  id: z.enum(["coral", "sky", "lime", "sun"]),
  slot: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  color: hexColor,
});

/** One simulation tick (60 per second): a shorter gangplank phase makes the simulation throw mid-match. */
export const MIN_GANGPLANK_PHASE_SECONDS = 1 / 60;
/** The first car of a lane comes no earlier: TUNING.carWarnSeconds and 3 seconds to look round. */
export const MIN_CAR_OFFSET_SECONDS = 5;
const gangplankPhaseSeconds = z.number().min(MIN_GANGPLANK_PHASE_SECONDS);

export const GangplankDefSchema = z.strictObject({
  id: z.literal("gangplank"),
  extendedSeconds: gangplankPhaseSeconds,
  retractedSeconds: gangplankPhaseSeconds,
  startsExtended: z.boolean(),
});

const tileCoordinate = z.number().int().min(0);
const TilePosSchema = z.strictObject({ x: tileCoordinate, y: tileCoordinate });

export const WalkerRouteSchema = z
  .strictObject({
    path: z.array(TilePosSchema).min(2),
    speed: z.number().gt(0).max(3),
    everySeconds: z.number().positive(),
    offsetSeconds: z.number().min(0),
    looks: z.array(z.enum(["shopper", "porter", "tourist"])).min(1),
  })
  .superRefine((r, ctx) => {
    r.path.forEach((to, index) => {
      const from = r.path[index - 1];
      if (from === undefined) return;
      if ((from.x === to.x) === (from.y === to.y)) {
        ctx.addIssue({
          code: "custom",
          message: "each leg must be straight along x or y, and at least one tile long",
          path: ["path", index],
        });
      }
    });
  });
export const WalkersDefSchema = z.strictObject({
  id: z.literal("walkers"),
  routes: z.array(WalkerRouteSchema).min(1),
});

export const CarLaneSchema = z.strictObject({
  axis: z.enum(["x", "y"]),
  at: tileCoordinate,
  direction: z.union([z.literal(1), z.literal(-1)]),
  everySeconds: z.number().positive(),
  offsetSeconds: z.number().min(MIN_CAR_OFFSET_SECONDS),
  vehicle: z.enum(["van", "scooter"]),
});
export const CarsDefSchema = z.strictObject({
  id: z.literal("cars"),
  lanes: z.array(CarLaneSchema).min(1),
});

/** Clockwise: neighbours in it, and the last and the first, are a quarter turn apart. */
const COMPASS: readonly Direction[] = ["N", "E", "S", "W"];

export const TurningPlankSchema = z
  .strictObject({
    pivot: TilePosSchema,
    length: z.union([z.literal(2), z.literal(3)]),
    directions: z
      .array(z.enum(["N", "E", "S", "W"]))
      .min(2)
      .max(4),
  })
  .superRefine((p, ctx) => {
    p.directions.forEach((from, index) => {
      const to = p.directions[(index + 1) % p.directions.length] ?? from;
      if ((COMPASS.indexOf(from) + COMPASS.indexOf(to)) % 2 === 0) {
        ctx.addIssue({
          code: "custom",
          message: `${from} to ${to} is not a quarter turn`,
          path: ["directions", index],
        });
      }
    });
  });
export const TurningPlanksDefSchema = z.strictObject({
  id: z.literal("turning-planks"),
  restSeconds: z.number().positive(),
  planks: z.array(TurningPlankSchema).min(1),
});

const emberCount = z.number().int().min(1).max(10);
export const EruptionDefSchema = z.strictObject({
  id: z.literal("eruption"),
  firstSeconds: z.number().min(15),
  everySeconds: z.number().min(36),
  embers: z.tuple([emberCount, emberCount, emberCount, emberCount]),
});

export const EnvMechanicDefSchema = z.discriminatedUnion("id", [
  GangplankDefSchema,
  WalkersDefSchema,
  CarsDefSchema,
  TurningPlanksDefSchema,
  EruptionDefSchema,
]);

export const TileOverrideSchema = z.strictObject({
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  symbol: z.string().length(1),
});

export const DifficultyProfileSchema = z.strictObject({
  orderInterval: z.number().positive(),
  maxActiveOrders: z.number().int().min(1),
  recipeWeights: z.record(z.string(), z.number().min(0)),
  deadlineMultiplier: z.number().positive(),
  starThresholds: z
    .tuple([z.number().int(), z.number().int(), z.number().int()])
    .refine(
      ([a, b, c]) => a > 0 && a < b && b < c,
      "starThresholds must be strictly ascending and positive",
    ),
  plateCount: z.number().int().min(0),
  bowlCount: z.number().int().min(0),
  extraStations: z.array(TileOverrideSchema),
});

/** The map letters of the sink and of the dish rack that stands beside it. */
const SINK = "K";
const DISH_RACK = "R";

/**
 * A washed dish goes onto the rack beside its sink: every sink has exactly one rack among its four neighbours,
 * and every rack exactly one sink. One message per station that breaks this.
 */
function washingPlaceProblems(rows: readonly string[]): string[] {
  const at = (x: number, y: number): string => rows[y]?.charAt(x) ?? "";
  const problems: string[] = [];
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      if (ch !== SINK && ch !== DISH_RACK) return;
      const [name, other, wanted] =
        ch === SINK ? ["sink", "dish racks", DISH_RACK] : ["dish rack", "sinks", SINK];
      const beside = [at(x, y - 1), at(x + 1, y), at(x, y + 1), at(x - 1, y)];
      const count = beside.filter((c) => c === wanted).length;
      if (count !== 1)
        problems.push(`${name} at (${x},${y}) has ${count} ${other} beside it, not 1`);
    });
  });
  return problems;
}

export const LevelDefSchema = z
  .strictObject({
    id: kebab,
    nameKey: z.string(),
    theme: LevelThemeSchema,
    grid: z.array(z.string().min(1)).min(3),
    crates: z.record(z.string().regex(/^[a-z]$/, "must be a single lowercase letter"), kebab),
    menu: z.array(kebab).min(1),
    durationSeconds: z.number().positive(),
    profiles: z.strictObject({
      "1": DifficultyProfileSchema,
      "2": DifficultyProfileSchema,
      "3": DifficultyProfileSchema,
      "4": DifficultyProfileSchema,
    }),
    environment: z.array(EnvMechanicDefSchema),
    testOnly: z.boolean(),
  })
  .superRefine((d, ctx) => {
    if (d.nameKey !== `level.${d.id}`) {
      ctx.addIssue({
        code: "custom",
        message: `nameKey must be "level.${d.id}"`,
        path: ["nameKey"],
      });
    }
    const width = d.grid[0]?.length ?? 0;
    d.grid.forEach((row, y) => {
      if (row.length !== width) {
        ctx.addIssue({
          code: "custom",
          message: `grid row ${y} has length ${row.length}, expected ${width}`,
          path: ["grid", y],
        });
      }
    });
    checkNoDuplicates(d.menu, "menu", ctx);
    const menu = new Set(d.menu);
    for (const n of PLAYER_COUNTS) {
      const rows = d.grid.map((row, y) => {
        const letters = [...row];
        for (const o of d.profiles[`${n}`].extraStations) if (o.y === y) letters[o.x] = o.symbol;
        return letters.join("");
      });
      for (const message of washingPlaceProblems(rows)) {
        ctx.addIssue({ code: "custom", message: `${message} with ${n} players`, path: ["grid"] });
      }
      const weights = d.profiles[`${n}`].recipeWeights;
      const keys = Object.keys(weights);
      if (keys.length !== menu.size || !keys.every((k) => menu.has(k))) {
        ctx.addIssue({
          code: "custom",
          message: `profile ${n}: recipeWeights keys must equal menu`,
          path: ["profiles", `${n}`, "recipeWeights"],
        });
      } else if (!Object.values(weights).some((w) => w > 0)) {
        ctx.addIssue({
          code: "custom",
          message: `profile ${n}: at least one recipe weight must be greater than 0`,
          path: ["profiles", `${n}`, "recipeWeights"],
        });
      }
    }
    const envIds = new Set<string>();
    d.environment.forEach((e, index) => {
      if (envIds.has(e.id)) {
        ctx.addIssue({
          code: "custom",
          message: `duplicate environment mechanic ${e.id}`,
          path: ["environment", index],
        });
      }
      envIds.add(e.id);
    });
  });

const positive = z.number().positive();

export const TuningSchema = z
  .strictObject({
    chefRadius: positive,
    walkSpeed: positive,
    acceleration: positive,
    dashSpeed: positive,
    dashSeconds: positive,
    dashCooldownSeconds: positive,
    chefPushFraction: z.number().gt(0).max(1),
    targetRange: positive,
    // Below 90°: game-core tests the catch cone as two half-planes, which is the cone only then.
    targetHalfAngleDeg: z.number().gt(0).lt(90),
    dropReach: positive,
    extinguisherRange: positive,
    throwSpeed: positive,
    throwRange: positive,
    catchRadius: positive,
    burnWarnSeconds: positive,
    burnSeconds: positive,
    igniteSeconds: positive,
    fireSpreadSeconds: positive,
    extinguishSeconds: positive,
    dirtyReturnSeconds: positive,
    washSeconds: positive,
    equipmentRespawnSeconds: positive,
    countdownSeconds: positive,
    secondOrderDelaySeconds: positive,
    repeatRecipeWeightFactor: z.number().gt(0).max(1),
    disconnectDropSeconds: positive,
    walkerRadius: positive,
    walkerPushMax: positive,
    carSpeed: positive,
    carWarnSeconds: positive,
    carHitMargin: positive,
    knockoutSeconds: positive,
    plankTurnSeconds: positive,
    rumbleSeconds: positive,
    emberFallSeconds: positive,
    emberStaggerSeconds: positive,
    floorFireSeconds: positive,
    tipHigh: positive,
    tipMid: positive,
    tipLow: positive,
    maxCombo: z.number().int().min(1),
    expiryPenalty: positive,
  })
  .superRefine((t, ctx) => {
    if (!(t.burnWarnSeconds < t.burnSeconds)) {
      ctx.addIssue({
        code: "custom",
        message: "burnWarnSeconds must be less than burnSeconds",
        path: ["burnWarnSeconds"],
      });
    }
    if (!(t.tipHigh > t.tipMid && t.tipMid > t.tipLow)) {
      ctx.addIssue({
        code: "custom",
        message: "tipHigh must be greater than tipMid, which must be greater than tipLow",
        path: ["tipHigh"],
      });
    }
  });

// ============================================================================
// parse helpers
// ============================================================================

export function parseEntry<S extends z.ZodType>(
  schema: S,
  value: unknown,
  label: string,
): z.output<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const lines = result.error.issues
    .map(
      (issue) => `  ${issue.path.length > 0 ? issue.path.join(".") : "(root)"}: ${issue.message}`,
    )
    .join("\n");
  throw new Error(`Invalid ${label}:\n${lines}`);
}

export function parseList<S extends z.ZodType>(
  schema: S,
  values: readonly unknown[],
  kind: string,
): z.output<S>[] {
  const ids = new Set<string>();
  const out: z.output<S>[] = [];
  values.forEach((value, index) => {
    const raw =
      typeof value === "object" && value !== null ? (value as { id?: unknown }).id : undefined;
    const name = typeof raw === "string" ? raw : `#${index}`;
    const parsed = parseEntry(schema, value, `${kind} "${name}"`);
    out.push(parsed);
    const id = (parsed as { id?: unknown }).id;
    if (typeof id === "string") {
      if (ids.has(id)) throw new Error(`Duplicate ${kind} id "${id}"`);
      ids.add(id);
    }
  });
  return out;
}

// ============================================================================
// compile-time check: schemas and hand-written types cannot drift
// ============================================================================

type Mutual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Check<T extends true> = T;
export type SchemaTypeChecks = [
  Check<Mutual<z.infer<typeof LevelDefSchema>, LevelDef>>,
  Check<Mutual<z.infer<typeof IngredientDefSchema>, IngredientDef>>,
  Check<Mutual<z.infer<typeof CookwareDefSchema>, CookwareDef>>,
  Check<Mutual<z.infer<typeof ContainerDefSchema>, ContainerDef>>,
  Check<Mutual<z.infer<typeof StationTypeDefSchema>, StationTypeDef>>,
  Check<Mutual<z.infer<typeof MapSymbolDefSchema>, MapSymbolDef>>,
  Check<Mutual<z.infer<typeof RecipeComponentSchema>, RecipeComponent>>,
  Check<Mutual<z.infer<typeof RecipeDefSchema>, RecipeDef>>,
  Check<Mutual<z.infer<typeof RecipeFamilySchema>, RecipeFamily>>,
  Check<Mutual<z.infer<typeof ChefDefSchema>, ChefDef>>,
  Check<Mutual<z.infer<typeof SlotColorDefSchema>, SlotColorDef>>,
  Check<Mutual<z.infer<typeof GangplankDefSchema>, GangplankDef>>,
  Check<Mutual<z.infer<typeof WalkersDefSchema>, WalkersDef>>,
  Check<Mutual<z.infer<typeof CarsDefSchema>, CarsDef>>,
  Check<Mutual<z.infer<typeof TurningPlanksDefSchema>, TurningPlanksDef>>,
  Check<Mutual<z.infer<typeof EruptionDefSchema>, EruptionDef>>,
  Check<Mutual<z.infer<typeof EnvMechanicDefSchema>, EnvMechanicDef>>,
  Check<Mutual<EnvMechanicDef["id"], EnvMechanicId>>,
  Check<Mutual<z.infer<typeof TileTypeSchema>, TileType>>,
  Check<Mutual<z.infer<typeof TileOverrideSchema>, TileOverride>>,
  Check<Mutual<z.infer<typeof DifficultyProfileSchema>, DifficultyProfile>>,
  Check<Mutual<z.infer<typeof TuningSchema>, Tuning>>,
];
