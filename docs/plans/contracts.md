# Cross-package contracts

Reference for every track. It is not a task list. Binding: every exported name, signature, field name, unit, and the rules in §5. How a function works inside is up to the track that owns it, unless a rule here says otherwise.

If this file and a spec document disagree, the decision is recorded in §8 (Open points). This file applies until the orchestrator rules.

Conventions used below:
- Code blocks are labelled with the file they belong to. Function declarations are **signatures only**. Implementations belong to the owning track.
- Every id is the exact string from `id-registry.md`.
- Data is in seconds. The simulation counts **ticks** (1/60 s). The conversion is always `ticks(s) = Math.round(s * 60)`.
- "Tile" means grid coordinates, `x` to the right and `y` down, as in the ASCII maps (§5.3).

---

## 1. Additions to `@kc/shared`

`network-protocol.md` §4 is used exactly as written, with these additions. `MatchStart` and `MatchResult` reference `DifficultyProfile`, `EnvSnap` and `PlayerMatchStats`, but §4 never defines them, so they are defined here. One `GameEvent` member is changed; see Open point O-2. `@kc/shared` cannot import `@kc/game-content`, because content depends on shared. That is why `DifficultyProfile` lives in shared and content re-exports it.

```ts
// packages/shared/src/protocol/match.ts — ADDITIONS (all other types exactly as network-protocol.md §4)

/** Locked-in difficulty for one player count (game-design §8). Plain JSON. */
export interface DifficultyProfile {
  orderInterval: number;                      // seconds between scheduled orders
  maxActiveOrders: number;                    // integer ≥ 1
  recipeWeights: Record<string, number>;      // recipeId → weight ≥ 0; keys are exactly the level's menu
  deadlineMultiplier: number;                 // scales RecipeDef.deadlineSeconds
  starThresholds: [number, number, number];   // ascending scores for 1, 2 and 3 stars
  plateCount: number;                         // clean plates at start (0 when no menu dish uses a plate)
  bowlCount: number;                          // clean bowls at start (0 when no menu dish uses a bowl)
  extraStations: TileOverride[];              // the complete list for this player count (not cumulative)
}

/** Replaces the map symbol at (x, y) before the grid is parsed. */
export interface TileOverride {
  x: number;       // column, 0-based
  y: number;       // row, 0-based
  symbol: string;  // a station symbol from MAP_SYMBOLS, or a crate letter defined in the level's legend
}

/** One environment mechanic's state (Snapshot.env). Changes only when the phase changes. */
export interface EnvSnap {
  id: string;     // mechanic id, e.g. "gangplank"
  phase: number;  // mechanic-specific. gangplank: 0 = extended, 1 = retracted
  since: number;  // tick at which this phase began
}

/** Per-player statistics (MatchResult.players[].stats). Names match MatchParticipant columns. */
export interface PlayerMatchStats {
  ordersDelivered: number;
  itemsChopped: number;
  itemsCooked: number;
  dishesWashed: number;
  itemsThrown: number;
}

/** Bits of PlayerSnap.flags. */
export const PLAYER_FLAG = {
  moving: 1 << 0,     // |velocity| ≥ 0.1 tiles/s
  dashing: 1 << 1,    // dash ticks left > 0
  chopping: 1 << 2,   // chopped this tick
  washing: 1 << 3,    // washed this tick
  spraying: 1 << 4,   // Space held while holding the extinguisher
  connected: 1 << 5,
} as const;

// CHANGED member of the GameEvent union (Open point O-2). Washing works on counts, so there is no item id:
//   was: | { e: "chopDone" | "cookDone" | "washDone"; itemId: number }
//   now: | { e: "chopDone" | "cookDone"; itemId: number }
//        | { e: "washDone"; stationId: number }      // the sink
```

```ts
// packages/shared/src/constants.ts — ADDITIONS
export const TICK_RATE = 60;                 // simulation ticks per second, server and client
export const SNAPSHOT_EVERY_TICKS = 3;       // 20 Hz
export const KEYFRAME_EVERY_TICKS = 300;     // 5 s
export const INPUT_QUEUE_MAX = 12;           // inputs waiting per player; the oldest are dropped beyond this
export const INPUT_CREDITS_MAX = 12;         // input budget bank
export const INPUT_MAX_PER_TICK = 2;
export const INPUT_CATCHUP_THRESHOLD = 3;    // a 2nd input is taken in a tick when at least this many were waiting
export const INPUT_STALE_TICKS = 15;         // 250 ms without any input → move and prep become zero
```

What some fixed wire fields mean, where `network-protocol.md` leaves it open:
- `ItemLoc { t: "floor" }`: `x`, `y` are the **centre of the tile** in centi-tiles (`tx * 100 + 50`).
- `ItemLoc { t: "fly" }`: `dx`, `dy` are the velocity in centi-tiles per second (`Math.round(dir * 800)`).
- `ItemLoc { t: "in" }`: `index` is the position in the container's or cookware's content list (0-based, in the order things were added).
- `StationSnap.progress`: washing progress on a sink, **and** extinguishing progress on a burning station (O-3).
- `ItemSnap.def` is one of: an ingredient id, `pot`, `pan`, `steamer`, `plate`, `bowl`, `extinguisher`, `dirty-stack`.
- `GameEvent { e: "interactRejected" }.reason` is a `RejectReason` (§3.9).

---

## 2. `@kc/game-content`

All content is plain JSON-serialisable data: no functions, `Map`s or class instances inside the definitions. Zod schemas sit in `schema.ts` next to the types. If the types are produced with `z.infer`, the result must be identical to the types below. Treat every exported value as immutable.

### 2.1 Schema

```ts
// packages/game-content/src/schema.ts
import type { DifficultyProfile, TileOverride } from "@kc/shared";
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
  | "counter" | "crate" | "board" | "stove" | "grill" | "sink"
  | "plate-stack" | "bowl-stack" | "dirty-return" | "serving-window" | "trash";
export type TileType = "floor" | "wall" | "water" | "gangplank";
export type EnvMechanicId = "gangplank";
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
  nameKey: string;          // "ingredient.<id>"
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
  nameKey: string;          // "cookware.<id>"  (new i18n id, §9)
  method: CookMethod;       // pot: boil, pan: fry, steamer: steam
  capacity: number;         // pot: 4, pan: 1, steamer: 2
}

export interface ContainerDef {
  id: ContainerKind;
  nameKey: string;          // "container.<id>" (new i18n id, §9)
  stack: "plate-stack" | "bowl-stack";
}

// ---- stations ------------------------------------------------------------
export interface StationTypeDef {
  type: StationType;
  nameKey: string;          // "station.<type>"
  /** Holds at most one item on top: counter, crate, board, stove, grill. */
  holdsItem: boolean;
  /** Can catch fire: counter, board, stove, grill. */
  flammable: boolean;
}

/** How one map character becomes a tile and, possibly, a station (§2.2). */
export type MapSymbolDef =
  | { kind: "tile"; tile: TileType }                      // '#', '.', '~', '='
  | { kind: "spawn"; spawnIndex: 0 | 1 | 2 | 3 }          // '1'..'4': a floor tile that is also a spawn
  | {
      kind: "station";
      station: Exclude<StationType, "crate">;             // crates come from lowercase letters
      cookware?: CookwareId;                              // 'U', 'F', 'M'
      extinguisher?: true;                                // 'X'
    };

// ---- recipes -------------------------------------------------------------
export interface RecipeComponent {
  ingredient: IngredientId;
  state: "raw" | "chopped" | "cooked";
  /** Required cooking method. Recipes give it for every "cooked" component and leave it out otherwise. */
  method?: CookMethod;
}

export interface RecipeDef {
  id: RecipeId;
  nameKey: string;              // "recipe.<id>"
  icon: string;                 // model key of the finished dish: "dish:<id>"
  container: ContainerKind;
  components: RecipeComponent[];  // a multiset: the order carries no meaning
  baseScore: number;
  deadlineSeconds: number;      // before deadlineMultiplier
  difficulty: 1 | 2 | 3;
  stations: StationType[];      // station types needed, e.g. ["crate", "board", "grill", "plate-stack", "serving-window"]
  cookware: CookwareId[];       // cookware needed (deduplicated), e.g. ["pot", "pan"]
}

// ---- chefs ---------------------------------------------------------------
export type HatStyle = "tall" | "puffy" | "bandana" | "beret" | "tall-leaf" | "headband";
export type FaceStyle = "round-eyes" | "sleepy-eyes" | "big-smile" | "freckles" | "glasses" | "rosy-cheeks";

export interface ChefDef {
  id: ChefId;
  nameKey: string;          // "chef.<id>"
  uniformColor: string;     // "#rrggbb"
  hat: HatStyle;
  face: FaceStyle;
}

export interface SlotColorDef {
  id: SlotColorId;
  slot: 0 | 1 | 2 | 3;
  color: string;            // "#rrggbb"
}

// ---- environment mechanics (one union member per mechanic) ---------------
export interface GangplankDef {
  id: "gangplank";
  extendedSeconds: number;  // 10
  retractedSeconds: number; // 8
  startsExtended: boolean;  // true
}
export type EnvMechanicDef = GangplankDef;

// ---- levels --------------------------------------------------------------
export interface LevelDef {
  id: LevelId;
  nameKey: string;                          // "level.<id>"
  /** ASCII rows, top to bottom. All rows have the same length. Symbols are listed in §2.2. */
  grid: string[];
  /** Crate legend: lowercase letter → ingredient. Every lowercase letter in grid or extraStations is a key here. */
  crates: Record<string, IngredientId>;
  menu: RecipeId[];
  durationSeconds: number;                  // 240, 270, 300
  profiles: { "2": DifficultyProfile; "3": DifficultyProfile; "4": DifficultyProfile };
  environment: EnvMechanicDef[];            // at most one entry per mechanic id
  testOnly: boolean;                        // true only for "test-kitchen"
}

// ---- tuning --------------------------------------------------------------
export interface Tuning {
  // movement (game-design §2)
  chefRadius: number;               // 0.35 tiles
  walkSpeed: number;                // 4.2 tiles/s
  acceleration: number;             // 40 tiles/s², used both to speed up and to slow down
  dashSpeed: number;                // 11 tiles/s
  dashSeconds: number;              // 0.15  → 9 ticks
  dashCooldownSeconds: number;      // 0.6   → 36 ticks, counted from the tick the dash starts
  chefPushFraction: number;         // 0.5: share of the overlap between two chefs removed each tick
  // targeting (game-design §2)
  targetRange: number;              // 1.1 tiles, from chef centre to tile centre
  targetHalfAngleDeg: number;       // 60: the largest angle allowed between facing and the direction to the target
  dropReach: number;                // 0.75: the floor tile "in front" contains centre + facing × dropReach
  extinguisherRange: number;        // 2.0 tiles
  // throwing (game-design §5)
  throwSpeed: number;               // 8 tiles/s
  throwRange: number;               // 5 tiles
  catchRadius: number;              // 0.5 tiles, from catcher centre to item
  // heat and fire (game-design §3, §4)
  burnWarnSeconds: number;          // 4
  burnSeconds: number;              // 8
  igniteSeconds: number;            // 6, counted after burnSeconds, while on heat
  fireSpreadSeconds: number;        // 10
  extinguishSeconds: number;        // 1.5
  // dishes and equipment (game-design §4)
  dirtyReturnSeconds: number;       // 7
  washSeconds: number;              // 2.5 per dish
  equipmentRespawnSeconds: number;  // 3
  // match flow (game-design §7, network-protocol §3–4)
  countdownSeconds: number;         // 3
  secondOrderDelaySeconds: number;  // 3
  repeatRecipeWeightFactor: number; // 0.35: weight multiplier for the recipe that was drawn last
  disconnectDropSeconds: number;    // 3
  // scoring (game-design §7)
  tipHigh: number;                  // 12 (more than 2/3 of the time left)
  tipMid: number;                   // 8  (more than 1/3 left)
  tipLow: number;                   // 4
  maxCombo: number;                 // 4
  expiryPenalty: number;            // 10
}
```

