import { z } from "zod";
import { MAX_PLAYERS, MIN_PLAYERS, PLAYER_COUNTS, type PlayerCount } from "../constants";
import { chefIdSchema, levelIdSchema, savedDisplayNameSchema, uuidSchema } from "../validation";

// Live match protocol (network-protocol.md §4), with the additions and the changed washDone
// event from contracts.md §1 (contracts.md wins where the two differ).
// Positions are in 1/100 tile: integers, except the receiving player's own chef.

const int = z.number().int();
const nonNegativeInt = int.min(0);
const percent = z.number().min(0).max(100);
const slotNumber = int.min(0).max(3);

// ---------------------------------------------------------------- shared value types

export const INGREDIENT_STATES = ["raw", "chopped", "cooked", "burnt"] as const;
export type IngredientState = (typeof INGREDIENT_STATES)[number];

export const COOKING_METHODS = ["boil", "fry", "grill", "steam"] as const;
export type CookingMethod = (typeof COOKING_METHODS)[number];

/** A star rating. */
export type Stars = 0 | 1 | 2 | 3;
export const StarsSchema: z.ZodType<Stars> = z.literal([0, 1, 2, 3]);

/** Bits of `PlayerSnap.flags` (contracts.md §1). */
export const PLAYER_FLAG = {
  /** |velocity| ≥ 0.1 tiles/s */
  moving: 1 << 0,
  /** dash ticks left > 0 */
  dashing: 1 << 1,
  /** chopped this tick */
  chopping: 1 << 2,
  /** washed this tick */
  washing: 1 << 3,
  /** Space held while holding the extinguisher */
  spraying: 1 << 4,
  connected: 1 << 5,
  /** knocked out: not on the field; x and y are the chef's spawn */
  out: 1 << 6,
} as const;

// ---------------------------------------------------------------- difficulty profile

/** Replaces the map symbol at (x, y) before the grid is parsed (contracts.md §1). */
export interface TileOverride {
  /** Column, 0-based. */
  x: number;
  /** Row, 0-based. */
  y: number;
  /** A station symbol from MAP_SYMBOLS, or a crate letter defined in the level's legend. */
  symbol: string;
}
export const TileOverrideSchema: z.ZodType<TileOverride> = z.object({
  x: nonNegativeInt,
  y: nonNegativeInt,
  symbol: z.string().length(1),
});

/** Locked-in difficulty for one player count (game-design.md §8, contracts.md §1). Plain JSON. */
export interface DifficultyProfile {
  /** Seconds between scheduled orders. */
  orderInterval: number;
  /** Integer ≥ 1. */
  maxActiveOrders: number;
  /** recipeId → weight ≥ 0; keys are exactly the level's menu. */
  recipeWeights: Record<string, number>;
  /** Scales RecipeDef.deadlineSeconds. */
  deadlineMultiplier: number;
  /** Ascending scores for 1, 2 and 3 stars. */
  starThresholds: [number, number, number];
  /** Clean plates at start (0 when no menu dish uses a plate). */
  plateCount: number;
  /** Clean bowls at start (0 when no menu dish uses a bowl). */
  bowlCount: number;
  /** The complete list for this player count (not cumulative). */
  extraStations: TileOverride[];
}
export const DifficultyProfileSchema: z.ZodType<DifficultyProfile> = z.object({
  orderInterval: z.number().positive(),
  maxActiveOrders: int.min(1),
  recipeWeights: z.record(z.string().min(1), z.number().min(0)),
  deadlineMultiplier: z.number().positive(),
  starThresholds: z
    .tuple([nonNegativeInt, nonNegativeInt, nonNegativeInt])
    .refine(([one, two, three]) => one < two && two < three, "Star thresholds must ascend."),
  plateCount: nonNegativeInt,
  bowlCount: nonNegativeInt,
  extraStations: z.array(TileOverrideSchema),
});

// ---------------------------------------------------------------- snapshot parts

