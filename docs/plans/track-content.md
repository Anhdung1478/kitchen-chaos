# Content Plan

**Goal:** Ship `@kc/game-content`: typed, zod-validated, immutable game data (18 ingredients, cookware, containers, station types and map symbols, six recipes, six chefs, tuning, four levels with 2/3/4-player difficulty profiles), the accessor and model-key functions of contracts.md §2, and the tests that prove the content is internally consistent and that every recipe can be cooked on every level.
**Owns:** `packages/game-content/**` (nothing else).
**Spec:** `contracts.md` §2 (all of it; it wins over the design docs), `id-registry.md`, `game-design.md` §3, §4, §6, §8, §9, §10; `implementation-plan.md` tasks 4.1, 5.1 (data part), 5.6, 5.7.

## Dependencies to install

Versions checked with `npm view <pkg> version` on 2026-12-10 (all are the stable `latest` tag; `zod`'s `latest` is 4.6.7, its `next`/`beta`/`canary` tags are pre-releases and must not be used). Everything below is installed (commit 80bf54e). Tasks must not run `pnpm add` or `pnpm install` and must not edit any `package.json`, the lockfile or root configuration.

| Workspace package | Kind | Package | Version | Note |
|---|---|---|---|---|
| `@kc/game-content` | dependency | `zod` | 4.6.7 | Schemas. API used: `z.strictObject`, `z.enum(...).exclude`, `z.discriminatedUnion`, `z.record(keySchema, valueSchema)` (two arguments in zod 4), `.superRefine` with `ctx.addIssue({ code: "custom", message, path })`. All verified to work in 4.6.7. |
| `@kc/game-content` | dependency | `@kc/shared` | `workspace:*` | Type-only imports (`DifficultyProfile`, `TileOverride`). Installed. |
| `@kc/game-content` | devDependency | `vitest` 5.1.2, `typescript` 6.0.3 | as listed | From the root workspace (installed). |

## Needs from other tracks

- **Foundation (`m1-foundation.md`):** `packages/game-content` exists as `@kc/game-content` (`"type": "module"`, `src/` entry `src/index.ts`) with a `typecheck` (`tsc --noEmit`) script and no `test` script (tests run from the repository root as the root Vitest project `@kc/game-content`: `pnpm exec vitest run --project @kc/game-content [path]`, with repo-relative paths), strict TypeScript including `noUncheckedIndexedAccess`, and `zod` 4.6.7 plus `@kc/shared` installed for it.
- **`@kc/shared`:** exports the types `DifficultyProfile` and `TileOverride` exactly as in contracts.md §1 (they live in `packages/shared/src/protocol/match.ts`). Task 1 imports them type-only. If they are missing when Task 1 starts, the orchestrator must land contracts.md §1 first.

## Offers to other tracks

- **game-core:** `getLevel`, `listLevels`, `getRecipe`, `getIngredient`, `findTransition`, `itemKindOf`, `TUNING`, `MAP_SYMBOLS`, `STATION_TYPES` as in contracts.md §2.5. The `test-kitchen` key-press script in Task 4 can be reused by core's headless "serve every recipe" test (master task 5.1).
- **renderer / web:** `requiredModelKeys()` returns exactly 97 keys (breakdown in Task 8). It includes `burnt` for every ingredient (fire burns raw food too) and `env:test-kitchen`.
- **server / E2E:** `listLevels({ includeTest: true })`, and the `test-kitchen` level (60 s, one order at a time, 127.5 s order deadline) with the exact script in Task 4.

## Assumptions to reconcile

1. **Starter Kitchen menu.** `implementation-plan.md` 4.1 says the Starter Kitchen serves Fried rice only until Milestone 5. This plan ships the final menu (`banh-mi`, `fried-rice`) from the start, because `game-design.md` §9 defines it that way and a temporary data variant would be thrown away. Tracks that want an M4-only menu must restrict it in their own tests, not in content.
2. **`test-kitchen` size.** The brief says "around 7×5". An 8×6 grid is the smallest that fits: contracts.md §2.6 requires a wall border and at least one sink, dirty-return, serving-window and trash on every level, and Ramen needs four crates, a board, a pot, a bowl stack and a window (11 stations) plus four spawns and walking room.
3. **Short match option.** The contracts have no per-match duration override, so `test-kitchen` itself is the short match: `durationSeconds: 60`.
4. **`RecipeDef.stations`** lists station *types* in a fixed order: `crate`, `board` (if anything is chopped, including food that must be chopped before it is cooked), `stove` (if any cookware is used), `grill` (if anything is grilled), `plate-stack` or `bowl-stack`, `serving-window`. Sink, dirty return and trash are not listed (every level has them). `RecipeDef.cookware` lists cookware in the order `pot`, `pan`, `steamer`. Task 10 checks both are derivable from the components.
5. **`requiredModelKeys`** includes `env:test-kitchen` (the renderer needs an alias of any env model for it) and `ingredient:<id>:burnt` for all 18 ingredients.
6. Overrides in all real levels replace a plain counter `C` with another station. So the station count, and therefore every station id (contracts.md §2.2), is identical at 2, 3 and 4 players. Task 10 asserts it.

## Global Constraints

- Plain, JSON-serialisable data only: no functions, `Map`s or class instances inside definitions. Every exported data value is deep-frozen (`deepFreeze`, Task 1).
- Ids are exactly the strings in `id-registry.md`. Data is in seconds; this package never converts to ticks (tests may use `Math.round(s * 60)`).
- Content imports only `@kc/shared` (types) and `zod`. No `process`, `Date`, DOM or Node modules. No `any`.
- Level grids are copied character for character from `game-design.md` §9 (`test-kitchen` from Task 4). Never retype a grid from memory: copy it from the plan task or the design doc and let the exactness test compare.
- Every data module validates itself at import with `parseList`/`parseEntry`, so a typo fails at load with a message naming the bad entry.
- TypeScript `strict` with `noUncheckedIndexedAccess`; named exports only; tests are Vitest, colocated as `<name>.test.ts`; test output must be clean (no warnings).
- Test-first: write the failing test, see it fail, implement, see it pass.
- Each task ends with one commit of only its own files. Commit messages carry no trailer. Never `git push`.

## Task map

| # | Task | Difficulty | Parallel group |
|---|---|---|---|
| 1 | Schema, parse helpers, deep freeze | medium | A (first) |
| 2 | Ingredients, cookware, containers, recipes | easy | B |
| 3 | Station types, map symbols, tuning, chefs | easy | B |
| 4 | Starter Kitchen and test-kitchen | medium | B |
| 5 | Night Market | medium | B |
| 6 | Floating Restaurant | medium | B |
| 7 | Accessors, cross-reference validation, index | medium | C (needs 2 to 6) |
| 8 | Model keys | easy | D (needs 7) |
| 9 | Grid test-support helper | medium | C (needs 1 and 3; may start as soon as 3 is done) |
| 10 | Consistency tests | hard | D (needs 7 and 9) |

Tasks 2 to 6 only need Task 1 and can run at the same time. Tasks 7 and 9 can run at the same time. Tasks 8 and 10 can run at the same time.

---

### Task 1: Schema, parse helpers, deep freeze
**Status:** done (df0e018, 28d6f1f)
**As built:** `DifficultyProfileSchema.starThresholds` is a tuple of three **integers** (`z.number().int()`), strictly ascending and positive (28d6f1f), because the wire `MatchResult.starThresholds` and core's balance script use integers. Every level's thresholds, including future re-tuning from `docs/balance.md`, must be positive integers. The values of the three real levels come from the balance model, an estimate to be retuned by playtest (the tables below).

**Difficulty:** medium. One big schema file, but every rule is given here; the care is in getting zod 4 refinements and error messages right.
**Milestone:** 4.1 (schemas), 5.1.
**Depends on:** `@kc/shared` types `DifficultyProfile`, `TileOverride` (see "Needs from other tracks").
**Files:**
- Create `packages/game-content/src/schema.ts`
- Create `packages/game-content/src/schema.test.ts`
- Create `packages/game-content/src/freeze.ts`
- Create `packages/game-content/src/freeze.test.ts`

**Interfaces:**
- Consumes: `import type { DifficultyProfile, TileOverride } from "@kc/shared"`; `import { z } from "zod"`.
- Produces from `schema.ts`:
  - Every TypeScript type of contracts.md §2.1, copied verbatim (`IngredientId` … `Tuning`), plus `export type { DifficultyProfile, TileOverride }`.
  - zod schemas, each exported: `ItemStateSchema`, `CookMethodSchema`, `ProcessViaSchema`, `CookwareIdSchema`, `ContainerKindSchema`, `StationTypeSchema`, `TileTypeSchema`, `TransitionSchema`, `IngredientDefSchema`, `CookwareDefSchema`, `ContainerDefSchema`, `StationTypeDefSchema`, `MapSymbolDefSchema`, `RecipeComponentSchema`, `RecipeDefSchema`, `ChefDefSchema`, `SlotColorDefSchema`, `GangplankDefSchema`, `EnvMechanicDefSchema`, `TileOverrideSchema`, `DifficultyProfileSchema`, `LevelDefSchema`, `TuningSchema`.
  - ```ts
    export function parseEntry<S extends z.ZodType>(schema: S, value: unknown, label: string): z.output<S>;
    export function parseList<S extends z.ZodType>(schema: S, values: readonly unknown[], kind: string): z.output<S>[];
    ```
- Produces from `freeze.ts`: `export function deepFreeze<T>(value: T): T;`

**Behaviour:**

1. Copy the types from contracts.md §2.1 unchanged. Build each zod schema with `z.strictObject` (unknown keys are errors). At the bottom of `schema.ts` add a compile-time check that the inferred type of every definition schema is mutually assignable with the hand-written type, so the two cannot drift:
   ```ts
   type Mutual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
   type Check<T extends true> = T;
   export type SchemaTypeChecks = [
     Check<Mutual<z.infer<typeof LevelDefSchema>, LevelDef>>,
     // one entry for each of IngredientDef, CookwareDef, ContainerDef, StationTypeDef, MapSymbolDef,
     // RecipeComponent, RecipeDef, ChefDef, SlotColorDef, GangplankDef, TileOverride, DifficultyProfile, Tuning
   ];
   ```
2. Primitives (use exactly these so messages are stable):
   ```ts
   const kebab = z.string().regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/, "must be lowercase kebab-case");
   const hexColor = z.string().regex(/^#[0-9a-f]{6}$/, "must be a lowercase #rrggbb colour");
   export const ItemStateSchema = z.enum(["raw", "chopped", "cooked", "burnt"]);
   export const CookMethodSchema = z.enum(["boil", "fry", "grill", "steam"]);
   export const ProcessViaSchema = z.enum(["chop", "boil", "fry", "grill", "steam"]);
   export const CookwareIdSchema = z.enum(["pot", "pan", "steamer"]);
   export const ContainerKindSchema = z.enum(["plate", "bowl"]);
   export const StationTypeSchema = z.enum(["counter", "crate", "board", "stove", "grill", "sink",
     "plate-stack", "bowl-stack", "dirty-return", "serving-window", "trash"]);
   export const TileTypeSchema = z.enum(["floor", "wall", "water", "gangplank"]);
   ```
3. Rules per definition schema (the refinement message text is what the tests look for; use these words):
   - `TransitionSchema`: `seconds` positive; `from` is `"raw"` or `"chopped"`; `to` is `"chopped"` or `"cooked"`. Refine: `to` is `"chopped"` exactly when `via` is `"chop"` (message `to must be "chopped" exactly when via is "chop"`); a `chop` transition must have `from: "raw"` (message `chop must start from raw`).
   - `IngredientDefSchema`: `id` kebab; `nameKey === "ingredient.<id>"` (message `nameKey must be "ingredient.<id>"` with the real id substituted); `cookedNameKey`, when present, equals `"ingredient.<id>.cooked"`; the same `(from, via)` pair appears at most once (message `duplicate transition <from>/<via>`, path `["transitions", index]`); a cook transition's `to` is `"cooked"` (already implied by the rule above).
   - `CookwareDefSchema`: `nameKey === "cookware.<id>"`; `capacity` is an integer ≥ 1; `method` matches the id (`pot` boil, `pan` fry, `steamer` steam).
   - `ContainerDefSchema`: `nameKey === "container.<id>"`; `stack` matches (`plate` → `plate-stack`, `bowl` → `bowl-stack`).
   - `StationTypeDefSchema`: `nameKey === "station.<type>"`; `flammable` implies `holdsItem`.
   - `MapSymbolDefSchema`: `z.discriminatedUnion("kind", [...])` with `tile` (`tile: TileTypeSchema`), `spawn` (`spawnIndex`: union of literals 0, 1, 2, 3), `station` (`station: StationTypeSchema.exclude(["crate"])`, optional `cookware: CookwareIdSchema`, optional `extinguisher: z.literal(true)`).
   - `RecipeComponentSchema`: `ingredient` kebab; `state` is `raw`, `chopped` or `cooked`; `method` is present exactly when `state === "cooked"` (messages `cooked component needs a method`, `method is only allowed on cooked components`).
   - `RecipeDefSchema`: `nameKey === "recipe.<id>"`; `icon === "dish:<id>"`; at least one component; `baseScore` integer > 0; `deadlineSeconds` > 0; `difficulty` is literal 1, 2 or 3; `stations` and `cookware` contain no duplicates (message `duplicate entry <value>`).
   - `ChefDefSchema`: `nameKey === "chef.<id>"`; `uniformColor` hexColor; `hat` is one of `tall puffy bandana beret tall-leaf headband`; `face` one of `round-eyes sleepy-eyes big-smile freckles glasses rosy-cheeks`.
   - `SlotColorDefSchema`: `id` one of `coral sky lime sun`; `slot` literal 0–3; `color` hexColor.
   - `GangplankDefSchema`: `id: z.literal("gangplank")`, `extendedSeconds` and `retractedSeconds` each at least `MIN_GANGPLANK_PHASE_SECONDS` (`1 / 60`, one whole tick, conservatively: a shorter phase makes the simulation throw mid-match), `startsExtended` boolean. `EnvMechanicDefSchema = GangplankDefSchema` (a `z.discriminatedUnion("id", [GangplankDefSchema])` is also fine).
   - `TileOverrideSchema`: `x`, `y` integers ≥ 0; `symbol` a string of length 1.
   - `DifficultyProfileSchema`: `orderInterval` > 0; `maxActiveOrders` integer ≥ 1; `recipeWeights: z.record(z.string(), z.number().min(0))`; `deadlineMultiplier` > 0; `starThresholds: z.tuple([z.number(), z.number(), z.number()])` refined strictly ascending with all > 0 (message `starThresholds must be strictly ascending and positive`); `plateCount`, `bowlCount` integers ≥ 0; `extraStations: z.array(TileOverrideSchema)`.
   - `LevelDefSchema` (`superRefine`): `id` kebab; `nameKey === "level.<id>"`; `grid` has at least 3 rows, every row a non-empty string and all rows the same length (message `grid row <y> has length <n>, expected <w>`); `crates` keys are single lowercase letters a–z; `menu` non-empty with no duplicates; `durationSeconds` > 0; `profiles` is `z.strictObject({ "2": P, "3": P, "4": P })`; for each profile, the keys of `recipeWeights` equal the set `menu` (message `profile <n>: recipeWeights keys must equal menu`) and at least one weight is > 0; no two `environment` entries share an id; `testOnly` boolean. Cross-checks that need `MAP_SYMBOLS` (unknown characters, reachability, stations) are NOT here: they belong to Task 10, because `stations.ts` imports this file and a cycle would result.
   - `TuningSchema`: every key of `Tuning` is a number > 0, `maxCombo` is an integer ≥ 1, `chefPushFraction` and `repeatRecipeWeightFactor` are in (0, 1], `burnWarnSeconds < burnSeconds`, `tipHigh > tipMid > tipLow`.
4. `parseEntry(schema, value, label)`: `safeParse`; on success return `data`; on failure throw `new Error(\`Invalid ${label}:\n${lines}\`)` where each line is `  <path joined by "."|"(root)">: <issue message>`.
5. `parseList(schema, values, kind)`: for each value, call `parseEntry` with label `` `${kind} "${id}"` `` where `id` is `value.id` when it is a string, else `#<index>` (so a bad entry is named by its id). After parsing, if two entries share an `id`, throw `Error('Duplicate <kind> id "<id>"')`. Returns the parsed array (a new array of new objects).
6. `deepFreeze(value)`: recursively `Object.freeze` plain objects and arrays (skip primitives and already-frozen values) and return the same value.

**Tests:** (`schema.test.ts`, `freeze.test.ts`; use small literal objects)
- A valid ingredient `{ id: "pork", nameKey: "ingredient.pork", transitions: [chop raw→chopped 2, grill chopped→cooked 8] }` parses.
- Ingredient with `nameKey: "ingredient.porc"` fails and the message contains `ingredient.pork`; with a duplicate `(raw, boil)` pair fails with `duplicate transition raw/boil`; with an extra key `foo` fails (`Unrecognized key`).
- Transition `{ via: "chop", from: "raw", to: "cooked", seconds: 1 }` fails with the `to must be "chopped"` message; `{ via: "chop", from: "chopped", to: "chopped", seconds: 1 }` fails with `chop must start from raw`; `seconds: 0` fails.
- `cookedNameKey: "ingredient.pork.cooked"` is accepted; `"x"` is rejected.
- Cookware `{ id: "pot", method: "fry", ... }` fails; container `bowl` with `stack: "plate-stack"` fails.
- Station type `{ type: "crate", holdsItem: false, flammable: true }` fails.
- `MapSymbolDef` `{ kind: "station", station: "crate" }` fails; `{ kind: "station", station: "stove", cookware: "pot" }` and `{ kind: "spawn", spawnIndex: 3 }` and `{ kind: "tile", tile: "water" }` pass; `spawnIndex: 4` fails.
- Recipe component `{ ingredient: "rice", state: "cooked" }` fails (`cooked component needs a method`); `{ ingredient: "carrot", state: "chopped", method: "boil" }` fails; `{ ingredient: "rice", state: "cooked", method: "boil" }` passes.
- Recipe with `icon: "dish:other"` fails; `stations: ["crate", "crate"]` fails; `difficulty: 4` fails.
- Chef with `uniformColor: "red"` or `"#FF0000"` fails; `hat: "crown"` fails.
- Profile with `starThresholds: [60, 60, 180]` fails (`strictly ascending`); `[0, 10, 20]` fails; `maxActiveOrders: 0` fails; `plateCount: -1` fails.
- Level with grid rows of lengths 5, 5, 4 fails with `grid row 2 has length 4, expected 5`; with `recipeWeights` keys different from `menu` fails with `profile 3: recipeWeights keys must equal menu`; with all weights 0 fails; with two `gangplank` entries fails; with `crates: { A: "rice" }` fails.
- Tuning with `burnWarnSeconds: 9` fails; with `tipHigh: 4` fails; `maxCombo: 2.5` fails.
- `parseEntry` error text starts with `Invalid ingredient "pork":` and contains the dotted path `transitions.1.seconds`. `parseList` names the failing entry by id and reports `Duplicate ingredient id "pork"` for a repeated id; for a value without a string id the label contains `#1`.
- `deepFreeze({ a: [1, { b: 2 }] })`: the object, the array and the nested object are frozen; `push` on the array throws `TypeError`; frozen input is returned unchanged (same reference).
- A type-level test: `schema.ts` compiles with `SchemaTypeChecks` (covered by `typecheck`).

**Done when:** `pnpm exec vitest run --project @kc/game-content packages/game-content/src/schema.test.ts packages/game-content/src/freeze.test.ts` passes with no warnings, and `pnpm --filter @kc/game-content typecheck` is clean. One commit.

---

### Task 2: Ingredients, cookware, containers, recipes
**Status:** done (4525296)

**Difficulty:** easy. Pure transcription of the tables below into data files, plus table-driven tests.
**Milestone:** 4.1, 5.1.
**Depends on:** Task 1.
**Files:**
- Create `packages/game-content/src/ingredients.ts`, `ingredients.test.ts`
- Create `packages/game-content/src/cookware.ts`, `cookware.test.ts`
- Create `packages/game-content/src/recipes.ts`, `recipes.test.ts`

**Interfaces:**
- Consumes: from `./schema`: `IngredientDef`, `CookwareDef`, `ContainerDef`, `RecipeDef`, `IngredientDefSchema`, `CookwareDefSchema`, `ContainerDefSchema`, `RecipeDefSchema`, `parseList`; from `./freeze`: `deepFreeze`.
- Produces:
  ```ts
  // ingredients.ts
  export const INGREDIENTS: readonly IngredientDef[];   // registry order, 18 entries
  // cookware.ts
  export const COOKWARE: readonly CookwareDef[];        // pot, pan, steamer
  export const CONTAINERS: readonly ContainerDef[];     // plate, bowl
  // recipes.ts
  export const RECIPES: readonly RecipeDef[];           // registry order, 6 entries
  ```
  Each is `deepFreeze(parseList(Schema, raw, "<kind>"))` evaluated at import.

**Behaviour:**

`INGREDIENTS`, in this order. `nameKey` is `ingredient.<id>`. `cookedNameKey` is set only where the table says so. Transitions are listed in the order shown (`via`: `from` → `to`, seconds). Burning is not listed.

| id | transitions | cookedNameKey |
|---|---|---|
| `bread` | grill: raw → cooked, 5 | |
| `pork` | chop: raw → chopped, 2; grill: chopped → cooked, 8 | |
| `cucumber` | chop: raw → chopped, 1.5 | |
| `carrot` | chop: raw → chopped, 1.5; boil: chopped → cooked, 6 | |
| `onion` | chop: raw → chopped, 1.5 | |
| `rice` | boil: raw → cooked, 10 | |
| `egg` | fry: raw → cooked, 6; boil: raw → cooked, 7 | |
| `soup-bones` | boil: raw → cooked, 12 | `ingredient.soup-bones.cooked` |
| `rice-noodles` | boil: raw → cooked, 6 | |
| `beef` | chop: raw → chopped, 2.5 | |
| `herbs` | chop: raw → chopped, 1 | |
| `rice-paper` | none (`transitions: []`, used as is) | |
| `shrimp` | steam: raw → cooked, 8 | |
| `lettuce` | chop: raw → chopped, 1.5 | |
| `wheat-noodles` | boil: raw → cooked, 8 | |
| `chicken` | chop: raw → chopped, 2.5; boil: chopped → cooked, 9 | |
| `potato` | chop: raw → chopped, 2; boil: chopped → cooked, 9 | |
| `curry-block` | boil: raw → cooked, 6 | `ingredient.curry-block.cooked` |

Example entry shape: `{ id: "pork", nameKey: "ingredient.pork", transitions: [{ via: "chop", from: "raw", to: "chopped", seconds: 2 }, { via: "grill", from: "chopped", to: "cooked", seconds: 8 }] }`.

`COOKWARE`: `{ id: "pot", nameKey: "cookware.pot", method: "boil", capacity: 4 }`, `{ id: "pan", nameKey: "cookware.pan", method: "fry", capacity: 1 }`, `{ id: "steamer", nameKey: "cookware.steamer", method: "steam", capacity: 2 }`.
`CONTAINERS`: `{ id: "plate", nameKey: "container.plate", stack: "plate-stack" }`, `{ id: "bowl", nameKey: "container.bowl", stack: "bowl-stack" }`.

`RECIPES`, in this order. `nameKey` is `recipe.<id>`, `icon` is `dish:<id>`. A component is written `ingredient state (method)`; "chopped" and "raw" components have no `method`.

| id | container | components | baseScore | deadlineSeconds | difficulty | stations | cookware |
|---|---|---|---|---|---|---|---|
| `banh-mi` | plate | bread cooked (grill); pork cooked (grill); cucumber chopped; carrot chopped | 20 | 75 | 1 | crate, board, grill, plate-stack, serving-window | (none) |
| `fried-rice` | plate | rice cooked (boil); egg cooked (fry); carrot chopped; onion chopped | 20 | 80 | 1 | crate, board, stove, plate-stack, serving-window | pot, pan |
| `pho-bo` | bowl | soup-bones cooked (boil); rice-noodles cooked (boil); beef chopped; herbs chopped | 25 | 90 | 2 | crate, board, stove, bowl-stack, serving-window | pot |
| `spring-rolls` | plate | rice-paper raw; shrimp cooked (steam); lettuce chopped; rice-noodles cooked (boil) | 25 | 90 | 2 | crate, board, stove, plate-stack, serving-window | pot, steamer |
| `ramen` | bowl | soup-bones cooked (boil); wheat-noodles cooked (boil); egg cooked (boil); chicken cooked (boil) | 30 | 100 | 3 | crate, board, stove, bowl-stack, serving-window | pot |
| `curry-rice` | plate | rice cooked (boil); chicken cooked (boil); potato cooked (boil); carrot cooked (boil); curry-block cooked (boil) | 35 | 110 | 3 | crate, board, stove, plate-stack, serving-window | pot |

(`pho-bo`'s broth is `soup-bones` cooked by boil; `curry-rice`'s curry sauce is `curry-block` cooked by boil. Display names come from `cookedNameKey`, not from the recipe.)

**Tests:**
- `INGREDIENTS.map(i => i.id)` equals `["bread","pork","cucumber","carrot","onion","rice","egg","soup-bones","rice-noodles","beef","herbs","rice-paper","shrimp","lettuce","wheat-noodles","chicken","potato","curry-block"]`.
- A table-driven test holding the transitions table above as `[id, via, from, to, seconds][]` and checking each ingredient has exactly those transitions in that order (total 22 transitions: bread 1, pork 2, cucumber 1, carrot 2, onion 1, rice 1, egg 2, soup-bones 1, rice-noodles 1, beef 1, herbs 1, rice-paper 0, shrimp 1, lettuce 1, wheat-noodles 1, chicken 2, potato 2, curry-block 1).
- Only `soup-bones` and `curry-block` have `cookedNameKey`, with the values above. `rice-paper.transitions` is empty.
- `egg` has both a `fry` and a `boil` transition from `raw`.
- `COOKWARE` is `[pot boil 4, pan fry 1, steamer steam 2]`; `CONTAINERS` is `[plate/plate-stack, bowl/bowl-stack]`.
- `RECIPES.map(r => r.id)` equals `["banh-mi","fried-rice","pho-bo","spring-rolls","ramen","curry-rice"]`.
- Table-driven: for each recipe the container, base score, deadline, difficulty, stations, cookware and its component multiset (compare after sorting by ingredient) equal the table. Component counts are 4, 4, 4, 4, 4, 5.
- Every `cooked` component has a `method`; no other component has one.
- Derivation: `stations` and `cookware` can be recomputed from the components (this is the rule from "Assumptions" item 4, implemented as a small function in the test): `board` iff some component is `chopped` or is a `cooked` component of an ingredient whose only path to its method goes through chopping (use the ingredient table: carrot/chicken/potato/pork cooked components need a board); `stove` iff any non-grill method; `grill` iff any grill method; the stack matches the container. Result equals the stored arrays.
- Exports are frozen: `Object.isFrozen(INGREDIENTS)`, of `INGREDIENTS[0]`, and of `INGREDIENTS[1]?.transitions`.
- Importing a copy with a typo (call `parseList(IngredientDefSchema, [{ id: "pork", nameKey: "ingredient.porc", transitions: [] }], "ingredient")`) throws an error whose message contains `ingredient "pork"`.

**Done when:** `pnpm exec vitest run --project @kc/game-content packages/game-content/src/ingredients.test.ts packages/game-content/src/cookware.test.ts packages/game-content/src/recipes.test.ts` passes; `pnpm --filter @kc/game-content typecheck` is clean. One commit.

---

### Task 3: Station types, map symbols, tuning, chefs
**Status:** done (cb93ac3)

**Difficulty:** easy. Tables to transcribe.
**Milestone:** 4.1, 5.2, 5.5.
**Depends on:** Task 1.
**Files:**
- Create `packages/game-content/src/stations.ts`, `stations.test.ts`
- Create `packages/game-content/src/tuning.ts`, `tuning.test.ts`
- Create `packages/game-content/src/chefs.ts`, `chefs.test.ts`

**Interfaces:**
- Consumes: from `./schema`: `StationType`, `StationTypeDef`, `MapSymbolDef`, `Tuning`, `ChefDef`, `SlotColorDef`, `StationTypeDefSchema`, `MapSymbolDefSchema`, `TuningSchema`, `ChefDefSchema`, `SlotColorDefSchema`, `parseEntry`, `parseList`; `deepFreeze`.
- Produces:
  ```ts
  // stations.ts
  export const MAP_SYMBOLS: Readonly<Record<string, MapSymbolDef>>;      // 22 keys
  export const STATION_TYPES: Readonly<Record<StationType, StationTypeDef>>;
  // tuning.ts
  export const TUNING: Readonly<Tuning>;
  // chefs.ts
  export const CHEFS: readonly ChefDef[];            // tomato, basil, blueberry, mango, taro, peach
  export const SLOT_COLORS: readonly SlotColorDef[]; // index = slot
  ```

**Behaviour:**

`STATION_TYPES` (`nameKey` = `station.<type>`):

| type | holdsItem | flammable |
|---|---|---|
| `counter` | true | true |
| `crate` | true | false |
| `board` | true | true |
| `stove` | true | true |
| `grill` | true | true |
| `sink` | false | false |
| `plate-stack` | false | false |
| `bowl-stack` | false | false |
| `dirty-return` | false | false |
| `serving-window` | false | false |
| `trash` | false | false |

`MAP_SYMBOLS` (exactly these 22 keys; a lowercase letter is never a key, it is a crate):

| Symbol | Definition |
|---|---|
| `#` | `{ kind: "tile", tile: "wall" }` |
| `.` | `{ kind: "tile", tile: "floor" }` |
| `~` | `{ kind: "tile", tile: "water" }` |
| `=` | `{ kind: "tile", tile: "gangplank" }` |
| `1` `2` `3` `4` | `{ kind: "spawn", spawnIndex: 0 }` … `3` |
| `C` | `{ kind: "station", station: "counter" }` |
| `X` | `{ kind: "station", station: "counter", extinguisher: true }` |
| `B` | `{ kind: "station", station: "board" }` |
| `U` | `{ kind: "station", station: "stove", cookware: "pot" }` |
| `F` | `{ kind: "station", station: "stove", cookware: "pan" }` |
| `M` | `{ kind: "station", station: "stove", cookware: "steamer" }` |
| `S` | `{ kind: "station", station: "stove" }` |
| `G` | `{ kind: "station", station: "grill" }` |
| `K` | `{ kind: "station", station: "sink" }` |
| `P` | `{ kind: "station", station: "plate-stack" }` |
| `W` | `{ kind: "station", station: "bowl-stack" }` |
| `D` | `{ kind: "station", station: "dirty-return" }` |
| `O` | `{ kind: "station", station: "serving-window" }` |
| `T` | `{ kind: "station", station: "trash" }` |

`TUNING` (every value is exact; unit in the comment of contracts.md §2.1):

```ts
{
  chefRadius: 0.35, walkSpeed: 4.2, acceleration: 40, dashSpeed: 11, dashSeconds: 0.15,
  dashCooldownSeconds: 0.6, chefPushFraction: 0.5,
  targetRange: 1.1, targetHalfAngleDeg: 60, dropReach: 0.75, extinguisherRange: 2.0,
  throwSpeed: 8, throwRange: 5, catchRadius: 0.5,
  burnWarnSeconds: 4, burnSeconds: 8, igniteSeconds: 6, fireSpreadSeconds: 10, extinguishSeconds: 1.5,
  dirtyReturnSeconds: 7, washSeconds: 2.5, equipmentRespawnSeconds: 3,
  countdownSeconds: 3, secondOrderDelaySeconds: 3, repeatRecipeWeightFactor: 0.35, disconnectDropSeconds: 3,
  tipHigh: 12, tipMid: 8, tipLow: 4, maxCombo: 4, expiryPenalty: 10,
}
```

`CHEFS` (`nameKey` = `chef.<id>`), in this order:

| id | uniformColor | hat | face |
|---|---|---|---|
| `tomato` | `#d9402f` | `tall` | `round-eyes` |
| `basil` | `#3f9d4a` | `puffy` | `sleepy-eyes` |
| `blueberry` | `#3f6fd8` | `bandana` | `big-smile` |
| `mango` | `#f2b72c` | `beret` | `freckles` |
| `taro` | `#7b4fb5` | `tall-leaf` | `glasses` |
| `peach` | `#f28c4a` | `headband` | `rosy-cheeks` |

`SLOT_COLORS`: `{ id: "coral", slot: 0, color: "#ff6b5e" }`, `{ id: "sky", slot: 1, color: "#4cb4f5" }`, `{ id: "lime", slot: 2, color: "#8bd43a" }`, `{ id: "sun", slot: 3, color: "#ffc933" }`.

`STATION_TYPES` and `MAP_SYMBOLS` are built from raw literals, each entry validated with `parseEntry` (label `` `map symbol "<c>"` `` and `` `station type "<type>"` ``), then deep-frozen. `TUNING` is `deepFreeze(parseEntry(TuningSchema, raw, "tuning"))`.

**Tests:**
- `Object.keys(MAP_SYMBOLS).sort()` equals the 22 symbols `# . ~ = 1 2 3 4 C X B U F M S G K P W D O T` sorted; no key is a lowercase letter.
- Each row of the table: e.g. `MAP_SYMBOLS.X` is a counter with `extinguisher: true`; `U`/`F`/`M` carry `pot`/`pan`/`steamer`; `S` has no `cookware`; `MAP_SYMBOLS["3"]` is spawn index 2; `MAP_SYMBOLS["="]` is tile gangplank.
- `Object.keys(STATION_TYPES)` has the 11 types of the registry; the holdsItem/flammable table matches; `flammable` types are exactly `counter board stove grill`; `holdsItem` types are those plus `crate`.
- `TUNING` equals the object above (deep equality) and is frozen. Tick conversions with `Math.round(s * 60)`: `dashSeconds` 9, `dashCooldownSeconds` 36, `burnWarnSeconds` 240, `burnSeconds` 480, `burnSeconds + igniteSeconds` 840, `fireSpreadSeconds` 600, `extinguishSeconds` 90, `washSeconds` 150, `dirtyReturnSeconds` 420, `countdownSeconds` 180, `equipmentRespawnSeconds` 180, `secondOrderDelaySeconds` 180, `disconnectDropSeconds` 180.
- `CHEFS.map(c => c.id)` equals the registry order; every field matches the table; all six hats and all six faces are distinct; all six colours distinct.
- `SLOT_COLORS.map(s => s.id)` equals `["coral","sky","lime","sun"]` and `SLOT_COLORS[i].slot === i`.
- A malformed chef literal passed to `parseList(ChefDefSchema, ...)` throws with `chef "<id>"` in the message (proves the load path names the entry).

**Done when:** `pnpm exec vitest run --project @kc/game-content packages/game-content/src/stations.test.ts packages/game-content/src/tuning.test.ts packages/game-content/src/chefs.test.ts` passes; `pnpm --filter @kc/game-content typecheck` clean. One commit.

---

### Task 4: Starter Kitchen and test-kitchen
**Status:** done (c8c3fae)

**Difficulty:** medium. The grids and profile numbers are given, but the test-kitchen layout and its key-press script must be checked tile by tile.
**Milestone:** 4.1, 4.11 (data), 5.6, 5.7.
**Depends on:** Task 1.
**Files:**
- Create `packages/game-content/src/levels/starter-kitchen.ts`, `starter-kitchen.test.ts`
- Create `packages/game-content/src/levels/test-kitchen.ts`, `test-kitchen.test.ts`

**Interfaces:**
- Consumes: `LevelDef`, `LevelDefSchema`, `parseEntry` from `../schema`; `deepFreeze` from `../freeze`.
- Produces: `export const STARTER_KITCHEN: LevelDef;` and `export const TEST_KITCHEN: LevelDef;` (each `deepFreeze(parseEntry(LevelDefSchema, raw, 'level "<id>"'))`).

**Behaviour:**

**Starter Kitchen** (`id: "starter-kitchen"`, `nameKey: "level.starter-kitchen"`, 14 × 10, `durationSeconds: 240`, `environment: []`, `testOnly: false`, `menu: ["banh-mi", "fried-rice"]`).

Grid (copy exactly; this is `game-design.md` §9 level 1):
```
##############
#CbkuCOOCreoC#
#C..........C#
#c.1......2.U#
#B...CCCC...F#
#B...CCCC...G#
#C.3......4.G#
#T..........C#
#CPCKCDCXCCCC#
##############
```
`crates`: `{ b: "bread", k: "pork", u: "cucumber", c: "carrot", r: "rice", e: "egg", o: "onion" }`.

Profiles (`bowlCount` is 0 everywhere because no dish on the menu uses a bowl; the level has no bowl stack):

| | 2 players | 3 players | 4 players |
|---|---|---|---|
| orderInterval | 22 | 18 | 15 |
| maxActiveOrders | 3 | 4 | 5 |
| recipeWeights `banh-mi` / `fried-rice` | 40 / 60 | 50 / 50 | 60 / 40 |
| deadlineMultiplier | 1.0 | 0.95 | 0.9 |
| starThresholds (from the balance model, Milestone 5) | [105, 170, 340] | [190, 320, 550] | [270, 450, 755] |
| plateCount | 4 | 5 | 6 |
| bowlCount | 0 | 0 | 0 |
| extraStations | `[]` | `[{ x: 5, y: 4, symbol: "B" }]` | `[{ x: 5, y: 4, symbol: "B" }, { x: 8, y: 5, symbol: "G" }]` |

Why these numbers: orderInterval, maxActiveOrders, deadlines, plates and stars are the example table of `game-design.md` §8. Both dishes are difficulty 1, but Bánh mì has more hands-on work (three chops and two grill runs, 13 s of grilling), so more players shift the mix from 40% to 60% Bánh mì. The island is the 4 × 2 block of counters at x 5 to 8, y 4 to 5. The third board goes on the prep (left) side of the island at (5,4), next to the two boards on the left wall; the fourth-player grill goes on the cooking (right) side at (8,5), facing the stove column. Every override replaces a plain counter, so no required station is lost and station ids do not change between player counts.

**test-kitchen** (`id: "test-kitchen"`, `nameKey: "level.test-kitchen"`, 8 × 6, `durationSeconds: 60`, `environment: []`, `testOnly: true`, `menu: ["ramen"]`).

Why Ramen: it is the real recipe that needs the fewest steps. All four components are boiled, so a single pot (capacity 4) holds the whole dish, and only one thing is chopped (the chicken, 2.5 s). No new recipe id is needed, so the registry, renderer and i18n are untouched. Why not a test-only recipe: recipes are global (`listRecipes()`), so a new one would add an id, a `dish:` model and a name to every track.

Grid:
```
########
##nU.O##
#g1..4e#
#K3.2.T#
##WBhD##
########
```
`crates`: `{ n: "soup-bones", g: "wheat-noodles", e: "egg", h: "chicken" }`.

Profile (the same for 2, 3 and 4 players, so every E2E run sees the same numbers): `orderInterval: 30`, `maxActiveOrders: 1` (one order at a time: after a serve the next order appears at once), `recipeWeights: { ramen: 1 }`, `deadlineMultiplier: 3` (Ramen's 42.5 s becomes 127.5 s, longer than the match, so nothing expires), `starThresholds: [30, 90, 150]`, `plateCount: 0`, `bowlCount: 2`, `extraStations: []`. Expected score of the first served order, served early: 22 base + 12 tip × combo 1 = 34, which is 1 star; a second order served in order scores 22 + 12 × 2 = 46 more.

Layout facts the E2E script relies on (tile `(x, y)`, `x` right, `y` down; "up" is `y - 1`). Spawn `1` is at (2,2), `2` at (4,3), `3` at (2,3), `4` at (5,2).

| Standing on | Facing | Touches |
|---|---|---|
| (2,2) | up | `n` soup-bones crate at (2,1) |
| (2,2) | left | `g` wheat-noodles crate at (1,2) |
| (3,2) | up | `U` stove with pot at (3,1) |
| (4,1) | left | `U` pot |
| (4,1) | right | `O` serving window at (5,1) |
| (5,2) | right | `e` egg crate at (6,2) |
| (5,2) | up | `O` serving window |
| (4,3) | down | `h` chicken crate at (4,4) |
| (3,3) | down | `B` chopping board at (3,4) |
| (2,3) | down | `W` bowl stack at (2,4) |
| (2,3) | left | `K` sink at (1,3) |
| (5,3) | down | `D` dirty return at (5,4) |
| (5,3) | right | `T` trash at (6,3) |

The pot can be reached from two tiles, (3,2) and the nook (4,1), so two chefs can load it at once. The nook also touches the serving window.

Key-press script for ONE chef (any player count; the others stand still). A chef faces the way it last moved, and pressing a direction against a solid station only turns it, so "face X" means "tap that direction key". Stand within about 0.3 tiles of a tile centre. `E` is interact, `Space` is held.

| # | Where | Keys | Result |
|---|---|---|---|
| 1 | spawn 1 at (2,2) | face up, `E` | takes soup bones |
| 2 | move to (3,2) | face up, `E` | bones into the pot |
| 3 | move to (2,2) | face left, `E` | takes wheat noodles |
| 4 | move to (3,2) | face up, `E` | noodles into the pot |
| 5 | move to (5,2) | face right, `E` | takes an egg |
| 6 | move to (4,2), then (4,1) | face left, `E` | egg into the pot |
| 7 | move to (4,3) | face down, `E` | takes chicken |
| 8 | move to (3,3) | face down, `E` | chicken onto the board |
| 9 | same | hold `Space` for 2.6 s | chicken chopped (150 ticks) |
| 10 | same | `E` | picks the chopped chicken up |
| 11 | move to (3,2) | face up, `E` | chopped chicken into the pot (the pot now has 4 items, full) |
| 12 | move to (2,3) | face down, `E` | takes a bowl |
| 13 | move to (4,1) via (3,3), (4,3), (4,2) | face left, `E` (repeat every 0.5 s until the bowl has contents) | pours all four into the bowl; rejected with `not_cooked` until the chicken, the last ingredient, has boiled for 11 s (harmless) |
| 14 | same | face right, `E` | serves at the window: `orderServed`, score 34 |

That is 13 `E` presses and one `Space` hold, about 27 s of match time for one chef. The pot must be poured within 8 s after everything is cooked (burn timer, `burnSeconds`), so keep pressing `E` at step 13.

Split between chefs (each starts next to what it needs): chef 1 (2,2) does steps 1 to 4; chef 4 (5,2) does steps 5 and 6; chef 2 (4,3) does steps 7 to 11, using the nook (4,1) instead of (3,2) if chef 1 is still at (3,2); chef 3 (2,3) does step 12 and then 13 and 14 once chef 4 has left the nook. With 2 players, chef 1 does steps 1 to 6 and chef 2 does 7 to 14. Count of `E` presses summed over chefs is 13 in every split.

**Tests:**
- `STARTER_KITCHEN.grid` equals the ten literal rows above (`toEqual`), 14 wide, 10 tall, every row 14 characters. `crates`, `menu`, `durationSeconds`, `environment` equal the values above.
- The three profiles equal the table above exactly (all fields, with `recipeWeights` keys `banh-mi` and `fried-rice`); weights sum to 100 in each; `extraStations` lengths are 0, 1, 2; each override's target in `grid` is `"C"`.
- Symbol counts on the base grid (do not count `C`): `O` 2, `U` 1, `F` 1, `G` 2, `B` 2, `P` 1, `K` 1, `D` 1, `T` 1, `X` 1, and none of `W`, `M`, `S`. Spawn tiles: `1` at (2,2), `2` at (11,2), `3` at (2,7), `4` at (11,7).
- `TEST_KITCHEN.grid` equals the six literal rows above; `testOnly` is true; `durationSeconds` is 60; `menu` is `["ramen"]`; the three profiles are identical and equal the values above.
- Spawn positions: `"1"` at (2,2), `"2"` at (4,3), `"3"` at (2,3), `"4"` at (5,2) (search the grid).
- Adjacency table: for every row of the "Layout facts" table, the symbol of the neighbouring tile in that direction equals the one listed (`n`, `g`, `U`, `U`, `O`, `e`, `O`, `h`, `B`, `W`, `K`, `D`, `T`), and the standing tile itself is `.` or a spawn digit. Also `(4,1)` is `.` and its only walkable neighbour is `(4,2)`.
- Every character of the test-kitchen grid is in `# . 1 2 3 4 n g e h U O K B W D T`; border characters are all `#`.
- Both level exports are frozen; mutating `STARTER_KITCHEN.grid.push("x")` throws `TypeError`.

**Done when:** `pnpm exec vitest run --project @kc/game-content packages/game-content/src/levels/starter-kitchen.test.ts packages/game-content/src/levels/test-kitchen.test.ts` passes; `pnpm --filter @kc/game-content typecheck` clean. One commit.

---

### Task 5: Night Market
**Status:** done (5f824e2)

**Difficulty:** medium. Grid and legend are copied, but the profile numbers and override tiles are design decisions recorded here and must be transcribed exactly.
**Milestone:** 5.6, 5.7.
**Depends on:** Task 1.
**Files:**
- Create `packages/game-content/src/levels/night-market.ts`, `night-market.test.ts`

**Interfaces:**
- Consumes: `LevelDef`, `LevelDefSchema`, `parseEntry` from `../schema`; `deepFreeze` from `../freeze`.
- Produces: `export const NIGHT_MARKET: LevelDef;`

**Behaviour:**

`id: "night-market"`, `nameKey: "level.night-market"`, 16 × 11, `durationSeconds: 270`, `environment: []`, `testOnly: false`, `menu: ["pho-bo", "banh-mi", "spring-rolls"]`.

Grid (copy exactly; `game-design.md` §9 level 2):
```
################
#CbkucCOOCfhnvC#
#1............2#
#C.BBGG..UUMM.C#
#p............l#
#s.CCCC..CCCC.C#
#C.3........4.C#
#K.CC..CC..BB.T#
#D............W#
#CPCCXCCCCCCCCC#
################
```
`crates`: `{ b: "bread", k: "pork", u: "cucumber", c: "carrot", f: "beef", h: "herbs", n: "soup-bones", v: "rice-noodles", p: "rice-paper", s: "shrimp", l: "lettuce" }`.

Reasoning behind the profiles. The level is harder than the Starter Kitchen: three dishes, a slow broth (14 s now), one sink and one dirty return for the whole kitchen, aisles one tile wide and little counter space, so values start gentler for 2 players and the deadline multiplier is above 1 there. Pho and spring rolls are difficulty 2, Bánh mì difficulty 1, so the Bánh mì share falls as players are added. The level has 4 boards, 2 grills, 2 pots, 2 steamers, so extra capacity goes where more players will crowd: a board in the cooking corner, then a third pot (Pho and spring rolls, 80% of orders at 4 players, both boil noodles). Bowls are scarce on purpose (there is one bowl stack). Star thresholds assume an average order is worth about 35 points (base about 24 plus about 11 tip and combo) and that a good team finishes about 5.4, 7.1 and 9.3 orders at 2, 3 and 4 players (45%, 55%, 55% of the orders offered); 1 star is about 0.35 and 2 stars about 0.66 of the 3-star score. They are placeholders for the balance model (master task 5.8) and are easy to edit.

| | 2 players | 3 players | 4 players |
|---|---|---|---|
| orderInterval | 26 | 21 | 17 |
| maxActiveOrders | 3 | 4 | 5 |
| recipeWeights `pho-bo` / `banh-mi` / `spring-rolls` | 30 / 40 / 30 | 35 / 30 / 35 | 40 / 20 / 40 |
| deadlineMultiplier | 1.1 | 1.0 | 0.95 |
| starThresholds (from the balance model, Milestone 5) | [210, 350, 560] | [300, 495, 755] | [365, 610, 935] |
| plateCount | 3 | 4 | 5 |
| bowlCount | 2 | 3 | 3 |
| extraStations | `[]` | `[{ x: 10, y: 5, symbol: "B" }]` | `[{ x: 10, y: 5, symbol: "B" }, { x: 9, y: 5, symbol: "U" }]` |

Override tiles: row 5 is `#s.CCCC..CCCC.C#`, so (9,5) and (10,5) are counters in the stall row under the pots at (9,3) and (10,3). A chef standing in the aisle at (10,4) then touches the pot above and the new board below (chop, then drop into the pot); the 4-player pot at (9,5) sits next to that board.

**Tests:**
- `NIGHT_MARKET.grid` equals the eleven literal rows above, 16 wide and 11 tall, all rows 16 characters; `crates`, `menu`, `durationSeconds`, `environment` equal the values above.
- The three profiles equal the table exactly, all fields (`recipeWeights` keys are exactly the menu); weights sum to 100; `extraStations` lengths 0, 1, 2; every override target is `"C"` in the grid; the 3-player list is a prefix of the 4-player list.
- Symbol counts on the base grid: `B` 4, `G` 2, `U` 2, `M` 2, `O` 2, `K` 1, `D` 1, `P` 1, `W` 1, `T` 1, `X` 1, `F` 0, `S` 0; crate letters `b k u c f h n v p s l` appear exactly 1 time each (`c` once as the crate at (5,1) and `C` is a different, uppercase symbol).
- Spawn tiles: `1` at (1,2), `2` at (14,2), `3` at (3,6), `4` at (12,6).
- Frozen export.

**Done when:** `pnpm exec vitest run --project @kc/game-content packages/game-content/src/levels/night-market.test.ts` passes; `pnpm --filter @kc/game-content typecheck` clean. One commit.

---

### Task 6: Floating Restaurant
**Status:** done (b4a344c)

**Difficulty:** medium. Same shape as Task 5, plus the gangplank mechanic data.
**Milestone:** 5.5 (data), 5.6, 5.7.
**Depends on:** Task 1.
**Files:**
- Create `packages/game-content/src/levels/floating-restaurant.ts`, `floating-restaurant.test.ts`

**Interfaces:**
- Consumes: `LevelDef`, `LevelDefSchema`, `parseEntry` from `../schema`; `deepFreeze` from `../freeze`.
- Produces: `export const FLOATING_RESTAURANT: LevelDef;`

**Behaviour:**

`id: "floating-restaurant"`, `nameKey: "level.floating-restaurant"`, 17 × 10, `durationSeconds: 300`, `testOnly: false`, `menu: ["ramen", "curry-rice", "spring-rolls"]`, `environment: [{ id: "gangplank", extendedSeconds: 10, retractedSeconds: 8, startsExtended: true }]`.

Grid (copy exactly; `game-design.md` §9 level 3). The water column is x = 8; `=` at (8,5) is the gangplank; the counters at (8,2), (8,4) and (8,7) are the pass-through counters:
```
#################
#CngehrC~CUUUMOC#
#t......C......C#
#c.BB.1.~.2....K#
#y......C..CC..D#
#p......=..CC..W#
#s.BB.3.~.4....P#
#l......C......T#
#CvCCCCC~CUMCXCC#
#################
```
`crates`: `{ n: "soup-bones", g: "wheat-noodles", e: "egg", h: "chicken", r: "rice", t: "potato", c: "carrot", y: "curry-block", p: "rice-paper", s: "shrimp", l: "lettuce", v: "rice-noodles" }`.

Reasoning behind the profiles. The left deck (x 1 to 7) has all twelve crates and the four boards; the right deck (x 9 to 15) has the pots (3 on the top wall, 1 on the bottom), the two steamers, the window, sink, dirty return, both stacks and the trash. Food crosses by the pass-through counters, by throwing, or over the gangplank (open 10 s, shut 8 s). Spawns by player index are 1 and 3 on the left deck, 2 and 4 on the right: at 2 players there is one chef per deck; at 3 players the right deck has one chef who must cook, plate, serve and wash while two chefs prep; at 4 players two per deck. This is the hardest level, so the 2-player deadlines are the most generous (multiplier 1.2) and orders are the slowest. Spring rolls (difficulty 2, no shared-pot juggling) dominate at 2 players; Ramen and Curry rice (difficulty 3, curry needs two pots) take over at 4 players. The extra stations ease the lone right-deck cook at 3 players (a board, so raw food thrown across can be chopped on the right) and add a fifth pot at 4 players for Curry rice. Star thresholds use about 40 points per order (base about 30 plus about 10) and a good team finishing about 4, 6 and 8 orders (40%, 46%, 57% of the orders offered).

| | 2 players | 3 players | 4 players |
|---|---|---|---|
| orderInterval | 34 | 27 | 22 |
| maxActiveOrders | 3 | 4 | 4 |
| recipeWeights `ramen` / `curry-rice` / `spring-rolls` | 30 / 25 / 45 | 35 / 30 / 35 | 40 / 40 / 20 |
| deadlineMultiplier | 1.2 | 1.1 | 1.0 |
| starThresholds (from the balance model, Milestone 5) | [170, 285, 470] | [250, 420, 670] | [335, 560, 850] |
| plateCount | 3 | 4 | 5 |
| bowlCount | 2 | 3 | 3 |
| extraStations | `[]` | `[{ x: 11, y: 4, symbol: "B" }]` | `[{ x: 11, y: 4, symbol: "B" }, { x: 12, y: 4, symbol: "U" }]` |

Override tiles: row 4 is `#y......C..CC..D#`, so (11,4) and (12,4) are the top two tiles of the right-deck counter island (x 11 to 12, y 4 to 5). Both are reachable from the floor above and beside them.

**Tests:**
- `FLOATING_RESTAURANT.grid` equals the ten literal rows above, 17 wide and 10 tall, all rows 17 characters. `crates` has exactly the 12 entries above. `menu`, `durationSeconds` and `environment` equal the values above.
- The three profiles equal the table exactly (all fields); weights sum to 100; `extraStations` lengths 0, 1, 2; every override target is `"C"`; the 3-player list is a prefix of the 4-player list.
- Exactly one `=` in the grid, at (8,5). The column x = 8 contains `~ C ~ C = ~ C ~` for y = 1 to 8 in that order. Spawn tiles: `1` at (6,3), `2` at (10,3), `3` at (6,6), `4` at (10,6).
- Symbol counts on the base grid: `U` 4, `M` 2, `B` 4, `O` 1, `K` 1, `D` 1, `P` 1, `W` 1, `T` 1, `X` 1, `G` 0, `F` 0. At 4 players (after applying the overrides in the test) `U` is 5 and `B` is 5.
- Every `B` is at x ≤ 7 on the base grid (all boards are on the left deck), and the `O`, `K`, `D`, `P`, `W`, `T` symbols are all at x ≥ 9 (right deck).
- Frozen export.

**Done when:** `pnpm exec vitest run --project @kc/game-content packages/game-content/src/levels/floating-restaurant.test.ts` passes; `pnpm --filter @kc/game-content typecheck` clean. One commit.

---

### Task 7: Accessors, cross-reference validation, index
**Status:** done (54f389b)

**Difficulty:** medium. Several small modules wired together, and the load-time validation must name the bad entry.
**Milestone:** 4.1, 5.1, 5.6.
**Depends on:** Tasks 2, 3, 4, 5, 6.
**Files:**
- Create `packages/game-content/src/levels/index.ts`
- Create `packages/game-content/src/validate.ts`, `validate.test.ts`
- Create `packages/game-content/src/accessors.ts`, `accessors.test.ts`
- Create `packages/game-content/src/index.ts`

**Interfaces:**
- Consumes: `INGREDIENTS`, `COOKWARE`, `CONTAINERS`, `RECIPES` (Task 2); `CHEFS`, `SLOT_COLORS`, `STATION_TYPES`, `MAP_SYMBOLS`, `TUNING` (Task 3); `STARTER_KITCHEN`, `TEST_KITCHEN` (Task 4); `NIGHT_MARKET` (Task 5); `FLOATING_RESTAURANT` (Task 6).
- Produces:
  ```ts
  // levels/index.ts
  export const ALL_LEVELS: readonly LevelDef[];   // starter-kitchen, night-market, floating-restaurant, test-kitchen
  // validate.ts
  export interface ContentSet {
    ingredients: readonly IngredientDef[]; recipes: readonly RecipeDef[]; levels: readonly LevelDef[];
  }
  export function validateContent(content: ContentSet): void;   // throws Error naming the bad entry
  // accessors.ts: the functions of contracts.md §2.5 with exactly these signatures
  export function getLevel(id: string): LevelDef;
  export function hasLevel(id: string): boolean;
  export function listLevels(opts?: { includeTest?: boolean }): LevelDef[];
  export function getRecipe(id: string): RecipeDef;
  export function listRecipes(): RecipeDef[];
  export function getIngredient(id: string): IngredientDef;
  export function listIngredients(): IngredientDef[];
  export function getCookware(id: CookwareId): CookwareDef;
  export function getContainer(id: ContainerKind): ContainerDef;
  export function getChef(id: string): ChefDef;
  export function isChefId(id: string): boolean;
  export function itemKindOf(def: string): ItemKind;
  export function findTransition(ing: IngredientDef, from: ItemState, via: ProcessVia): Transition | undefined;
  // index.ts: exactly the exports of contracts.md §2.5
  export * from "./schema";
  export { MAP_SYMBOLS, STATION_TYPES } from "./stations";
  export { TUNING } from "./tuning";
  export * from "./modelKeys";      // added by Task 8; leave this line out until Task 8 lands
  export { CHEFS, SLOT_COLORS } from "./chefs";
  export { getLevel, hasLevel, listLevels, getRecipe, listRecipes, getIngredient, listIngredients,
    getCookware, getContainer, getChef, isChefId, itemKindOf, findTransition } from "./accessors";
  ```

**Behaviour:**
1. `ALL_LEVELS` is that exact order. `listLevels()` (and `listLevels({ includeTest: false })`) returns the three real levels in that order; `listLevels({ includeTest: true })` appends `test-kitchen`. It returns a new array each call (the level objects are the shared frozen ones). `getLevel`/`hasLevel` also see `test-kitchen`.
2. Lookups use a `Map` built once from the frozen arrays, so `getLevel("__proto__")`, `getLevel("constructor")` and `getRecipe("toString")` throw. Error messages are exactly `unknown level: <id>`, `unknown recipe: <id>`, `unknown ingredient: <id>`, `unknown cookware: <id>`, `unknown container: <id>`, `unknown chef: <id>`, `unknown item def: <def>`.
3. `listRecipes()` is in registry order (`banh-mi`, `fried-rice`, `pho-bo`, `spring-rolls`, `ramen`, `curry-rice`); `listIngredients()` in registry order; each returns a new array of the shared frozen entries. `CHEFS` order is `tomato, basil, blueberry, mango, taro, peach`.
4. `itemKindOf(def)`: an ingredient id → `"ingredient"`; `pot`, `pan`, `steamer` → `"cookware"`; `plate`, `bowl` → `"container"`; `"extinguisher"` → `"extinguisher"`; `"dirty-stack"` → `"dirty-stack"`; anything else throws.
5. `findTransition(ing, from, via)`: the transition with `t.from === from && t.via === via`, else `undefined`. A `from` of `cooked` or `burnt` always gives `undefined`.
6. `validateContent` checks, and throws `Error` with the exact message pattern shown:
   - Every recipe component's ingredient exists: `recipe "ramen" component 3: unknown ingredient "chikn"`.
   - Every `cooked` component's ingredient has a transition with that `via` (from `raw`, or from `chopped` when the ingredient also has a `chop` transition): `recipe "ramen" component 3: chicken cannot be cooked by "fry"`.
   - Every `chopped` component's ingredient has a `chop` transition: `recipe "x" component 1: <ingredient> cannot be chopped`.
   - Every `menu` entry of every level is a known recipe: `level "night-market": unknown recipe "pho" in menu`.
   - Every value of `crates` is a known ingredient: `level "night-market": crate "q" has unknown ingredient "meat"`.
   - Level and recipe ids are unique.
   `accessors.ts` calls `validateContent({ ingredients: INGREDIENTS, recipes: RECIPES, levels: ALL_LEVELS })` once at import, before building the maps.

**Tests:**
- `listLevels().map(l => l.id)` equals `["starter-kitchen","night-market","floating-restaurant"]`; with `{ includeTest: false }` the same; with `{ includeTest: true }` it ends with `"test-kitchen"` (4 entries); `hasLevel("test-kitchen")` is true; `getLevel("test-kitchen").testOnly` is true and no other level has `testOnly`.
- `listLevels()` returns a different array object on each call; pushing to it does not change the next call.
- `getLevel("nope")` throws `unknown level: nope`; same pattern for recipe, ingredient, chef, cookware, container; `getLevel("__proto__")` and `getRecipe("constructor")` throw.
- `listRecipes()` has 6 entries in registry order; `listIngredients()` has 18; `getCookware("pot").capacity` is 4; `getContainer("bowl").stack` is `"bowl-stack"`; `isChefId("mango")` true, `isChefId("x")` false; `getChef("taro").hat` is `"tall-leaf"`.
- `itemKindOf` for `"pork"`, `"pot"`, `"steamer"`, `"plate"`, `"extinguisher"`, `"dirty-stack"` gives the kinds above; `itemKindOf("spoon")` throws `unknown item def: spoon`; all 25 defs (18 ingredients, 3 cookware, 2 containers, 2 equipment) resolve.
- `findTransition(getIngredient("egg"), "raw", "fry")?.seconds` is 6 and `"boil"` gives 7; `findTransition(getIngredient("pork"), "raw", "grill")` is `undefined`; `findTransition(getIngredient("pork"), "chopped", "grill")?.seconds` is 8; `findTransition(getIngredient("rice-paper"), "raw", "chop")` is `undefined`; `findTransition(getIngredient("rice"), "cooked", "boil")` is `undefined`.
- `validateContent` accepts the real content, and throws the exact messages above for synthetic broken copies (an unknown ingredient in a component, `chicken` cooked by `fry`, a menu id `pho`, a crate for `meat`, a duplicate level id).
- Importing `./index` exposes `TUNING`, `MAP_SYMBOLS`, `STATION_TYPES`, `CHEFS`, `SLOT_COLORS`, `getLevel` (a smoke test of the barrel; the `modelKeys` line is added in Task 8).

**Done when:** `pnpm exec vitest run --project @kc/game-content packages/game-content/src/validate.test.ts packages/game-content/src/accessors.test.ts` passes; `pnpm --filter @kc/game-content typecheck` clean. One commit.

---

### Task 8: Model keys
**Status:** done (a363b97)

**Difficulty:** easy. Small pure functions with an exact expected count.
**Milestone:** 4.8 (keys), 5.9 (keys).
**Depends on:** Task 7.
**Files:**
- Create `packages/game-content/src/modelKeys.ts`, `modelKeys.test.ts`
- Edit `packages/game-content/src/index.ts` (add `export * from "./modelKeys";`)

**Interfaces:**
- Consumes: types from `./schema`; `INGREDIENTS`, `RECIPES`, `CHEFS`, `STATION_TYPES`, `ALL_LEVELS` (import from the data modules directly: `./ingredients`, `./recipes`, `./chefs`, `./stations`, `./levels`), `COOKWARE`, `CONTAINERS`.
- Produces: the functions of contracts.md §2.4 with exactly those signatures: `chefModelKey`, `ingredientModelKeys`, `cookwareModelKey`, `containerModelKey`, `equipmentModelKey`, `dishModelKey`, `stationModelKey`, `tileModelKey`, `envModelKey`, `requiredModelKeys`.

**Behaviour:**
- `chefModelKey("tomato")` → `"chef:tomato"`. `cookwareModelKey("pot")` → `"cookware:pot"`. `containerModelKey("plate", false)` → `"container:plate"`; `(…, true)` → `"container:plate:dirty"`. `equipmentModelKey("extinguisher")` → `"item:extinguisher"`; `"dirty-stack"` → `"item:dirty-stack"`. `dishModelKey("banh-mi")` → `"dish:banh-mi"`. `stationModelKey("stove")` → `"station:stove"`. `tileModelKey("water")` → `"tile:water"`. `envModelKey("night-market")` → `"env:night-market"`.
- `ingredientModelKeys(id, state, method)`: for state `cooked` or `burnt` with a non-null method, `["ingredient:<id>:<state>:<method>", "ingredient:<id>:<state>"]`; in every other case (raw, chopped, or no method) the single-entry list `["ingredient:<id>:<state>"]`. It does not check that the ingredient exists.
- `requiredModelKeys()` returns a new array each call, no duplicates, in this order, 97 keys:
  1. 6 chef keys (registry order);
  2. ingredient keys, per ingredient in registry order: `raw`; `chopped` if it has a `chop` transition; `cooked` if it has any non-chop transition; `burnt` always. That is 18 raw + 9 chopped (pork, cucumber, carrot, onion, beef, herbs, lettuce, chicken, potato) + 12 cooked (bread, pork, carrot, rice, egg, soup-bones, rice-noodles, shrimp, wheat-noodles, chicken, potato, curry-block) + 18 burnt = 57;
  3. 3 cookware keys (`pot`, `pan`, `steamer`);
  4. 4 container keys (`container:plate`, `container:plate:dirty`, `container:bowl`, `container:bowl:dirty`);
  5. 2 equipment keys (`item:extinguisher`, `item:dirty-stack`);
  6. 6 dish keys (registry order);
  7. 11 station keys (registry order of station types: counter, crate, board, stove, grill, sink, plate-stack, bowl-stack, dirty-return, serving-window, trash);
  8. 4 tile keys (floor, wall, water, gangplank);
  9. 4 env keys, one per level in `ALL_LEVELS` including `env:test-kitchen`.
  Method-specific keys (`ingredient:egg:cooked:fry`) are NOT in this list.

**Tests:**
- Each helper with the examples above, plus `ingredientModelKeys("egg", "cooked", "fry")` equals `["ingredient:egg:cooked:fry", "ingredient:egg:cooked"]`, `("egg", "burnt", "boil")` equals `["ingredient:egg:burnt:boil", "ingredient:egg:burnt"]`, `("egg", "cooked", null)` equals `["ingredient:egg:cooked"]`, `("egg", "raw", "fry")` equals `["ingredient:egg:raw"]`, `("rice", "chopped", null)` equals `["ingredient:rice:chopped"]`.
- `requiredModelKeys().length` is 97 and `new Set(...).size` is 97; the first is `"chef:tomato"`, the last is `"env:test-kitchen"`.
- It contains `"ingredient:rice-paper:raw"` and `"ingredient:rice-paper:burnt"`, but not `"ingredient:rice-paper:chopped"` or `"ingredient:rice-paper:cooked"`; contains `"ingredient:pork:chopped"` and `"ingredient:pork:cooked"`; contains `"ingredient:cucumber:chopped"` but not `"ingredient:cucumber:cooked"`.
- It contains `dish:` keys for exactly the six recipe ids, `env:` keys for exactly `starter-kitchen`, `night-market`, `floating-restaurant`, `test-kitchen`, `station:` keys for exactly the 11 station types, `tile:` for exactly `floor wall water gangplank`; no key contains a third `:` segment for an ingredient (no method-specific key).
- Every key matches one of the registry patterns of `id-registry.md` (`chef:`, `ingredient:`, `cookware:`, `container:`, `item:`, `dish:`, `station:`, `tile:`, `env:`).
- Two calls return different array objects with equal contents.

**Done when:** `pnpm exec vitest run --project @kc/game-content packages/game-content/src/modelKeys.test.ts` passes; `pnpm --filter @kc/game-content typecheck` clean. One commit.

---

### Task 9: Grid test-support helper
**Status:** done (92d964e)

**Difficulty:** medium. Small algorithms, but station ids and the override rules are binding for core, so they must match contracts.md §2.2 exactly.
**Milestone:** 5.6.
**Depends on:** Tasks 1 and 3 (can start once Task 3 is done; uses only synthetic grids, not the real levels).
**Files:**
- Create `packages/game-content/src/test-support/grid.ts`, `grid.test.ts`

This module lives in `src/test-support/` because `@kc/game-content` cannot import `@kc/game-core` (core's `loadLevel` does the same job there). It is NOT exported from `index.ts`; only tests import it. Task 10 uses it.

**Interfaces:**
- Consumes: `LevelDef`, `StationType`, `CookwareId`, `IngredientId` from `../schema`; `MAP_SYMBOLS` from `../stations`.
- Produces:
  ```ts
  export interface Pos { x: number; y: number }
  export interface StationInfo {
    id: number;                       // 1-based, row-major after overrides (contracts.md §2.2)
    x: number; y: number;
    symbol: string;
    type: StationType;
    cookware: CookwareId | null;      // U/F/M
    extinguisher: boolean;            // X
    crateIngredient: IngredientId | null;
  }
  export interface ParsedGrid {
    width: number; height: number;
    rows: string[];                   // the grid after overrides
    at(x: number, y: number): string; // "#" outside the grid
    spawns: (Pos | null)[];           // index 0..3 = symbol "1".."4"
    stations: StationInfo[];          // in id order
  }
  /** Applies profiles[String(playerCount)].extraStations (null = apply none). Throws on an invalid override. */
  export function applyOverrides(def: LevelDef, playerCount: 2 | 3 | 4 | null): string[];
  /** applyOverrides, then the parse of contracts.md §2.2 step 2. Throws on an unknown character. */
  export function parseGrid(def: LevelDef, playerCount: 2 | 3 | 4 | null): ParsedGrid;
  /** Walkable for chefs: "." and spawn digits 1-4; "=" only when gangplankWalkable. Everything else (walls, water, stations) is not. */
  export function isWalkable(ch: string, gangplankWalkable: boolean): boolean;
  /** 4-neighbour flood fill over walkable tiles from the starts. Returns keys "x,y". Starts that are not walkable are ignored. */
  export function flood(grid: ParsedGrid, starts: Pos[], gangplankWalkable: boolean): Set<string>;
  /** Every walkable tile of the grid. */
  export function walkableTiles(grid: ParsedGrid, gangplankWalkable: boolean): Pos[];
  ```

**Behaviour:**
1. `applyOverrides`: copy `def.grid`; for each override in order: `(x, y)` must be inside the grid (else `Error('level "<id>" players <n>: override (x,y) is outside the grid')`); the existing character must be a station symbol, meaning an uppercase symbol whose `MAP_SYMBOLS` entry has `kind: "station"`, or a lowercase letter that is a key of `def.crates` (else `... override (x,y) targets "<ch>", which is not a station`); the replacement must also be such a station symbol or a crate letter in `def.crates` (else `... override (x,y) symbol "<s>" is not a station or crate`). Two overrides at the same `(x, y)` throw `... duplicate override (x,y)`.
2. `parseGrid`: rows must all have the same length (throw otherwise). Scan `y` ascending, `x` ascending. A lowercase letter in `def.crates` is a crate station (`type: "crate"`, `crateIngredient` = its ingredient); a lowercase letter not in `crates` throws `... unknown crate letter "<ch>" at (x,y)`. An uppercase symbol with a `MAP_SYMBOLS` entry of `kind: "station"` is a station (`cookware` from the entry or null, `extinguisher` from the entry or false); `kind: "spawn"` records `spawns[spawnIndex]` (a repeated spawn throws `duplicate spawn "<ch>"`); `kind: "tile"` is skipped; any other character throws `... unknown symbol "<ch>" at (x,y)`. Station ids start at 1 in scan order.
3. `isWalkable`/`flood`/`walkableTiles` as documented. `at` returns `"#"` for out-of-range coordinates, so `flood` never leaves the grid.

**Tests:** (synthetic `LevelDef`s built in the test; use a helper `makeLevel(grid, crates, extra)` that fills the other required fields with valid dummy values, `menu: ["ramen"]`, profiles with the given `extraStations`)
- Grid `["#####", "#C1B#", "#2.k#", "#####"]` with `crates: { k: "pork" }`: `parseGrid(def, null)` gives `stations` ids 1, 2, 3 for `C` (1,1), `B` (3,1), `k` (3,2) in that order; `spawns[0]` is (2,1), `spawns[1]` is (1,2), `spawns[2]` and `spawns[3]` are null; `at(0,0)` is `#`, `at(-1,5)` is `#`; the crate has `crateIngredient: "pork"`.
- Station ids follow scan order across rows: a grid with `U` in row 1 and `C` in row 2 gives `U` id 1; `X` gives `extinguisher: true`; `F` gives `cookware: "pan"`; `S` gives `cookware: null`.
- Override `{ x: 1, y: 1, symbol: "B" }` for player count 3 turns `C` (1,1) into a `B` with the same id 1 and unchanged ids for later stations; with player count 2 (no override in that profile) it stays `C`; with `null` no override is applied.
- Override errors: outside the grid; target is a floor `.`; target is a wall; target is a spawn digit; replacement `"~"`; replacement lowercase letter not in `crates`; two overrides on one tile. Each throws a message containing the level id and `(x,y)`.
- Unknown symbol `Z` throws `unknown symbol "Z" at (2,1)`; a lowercase `q` not in `crates` throws `unknown crate letter "q"`; two `1` spawns throw; ragged rows throw.
- Flood: on `["#######", "#1.~.2#", "#######"]` (a `~` between two spawns) from spawn 1 reaches exactly `(1,1)` and `(2,1)`; with `=` in place of `~`: `flood(..., [spawn1], false)` does not reach spawn 2 and `flood(..., [spawn1], true)` does; stations and walls never enter the set; `walkableTiles` lists `.` and spawn tiles (and `=` only when walkable).
- Flood from a station tile (not walkable) returns an empty set.

**Done when:** `pnpm exec vitest run --project @kc/game-content packages/game-content/src/test-support/grid.test.ts` passes; `pnpm --filter @kc/game-content typecheck` clean. One commit.

---

### Task 10: Consistency tests

**Difficulty:** hard. These are the acceptance criteria of the whole track: the cross-cutting algorithms (reachability, decks, completability, capacity, overrides) must be exact and must fail for the right reasons.
**Milestone:** 5.1, 5.6, 5.7.
**Depends on:** Tasks 7 and 9 (Task 8 is not needed).
**Files:**
- Create `packages/game-content/src/registry.test.ts`
- Create `packages/game-content/src/recipeReachability.test.ts`
- Create `packages/game-content/src/levels.test.ts`

No production code is written in this task. If a test fails because of a data error, fix the data file of the task that owns it (Tasks 2 to 6) in this task's commit and say so in the commit body; if it fails because of a design error in this plan, stop and report instead of weakening the test.

**Interfaces:**
- Consumes: everything exported from `./index`; `parseGrid`, `applyOverrides`, `flood`, `walkableTiles`, `isWalkable`, `Pos`, `ParsedGrid` from `./test-support/grid`.
- Produces: tests only.

**Behaviour (what to test):**

**`registry.test.ts`: every id in `id-registry.md` exists and nothing extra.** Hard-code these lists in the test (copied from the registry) and compare as arrays, in order where the registry gives an order:
- ingredients (18, in order): `bread pork cucumber carrot onion rice egg soup-bones rice-noodles beef herbs rice-paper shrimp lettuce wheat-noodles chicken potato curry-block` from `listIngredients()`.
- recipes (6): `banh-mi fried-rice pho-bo spring-rolls ramen curry-rice`.
- levels: `listLevels({ includeTest: true })` ids `starter-kitchen night-market floating-restaurant test-kitchen`.
- chefs: `CHEFS` ids `tomato basil blueberry mango taro peach`; slot colours `coral sky lime sun`.
- cookware: `getCookware` works for `pot pan steamer` with methods `boil fry steam` and capacities 4, 1, 2; containers `plate bowl`.
- station types (11) equal `Object.keys(STATION_TYPES)` as a set; `MAP_SYMBOLS` keys are the 22 symbols; the set of `ItemState`, `CookMethod`, `ProcessVia` values is not testable at run time, so instead assert that every transition in every ingredient uses `via` in `chop boil fry grill steam` and `from`/`to` in the allowed states, and that every recipe component `state` is `raw`, `chopped` or `cooked`.
- environment mechanics: the set of `environment[].id` over all levels is exactly `{ "gangplank" }`.
- `itemKindOf` resolves exactly the 25 defs (18 + `pot pan steamer` + `plate bowl` + `extinguisher dirty-stack`) and throws for every station type name and for `"burnt"`.
- `TUNING` has exactly the 31 keys of the `Tuning` type (compare with a hard-coded key list).
- Every name key follows its pattern: `ingredient.<id>`, `recipe.<id>`, `level.<id>`, `chef.<id>`, `station.<type>`, `cookware.<id>`, `container.<id>`; every `icon` is `dish:<id>`.

**`recipeReachability.test.ts`: every recipe component is reachable.** Write a small function in the test, `pathsTo(ingredient, state, method)`, returning the list of alternative step lists (each step is `"chop"` or a cook method) that take an ingredient from `raw` to the component:
- state `raw` → `[[]]`.
- state `chopped` → `[["chop"]]` if the ingredient has a `chop` transition from `raw`, else `[]`.
- state `cooked` with method `m` → the alternatives among: `["m"]` if a transition `{ via: m, from: "raw" }` exists; `["chop", "m"]` if a `chop` transition from `raw` and a `{ via: m, from: "chopped" }` transition both exist. Use `findTransition`.
For each recipe and component: the ingredient exists (`getIngredient`), `pathsTo(...)` is non-empty, and for a cooked component `method` is defined (the schema also enforces it). Also assert the reverse direction for the known tricky cases: `pathsTo(chicken, cooked, boil)` is exactly `[["chop","boil"]]`; `pathsTo(pork, cooked, grill)` is `[["chop","grill"]]`; `pathsTo(egg, cooked, fry)` is `[["fry"]]`; `pathsTo(egg, cooked, boil)` is `[["boil"]]`; `pathsTo(bread, cooked, grill)` is `[["grill"]]`; `pathsTo(carrot, cooked, boil)` is `[["chop","boil"]]`; `pathsTo(rice, chopped, null)` is `[]`; `pathsTo(egg, cooked, grill)` is `[]`. Also: `RecipeDef.stations` and `RecipeDef.cookware` equal the values derived from the components (rules in this plan's "Assumptions" item 4, with the container deciding `plate-stack` or `bowl-stack`); every recipe is on the menu of at least one real level; the six recipes' component counts are 4, 4, 4, 4, 4, 5.

**`levels.test.ts`.** For every level in `listLevels({ includeTest: true })` and each player count `n` in 2, 3, 4, let `g = parseGrid(level, n)` (this parses after overrides). Group the checks in `describe` blocks named below.

- *grid shape:* `parseGrid` does not throw (this covers rectangular rows, only known symbols, and every lowercase letter having a `crates` entry); the border (first and last row, first and last column) contains only `#` or `~`; every key of `crates` appears in the base grid (no dead legend entries); every ingredient in `crates` exists.
- *spawns:* `spawns` has all four entries non-null (each of `1`-`4` appears exactly once, since `parseGrid` throws on a repeat), and each spawn tile is walkable floor (`isWalkable(ch, false)` is true for the character `1`-`4`; trivially true, but also assert that `applyOverrides` never turns a spawn tile into anything else: the override targets are never spawn tiles).
- *reachability:* with `=` treated as water (`gangplankWalkable = false`), `flood(g, spawnsOnly, false)` contains every tile of `walkableTiles(g, false)`. Also assert the number of unreachable tiles is 0 and print the first few coordinates in the failure message.
- *spawn access:* no spawn tile is the only access tile of a station other than a plain counter; every such station stays reachable from each spawn with the other spawns occupied (`levels/spawnAccess.test.ts`; `test-kitchen` is exempt, the end-to-end tests walk from its spawns).
- *gangplank mechanic:* the grid contains `=` iff `level.environment` has an entry with `id: "gangplank"` (both directions); at most one entry per mechanic id (also in the schema).
- *Floating Restaurant decks:* for `floating-restaurant` at every player count, flood from `spawns[0]` with the gangplank retracted does NOT contain `spawns[1]` (the first two spawns, in player order, are on different decks), contains `spawns[2]`, and the flood from `spawns[1]` contains `spawns[3]`; with the gangplank extended (`true`) the flood from `spawns[0]` DOES contain `spawns[1]`. Also its gangplank definition equals `{ id: "gangplank", extendedSeconds: 10, retractedSeconds: 8, startsExtended: true }`. Every other level has no `=` and no `environment`.
- *required stations (contracts §2.6):* after overrides, at every player count: at least one `sink`, `dirty-return`, `serving-window`, `trash`; a `plate-stack` if any menu recipe uses a plate, a `bowl-stack` if any uses a bowl; and conversely no stack the menu does not need (Starter Kitchen has no `W`, which is intended). `profile.plateCount > 0` iff a menu recipe uses a plate, `profile.bowlCount > 0` iff a menu recipe uses a bowl (so 0 otherwise).
- *completability:* for every recipe on the menu and every component, with the stations of `g`:
  - a crate of that ingredient exists (`stations.some(s => s.crateIngredient === component.ingredient)`);
  - at least one alternative from `pathsTo(...)` (the same function as in `recipeReachability.test.ts`; copy it, do not import across test files) has every step covered: `"chop"` needs a station of type `board`; `"grill"` needs a station of type `grill`; `"boil"`, `"fry"`, `"steam"` need a stove whose `cookware` is `pot`, `pan`, `steamer` respectively;
  - the container's stack exists (plate or bowl, as above) and a serving window exists;
  - capacity: for each cookware `c`, the number of components of the recipe that are `cooked` with `c.method` is at most `c.capacity × (number of stoves holding c)`.
  Make the failure message name the level, player count, recipe and component.
- *profiles:* each level has keys `"2"`, `"3"`, `"4"`; `recipeWeights` keys equal `menu`; weights are ≥ 0 and the real levels' weights sum to 100; every non-test level has at least two positive weights; `starThresholds` are strictly ascending; for real levels (not `testOnly`), across player counts 2 → 3 → 4: `orderInterval` strictly decreases, `maxActiveOrders` does not decrease, `deadlineMultiplier` does not increase, `plateCount` and `bowlCount` do not decrease, each of the three star thresholds strictly increases, and `extraStations.length` is exactly 0, 1, 2. For `testOnly` levels the three profiles are deep-equal and `maxActiveOrders` is 1.
- *"more players, harder dishes":* for the real levels with a difficulty spread (all three), the weighted mean recipe difficulty `Σ weight × difficulty / Σ weight` strictly increases from 2 to 3 to 4 players. (Starter Kitchen has both dishes at difficulty 1, so skip it: assert it only for `night-market` and `floating-restaurant`.)
- *overrides:* for every profile, `applyOverrides` does not throw (this checks coordinates exist, no tile is overridden twice, and the targets and replacements are stations or legend crates); in addition (orchestrator ruling: overrides replace plain counters only; core's `loadLevel` enforces the same) every override target in the base grid is the character `C`, and every replacement is a station symbol; the 3-player list is a prefix of the 4-player list; `parseGrid(level, 2).stations.length`, `(…, 3)` and `(…, 4)` are equal, and the `StationInfo[]` ids and `(x, y)` are identical at every player count (only `symbol`/`type`/`cookware` may differ), which proves station ids are stable across counts.
- *listLevels:* `listLevels()` and `listLevels({ includeTest: false })` do not contain `test-kitchen`; `{ includeTest: true }` does, as the last element; `getLevel("test-kitchen")` works; `testOnly` is true only for it.
- *immutability:* `getLevel("starter-kitchen")` is frozen and `grid.push` throws `TypeError`; `Object.isFrozen(TUNING)`.
- Star thresholds are tunable data, so do not test their size against scores; the profile checks above only require them to be positive, strictly ascending and increasing with player count.

**Extra checks assigned to this task by the orchestrator (ledger rulings; all required):**
- *Recipe-component reachability cross-check:* `recipeReachability.test.ts` above is required, not optional, and its `pathsTo` alternatives must be checked against the real transitions with `findTransition` for every component of every recipe (an unreachable component is a data error).
- *Per-station access:* no helper exists for this, so write it in `levels.test.ts`: for every level and player count, let `reach = flood(g, g.spawns.filter((p): p is Pos => p !== null), false)` (all four spawns, gangplank retracted; `flood` returns a `Set` of `"x,y"` keys); every station of `g.stations` has at least one 4-neighbour `(x±1, y)` or `(x, y±1)` in `reach`. The failure message names the level, player count, station id, type and `(x, y)`. On `floating-restaurant` also check it with the gangplank extended (the same call with `true`).
- *Contracts §2.6 invariants:* the border, spawn and reachability checks above (*grid shape*, *spawns*, *reachability*) and the required stations are the §2.6 level invariants; each must have its own `it(...)` so a failure names the rule.
- *Model keys:* Task 8's `requiredModelKeys()` count stays 97; the renderer's audit (track-renderer Task 21) explains its two extra keys (`ingredient:egg:cooked:fry`, `ingredient:egg:cooked:boil`), so content adds nothing for them.

**Tests:** all of the above are the tests. Additionally two negative tests prove the checks can fail (so the suite is not vacuous). Write the checks as small functions inside `levels.test.ts` that return a list of problem strings: `checkCompletable(level, n)`, `checkGangplank(level)` (the grid has `=` iff the level has the mechanic) and `checkDecks(level)` (spawn 0 cannot reach spawn 1 with the gangplank retracted, and can with it extended). Assert `[]` for every real level and:
- a copy of `starter-kitchen` with the rice crate `r` at (9,1) replaced by `C` makes `checkCompletable(copy, 2)` return a problem that mentions `fried-rice` and `rice`;
- a copy of `floating-restaurant` with the `=` at (8,5) replaced by `~` makes `checkGangplank(copy)` return a problem (mechanic without a plank) and `checkDecks(copy)` return a problem (the decks never connect, even when extended).
Build the copies with `structuredClone` of the frozen level (a frozen object cannot be edited in place).

**Done when:** `pnpm exec vitest run --project @kc/game-content` passes from the repository root with no warnings (all test files of Tasks 1 to 10), and `pnpm --filter @kc/game-content typecheck` is clean. One commit. After this task the track's acceptance criteria are met.

---

## Design notes for the orchestrator

- **Where the profile numbers come from.** Starter Kitchen is the example table of `game-design.md` §8 (plus the weights chosen here). Night Market and Floating Restaurant are designed in Tasks 5 and 6: gentler order rates, longer deadlines and fewer containers at 2 players, then more orders, shorter deadlines and more containers as players join; the weights move toward harder dishes at 4 players (mean difficulty 1.6, 1.7, 1.8 on Night Market; 2.55, 2.65, 2.8 on Floating Restaurant); star thresholds are ordered about 0.35 / 0.66 / 1.0 of the 3-star score and rise with player count. They are unverified estimates; master task 5.8 (balance model) will tune them, and they are plain data.
- **Corner counters (ruling, Milestone 5).** Ten plain corner counters on the real levels (4 Starter Kitchen, 2 Night Market, 4 Floating Restaurant) have no walkable side. They are accepted and the validator does not check them: only single ingredients fly and crates are infinite, so an item landing there (only through the recorded diagonal corner-clipping gap, contracts §5.7) is merely wasted, and a fire on one can be sprayed from the inner corner tile.
- **Mean difficulty check.** Night Market: 2 players `0.3×2 + 0.4×1 + 0.3×2 = 1.6`; 3 players `0.35×2 + 0.3×1 + 0.35×2 = 1.7`; 4 players `0.4×2 + 0.2×1 + 0.4×2 = 1.8`. Floating Restaurant: 2 players `0.30×3 + 0.25×3 + 0.45×2 = 2.55`; 3 players `0.35×3 + 0.30×3 + 0.35×2 = 2.65`; 4 players `0.40×3 + 0.40×3 + 0.20×2 = 2.8`. Both strictly increase, which Task 10 asserts.
- **Data this plan verified by script before writing:** all four grids are rectangular; every override target is `C`; with `=` treated as water every walkable tile is reachable from a spawn at every player count (Floating Restaurant: spawns 1 and 3 on the left deck, 2 and 4 on the right); every menu recipe has its crates, stations, cookware capacity and stack on every level at every player count; the `test-kitchen` grid parses and is fully connected.