### 2.2 Map symbols and how they become stations

```ts
// packages/game-content/src/stations.ts
import type { MapSymbolDef, StationType, StationTypeDef } from "./schema";
/** Every non-lowercase symbol. A lowercase a–z is a crate whose ingredient is LevelDef.crates[letter]. */
export const MAP_SYMBOLS: Readonly<Record<string, MapSymbolDef>>;
export const STATION_TYPES: Readonly<Record<StationType, StationTypeDef>>;
```

| Symbol | Tile | Station instance | Created with it at match start |
|---|---|---|---|
| `#` | wall | — | — |
| `.` | floor | — | — |
| `~` | water | — | — |
| `=` | gangplank | — | — (a dynamic tile of the `gangplank` mechanic) |
| `1`–`4` | floor | — | spawn `spawnIndex` 0–3 |
| `C` | floor | `counter` | — |
| `X` | floor | `counter` | one `extinguisher` item on it, `home` = this station |
| `B` | floor | `board` | — |
| `U` / `F` / `M` | floor | `stove` | one `pot` / `pan` / `steamer` on it, `home` = this station |
| `S` | floor | `stove` | — |
| `G` | floor | `grill` | — |
| `K` | floor | `sink` | — |
| `P` | floor | `plate-stack` | clean plates (see `createMatch`) |
| `W` | floor | `bowl-stack` | clean bowls |
| `D` | floor | `dirty-return` | — |
| `O` | floor | `serving-window` | — |
| `T` | floor | `trash` | — |
| `a`–`z` | floor | `crate`, `crateIngredient = crates[letter]` | — |

The parsing order inside `loadLevel` is binding, because station ids depend on it:
1. Copy `grid`. For each `TileOverride` in `profiles[String(playerCount)].extraStations`, replace the character at `(x, y)`. The target must already be a station symbol (uppercase station or crate letter). The replacement must be a station symbol or a crate letter from `crates`.
2. Scan rows top to bottom (`y` ascending), each row left to right (`x` ascending). Every station character gets the next station id, starting at **1**.
3. Every station blocks movement. Its tile type is `floor`.

### 2.3 Tuning values

```ts
// packages/game-content/src/tuning.ts
import type { Tuning } from "./schema";
export const TUNING: Readonly<Tuning>;   // the values in the Tuning comments above
```

### 2.4 Model keys (shared by the renderer and web)

```ts
// packages/game-content/src/modelKeys.ts
import type { ChefId, CookMethod, CookwareId, ContainerKind, ItemState, RecipeId, StationType, TileType, LevelId, IngredientId } from "./schema";
export function chefModelKey(id: ChefId): string;                                   // "chef:tomato"
/** Most specific first: ["ingredient:egg:cooked:fry", "ingredient:egg:cooked"]. A method key is only added for cooked/burnt with a method. */
export function ingredientModelKeys(id: IngredientId, state: ItemState, method: CookMethod | null): string[];
export function cookwareModelKey(id: CookwareId): string;                           // "cookware:pot"
export function containerModelKey(id: ContainerKind, dirty: boolean): string;       // "container:plate" / "container:plate:dirty"
export function equipmentModelKey(id: "extinguisher" | "dirty-stack"): string;      // "item:extinguisher"
export function dishModelKey(id: RecipeId): string;                                 // "dish:banh-mi"
export function stationModelKey(type: StationType): string;                         // "station:stove"
export function tileModelKey(type: TileType): string;                               // "tile:water"
export function envModelKey(id: LevelId): string;                                   // "env:night-market"
/** Every key the content can ask for, without the optional method-specific keys. Used by the renderer's completeness test. */
export function requiredModelKeys(): string[];
```

### 2.5 Public API

```ts
// packages/game-content/src/index.ts
export * from "./schema";
export { MAP_SYMBOLS, STATION_TYPES } from "./stations";
export { TUNING } from "./tuning";
export * from "./modelKeys";
import type { LevelDef, RecipeDef, IngredientDef, CookwareDef, ContainerDef, ChefDef, SlotColorDef,
  CookwareId, ContainerKind, ItemKind, ItemState, ProcessVia, Transition } from "./schema";

export function getLevel(id: string): LevelDef;            // throws Error("unknown level: <id>"); also returns test-kitchen
export function hasLevel(id: string): boolean;
/** Levels for the map picker, in display order. test-kitchen only with { includeTest: true } (O-6). */
export function listLevels(opts?: { includeTest?: boolean }): LevelDef[];
export function getRecipe(id: string): RecipeDef;          // throws on an unknown id
export function listRecipes(): RecipeDef[];
export function getIngredient(id: string): IngredientDef;  // throws on an unknown id
export function listIngredients(): IngredientDef[];
export function getCookware(id: CookwareId): CookwareDef;
export function getContainer(id: ContainerKind): ContainerDef;
export function getChef(id: string): ChefDef;              // throws on an unknown id
export function isChefId(id: string): boolean;
export const CHEFS: readonly ChefDef[];                    // registry order: tomato, basil, blueberry, mango, taro, peach
export const SLOT_COLORS: readonly SlotColorDef[];         // index = slot
/** Kind of an ItemSnap.def / Item.def string. Throws on an unknown def. */
export function itemKindOf(def: string): ItemKind;
/** The transition for (current state, via), if any. */
export function findTransition(ing: IngredientDef, from: ItemState, via: ProcessVia): Transition | undefined;
```

### 2.6 Data invariants (content tests must check them)
- Each grid is rectangular and its border is `#` or `~`. Every character is in `MAP_SYMBOLS` or is a lowercase letter defined in `crates`.
- Spawns `1`–`4` each appear exactly once, on tiles that end up as floor. Every walkable tile can be reached from some spawn, also when every `=` is treated as water.
- A level with an `=` has the `gangplank` mechanic, and a level with the mechanic has at least one `=`.
- `recipeWeights` keys are exactly `menu`. `starThresholds` are ascending. `plateCount > 0` if a menu recipe uses a plate, and `bowlCount > 0` if one uses a bowl.
- `extraStations` follow §2.2 step 1.
- After overrides, at every player count, the level has: a `plate-stack` if any menu recipe uses a plate, and a `bowl-stack` if any uses a bowl; and at least one `sink`, `dirty-return`, `serving-window` and `trash`.
- **Completability:** for each menu recipe and component, the level has a crate of that ingredient and a sequence of transitions from `raw` to the required state. Each step must have its station: a `board` for chop; for a cook method, a `grill` (grill) or a stove that starts with cookware of that method (`U`/`F`/`M`). Also, the set of `cooked` components that use the same cookware type fits that cookware's capacity × the number of such stoves.
- Every `RecipeComponent.ingredient` exists. Every cooked component has a `method` for which the ingredient has a transition.

---

## 3. `@kc/game-core`

Pure, deterministic TypeScript. It imports only `@kc/shared` and `@kc/game-content`. It never uses `Math.random`, `Date`, timers, `process` or DOM. All randomness goes through the `Rng` in `MatchState`, and it is consumed only at the points listed in §5.6. Iterate in a fixed order: players by slot, stations by id, items by id (ids are allocated in increasing order, so `Map` insertion order is id order), orders oldest first.

### 3.1 Module layout and dependencies

```
rng/          ← nothing
level/        ← physics (CollisionWorld type and builders), game-content
physics/      ← game-content (TUNING)
difficulty/   ← game-content
recipes/      ← game-content
items/        ← level
processing/   ← items, level, recipes
scoring/      ← nothing
orders/       ← recipes, scoring, items, processing (scheduleDirtyReturn), rng
interaction/  ← items, processing, recipes, orders (tryServe), physics (facingVector)
environment/  ← physics, items, level
match/        ← all of the above
snapshot/     ← match, items, environment
```
Type-only imports between modules are allowed in any direction. Runtime calls follow the arrows.

### 3.2 `rng/`

```ts
// packages/game-core/src/rng/index.ts
export interface Rng {
  /** Uniform float in [0, 1). mulberry32. */
  next(): number;
  /** Uniform integer in [0, n). Exactly one next() call: Math.floor(next() * n). */
  int(n: number): number;
}
export function createRng(seed: number): Rng;   // seed is taken as uint32 (seed >>> 0)
```

### 3.3 `level/`

```ts
// packages/game-core/src/level/index.ts
import type { LevelDef, StationType, TileType, IngredientId, CookwareId, EnvMechanicId } from "@kc/game-content";
import type { CollisionWorld } from "../physics";

export interface TilePos { x: number; y: number }

export interface FireState {
  spreadTicks: number;   // ticks since ignition or the last spread attempt
  sprayTicks: number;    // extinguisher work on this fire (kept while not spraying)
}

export interface StationInstance {
  id: number;                          // 1-based, §2.2
  type: StationType;
  x: number;                           // tile
  y: number;
  symbol: string;                      // map character after overrides
  crateIngredient: IngredientId | null;  // crates only
  itemId: number | null;               // the one item on top (holdsItem types). Index maintained only by items/
  clean: number;                       // plate-stack / bowl-stack: clean containers
  dirtyPlates: number;                 // sink, dirty-return
  dirtyBowls: number;                  // sink, dirty-return
  workTicks: number;                   // sink: washing work toward the next dish
  fire: FireState | null;              // null = not burning
}

export interface InitialEquipment { stationId: number; def: CookwareId | "extinguisher" }

export interface LevelRuntime {
  def: LevelDef;
  playerCount: 2 | 3 | 4;
  width: number;
  height: number;
  tiles: TileType[];                   // row-major y * width + x. Station and spawn tiles are "floor"
  stationIdAt: number[];               // row-major; 0 = no station
  stations: StationInstance[];         // stations[id - 1]
  spawns: TilePos[];                   // length 4; spawns[i] = tile of symbol String(i + 1)
  dynamicTiles: { pos: TilePos; mechanic: EnvMechanicId }[];   // row-major order
  initialEquipment: InitialEquipment[];                         // station id order
  world: CollisionWorld;               // solid map with dynamic tiles in their starting state
}

/** Pure. Applies the profile's extraStations for playerCount, then parses as in §2.2. Throws on an invalid grid. */
export function loadLevel(def: LevelDef, playerCount: 2 | 3 | 4): LevelRuntime;
export function stationAt(level: LevelRuntime, x: number, y: number): StationInstance | null;
/** Walkable now: floor/spawn, or a dynamic tile that is currently walkable. Reads level.world. Out of bounds is false. */
export function isWalkableTile(level: LevelRuntime, x: number, y: number): boolean;
```

### 3.4 `physics/` (also run by the web client for prediction)