export interface PlayerSnap {
  slot: number;
  /** Centi-tiles: whole ones, but unrounded in the receiving player's own entry. */
  x: number;
  y: number;
  /** 0–255 = 0–360°. */
  facing: number;
  /** Bit field, see PLAYER_FLAG. */
  flags: number;
  /** Only in the receiving player's own entry: velocity in centi-tiles/s, unrounded. */
  vx?: number;
  vy?: number;
  /** Only in the receiving player's own entry: dash time left and cooldown left, in ticks. */
  dashT?: number;
  dashCd?: number;
}
export const PlayerSnapSchema: z.ZodType<PlayerSnap> = z.object({
  slot: slotNumber,
  x: z.number(),
  y: z.number(),
  facing: int.min(0).max(255),
  flags: nonNegativeInt,
  vx: z.number().optional(),
  vy: z.number().optional(),
  dashT: nonNegativeInt.optional(),
  dashCd: nonNegativeInt.optional(),
});

/** Where an item is. Every item has exactly one location. */
export type ItemLoc =
  | { t: "held"; slot: number }
  | { t: "station"; id: number }
  | { t: "in"; item: number; index: number }
  | { t: "floor"; x: number; y: number }
  | { t: "fly"; x: number; y: number; dx: number; dy: number };
export const ItemLocSchema: z.ZodType<ItemLoc> = z.discriminatedUnion("t", [
  z.object({ t: z.literal("held"), slot: slotNumber }),
  z.object({ t: z.literal("station"), id: nonNegativeInt }),
  z.object({ t: z.literal("in"), item: nonNegativeInt, index: nonNegativeInt }),
  z.object({ t: z.literal("floor"), x: int, y: int }),
  z.object({ t: z.literal("fly"), x: int, y: int, dx: int, dy: int }),
]);

export interface ItemSnap {
  id: number;
  /** Ingredient or equipment id, e.g. "pork", "pot", "plate". */
  def: string;
  state?: IngredientState;
  method?: CookingMethod;
  /** 0–100, current step. */
  progress?: number;
  /** 0–100 toward burnt (0 when not at risk). */
  burn?: number;
  /** Only for the carried or placed dirty stack. */
  stack?: { plates: number; bowls: number };
  loc: ItemLoc;
}
export const ItemSnapSchema: z.ZodType<ItemSnap> = z.object({
  id: nonNegativeInt,
  def: z.string().min(1),
  state: z.enum(INGREDIENT_STATES).optional(),
  method: z.enum(COOKING_METHODS).optional(),
  progress: percent.optional(),
  burn: percent.optional(),
  stack: z.object({ plates: nonNegativeInt, bowls: nonNegativeInt }).optional(),
  loc: ItemLocSchema,
});

export interface StationSnap {
  id: number;
  onFire?: boolean;
  /** The station's work progress, 0–100; for a station on fire, the extinguishing progress. */
  progress?: number;
  /** Clean count on a plate stack or dish rack; dirty count on a sink or dirty return. */
  plates?: number;
  /** Same, for bowls. */
  bowls?: number;
}
export const StationSnapSchema: z.ZodType<StationSnap> = z.object({
  id: nonNegativeInt,
  onFire: z.boolean().optional(),
  progress: percent.optional(),
  plates: nonNegativeInt.optional(),
  bowls: nonNegativeInt.optional(),
});

export interface OrderSnap {
  id: number;
  recipeId: string;
  /** Seconds. */
  timeLeft: number;
  /** Seconds, for the bar. */
  duration: number;
}
export const OrderSnapSchema: z.ZodType<OrderSnap> = z.object({
  id: nonNegativeInt,
  recipeId: z.string().min(1),
  timeLeft: z.number().min(0),
  duration: z.number().positive(),
});

/** The most embers, and the most burning tiles, one EnvSnap can carry. */
const ENV_LIST_MAX = 40;

/** One environment mechanic's state (Snapshot.env), sent when it changed. */
export interface EnvSnap {
  /** Mechanic id, e.g. "gangplank". */
  id: string;
  /**
   * Mechanic-specific. gangplank: 0 = extended, 1 = retracted. eruption: 0 = calm, 1 = rumble,
   * 2 = embers falling. walkers, cars and turning-planks: always 0.
   */
  phase: number;
  /** Tick at which this phase began. */
  since: number;
  /** Eruption only: embers in the air, [x, y, tick at which it lands], in landing order. */
  embers?: [number, number, number][];
  /** Eruption only: burning floor tiles, [x, y, extinguishing progress 0-100], row by row. */
  fires?: [number, number, number][];
}
export const EnvSnapSchema: z.ZodType<EnvSnap> = z.object({
  id: z.string().min(1),
  phase: nonNegativeInt,
  since: nonNegativeInt,
  embers: z
    .array(z.tuple([nonNegativeInt, nonNegativeInt, nonNegativeInt]))
    .max(ENV_LIST_MAX)
    .optional(),
  fires: z
    .array(z.tuple([nonNegativeInt, nonNegativeInt, nonNegativeInt.max(100)]))
    .max(ENV_LIST_MAX)
    .optional(),
});

// ---------------------------------------------------------------- snapshot

export interface Snapshot {
  tick: number;
  /** true = keyframe: replace everything. */
  full: boolean;
  /** Last input seq processed for THIS client. */
  ack: number;
  /** Seconds, rounded to 0.1. */
  timeLeft: number;
  score: number;
  combo: number;
  /** Present players only, in slot order. */
  players: PlayerSnap[];
  /** Changed or new items (all items if full). */
  items?: ItemSnap[];
  removedItems?: number[];
  /** Changed stations (all if full). */
  stations?: StationSnap[];
  /** Present when the order list changed (or full). */
  orders?: OrderSnap[];
  /** Dynamic level mechanics, when changed. */
  env?: EnvSnap[];
}
export const SnapshotSchema: z.ZodType<Snapshot> = z.object({
  tick: nonNegativeInt,
  full: z.boolean(),
  ack: nonNegativeInt,
  timeLeft: z.number().min(0),
  score: nonNegativeInt,
  combo: int.min(1).max(4),
  players: z.array(PlayerSnapSchema).max(4),
  items: z.array(ItemSnapSchema).optional(),
  removedItems: z.array(nonNegativeInt).optional(),
  stations: z.array(StationSnapSchema).optional(),
  orders: z.array(OrderSnapSchema).optional(),
  env: z.array(EnvSnapSchema).optional(),
});

// ---------------------------------------------------------------- match start

export interface MatchStartPlayer {
  userId: string;
  slot: number;
  chefId: string;
  displayName: string;
}
export const MatchStartPlayerSchema: z.ZodType<MatchStartPlayer> = z.object({
  userId: uuidSchema,
  slot: slotNumber,
  chefId: chefIdSchema,
  displayName: savedDisplayNameSchema,
});

export interface MatchStart {
  matchId: string;
  levelId: string;
  seed: number;
  playerCount: PlayerCount;
  /** The locked-in profile for this match. */
  profile: DifficultyProfile;
  players: MatchStartPlayer[];
  /** Server clock in ms, for the clock offset. */
  serverTime: number;
  /** Tick when play begins (after the countdown). */
  startsAtTick: number;
  /** Full initial state. */
  keyframe: Snapshot;
}
export const MatchStartSchema: z.ZodType<MatchStart> = z.object({
  matchId: uuidSchema,
  levelId: levelIdSchema,
  seed: int.min(0).max(0xffffffff),
  playerCount: z.literal(PLAYER_COUNTS),
  profile: DifficultyProfileSchema,
  players: z.array(MatchStartPlayerSchema).min(1).max(4),
  serverTime: z.number().min(0),
  startsAtTick: nonNegativeInt,
  keyframe: SnapshotSchema,
});

// ---------------------------------------------------------------- game events