```ts
// packages/game-core/src/physics/index.ts
import type { PlayerSnap, InputMsg } from "@kc/shared";

export const TICK_DT: number;   // 1 / 60

export interface ChefBody {
  x: number;                 // centre, tiles (float)
  y: number;
  vx: number;                // tiles/s
  vy: number;
  facing: number;            // integer 0–255, §5.3. Stored quantised so a snapshot restores it exactly
  dashTicks: number;         // dash ticks left (0 = not dashing)
  dashCooldownTicks: number; // ticks until a new dash may start
}

export interface MoveInput {
  mx: number;                // already clamped: finite, length ≤ 1
  my: number;
  dash: boolean;
}

export interface CollisionWorld {
  readonly width: number;
  readonly height: number;
  /** 1 = blocks chefs, 0 = walkable. Row-major y * width + x. Everything outside the grid blocks. */
  readonly solid: Uint8Array;
}

/** InputMsg → MoveInput. A non-finite value becomes 0, and a vector longer than 1 is scaled to length 1. The server and the client use this same function. */
export function toMoveInput(msg: Pick<InputMsg, "mx" | "my" | "dash">): MoveInput;

/**
 * One tick of movement for one chef.
 * READS: body (all fields), input, world.width/height/solid, TUNING. Nothing else: no other chefs, items or match state.
 * WRITES: body.x, y, vx, vy, facing, dashTicks, dashCooldownTicks. Nothing else.
 * dt must be TICK_DT (throws otherwise).
 * Steps, in order:
 *  1. Dash start: if input.dash && dashTicks === 0 && dashCooldownTicks === 0, then dashTicks = 9 and
 *     dashCooldownTicks = 36. dir = the move vector normalised if non-zero, else facingVector(facing).
 *     v = dir × dashSpeed.
 *  2. Facing: if (mx, my) is non-zero, facing = quantizeFacing(mx, my).
 *  3. Velocity: if dashTicks > 0, v = normalise(v) × dashSpeed and dashTicks −= 1. Otherwise v moves toward
 *     (mx, my) × walkSpeed by at most acceleration × dt (vector step; snaps to the target when closer than that).
 *  4. If dashCooldownTicks > 0, it goes down by 1.
 *  5. x += vx·dt, y += vy·dt, then resolveTileCollision.
 * Uses only + − × ÷ and Math.sqrt on the hot path. Trig appears only in quantizeFacing and the facing lookup table.
 */
export function stepMovement(body: ChefBody, input: MoveInput, world: CollisionWorld, dt: number): void;

/** Pushes the circle (radius TUNING.chefRadius) out of every solid tile and removes the velocity component pointing into the contact. */
export function resolveTileCollision(body: ChefBody, world: CollisionWorld): void;
/** Server only (not predicted). Soft separation of overlapping chefs in array order, then resolveTileCollision for each. */
export function resolveChefPushes(bodies: ChefBody[], world: CollisionWorld): void;
/** Math.round(atan2(my, mx) × 128 / π), wrapped into 0–255. */
export function quantizeFacing(mx: number, my: number): number;
/** Unit vector for a facing byte, from a 256-entry table built once. */
export function facingVector(facing: number): { x: number; y: number };
export function setTileSolid(world: CollisionWorld, x: number, y: number, solid: boolean): void;
/** Builds the solid map: walls, water, stations and retracted dynamic tiles block. */
export function createCollisionWorld(width: number, height: number, solidAt: (x: number, y: number) => boolean): CollisionWorld;
/** Client reconciliation: the own PlayerSnap → ChefBody (centi-tiles → tiles; missing vx/vy/dashT/dashCd → 0). */
export function bodyFromSnap(snap: PlayerSnap): ChefBody;
```

### 3.5 `difficulty/`

```ts
// packages/game-core/src/difficulty/index.ts
import type { LevelDef, DifficultyProfile } from "@kc/game-content";
/** def.profiles[String(playerCount)]. */
export function selectProfile(def: LevelDef, playerCount: 2 | 3 | 4): DifficultyProfile;
```

### 3.6 `items/`

```ts
// packages/game-core/src/items/index.ts
import type { ItemKind, ItemState, CookMethod, ProcessVia } from "@kc/game-content";
import type { MatchState, Slot } from "../match";
import type { TilePos } from "../level";
import type { GameEvent } from "@kc/shared";

export interface DirtyCounts { plates: number; bowls: number }

/** Exactly one location per item. */
export type ItemLocation =
  | { kind: "held"; slot: Slot }
  | { kind: "onStation"; stationId: number }
  | { kind: "inContainer"; containerId: number }          // index = position in the parent's contents
  | { kind: "onFloor"; tx: number; ty: number }           // one item per floor tile, at the tile centre
  | {
      kind: "flying";
      x: number; y: number;                               // tiles (float)
      dirX: number; dirY: number;                         // unit vector = facingVector(thrower facing)
      travelled: number;                                  // tiles so far (≤ throwRange)
      thrower: Slot;
      lastFreeTile: TilePos | null;                       // last free walkable floor tile passed over
    };

export interface Item {
  id: number;
  kind: ItemKind;
  def: string;                       // ingredient id | CookwareId | ContainerKind | "extinguisher" | "dirty-stack"
  state: ItemState | null;           // ingredients only
  method: CookMethod | null;         // set when cooked by a method, kept when it later burns
  progressVia: ProcessVia | null;    // which transition progressTicks belongs to
  progressTicks: number;             // work done on that transition. Reset to 0 when state changes or via changes
  burnTicks: number;                 // vessels only (cookware, or an ingredient lying directly on a grill), §5.5
  contents: number[];                // cookware and containers: child item ids in insertion order
  dirty: DirtyCounts | null;         // dirty-stack only
  home: number | null;               // station id where equipment respawns. null for ingredients
  loc: ItemLocation;
  lastHandler: Slot | null;          // last slot that held, placed, added, poured, threw or caught it (stats)
}

export interface NewItem {
  kind: ItemKind;
  def: string;
  state?: ItemState;                 // ingredients: "raw" when it comes from a crate
  loc: ItemLocation;
  home?: number | null;
  dirty?: DirtyCounts;
  lastHandler?: Slot | null;
}

/** Allocates id = state.nextItemId++ and places the item. Throws if the location is occupied. */
export function createItem(state: MatchState, init: NewItem): Item;
/**
 * Atomic move: takes the item out of its old location and puts it in the new one, updating the indexes
 * (StationInstance.itemId, PlayerState.heldItemId, parent.contents). It either fully succeeds or throws
 * without changing anything. Callers check first; a throw is a bug.
 */
export function moveItem(state: MatchState, itemId: number, to: ItemLocation): void;
/** Removes the item and, recursively, its contents. Records every id for Snapshot.removedItems. */
export function destroyItem(state: MatchState, itemId: number): void;
export function getItem(state: MatchState, id: number): Item;                 // throws if missing
export function heldItem(state: MatchState, slot: Slot): Item | null;
export function stationItem(state: MatchState, stationId: number): Item | null;
export function floorItemAt(state: MatchState, tx: number, ty: number): Item | null;
export function contentsOf(state: MatchState, item: Item): Item[];
/** Walkable now, not a station, and no item lying there. Chefs standing there do not matter. */
export function isFreeFloorTile(state: MatchState, tx: number, ty: number): boolean;
/** BFS over walkable tiles from (tx, ty), neighbours in the order +x, +y, −x, −y. First free floor tile, or null. */
export function findFreeFloorTile(state: MatchState, tx: number, ty: number): TilePos | null;
/** Drops the held item of a slot onto findFreeFloorTile(chef tile). With no free tile, loseToWater. */
export function dropHeldNearChef(state: MatchState, slot: Slot, events: GameEvent[]): void;
/**
 * An item falls into water. An ingredient is destroyed. A container, cookware, the extinguisher or a dirty
 * stack is destroyed together with any contents, and a PendingRespawn is scheduled at its home
 * (equipmentRespawnSeconds later).
 */
export function loseToWater(state: MatchState, itemId: number): void;
/** Test helper: every invariant from §5.1 and §5.8. Returns the violations as text; an empty list means OK. */
export function checkInvariants(state: MatchState): string[];
```

### 3.7 `recipes/`

```ts
// packages/game-core/src/recipes/index.ts
import type { IngredientId, ItemState, CookMethod, ContainerKind, RecipeDef, RecipeComponent } from "@kc/game-content";
import type { Order } from "../orders";

/** One ingredient as recipes see it. method is null unless the ingredient was cooked by a method. */
export interface Component { ingredient: IngredientId; state: ItemState; method: CookMethod | null }
export interface Dish { container: ContainerKind; contents: Component[] }

/** Component of an ingredient item or view. null for anything that is not an ingredient. */
export function componentOf(item: { kind: string; def: string; state: ItemState | null; method: CookMethod | null }): Component | null;
/** ingredient and state equal, and (r.method === undefined || r.method === c.method). */
export function componentMatches(c: Component, r: RecipeComponent): boolean;
/** True if some menu recipe with this container has components that contain `contents` as a sub-multiset. Empty contents: true if any menu recipe uses the container. */
export function isValidPartial(contents: Component[], container: ContainerKind, menu: RecipeDef[]): boolean;
/** Same container, and a one-to-one matching between dish.contents and recipe.components. */
export function isExactDish(dish: Dish, recipe: RecipeDef): boolean;
/** The first (= oldest) order in openOrders whose recipe (getRecipe(order.recipeId)) is matched exactly. */
export function matchOrder(dish: Dish, openOrders: Order[]): Order | null;
```

### 3.8 `processing/`

```ts
// packages/game-core/src/processing/index.ts
import type { GameEvent } from "@kc/shared";
import type { ContainerKind } from "@kc/game-content";
import type { MatchState, Slot } from "../match";
import type { Item } from "../items";
import type { RejectReason } from "../interaction";

/** Board accepts it: an ingredient with a "chop" transition from its current state. */
export function canChop(item: Pick<Item, "kind" | "def" | "state">): boolean;
/** Grill accepts it: an ingredient with a "grill" transition from its current state. */
export function canGrill(item: Pick<Item, "kind" | "def" | "state">): boolean;
/** null = accepted. Checks in order: cookware contents not burnt ("burnt"), room left ("full"), transition (state, cookware method) exists ("cannot_process"). */
export function cookwareRejects(cookware: Pick<Item, "def">, contents: Pick<Item, "state">[], ingredient: Pick<Item, "kind" | "def" | "state">): RejectReason | null;

/** One tick of chopping at a board by `slot` (Space). Returns true if work was done. Emits chopDone when finished. */
export function workChop(state: MatchState, slot: Slot, stationId: number, events: GameEvent[]): boolean;
/** One tick of washing at a sink. When a dish finishes: plates first, then bowls; it goes to the lowest-id stack of its kind; emits washDone. */
export function workWash(state: MatchState, slot: Slot, stationId: number, events: GameEvent[]): boolean;
/** One tick of spraying a burning station. At extinguishSeconds the fire goes out (fireOut). */
export function workSpray(state: MatchState, slot: Slot, stationId: number, events: GameEvent[]): boolean;

/** Cooking progress, burn timers, warnings, burning and ignition for every stove and grill (station id order). */
export function tickHeat(state: MatchState, events: GameEvent[]): void;
/** Burning stations: burn their ingredients, advance spread timers, spread with the rng. */
export function tickFire(state: MatchState, events: GameEvent[]): void;
export function igniteStation(state: MatchState, stationId: number, events: GameEvent[]): void;
/** Every ingredient on the station, including inside cookware or a container on it, becomes "burnt". */
export function burnEverythingOn(state: MatchState, stationId: number): void;
/** After a serve: one dirty container reaches the dirty return dirtyReturnSeconds later. */
export function scheduleDirtyReturn(state: MatchState, kind: ContainerKind): void;
/** Dirty returns that are due arrive at the lowest-id dirty-return. Due equipment respawns are placed at home (§5.8). */
export function tickReturnsAndRespawns(state: MatchState, events: GameEvent[]): void;
```