export type GameEvent =
  | { e: "orderNew"; id: number; recipeId: string }
  | {
      e: "orderServed";
      id: number;
      slot: number;
      base: number;
      tip: number;
      combo: number;
      total: number;
    }
  | { e: "orderExpired"; id: number; penalty: number }
  | { e: "dishRejected"; slot: number }
  | { e: "chopDone" | "cookDone"; itemId: number }
  /** The sink that finished washing a dish (contracts.md §1, O-2). */
  | { e: "washDone"; stationId: number }
  | { e: "burnWarning" | "burnt"; itemId: number }
  | { e: "fireStart" | "fireOut"; stationId: number }
  | { e: "pickup" | "place" | "throw" | "catch" | "trash"; slot: number; itemId: number }
  | { e: "interactRejected"; slot: number; reason: string }
  | { e: "countdown"; n: 3 | 2 | 1 | 0 }
  | { e: "playerLeft" | "playerBack"; slot: number }
  /** A car hit the chef at (x, y), in centi-tiles. */
  | { e: "knockedOut"; slot: number; x: number; y: number }
  /** A knocked-out chef stands at its spawn again. */
  | { e: "chefBack"; slot: number }
  | { e: "rumble" }
  /** The tile the ember fell on. */
  | { e: "emberLanded"; x: number; y: number }
  /** A floor fire went out on the tile (x, y): sprayed, or alone. */
  | { e: "floorFireOut"; x: number; y: number; sprayed: boolean };
export const GameEventSchema: z.ZodType<GameEvent> = z.discriminatedUnion("e", [
  z.object({ e: z.literal("orderNew"), id: nonNegativeInt, recipeId: z.string().min(1) }),
  z.object({
    e: z.literal("orderServed"),
    id: nonNegativeInt,
    slot: slotNumber,
    base: nonNegativeInt,
    tip: nonNegativeInt,
    combo: int.min(1).max(4),
    total: nonNegativeInt,
  }),
  z.object({ e: z.literal("orderExpired"), id: nonNegativeInt, penalty: nonNegativeInt }),
  z.object({ e: z.literal("dishRejected"), slot: slotNumber }),
  z.object({ e: z.enum(["chopDone", "cookDone"]), itemId: nonNegativeInt }),
  z.object({ e: z.literal("washDone"), stationId: nonNegativeInt }),
  z.object({ e: z.enum(["burnWarning", "burnt"]), itemId: nonNegativeInt }),
  z.object({ e: z.enum(["fireStart", "fireOut"]), stationId: nonNegativeInt }),
  z.object({
    e: z.enum(["pickup", "place", "throw", "catch", "trash"]),
    slot: slotNumber,
    itemId: nonNegativeInt,
  }),
  z.object({ e: z.literal("interactRejected"), slot: slotNumber, reason: z.string().min(1) }),
  z.object({ e: z.literal("countdown"), n: z.literal([3, 2, 1, 0]) }),
  z.object({ e: z.enum(["playerLeft", "playerBack"]), slot: slotNumber }),
  z.object({ e: z.literal("knockedOut"), slot: slotNumber, x: int, y: int }),
  z.object({ e: z.literal("chefBack"), slot: slotNumber }),
  z.object({ e: z.literal("rumble") }),
  z.object({ e: z.literal("emberLanded"), x: nonNegativeInt, y: nonNegativeInt }),
  z.object({
    e: z.literal("floorFireOut"),
    x: nonNegativeInt,
    y: nonNegativeInt,
    sprayed: z.boolean(),
  }),
]);
export const GameEventListSchema: z.ZodType<GameEvent[]> = z.array(GameEventSchema);

// ---------------------------------------------------------------- result

/** Per-player statistics for one match (stored in MatchParticipant). */
export interface PlayerMatchStats {
  ordersDelivered: number;
  itemsChopped: number;
  itemsCooked: number;
  dishesWashed: number;
  itemsThrown: number;
}
export const PlayerMatchStatsSchema: z.ZodType<PlayerMatchStats> = z.object({
  ordersDelivered: nonNegativeInt,
  itemsChopped: nonNegativeInt,
  itemsCooked: nonNegativeInt,
  dishesWashed: nonNegativeInt,
  itemsThrown: nonNegativeInt,
});