### 3.9 `interaction/`

The E rules table exists exactly once: `selectInteractRule`. The server runs it on a view built from `MatchState`. The client runs the same function on a view built from snapshots, to show the "E: …" and "Space: …" prompts. Gameplay rules are never written twice.

```ts
// packages/game-core/src/interaction/index.ts
import type { GameEvent, ItemSnap, StationSnap } from "@kc/shared";
import type { ItemKind, ItemState, CookMethod, StationType, IngredientId, RecipeDef } from "@kc/game-content";
import type { MatchState, Slot } from "../match";
import type { ChefBody } from "../physics";
import type { LevelRuntime, TilePos } from "../level";

export type Target = { kind: "station"; stationId: number } | { kind: "floorItem"; itemId: number };

export interface TargetCandidates {
  stations: readonly { id: number; x: number; y: number }[];     // tiles; the server passes stations that are not removed
  floorItems: readonly { id: number; tx: number; ty: number }[];
}

/**
 * Candidate point = tile centre. Keeps candidates with distance ≤ range and an angle between facingVector(body.facing)
 * and the direction to them of at most targetHalfAngleDeg. Picks the smallest angle, then the smallest distance,
 * then a station before a floor item, then the lowest id.
 */
export function findTarget(body: ChefBody, c: TargetCandidates, range?: number /* default TUNING.targetRange */): Target | null;
/** Same geometry with range = extinguisherRange, over burning stations only. Returns a station id. */
export function findFireTarget(body: ChefBody, burning: readonly { id: number; x: number; y: number }[]): number | null;
/** Tile containing centre + facing × dropReach if it is free floor; otherwise the chef's own tile if free; otherwise null. */
export function findDropTile(body: ChefBody, isFree: (tx: number, ty: number) => boolean): TilePos | null;

export interface ItemView {
  id: number;
  kind: ItemKind;
  def: string;
  state: ItemState | null;
  method: CookMethod | null;
  contents: ItemView[];
}
export interface StationView {
  id: number;
  type: StationType;
  onFire: boolean;
  item: ItemView | null;
  /** plate-stack/bowl-stack: clean count. sink/dirty-return: dirtyPlates + dirtyBowls. Otherwise 0. */
  count: number;
  crateIngredient: IngredientId | null;
}
export interface InteractView {
  held: ItemView | null;
  target: { kind: "station"; station: StationView } | { kind: "floorItem"; item: ItemView } | null;
  dropTile: TilePos | null;          // only looked at when target is null
  menu: RecipeDef[];
}

export type RejectReason =
  | "no_target"          // nothing in front and no free floor to drop on
  | "nothing_to_take"    // empty hands and nothing here to take (empty stack, empty return, bare counter)
  | "occupied"           // the target holds an item that does not combine with the held one
  | "not_accepted"       // this station never takes this item (a plate on a stove, a pot in the sink, ...)
  | "on_fire"
  | "cannot_process"     // no transition for this ingredient in its state here
  | "full"               // cookware at capacity
  | "burnt"              // burnt food can't be added or poured
  | "not_cooked"         // cookware contents are not all cooked
  | "not_in_recipe"      // the result would not be a valid partial
  | "nothing_to_serve"   // nothing, or an empty container, at the serving window
  | "nothing_to_trash"   // empty container or cookware, the extinguisher, or a dirty stack at the trash
  | "not_throwable";     // Q without a single uncontained ingredient

export type InteractRule =
  | { kind: "takeFromCrate" }        // new raw ingredient into hands
  | { kind: "pickUp" }               // the target item into hands
  | { kind: "takeClean" }            // one clean container from a stack
  | { kind: "takeDirty" }            // the whole dirty stack from the dirty return (merged into a held dirty stack)
  | { kind: "loadSink" }             // held dirty stack into the sink
  | { kind: "putDown" }              // held item onto the empty target station (counter, crate top, board, grill, stove)
  | { kind: "addToCookware" }        // held ingredient into the target cookware
  | { kind: "addToContainer" }       // held ingredient onto the target plate/bowl
  | { kind: "scoopIngredient" }      // target ingredient onto the held plate/bowl (O-11)
  | { kind: "pourIntoContainer" }    // held cookware's contents onto the target plate/bowl
  | { kind: "pourFromCookware" }     // target cookware's contents onto the held plate/bowl
  | { kind: "serve" }
  | { kind: "trash" }
  | { kind: "drop" }                 // held item onto dropTile
  | { kind: "reject"; reason: RejectReason };

export type PrepKind = "chop" | "wash" | "spray";

/** The precedence table of §5.4. Pure: reads only the view and content. */
export function selectInteractRule(view: InteractView): InteractRule;
/** Space: "spray" if holding the extinguisher; "chop"/"wash" with empty hands at a board/sink that has work; else null. */
export function selectPrepKind(view: InteractView, fireTargetId: number | null): PrepKind | null;

// ---- server side ----
export function buildInteractView(state: MatchState, slot: Slot): InteractView;
/** E for one input: builds the view, selects the rule, applies it atomically, emits events (or interactRejected). */
export function resolveInteract(state: MatchState, slot: Slot, events: GameEvent[]): void;
/** Q for one input: starts a flight or emits interactRejected("not_throwable"). */
export function resolveThrow(state: MatchState, slot: Slot, events: GameEvent[]): void;
/** Space, at most once per player per tick. Sets PlayerState.activity. */
export function resolvePrep(state: MatchState, slot: Slot, prep: boolean, events: GameEvent[]): void;
/** Advances every flying item one tick (§5.7). */
export function stepFlights(state: MatchState, events: GameEvent[]): void;
/** Can this station receive a thrown ingredient (empty counter/crate top, board/grill that accepts it, cookware on it that accepts it, not burning)? */
export function canReceiveThrown(state: MatchState, stationId: number, ingredientId: number): boolean;

// ---- client side (prompts) ----
export interface SnapViewInput {
  slot: Slot;
  body: ChefBody;                            // the predicted local chef
  level: LevelRuntime;
  items: ReadonlyMap<number, ItemSnap>;      // the client's current item table
  stations: ReadonlyMap<number, StationSnap>;
  menu: RecipeDef[];
}
export interface Prompt {
  target: Target | null;                     // for the highlight outline
  interact: InteractRule;                    // label key "prompt.<kind>" (§9). Hidden when it is a reject
  prep: PrepKind | null;                     // label key "prompt.<prepKind>"
  subject: string | null;                    // def shown in the label, e.g. "pork" for "E: Take Pork"
}
export function promptFor(input: SnapViewInput): Prompt;
```

### 3.10 `orders/` and `scoring/`

```ts
// packages/game-core/src/orders/index.ts
import type { GameEvent } from "@kc/shared";
import type { RecipeId } from "@kc/game-content";
import type { Rng } from "../rng";
import type { MatchState, Slot } from "../match";

export interface Order {
  id: number;                // §5.1
  recipeId: RecipeId;
  spawnTick: number;
  durationTicks: number;     // ticks(recipe.deadlineSeconds × profile.deadlineMultiplier)
  expiresAtTick: number;     // spawnTick + durationTicks
}

/** Weighted draw over `menu` in menu order (§5.6). Exactly one rng.next() call. */
export function drawRecipe(rng: Rng, menu: readonly RecipeId[], weights: Readonly<Record<string, number>>, lastRecipeId: RecipeId | null): RecipeId;
export function spawnOrder(state: MatchState, events: GameEvent[]): Order;
/** Expiry (oldest first), then scheduled or empty-queue spawning (§5.6). */
export function tickOrders(state: MatchState, events: GameEvent[]): void;
/**
 * Serving the held container of `slot` at a serving window. On a match: score it, destroy the container
 * and its contents, scheduleDirtyReturn, emit orderServed, return true. Otherwise emit dishRejected, change nothing, return false.
 */
export function tryServe(state: MatchState, slot: Slot, containerId: number, events: GameEvent[]): boolean;
```

```ts
// packages/game-core/src/scoring/index.ts
export interface ScoreState {
  score: number;             // never below 0
  combo: number;             // 1–4: the multiplier the next in-order serve will use
  bestCombo: number;         // highest multiplier applied to a served order (1 if none)
  ordersCompleted: number;
  ordersFailed: number;
  tipsTotal: number;         // Σ tip × combo over served orders
}
export function createScoreState(): ScoreState;   // { score: 0, combo: 1, bestCombo: 1, ...0 }
/** 12 if ticksLeft·3 > durationTicks·2; 8 if ticksLeft·3 > durationTicks; else 4. Integer math. */
export function tipFor(ticksLeft: number, durationTicks: number): number;
/** Applies a serve (§5.6). Returns the multiplier used and the points added. */
export function applyServe(s: ScoreState, wasOldest: boolean, base: number, tip: number): { combo: number; total: number };
/** Applies an expiry: score −10 (floored at 0), combo = 1, ordersFailed + 1. Returns the points actually removed. */
export function applyExpiry(s: ScoreState): number;
export function starsFor(score: number, thresholds: readonly [number, number, number]): 0 | 1 | 2 | 3;
```

### 3.11 `environment/` (plug-ins)

```ts
// packages/game-core/src/environment/index.ts
import type { EnvSnap, GameEvent } from "@kc/shared";
import type { EnvMechanicDef, EnvMechanicId } from "@kc/game-content";
import type { LevelRuntime, TilePos } from "../level";
import type { CollisionWorld } from "../physics";
import type { MatchState } from "../match";

export interface EnvRuntime {
  id: EnvMechanicId;
  def: EnvMechanicDef;
  phase: number;            // as in EnvSnap.phase
  sinceTick: number;        // as in EnvSnap.since
  tiles: TilePos[];         // the dynamic tiles this mechanic controls (from LevelRuntime.dynamicTiles)
}

/** A new mechanic = one EnvMechanicDef union member in content + one object implementing this + one entry in ENV_MECHANICS. */
export interface EnvMechanic {
  id: EnvMechanicId;
  init(def: EnvMechanicDef, level: LevelRuntime, startsAtTick: number): EnvRuntime;
  /** Server, once per playing tick, before inputs. May set tiles solid or walkable, move chefs and send floor items to water. */
  tick(env: EnvRuntime, state: MatchState, events: GameEvent[]): void;
  /** Pure: is tile (x, y) of env.tiles walkable at atTick? Extrapolates the phase cycle from phase/sinceTick. */
  isWalkableAt(env: EnvRuntime, x: number, y: number, atTick: number): boolean;
  toSnap(env: EnvRuntime): EnvSnap;
  fromSnap(snap: EnvSnap, level: LevelRuntime): EnvRuntime;
}

export const ENV_MECHANICS: Readonly<Record<EnvMechanicId, EnvMechanic>>;
export function initEnvironment(level: LevelRuntime, startsAtTick: number): EnvRuntime[];  // level.def.environment order
export function tickEnvironment(state: MatchState, events: GameEvent[]): void;
export function envSnaps(state: MatchState): EnvSnap[];
/** Client prediction: sets every dynamic tile of `world` to its walkability at atTick, from the latest EnvSnaps (§5.9). */
export function applyEnvSnaps(world: CollisionWorld, level: LevelRuntime, snaps: readonly EnvSnap[], atTick: number): void;
```