export interface MatchResult {
  matchId: string;
  levelId: string;
  playerCount: number;
  score: number;
  stars: Stars;
  starThresholds: [number, number, number];
  ordersCompleted: number;
  ordersFailed: number;
  tipsTotal: number;
  bestCombo: number;
  /** Everyone who started, also those who left: their names are only here once they are gone. */
  players: {
    userId: string;
    slot: number;
    chefId: string;
    displayName: string;
    stats: PlayerMatchStats;
  }[];
}
export const MatchResultSchema: z.ZodType<MatchResult> = z.object({
  matchId: uuidSchema,
  levelId: levelIdSchema,
  playerCount: int.min(MIN_PLAYERS).max(MAX_PLAYERS),
  score: nonNegativeInt,
  stars: StarsSchema,
  starThresholds: z.tuple([nonNegativeInt, nonNegativeInt, nonNegativeInt]),
  ordersCompleted: nonNegativeInt,
  ordersFailed: nonNegativeInt,
  tipsTotal: nonNegativeInt,
  bestCombo: int.min(1).max(4),
  players: z
    .array(
      z.object({
        userId: uuidSchema,
        slot: slotNumber,
        chefId: chefIdSchema,
        displayName: savedDisplayNameSchema,
        stats: PlayerMatchStatsSchema,
      }),
    )
    .min(1)
    .max(4),
});

/**
 * `match:saved`: the result is in the database. `personalBests` is keyed by user id. `openedStages`
 * holds the stages this match opened for the player it is sent to, often none.
 */
export interface MatchSaved {
  matchId: string;
  personalBests: Record<string, boolean>;
  openedStages: string[];
}
export const MatchSavedSchema: z.ZodType<MatchSaved> = z.object({
  matchId: uuidSchema,
  personalBests: z.record(uuidSchema, z.boolean()),
  openedStages: z.array(levelIdSchema),
});

// ---------------------------------------------------------------- input

/** One client tick of input. The client never sends positions, item ids or targets. */
export interface InputMsg {
  /** The client's tick number: increases by exactly 1 per message. */
  seq: number;
  /** Move vector, −1…1 per axis (the server clamps the length to 1). */
  mx: number;
  my: number;
  /** Dash pressed during this tick. */
  dash?: true;
  /** E pressed during this tick. */
  interact?: true;
  /** Q pressed during this tick. */
  throw?: true;
  /** Space held during this tick. */
  prep: boolean;
}
const axis = z.number().min(-1).max(1);
export const InputMsgSchema: z.ZodType<InputMsg> = z.object({
  seq: nonNegativeInt,
  mx: axis,
  my: axis,
  dash: z.literal(true).optional(),
  interact: z.literal(true).optional(),
  throw: z.literal(true).optional(),
  prep: z.boolean(),
});

// ---------------------------------------------------------------- event maps

/** Match events the server sends. */
export interface MatchServerEvents {
  "match:start": (payload: MatchStart) => void;
  "match:snap": (payload: Snapshot) => void;
  "match:events": (payload: GameEvent[]) => void;
  "match:end": (payload: MatchResult) => void;
  "match:saved": (payload: MatchSaved) => void;
}

/** Match events the client sends. `match:input` has no ack. */
export interface MatchClientEvents {
  "match:input": (payload: InputMsg) => void;
}

/** The zod schema for each match event payload, by event name. */
export const matchServerPayloadSchemas = {
  "match:start": MatchStartSchema,
  "match:snap": SnapshotSchema,
  "match:events": GameEventListSchema,
  "match:end": MatchResultSchema,
  "match:saved": MatchSavedSchema,
} as const;

export const matchClientPayloadSchemas = {
  "match:input": InputMsgSchema,
} as const;