```ts
// packages/game-core/src/environment/gangplank.ts
import type { EnvMechanic } from "./index";
/** phase 0 = extended for extendedSeconds, phase 1 = retracted for retractedSeconds, repeating; the clock starts at startsAtTick. */
export const gangplank: EnvMechanic;
```

### 3.12 `match/`

```ts
// packages/game-core/src/match/index.ts
import type { InputMsg, GameEvent, MatchResult, PlayerMatchStats } from "@kc/shared";
import type { LevelDef, RecipeDef, DifficultyProfile, ContainerKind } from "@kc/game-content";
import type { Rng } from "../rng";
import type { LevelRuntime } from "../level";
import type { ChefBody } from "../physics";
import type { Item, DirtyCounts } from "../items";
import type { Order } from "../orders";
import type { ScoreState } from "../scoring";
import type { EnvRuntime } from "../environment";
import type { SnapshotCache } from "../snapshot";

export type Slot = 0 | 1 | 2 | 3;
export type MatchPhase = "countdown" | "playing" | "finished";

export interface MatchPlayerInit { slot: Slot; userId: string; chefId: string; displayName: string }

export interface InputQueueState {
  queue: InputMsg[];            // accepted but not yet applied, seq ascending, length ≤ INPUT_QUEUE_MAX
  lastQueuedSeq: number;        // highest seq accepted (0 at start)
  ackSeq: number;               // highest seq applied = Snapshot.ack (0 at start)
  credits: number;              // 0..INPUT_CREDITS_MAX; starts at INPUT_CREDITS_MAX
  lastMx: number;               // move and prep of the last applied real input, repeated when the queue is empty
  lastMy: number;
  lastPrep: boolean;
  ticksSinceReceived: number;   // +1 every playing tick, 0 when queueInput accepts an input
}

export interface PlayerState {
  slot: Slot;
  userId: string;
  chefId: string;
  displayName: string;
  spawnIndex: 0 | 1 | 2 | 3;    // index among players sorted by slot (O-12)
  body: ChefBody;
  heldItemId: number | null;    // index kept by items/; the truth is Item.loc
  connected: boolean;
  present: boolean;             // false after removePlayer: no body, no collision, not in snapshots
  disconnectedAtTick: number | null;
  input: InputQueueState;
  activity: { chopping: boolean; washing: boolean; spraying: boolean };   // reset every tick
  stats: PlayerMatchStats;
}

export interface PendingReturn { kind: ContainerKind; atTick: number }
export interface PendingRespawn {
  def: string;                  // CookwareId | ContainerKind | "extinguisher" | "dirty-stack"
  homeStationId: number;
  atTick: number;               // earliest tick; retried every tick while home can't take it
  dirty: DirtyCounts | null;    // dirty-stack only
}

export interface MatchState {
  matchId: string;
  levelId: string;
  seed: number;
  playerCount: 2 | 3 | 4;
  level: LevelRuntime;          // owns the stations and the server's CollisionWorld
  profile: DifficultyProfile;
  menu: RecipeDef[];            // level menu order
  rng: Rng;
  tick: number;                 // last simulated tick; 0 after createMatch
  phase: MatchPhase;
  startsAtTick: number;         // 1 + ticks(countdownSeconds) = 181
  endsAtTick: number;           // startsAtTick + ticks(durationSeconds)
  players: PlayerState[];       // sorted by slot; removed players stay with present = false
  items: Map<number, Item>;     // id → item; insertion order = id order
  nextItemId: number;           // starts at 1
  orders: Order[];              // open orders, oldest first
  nextOrderId: number;          // starts at 1
  nextOrderTick: number;
  lastRecipeId: string | null;
  scoring: ScoreState;
  pendingReturns: PendingReturn[];
  pendingRespawns: PendingRespawn[];
  env: EnvRuntime[];
  pendingEvents: GameEvent[];   // from setPlayerConnected/removePlayer; returned by the next tickMatch
  snapshot: SnapshotCache;
}

/**
 * Builds the level (loadLevel), profile (selectProfile), rng (createRng(seed)), environment, then the initial
 * items in this order: for each InitialEquipment in station id order, one cookware or extinguisher.
 * Clean counts: plateCount spread round-robin over the plate stacks in id order (bowls likewise).
 * Chefs at spawns[spawnIndex] tile centre, facing 64, v = 0. phase "countdown", tick 0.
 * Throws if players.length is not 2–4 or slots repeat.
 */
export function createMatch(opts: { matchId: string; level: LevelDef; players: MatchPlayerInit[]; seed: number }): MatchState;
/** Accepts or drops one input (§5.2). Never throws on bad input; ignores it. */
export function queueInput(state: MatchState, slot: number, input: InputMsg): void;
/** Simulates exactly one tick (§3.15). dt must be TICK_DT. Returns the events of that tick. No-op returning [] once finished. */
export function tickMatch(state: MatchState, dt: number): GameEvent[];
/** Socket attached or lost. On false: queue cleared, lastQueuedSeq = ackSeq, playerLeft. On true: playerBack. */
export function setPlayerConnected(state: MatchState, slot: Slot, connected: boolean): void;
/** room:leave mid-match: the held item is dropped now (dropHeldNearChef), present = false, playerLeft if it was connected. */
export function removePlayer(state: MatchState, slot: Slot): void;
/** Valid once phase === "finished". Includes every player who started, also removed ones. */
export function buildResult(state: MatchState): MatchResult;
export function getPlayer(state: MatchState, slot: Slot): PlayerState | null;
```

### 3.13 `snapshot/`

```ts
// packages/game-core/src/snapshot/index.ts
import type { Snapshot, ItemSnap, StationSnap, OrderSnap, PlayerSnap } from "@kc/shared";
import type { MatchState, PlayerState } from "../match";
import type { Item } from "../items";
import type { StationInstance } from "../level";
import type { Order } from "../orders";

/** Internal to snapshot/: the wire form last committed, so deltas can be computed. */
export interface SnapshotCache {
  items: Map<number, string>;     // id → serialised ItemSnap
  stations: Map<number, string>;  // id → serialised StationSnap
  orderIds: string;               // serialised list of open order ids
  env: string;                    // serialised EnvSnap[]
  removedItems: number[];         // destroyed since the last commit
}

/** Pure: does not change state. full = keyframe. Delta contents are defined in §4.2. */
export function buildSnapshot(state: MatchState, forSlot: number, full: boolean): Snapshot;
/** Marks the current state as sent: call once after building every player's snapshot for a broadcast tick. */
export function commitSnapshot(state: MatchState): void;
export function playerToSnap(state: MatchState, p: PlayerState, own: boolean): PlayerSnap;
export function itemToSnap(state: MatchState, item: Item): ItemSnap;
export function stationToSnap(station: StationInstance): StationSnap;
export function orderToSnap(state: MatchState, order: Order): OrderSnap;
```

### 3.14 Public index

```ts
// packages/game-core/src/index.ts
export { createRng, type Rng } from "./rng";
export { loadLevel, stationAt, isWalkableTile, type LevelRuntime, type StationInstance, type FireState, type TilePos, type InitialEquipment } from "./level";
export { TICK_DT, toMoveInput, stepMovement, resolveTileCollision, resolveChefPushes, quantizeFacing, facingVector,
  setTileSolid, createCollisionWorld, bodyFromSnap, type ChefBody, type MoveInput, type CollisionWorld } from "./physics";
export { selectProfile } from "./difficulty";
export { type Item, type ItemLocation, type DirtyCounts, checkInvariants } from "./items";
export { componentOf, componentMatches, isValidPartial, isExactDish, matchOrder, type Component, type Dish } from "./recipes";
export { findTarget, findFireTarget, findDropTile, selectInteractRule, selectPrepKind, promptFor,
  type Target, type TargetCandidates, type ItemView, type StationView, type InteractView, type InteractRule,
  type RejectReason, type PrepKind, type SnapViewInput, type Prompt } from "./interaction";
export { type Order } from "./orders";
export { tipFor, starsFor, type ScoreState } from "./scoring";
export { applyEnvSnaps, ENV_MECHANICS, type EnvMechanic, type EnvRuntime } from "./environment";
export { createMatch, queueInput, tickMatch, setPlayerConnected, removePlayer, buildResult, getPlayer,
  type MatchState, type MatchPhase, type MatchPlayerInit, type PlayerState, type Slot, type InputQueueState } from "./match";
export { buildSnapshot, commitSnapshot } from "./snapshot";
```

Who uses what from outside the package:
- **server:** `createMatch`, `queueInput`, `tickMatch`, `buildSnapshot`, `commitSnapshot`, `setPlayerConnected`, `removePlayer`, `buildResult`, `selectProfile`, `TICK_DT`, `MatchState` (read-only: `phase`, `tick`, `startsAtTick`, `profile`, `players`).
- **web:** `loadLevel`, `stepMovement`, `toMoveInput`, `bodyFromSnap`, `applyEnvSnaps`, `TICK_DT`, `promptFor`, `findTarget`, `isExactDish` and `componentOf` (to choose a `dish:` model), `facingVector`.

### 3.15 Order of operations in one tick (`tickMatch`)

1. If `phase === "finished"`, return `[]`. Check `dt === TICK_DT`. `tick += 1`, so `t = tick`. Take `pendingEvents` as the start of this tick's events.
2. **Phase:** if `t === startsAtTick − 60·n` for n = 3, 2, 1, emit `countdown n`. If `t === startsAtTick`: phase becomes `playing`, emit `countdown 0`, `spawnOrder`, and `nextOrderTick = t + ticks(secondOrderDelaySeconds)`. If `t === endsAtTick`: phase becomes `finished`, return the events. Nothing else runs. If still in `countdown`, return the events.
3. **Budget:** for each present player, `credits = min(INPUT_CREDITS_MAX, credits + 1)` and `ticksSinceReceived += 1`.
4. **Environment:** `tickEnvironment` (mechanics in level order).
5. **Players**, in slot order, present players only. Reset `activity`. A connected player takes 0, 1 or 2 inputs (§5.2). A disconnected one gets a zero input. For each input in seq order:
   `stepMovement(body, toMoveInput(input), level.world, dt)`. Then, if `interact`, `resolveInteract`. Then, if `throw`, `resolveThrow`. Then `ackSeq = input.seq`.
   A synthesized input (empty queue) moves but has no presses and does not change `ackSeq`. After the player's inputs: `resolvePrep(state, slot, prep of the last input)`, exactly once.
6. **Chef push:** `resolveChefPushes` over present players' bodies in slot order.
7. **Flights:** `stepFlights` (item id order).
8. **Heat:** `tickHeat`.
9. **Fire:** `tickFire`.
10. **Returns and respawns:** `tickReturnsAndRespawns`.
11. **Disconnect drops:** for each present, disconnected player with `t − disconnectedAtTick ≥ ticks(disconnectDropSeconds)` who holds something, `dropHeldNearChef`.
12. **Orders:** `tickOrders`: expire, then spawn.
13. Return the events.

The server's `MatchRunner` calls `tickMatch`. Then, when `tick % SNAPSHOT_EVERY_TICKS === 0` or the match just finished, it calls `buildSnapshot(state, slot, full)` for each connected player, with `full` when `tick % KEYFRAME_EVERY_TICKS === 0` or the match just finished, and then `commitSnapshot(state)`. It sends `match:end` with `buildResult` once `phase === "finished"`.

---

## 4. Runtime state → wire types

### 4.1 Field by field

| Wire field | Derived from |
|---|---|
| `Snapshot.tick` | `state.tick` |
| `Snapshot.ack` | `players[forSlot].input.ackSeq` (0 for a slot that isn't in the match) |
| `Snapshot.timeLeft` | countdown: `(endsAtTick − startsAtTick) / 60`; playing: `(endsAtTick − tick) / 60`; finished: 0. Then `round1` |
| `Snapshot.score`, `combo` | `scoring.score`, `scoring.combo` |
| `PlayerSnap` | one per **present** player, in slot order |
| `.x`, `.y` | `Math.round(body.x * 100)`, `Math.round(body.y * 100)` |
| `.facing` | `body.facing` (already 0–255) |
| `.flags` | `PLAYER_FLAG` bits: moving if `hypot(vx, vy) ≥ 0.1`; dashing if `dashTicks > 0`; chopping/washing/spraying from `activity`; connected |
| `.vx`, `.vy`, `.dashT`, `.dashCd` | only when `slot === forSlot`: `Math.round(v * 100)`, `dashTicks`, `dashCooldownTicks` |
| `ItemSnap.id`, `def` | `item.id`, `item.def` |
| `.state`, `.method` | ingredients: `state`; `method` when non-null. Omitted for other kinds |
| `.progress` | ingredient with `progressTicks > 0`: `Math.floor(100 · progressTicks / ticks(transition.seconds))`, where the transition is `findTransition(def, state, progressVia)`, clamped to 0–100. Otherwise omitted |
| `.burn` | vessel with `burnTicks > 0`: `min(100, Math.floor(100 · burnTicks / ticks(burnSeconds)))`. Otherwise omitted |
| `.stack` | dirty-stack: `item.dirty` |
| `.loc` | `held` → `{t:"held", slot}`; `onStation` → `{t:"station", id}`; `inContainer` → `{t:"in", item: containerId, index: parent.contents.indexOf(id)}`; `onFloor` → `{t:"floor", x: tx*100+50, y: ty*100+50}`; `flying` → `{t:"fly", x: round(x*100), y: round(y*100), dx: round(dirX*800), dy: round(dirY*800)}` |
| `StationSnap.onFire` | `fire !== null` (omitted when false) |
| `.progress` | sink with `workTicks > 0`: `floor(100 · workTicks / ticks(washSeconds))`. Burning station with `sprayTicks > 0`: `floor(100 · sprayTicks / ticks(extinguishSeconds))` |
| `.plates`, `.bowls` | plate-stack: `plates = clean`; bowl-stack: `bowls = clean`; sink and dirty-return: `dirtyPlates`, `dirtyBowls` |
| `OrderSnap` | `{ id, recipeId, timeLeft: round1((expiresAtTick − tick)/60), duration: round1(durationTicks/60) }`, oldest first |
| `env` | `envSnaps(state)`: per mechanic `{ id, phase, since: sinceTick }` |

`round1(s) = Math.round(s * 10) / 10`. Optional fields are **omitted** when their value is 0, `false` or `null`. A missing field always means "0 / none". Each `ItemSnap` and `StationSnap` is always complete, never a partial patch. A client replaces the whole stored entry, so a field that is gone has been cleared.

There is no progress field on cookware. The client draws a stove's ring from the cookware's contents: the smallest `progress` among the contents still cooking, and the cookware's `burn` for the warning/burn ring. A board or grill ring comes from the ingredient on it.

### 4.2 Keyframes and deltas

- **Full** (`full: true`): `items` = every item; `stations` = every station; `orders` = every open order (possibly `[]`); `env` = all (`[]` if none); no `removedItems`.
- **Delta**: an entity is **dirty** when its serialised wire form differs from the one in `SnapshotCache` (or it isn't in the cache). Sent: `items` = dirty items, `removedItems` = ids destroyed since the last commit, `stations` = dirty stations, `orders` = the full list when the list of open order ids differs from the cache, `env` = the full list when any EnvSnap differs. Empty optional arrays are omitted. Flying items are dirty on every snapshot, because they move.
- `commitSnapshot` stores the current wire form of everything and clears `removedItems`. Deltas are relative to the **last commit**, which is shared by every player, so all players get the same delta apart from `ack` and their own `PlayerSnap` fields.
- A keyframe built outside the broadcast rhythm (rejoin, `room:resync`) is not committed. Deltas carry absolute values, so applying a delta whose changes are older than a keyframe the client already has is harmless. A `removedItems` id the client doesn't know is ignored.

### 4.3 What the client keeps
Items: a table keyed by id, upserted from `items` and deleted by `removedItems`, and cleared first on `full`. Stations: from `loadLevel(getLevel(levelId), playerCount)` (same ids), with the latest `StationSnap` per id. Env: the latest `EnvSnap` per id.

---

## 5. Rules every track shares

### 5.1 Ids
- **Stations:** 1…N, row-major over the grid after the player count's overrides (§2.2). The server and the client both get them from `loadLevel`, so `MatchStart` doesn't carry stations.
- **Items:** `nextItemId` starts at 1, goes up by 1 for each item created, and is never reused within a match. Initial items are created by `createMatch` in station id order. After that, ids are allocated when the simulation creates something: a crate take, a clean take, a dirty-stack pickup, an equipment respawn. Items are never created in any other way.
- **Orders:** `nextOrderId` starts at 1, +1 per spawned order.
- **Players** are identified by `slot` (0–3) everywhere: in `held`, events and snapshots. `userId` appears only in `MatchPlayerInit`, `PlayerState` and `MatchResult`.
- Single-location invariant: every live item is in exactly one of `held` (its slot's `heldItemId` points to it), `onStation` (that station's `itemId` points to it), `inContainer` (its id appears exactly once in the parent's `contents`), `onFloor`, or `flying`. No two `onFloor` items share a tile. A station holds at most one item. A chef holds at most one.

### 5.2 Inputs (consumed by `queueInput` and step 5)
- `queueInput` ignores the input unless: `phase === "playing"`; the slot is present and connected; `seq > lastQueuedSeq`; `seq`, `mx` and `my` are finite. If `credits < 1`, the input is dropped. Otherwise `credits −= 1`, `lastQueuedSeq = seq`, `ticksSinceReceived = 0`, and the input is appended. If the queue then holds more than `INPUT_QUEUE_MAX`, the oldest are dropped.
- Per tick: with an empty queue, a synthesized input is used. It is `{ lastMx, lastMy, lastPrep }`, or all zero once `ticksSinceReceived ≥ INPUT_STALE_TICKS`, with no presses. Otherwise one input is taken. If at least `INPUT_CATCHUP_THRESHOLD` were waiting at the start of the tick, a second one is taken. Real inputs update `lastMx/lastMy/lastPrep`.
- The client's first `seq` after `match:start` is `keyframe.ack + 1`. The client starts sending at `startsAtTick`, by its clock estimate.

### 5.3 Coordinates, facing, rounding
- Tile `(tx, ty)` covers `[tx, tx+1) × [ty, ty+1)`, and its centre is `(tx + 0.5, ty + 0.5)`. The tile of a point is `(Math.floor(x), Math.floor(y))`. 3D: grid `(x, y)` → world `(x, 0, y)`, y up.
- Facing byte `f` → angle `θ = f · 2π / 256`, measured from +x toward +y. On the map: 0 = right, 64 = down (toward the camera), 128 = left, 192 = up. Direction = `facingVector(f)`. Renderer models face world +z at rotation 0, so `object.rotation.y = π/2 − θ`.
- Rounding: positions and velocities `Math.round(v × 100)`; progress and burn `Math.floor`; times `round1`; data seconds → ticks `Math.round(s × 60)`. Chefs keep full-precision floats on the server, so prediction from a quantised snapshot is accurate to about 0.005 tiles, inside the 0.05 tolerance (O-17).

### 5.4 Interaction precedence (`selectInteractRule`)
Let H = held item, T = target (`findTarget`), S = T's station, I = the item on S or the targeted floor item. "Container" = plate or bowl. The first matching row wins.

**H empty**
1. S burning: if I exists, `pickUp`; else `reject on_fire`.
2. S is a crate: if I exists, `pickUp`; else `takeFromCrate` (O-7).
3. I exists → `pickUp`.
4. S is a plate/bowl stack: `takeClean` if count > 0, else `reject nothing_to_take`.
5. S is a dirty-return: `takeDirty` if count > 0, else `reject nothing_to_take`.
6. T null → `reject no_target`. Otherwise → `reject nothing_to_take`.

**H held**
7. S burning → `reject on_fire`.
8. H is a dirty stack: S sink → `loadSink`; S dirty-return with count > 0 → `takeDirty` (merge, O-9).
9. S holds items and is empty:
   - counter or crate → `putDown`;
   - board → `putDown` if H is an ingredient and `canChop`, else `cannot_process` (non-ingredient: `not_accepted`);
   - grill → `putDown` if H is an ingredient and `canGrill`, else as above;
   - stove → `putDown` if H is cookware, else `not_accepted`.
10. I exists:
    - H ingredient, I cookware → `addToCookware` unless `cookwareRejects`;
    - H ingredient, I container → `addToContainer` if H is not burnt (`burnt`) and `isValidPartial(I.contents + H)` (`not_in_recipe`);
    - H cookware with contents, I container → `pourIntoContainer` if every content is `cooked` (`burnt` if any is burnt, else `not_cooked`) and `isValidPartial(I.contents + H.contents)`;
    - H container, I cookware with contents → `pourFromCookware`, same checks with `H.contents + I.contents`;
    - H container, I ingredient → `scoopIngredient`, same checks as `addToContainer` (O-11);
    - otherwise → `reject occupied`.
11. S serving-window: H is a container with contents → `serve`; else `reject nothing_to_serve`.
12. S trash: H ingredient → `trash` (destroyed); H container or cookware with contents → `trash` (contents destroyed, H kept, cookware `burnTicks = 0`); else `reject nothing_to_trash`.
13. T null: `dropTile` → `drop`; else `reject no_target`.
14. Otherwise → `reject not_accepted`.

Applying a rule is one atomic step (`moveItem`, `createItem`, `destroyItem`). A `serve` whose dish matches no order produces `dishRejected`, not `interactRejected`. Two players in one tick: each player's rule is selected from the state **after** the earlier slots' actions. So the second player trying to take the same item sees an empty target and gets `interactRejected` (`nothing_to_take`).

**Space (`resolvePrep`)**, at most once per player per tick:
- Holding the extinguisher → `spraying` is set while prep is held, and `workSpray` runs on `findFireTarget`, if there is one.
- Empty hands and T a non-burning board whose ingredient `canChop` → `workChop`.
- Empty hands and T a sink with dirty dishes → `workWash`.

Each station gets work from at most one player per tick: the first in slot order. Later players don't get the activity flag. Progress stays when work stops: on the item for chopping, on the station for washing and spraying. Space never produces `interactRejected`. **Q:** only a held ingredient (not in a container) can be thrown. Anything else → `interactRejected not_throwable`.

**Events per rule.**
- `pickup {slot, itemId}`: pickUp, takeFromCrate, takeClean, takeDirty. The item is the one now held.
- `place {slot, itemId}`: putDown and drop (the moved item); addToCookware, addToContainer, scoopIngredient (the moved ingredient); both pours (the receiving item); loadSink (the dirty stack).
- `trash {slot, itemId}`: the destroyed ingredient, or the item that was emptied.
- `throw {slot, itemId}`.
- `lastHandler = slot` for every item a rule moves.

### 5.5 Cooking, burning, fire
- **Heat:** a stove that is not burning heats the cookware on it. A grill that is not burning heats the ingredient on it. Each tick, every heated ingredient that is not yet cooked gets `progressTicks += 1` toward `findTransition(def, state, via)`. For cookware, `via` is its method; for a grill, `grill`. When the transition completes: `state = "cooked"`, `method = via`, `progressTicks = 0`, emit `cookDone`, and `stats[lastHandler].itemsCooked += 1` if `lastHandler` is not null.
- **Chop** completes: `state = "chopped"`, emit `chopDone`, and `stats[slot].itemsChopped += 1`.
- **Burn timer:** `burnTicks` lives on the vessel: the cookware, or the ingredient directly on a grill. It goes up by 1 on every tick in which the vessel is heated and all its ingredients (at least one) are `cooked` or `burnt`.
  - At `burnTicks === ticks(burnWarnSeconds)` (240): emit `burnWarning`.
  - At `ticks(burnSeconds)` (480): every ingredient in it becomes `burnt`; emit `burnt`.
  - At `ticks(burnSeconds + igniteSeconds)` (840): `igniteStation`.
  - Adding an ingredient that is not cooked sets `burnTicks = 0`. So does emptying the vessel (pour, trash) or the grill ingredient leaving the grill.
  - Off heat, `burnTicks` is kept but doesn't advance (O-13).
  - Extinguishing a station sets the `burnTicks` of the vessel on it to 480 if it was higher, so it re-ignites 6 s later if it is still there.
- **Pouring** needs every ingredient in the cookware to be `cooked`. Burnt contents can only be trashed.
- **Ignition:** `fire = { spreadTicks: 0, sprayTicks: 0 }`, emit `fireStart`, then `burnEverythingOn`. While a station is burning, `tickFire` calls `burnEverythingOn` every tick. A burning station heats nothing.
- **Spread:** each burning station, in id order, does `spreadTicks += 1`. At `ticks(fireSpreadSeconds)` (600) it resets to 0. The candidates are its 4 orthogonal neighbours, in id order, that are `flammable` (counter, board, stove, grill) and not burning. With n ≥ 1 candidates, it ignites `candidates[rng.int(n)]`. A station ignited this tick doesn't spread this tick.
- **Extinguish:** `workSpray` adds `sprayTicks += 1` on the target. At `ticks(extinguishSeconds)` (90): `fire = null`, emit `fireOut`.
- **Wash:** sink `workTicks += 1`. At 150: one plate is washed if `dirtyPlates > 0`, otherwise one bowl. `workTicks = 0`. The clean count goes up at the lowest-id stack of that kind. Emit `washDone {stationId}` and `stats[slot].dishesWashed += 1`.

### 5.6 Orders and scoring
- **Durations:** `durationTicks = ticks(recipe.deadlineSeconds × profile.deadlineMultiplier)`.
- **Spawning** (`tickOrders`, after expiry):
  - If there are no open orders, spawn now. `nextOrderTick` is unchanged.
  - Otherwise, if `t ≥ nextOrderTick`: spawn when `orders.length < maxActiveOrders`, and in any case set `nextOrderTick += ticks(orderInterval)`. A slot that is skipped because the list is full is not made up later (O-15).
  - The first order spawns at `startsAtTick` (step 2).
- **Draw:** the weight of recipe r is `recipeWeights[r]`. If r is `lastRecipeId` and at least two menu recipes have a positive weight, it is multiplied by `repeatRecipeWeightFactor`. Then `x = rng.next() × Σw`, and the pick is the first recipe in menu order whose running total is `> x`. Set `lastRecipeId`. Emit `orderNew`.
- **RNG use:** the rng is used exactly once per spawned order and once per fire spread with ≥ 1 candidate. Nowhere else.
- **Expiry:** each order with `t ≥ expiresAtTick`, oldest first, is removed. `applyExpiry`, emit `orderExpired {penalty: points actually removed}`.
- **Serve** (`tryServe`):
  - `dish = { container: H.def, contents: components of H.contents }`, then `matchOrder(dish, orders)`.
  - On a match: `wasOldest = (order === orders[0])` and `tip = tipFor(expiresAtTick − t, durationTicks)`.
  - `applyServe`: if wasOldest, the multiplier used is the current `combo`, then `combo = min(maxCombo, combo + 1)`. Otherwise `combo = 1` first and the multiplier used is 1 (O-14).
  - `total = base + tip × multiplier`, `score += total`, `tipsTotal += tip × multiplier`, `bestCombo = max(bestCombo, multiplier)`, `ordersCompleted += 1`, and `stats[slot].ordersDelivered += 1`.
  - Emit `orderServed {id, slot, base, tip, combo: multiplier, total}`. Destroy the container and its contents, and `scheduleDirtyReturn(kind)`.
- Orders still open when time runs out are not penalised.
- **Stars:** `starsFor(score, profile.starThresholds)` = the number of thresholds ≤ score.

### 5.7 Throwing (`stepFlights`)
- **Launch:** `loc = flying { x, y: chef centre, dir: facingVector(facing), travelled: 0, thrower, lastFreeTile: the chef's tile if isFreeFloorTile, else null }`. Emit `throw`, and `stats.itemsThrown += 1`.
- **Each tick:** step `d = min(throwSpeed/60, throwRange − travelled)`, advance by `dir × d`, `travelled += d`. Then check, in this order:
  1. **Catch:** the first present, connected chef in slot order, other than the thrower, with empty hands, within `catchRadius` of the item, whose facing is within `targetHalfAngleDeg` of the direction from it to the item → `held`, emit `catch {slot: catcher}`. Chefs who can't catch don't stop the item.
  2. The current tile has a **station**: if `canReceiveThrown`, the item goes onto it (into its cookware if it has one), emit `place {slot: thrower}`. Otherwise it lands (step 5).
  3. The current tile is a **wall** or out of bounds → it lands (step 5).
  4. If the current tile is free floor, it becomes `lastFreeTile`. Water and retracted gangplank tiles don't change it. If `travelled ≥ throwRange`: when the current tile is water (or a retracted gangplank), `loseToWater`; otherwise it lands (step 5).
  5. **Land:** onto `lastFreeTile` if it is still free. Otherwise onto `findFreeFloorTile` from the current tile, or from `lastFreeTile`. With none, `loseToWater`.

### 5.8 Plates, equipment and respawn
- **Plate count invariant (also for bowls):** at every tick, these add up to `profile.plateCount`:
  - clean counts on plate stacks;
  - plate items;
  - pending returns of plates;
  - `dirtyPlates` on dirty returns and sinks;
  - `dirty.plates` of dirty-stack items;
  - pending respawns of plates.
- **takeDirty** creates a dirty-stack item (`home` = that dirty-return) with all of its counts, and zeroes the counts. Merging into a held stack adds the counts to it instead. **loadSink** adds the counts to the sink and destroys the item.
- **Respawn** (`PendingRespawn`, due `atTick = t + ticks(equipmentRespawnSeconds)`):
  - A plate or bowl adds 1 to `clean` on its home stack.
  - A dirty stack adds its counts to its home dirty-return.
  - Cookware and the extinguisher become a **new item** (new id) on their home station. If that station is burning or holds an item, the respawn waits and is retried every tick (O-16).
  - Food in it is lost.

### 5.9 Gangplank and dynamic tiles
- The cycle starts at `startsAtTick`, in phase 0 (extended) when `startsExtended`. During the countdown the tile is in its starting phase.
- In `tick` (step 4), when `t − sinceTick ≥ ticks(duration of the current phase)`, toggle the phase and set `sinceTick = t`.
- **On retract:**
  1. Set every gangplank tile solid.
  2. Each present chef whose **centre** is on one of those tiles is moved to the centre of the nearest walkable tile that is not dynamic (Euclidean distance between centres; ties go to lower y, then lower x), with `v = 0`.
  3. Every chef then gets `resolveTileCollision`.
  4. Every `onFloor` item on those tiles gets `loseToWater`.
- **On extend:** the tiles become walkable.
- **Client prediction:** before stepping the input that is the k-th after `ack` (k ≥ 1), call `applyEnvSnaps(world, level, latestEnvSnaps, snapshot.tick + k)`. The server applies that input at about that tick, with the environment already updated for the tick (env runs before inputs). A mismatch is absorbed by reconciliation.

### 5.10 Match phases and players

| Phase | Ticks | What happens |
|---|---|---|
| `countdown` | 1 … 180 | `countdown 3/2/1` at ticks 1/61/121. Inputs ignored. Chefs at spawns. Gangplank in its starting phase. Snapshots are still sent. |
| `playing` | 181 (`startsAtTick`) … `endsAtTick − 1` | `countdown 0` and the first order at 181. Full simulation. |
| `finished` | `endsAtTick` | No simulation. `tickMatch` returns `[]` from then on. The server sends a final full snapshot, then `match:end` with `buildResult`. |

- **Spawns:** players sorted by slot get `spawnIndex` 0, 1, 2, 3 in that order (O-12).
- **Disconnect:** the chef gets zero inputs and its held item drops after 3 s (§3.15 step 11). On reconnect, the client resumes with `seq = ack + 1`.
- **Leave:** the item is dropped immediately. The chef disappears from snapshots, collisions and targeting.
- **Result:** `MatchResult` is `{ matchId, levelId, playerCount, score, stars, starThresholds: profile.starThresholds, ordersCompleted, ordersFailed, tipsTotal, bestCombo, players: every PlayerState (also removed) as { userId, slot, stats } }`.

---

## 6. `@kc/game-renderer` public API (consumed by `@kc/web`)

The renderer imports `three` and `@kc/game-content`, never `@kc/game-core`.

```ts
// packages/game-renderer/src/index.ts
import type { Object3D } from "three";

export interface ModelContext { readonly key: string }            // plus renderer-internal shared materials and geometry
export type ModelFactory = (ctx: ModelContext) => Object3D | Promise<Object3D>;

export interface ModelRegistry {
  register(key: string, factory: ModelFactory): void;            // throws on a duplicate key
  has(key: string): boolean;
  create(key: string): Object3D | Promise<Object3D>;              // a new instance each call; throws on an unknown key
  /** Creates the first registered key in the list (fallback chains such as ingredientModelKeys). Throws if none is registered. */
  createFirst(keys: readonly string[]): Object3D | Promise<Object3D>;
}
export function createModelRegistry(): ModelRegistry;
/** Registers every key in requiredModelKeys(), plus optional method-specific ingredient keys. */
export function registerDefaultModels(registry: ModelRegistry): void;

/**
 * Model conventions: 1 unit = 1 tile. Origin at the tile centre (stations, tiles) or the base centre (items, chefs), on y = 0.
 * Front faces +z. A station fits inside 1 × 1 tile.
 */
export const STATION_TOP_Y: number;                 // height at which an item rests on a station
export const CARRY_OFFSET: readonly [number, number, number];  // carried item position in the chef's local space
/** Local positions for n items shown on a container or in cookware (when no dish:<id> model applies). */
export function contentLayout(n: number): [number, number, number][];

export type ChefAction = "none" | "pickup" | "place" | "chop" | "wash" | "spray" | "throw" | "serve";
export interface ChefPose { speed: number /* tiles/s */; dashing: boolean; carrying: boolean; action: ChefAction }
export interface ChefRig { update(pose: ChefPose, dt: number): void }
export function createChefRig(chef: Object3D): ChefRig;          // chef = registry.create("chef:<id>")

export type FxKind = "steam" | "spatter" | "chopFlecks" | "smoke" | "flames" | "spray" | "confetti" | "splash";
export interface FxSystem {
  readonly root: Object3D;
  emit(kind: FxKind, at: readonly [number, number, number]): void;                  // one burst
  setLoop(id: string, kind: FxKind | null, at?: readonly [number, number, number]): void; // continuous effect; null stops it
  update(dt: number): void;
  dispose(): void;
}
export function createFxSystem(opts: { quality: "low" | "medium" | "high" }): FxSystem;
```

The web picks a model key for each `ItemSnap` like this:
- An ingredient → `ingredientModelKeys(def, state, method)` via `createFirst`.
- Cookware → `cookwareModelKey`.
- A container → `containerModelKey(def, false)`. If its contents form an exact dish of some menu recipe (`isExactDish`), `dishModelKey(recipeId)` is drawn on it instead of the individual ingredients.
- The extinguisher or a dirty stack → `equipmentModelKey`.
- Dirty plates and bowls on the dirty return or in the sink are drawn as `containerModelKey(kind, true)` × count.

---

## 7. Walk-throughs (checked against the types)

- **Curry rice, two pots** (Floating Restaurant).
  1. Pot A on stove 1: `addToCookware` raw rice (boil transition from raw exists, contents 0 < 4).
  2. Chop chicken, potato and carrot on boards (`workChop` → `chopped`), and add them with a raw curry block to pot B (4/4; a fifth is rejected `full`). Each ingredient keeps its own `progressTicks`. Carrot and curry block finish at 360 ticks, chicken and potato at 540. Pot B's `burnTicks` only starts after the last `cookDone`, and adding anything uncooked would reset it.
  3. A plate taken with `takeClean` goes on a counter. The player picks up pot B (`pickUp` from the stove) and uses E on the plate: `pourIntoContainer`. All contents are cooked, and the plate holds a valid partial of `curry-rice`. The plate's `contents` gets 4 ids, and pot B's `burnTicks` = 0.
  4. Pot A is poured in the same way: the plate's 5 components now form an exact dish → renderer `dish:curry-rice`.
- **Serve → dirty → wash.**
  1. `serve`: `tryServe` → `matchOrder` → the oldest match. Score is added, the plate and its contents are destroyed (`removedItems`), and a `PendingReturn{plate, t+420}` is created.
  2. At t+420 the dirty-return gets `dirtyPlates += 1` (StationSnap `plates`).
  3. `takeDirty` → a dirty-stack item `{plates:1, bowls:0}` is held. `loadSink` → the sink's `dirtyPlates = 1`.
  4. Space ×150 ticks → the plate-stack's `clean += 1`, and `washDone {stationId: sink}`. The invariant in §5.8 holds at every step.
- **Catch.**
  1. A holds chopped pork. Q → `flying`.
  2. Each tick the item moves 0.133 tiles. B has empty hands, is within 0.5, and faces the item → `held{B}`, `catch`.
  3. If B were holding something, the item would pass B and land per §5.7.
- **Pan fire.**
  1. A raw egg in the pan on F → after 360 ticks it is cooked (method `fry`), `cookDone`.
  2. `burnTicks` 240 → `burnWarning`. 480 → egg `burnt`, `burnt`. 840 → `igniteStation(F)` → `fireStart`.
  3. Every 600 ticks the fire spreads to `rng.int` among F's flammable orthogonal neighbours that aren't burning (U, G).
  4. The pan can still be taken off (rule 1). The extinguisher (rule 3 on the X counter) and Space within 2 tiles → `workSpray` 90 ticks → `fireOut`. `burnTicks` of a burnt pan still on the stove is clamped to 480, so it re-ignites in 6 s unless it is trashed.
- **Gangplank retracting under a chef.**
  1. In step 4 of the tick where 600 ticks of phase 0 have passed: `setTileSolid(=)`. The chef with its centre on `=` is moved to the nearest deck tile with `v = 0`. Floor items on `=` get `loseToWater` (a dropped plate → `PendingRespawn` → `clean += 1` 180 ticks later).
  2. The `EnvSnap` changes `{phase: 1, since: t}` and is sent in the next delta. The client's `applyEnvSnaps` blocks the tile, and its reconciliation snaps the chef.
- **Two players take the same item.**
  1. Both press E at a counter holding a plate in the same tick.
  2. Slot 0 runs first: `pickUp`.
  3. Slot 1's view now shows the counter empty → `reject nothing_to_take` → `interactRejected` (only to slot 1).
  4. One `moveItem` happened, and the invariant holds.

---

## 8. Open points (decision taken; the orchestrator rules)

- **O-1** `DifficultyProfile`, `TileOverride`, `EnvSnap`, `PlayerMatchStats` and the `PLAYER_FLAG` bit order are used by the protocol but defined nowhere. **Decision:** defined in `@kc/shared` as in §1. Content re-exports `DifficultyProfile`.
- **O-2** `GameEvent washDone { itemId }`: washing works on counts, so there is no item. **Decision:** split it into `{ e: "washDone"; stationId }` (§1). If rejected, the fallback is to send the sink's station id in `itemId`. That fallback is worse, because it mixes id spaces.
- **O-3** The wire has no field for extinguishing progress. **Decision:** `StationSnap.progress` on a burning station = spray progress.
- **O-4** `ItemLoc` units for `floor` and `fly.dx/dy` were unstated. **Decision:** tile centre in centi-tiles; velocity in centi-tiles/s.
- **O-5** Shared constants for the input queue (12/12/2/15) and tick rates are in prose only. **Decision:** constants in `@kc/shared/constants.ts` (§1). Added: "a 2nd input when ≥ 3 are waiting" (the spec only says "until caught up").
- **O-6** `listLevels()` "excludes test-kitchen unless NODE_ENV === test", but game-content may not read `process`. **Decision:** `listLevels({ includeTest })`. The server passes `true` in test mode and validates `room:setLevel` the same way.
- **O-7** Rules table: "nothing | crate → raw ingredient" comes before "pick up an item", yet a crate "holds one item on top". **Decision:** an item on a crate is picked up first.
- **O-8** "Within 1.1 units and 60°". **Decision:** 60° is the largest angle on each side of facing (a 120° cone). Distance is to the tile centre. The "floor in front" for dropping is the tile at centre + facing × 0.75, falling back to the chef's own tile.
- **O-9** Holding a dirty stack at a dirty return that has dishes isn't in the table. **Decision:** merge into the held stack.
- **O-10** Chopping and washing with something in hands isn't specified. **Decision:** they need empty hands. Only one worker per station per tick.
- **O-11** The table has no "holding a plate, target an ingredient on a counter or board". Players expect it. **Decision:** added as `scoopIngredient`, with the same checks as `addToContainer`. Putting a clean plate back on its stack is **not** added.
- **O-12** Spawn by slot breaks with sparse slots (players in slots 0 and 2 would both start on the Floating Restaurant's left deck). **Decision:** spawn by the player's index in slot order.
- **O-13** Burn timings are global (game-design §3), so `IngredientDef` has no burn fields. **Decision:** the burn timer pauses off heat and is kept, and extinguishing clamps it to 480 ticks. Fire also burns ingredients **inside** cookware or containers on a burning station.
- **O-14** Combo: whether the multiplier applies before or after the increment is unstated. **Decision:** an in-order serve uses the current combo and then raises it. An out-of-order serve resets to ×1 and uses ×1. `tipsTotal` = Σ tip × multiplier. `bestCombo` = the highest multiplier applied.
- **O-15** Order spawning when the list is full. **Decision:** that slot is skipped and the timer keeps its rhythm. An empty list spawns immediately without moving the timer. Expiry happens after inputs, so a serve on the expiry tick still counts (tip 4).
- **O-16** Equipment respawn when its home station is occupied or burning. **Decision:** it waits and is retried every tick. A respawned item gets a new id. Washed dishes go to the lowest-id stack, plates first.
- **O-17** "Prediction is exact" (architecture §5) is not quite true: positions are quantised on the wire, `Math.atan2` may differ across JS engines, and two catch-up inputs in one server tick share one environment state. **Decision:** accept it. Facing is stored quantised so it restores exactly, and the 0.05-tile reconciliation tolerance absorbs the rest.
- **O-18** Countdown numbering. **Decision:** `createMatch` is tick 0, `countdown 3` comes at tick 1, and `startsAtTick = 181`. The phase changes at the start of that tick, and inputs are applied in it.
- **O-19** Thrown items: the spec doesn't say what a chef who can't catch does, or what landing over water and walls means. **Decision:** as in §5.7. Non-catching chefs don't stop the item, and an item stopped by a station or wall lands on the last free floor tile it passed. Thrown items land only on the targets the spec lists (counter, board, grill, cookware), never directly on a plate.
- **O-20** "Stations needed" for a recipe: cookware isn't a station type. **Decision:** `RecipeDef` has both `stations` and `cookware`.
- **O-21** The disconnect drop place isn't specified. **Decision:** the chef's tile if free, else BFS for the nearest free floor, else water rules.
- **O-22** The client prompt ("E: Take Pork") would otherwise mean writing the rules twice. **Decision:** core exports `promptFor` over snapshot data, using the same `selectInteractRule` as the server.

**Spec text that I believe is wrong or inconsistent:**
- architecture §3's `tick(state, inputs, dt)`, its env plug-in shape `{ id, tick(world, dt), isWalkable(tile) }`, and "`interaction_rejected`" disagree with implementation-plan / network-protocol (`tickMatch(state, dt)` + `queueInput`, `interactRejected`). The plan's names are used. The plug-in shape is §3.11.
- network-protocol §4 references `DifficultyProfile`, `EnvSnap` and `PlayerMatchStats` without defining them, and `washDone` cannot carry an item id (O-1, O-2).
- implementation-plan `listLevels` relies on `NODE_ENV` inside game-content (O-6).
- game-design §5 table order contradicts crates holding an item (O-7). §9 "Spawns put players on both decks: 1 and 3 on the left, 2 and 4 on the right" only works if spawns follow player order rather than room slot (O-12).

---

## 9. New ids (for the registry)

- i18n: `ingredient.soup-bones.cooked` (Broth), `ingredient.curry-block.cooked` (Curry sauce); `cookware.<id>`, `container.<id>`, `item.extinguisher`, `item.dirty-stack`.
- i18n prompts: `prompt.<InteractRule kind>` (`prompt.takeFromCrate`, `prompt.pickUp`, …, `prompt.drop`) and `prompt.chop`, `prompt.wash`, `prompt.spray`.
- Reject reasons (`RejectReason`, §3.9) as `GameEvent interactRejected.reason` values; i18n `reject.<reason>` if the web shows them.
- Hat and face styles (§2.1 `HatStyle`, `FaceStyle`).
- FX kinds (§6 `FxKind`), chef actions (§6 `ChefAction`).
- Files: `packages/game-content/src/tuning.ts`, `packages/game-content/src/modelKeys.ts`, `packages/game-core/src/environment/gangplank.ts`.
