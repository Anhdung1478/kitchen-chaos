# Simulation Track Plan

**Goal:** Build `@kc/game-core`, the pure and deterministic 60 Hz simulation (movement, items, interactions, cooking, fire, orders, scoring, environment, the match loop and snapshots), with exactly the names and signatures of `contracts.md` §3. It is built test-first, and its determinism, purity and item-conservation guards stay green from the first tick to the last task.
**Owns:** `packages/game-core/**`
**Spec:** `contracts.md` §3 (all), §4, §5, §7, §8 (binding; it wins over the spec documents). `game-design.md` §2–§9. `network-protocol.md` §4 (snapshot and event types, "How the server consumes inputs", "Server-side input checks") and §5. `architecture.md` §3. `implementation-plan.md` tasks 3.4, the game-core half of 3.5, 4.2–4.7, the headless recipe tests of 5.1, 5.2–5.5, 5.8, and the per-player stats of 7.2.

## Dependencies to install

Nothing: everything is installed (commit 80bf54e). `packages/game-core/package.json` has the dependencies `@kc/shared` and `@kc/game-content` (`workspace:*`) and the devDependency `tsx` 4.23.15 (runs `scripts/balance.ts`, Task 28). `vitest` 5.1.2 and `typescript` 6.0.3 come from the repository root. The simulation has no runtime dependency beyond the two workspace packages.

## Needs from other tracks

From the foundation (built, milestone 1):
- `packages/game-core` is `@kc/game-core`: `tsconfig.json` extends `tsconfig.base.json` (strict, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `lib: ["ES2023"]`, `types: []`, so neither DOM nor Node globals are typed) with `include: ["src"]`. There is no package Vitest config: the root `vitest.config.ts` makes every `packages/*` folder a Vitest project named after its package, so this package's tests run as project `@kc/game-core` with the default include (`**/*.test.ts` under `packages/game-core`, `scripts/` included).
- The placeholder `src/index.ts` exports `FIXED_DT = 1 / TICK_RATE`, and the smoke test `src/index.test.ts` imports it. Nothing else in the repository imports `FIXED_DT`. Task 10 overwrites both files (`TICK_DT` replaces `FIXED_DT`).
- `@kc/shared` (`packages/shared/src/index.ts` re-exports `constants.ts` and `protocol/match.ts`) exports exactly the names used here: the types `InputMsg`, `Snapshot`, `PlayerSnap`, `ItemSnap`, `ItemLoc`, `StationSnap`, `OrderSnap`, `EnvSnap`, `GameEvent` (with `{ e: "washDone"; stationId: number }`), `MatchResult`, `PlayerMatchStats`, `DifficultyProfile`, `TileOverride`, `Stars`; the value `PLAYER_FLAG` (`moving` 1, `dashing` 2, `chopping` 4, `washing` 8, `spraying` 16, `connected` 32); and the constants `TICK_RATE` (60), `SNAPSHOT_EVERY_TICKS` (3), `KEYFRAME_EVERY_TICKS` (300), `INPUT_QUEUE_MAX` (12), `INPUT_CREDITS_MAX` (12), `INPUT_MAX_PER_TICK` (2), `INPUT_CATCHUP_THRESHOLD` (3), `INPUT_STALE_TICKS` (15). Wire facts the simulation must respect: `InputMsg` is `{ seq, mx, my, dash?: true, interact?: true, throw?: true, prep: boolean }`; `Snapshot.combo` is 1–4; `MatchResult.stars` is `Stars` (0–3) and `starThresholds` a tuple of three non-negative integers.
- ESLint (`eslint.config.js`, checked): the `packages/game-core/**` rule forbids Node built-ins, rendering, UI, network and database modules and the workspace packages `@kc/game-renderer`, `@kc/server`, `@kc/web`. It says nothing about `vitest`, so `vitest` imports in `src/testing/**` and in test files already lint clean; no configuration change is needed. Relative imports are not restricted by ESLint (the purity test of Task 10 restricts them for non-test files).

From the content track (built: content Tasks 1–9, commits df0e018 to 92d964e; Task 10, the consistency tests, is in progress and changes no exported name). Exact runtime names from `packages/game-content/src/index.ts`:
- `TUNING: Readonly<Tuning>`, `MAP_SYMBOLS: Readonly<Record<string, MapSymbolDef>>`, `STATION_TYPES: Readonly<Record<StationType, StationTypeDef>>` (all deep-frozen).
- `getLevel(id)`, `getRecipe(id)`, `getIngredient(id)`, `getCookware(id: CookwareId)`, `getContainer(id: ContainerKind)`: each throws `Error("unknown <what>: <id>")` (for example `"unknown ingredient: nope"`). `hasLevel(id)`, `listLevels(opts?: { includeTest?: boolean })` (display order starter-kitchen, night-market, floating-restaurant, then test-kitchen only with `includeTest: true`), `listRecipes()`, `listIngredients()` (copies of the frozen lists).
- `findTransition(ing, from: ItemState, via: ProcessVia): Transition | undefined` and `itemKindOf(def): ItemKind` (throws `"unknown item def: <def>"`).
- Every type of `contracts.md` §2.1 from `schema.ts`, plus `DifficultyProfile` and `TileOverride` re-exported from `@kc/shared`, and the zod schemas (`TuningSchema`, `IngredientDefSchema`, `CookwareDefSchema`, `RecipeDefSchema`, `LevelDefSchema`, `MapSymbolDefSchema`, `StationTypeDefSchema`, …).
- Shapes the simulation relies on: `Transition = { via: "chop" | CookMethod; from: "raw" | "chopped"; to: "chopped" | "cooked"; seconds }`; `CookwareDef = { id, nameKey, method, capacity }` (pot boil 4, pan fry 1, steamer steam 2); `RecipeDef = { id, nameKey, icon, container, components: { ingredient, state: "raw" | "chopped" | "cooked", method? }[], baseScore, deadlineSeconds, difficulty, stations, cookware }`; `MapSymbolDef` is `{ kind: "tile"; tile }`, `{ kind: "spawn"; spawnIndex: 0–3 }` or `{ kind: "station"; station: Exclude<StationType, "crate">; cookware?; extinguisher?: true }` (crates are lowercase letters, never in `MAP_SYMBOLS`); `LevelDef = { id, nameKey, grid, crates, menu, durationSeconds, profiles: { "2"; "3"; "4" }, environment: GangplankDef[], testOnly }`; `GangplankDef = { id: "gangplank", extendedSeconds, retractedSeconds, startsExtended }`; `DifficultyProfile = { orderInterval (s), maxActiveOrders, recipeWeights, deadlineMultiplier, starThresholds: [int, int, int] (positive, strictly ascending), plateCount, bowlCount, extraStations: TileOverride[] }`.
- Units of `Tuning` (all fields of contracts §2.1, values in `tuning.ts`): seconds for every `*Seconds` field; tiles for `chefRadius` 0.35, `targetRange` 1.1, `dropReach` 0.75, `extinguisherRange` 2.0, `throwRange` 5, `catchRadius` 0.5; tiles/s for `walkSpeed` 4.2, `dashSpeed` 11, `throwSpeed` 8; tiles/s² for `acceleration` 40; degrees for `targetHalfAngleDeg` 60; fractions for `chefPushFraction` 0.5 and `repeatRecipeWeightFactor` 0.35; points for `tipHigh` 12, `tipMid` 8, `tipLow` 4, `expiryPenalty` 10; a count for `maxCombo` 4.
- Importing `@kc/game-content` runs its data validation once at module load (`accessors.ts` calls `validateContent`); nothing in it touches `process`, the DOM or Node.
- The test-support helper `packages/game-content/src/test-support/grid.ts` (`parseGrid(def, playerCount)`, `applyOverrides`, `StationInfo { id, x, y, symbol, type, cookware, extinguisher, crateIngredient }`) implements the contract's station-id and override rules independently; Task 5 cross-checks the loader against it. It is not exported from the package (`exports` is only `"."`), so the test imports it by relative path.
- Every core test except Task 5's content cross-check, Task 27 and Task 28's CLI runs on core's own fixture data (Task 1).

From the orchestrator:
- `docs/balance.md` is outside this track. Task 28 prints the balance report as Markdown. The orchestrator writes it to `docs/balance.md`, and the content track copies the suggested `starThresholds` into the level data.

What other tracks get from this one, and when (for scheduling):
- Server (`createMatch`, `queueInput`, `tickMatch`, `setPlayerConnected`, `removePlayer`, `getPlayer`, `selectProfile`, `TICK_DT`, `MatchState`): from Task 10. `buildSnapshot`, `commitSnapshot`: from Task 12. A playable kitchen: from Task 19. `buildResult`: from Task 26.
- Web (`loadLevel`, `stationAt`, `isWalkableTile`, `stepMovement`, `toMoveInput`, `bodyFromSnap`, `createCollisionWorld`, `setTileSolid`, `selectProfile`, `TICK_DT`, `facingVector` and the types `LevelRuntime`, `StationInstance`, `ChefBody`, `MoveInput`, `CollisionWorld`): from Task 10. `promptFor` (interaction prompts and the target highlight), `findTarget`, `selectInteractRule`, `selectPrepKind`, `isExactDish`, `componentOf` and `finishedDishOf` (the finished-dish lookup for `dish:<id>` models): from Task 25. `applyEnvSnaps`: from Task 24. Prediction uses the same `toMoveInput` + `stepMovement` as the server; the client builds its own world with `loadLevel(getLevel(levelId), playerCount).world` and keeps its dynamic tiles current with `applyEnvSnaps`.

## Assumptions to reconcile

1. **Content adapter.** Core reads content through one internal module, `src/content/index.ts` (Task 1). It exposes a `ContentSource` (tuning, map symbols, station types, and lookups by id), with a default built lazily from the real `@kc/game-content` exports (`TUNING`, `MAP_SYMBOLS`, `STATION_TYPES`, `getIngredient`, `getRecipe`, `getCookware`), and `setContentSource()` that tests use to install fixture data. `transitionFor` is content's `findTransition`, re-exported under the name this plan uses. It is the only file that imports runtime values from `@kc/game-content`. Production code never calls `setContentSource`. This keeps core tests stable when content is re-tuned. It is not part of the public API.
2. **Fixtures.** Core tests use the fixture levels, ingredients, recipes and tuning in `src/testing/fixtures.ts` (Task 1). The tuning values equal today's `TUNING`; the ingredients, cookware and recipes equal today's content data (`game-design.md` §3 and §6). Fixture definitions pass the content zod schemas (Task 1 tests this), but fixture levels do not have to satisfy the content invariants of `contracts.md` §2.6.
3. **Commands.** Run from the repository root: `pnpm exec vitest run --project @kc/game-core [path]` runs this package's tests (paths are repo-relative, for example `packages/game-core/src/physics`), and `pnpm typecheck` and `pnpm lint` cover the package (`pnpm --filter @kc/game-core typecheck` checks only this package).
4. **The foundation smoke test** is `packages/game-core/src/index.test.ts`. Task 10 overwrites it, and Task 26 extends it into the public-surface test.
5. **Scripts.** `packages/game-core/scripts/**/*.test.ts` already run as part of project `@kc/game-core` (default include). They are not type-checked yet (`include: ["src"]`), so Task 28 changes `packages/game-core/tsconfig.json` to `include: ["src", "scripts"]` (a package file owned by this track, not root configuration).
6. **The orchestrator has ruled on the contract gaps below** (ledger: G1–G12 accepted as resolved here; G13: the contract wins, the server fixes its fake engine). The rulings are applied in the tasks named.

## Contract gaps and the decisions taken here (accepted by orchestrator ruling)

- **G1 (contracts §5.8).** The plate and bowl conservation sum omits **pending respawns of dirty stacks**, which carry counts (a dirty stack dropped on the gangplank). Decision: they are counted. `checkInvariants` (Task 11) adds `PendingRespawn.dirty.plates/bowls` for `def === "dirty-stack"`.
- **G2 (§3.9 `selectPrepKind`).** It is unclear whether "spray" needs a fire target, yet the function receives `fireTargetId`. Decision: it returns `"spray"` only when the chef holds the extinguisher **and** `fireTargetId !== null`, so the prompt shows "Space: Spray" only when facing a fire. `resolvePrep` still sets `activity.spraying` whenever Space is held with the extinguisher (§5.4). Tasks 6 and 17.
- **G3 (§5.5 burn timer).** Whether the tick that completes cooking also counts as burn tick 1 is unstated. Decision: in each tick, a vessel's burn step runs **before** its cooking step. So `burnWarning` comes exactly `ticks(burnWarnSeconds)` after the `cookDone` tick, `burnt` at +480 and ignition at +840 ("food burns 8 s after cooking finishes", master 4.4). Task 15.
- **G4 (§5.4 one worker per station per tick).** This needs per-tick memory that `MatchState` does not have. Decision: no new field. `resolvePrep` recomputes the prep station of each earlier slot that has the matching activity flag set this tick. Earlier chefs do not move between their own prep and a later slot's prep within step 5, so the recomputation is exact. Task 17.
- **G5 (§5.5).** "The grill ingredient leaving the grill sets `burnTicks = 0`". Decision: `moveItem` applies it on every route off a grill (pickUp, scoop and any future one). An invariant checks that no ingredient away from a grill has `burnTicks > 0`. Task 11.
- **G6 (events).** The events for a disconnect or leave drop, and for a thrown item landing on the floor, are unspecified. Decision: `dropHeldNearChef` emits `place {slot, itemId}`. A floor landing emits nothing, because the renderer sees the `loc` change. Tasks 11 and 21.
- **G7 (§5.5 fire).** Decision: `tickFire` iterates the stations burning **when it starts**, so a station that a spread ignites during the loop neither spreads nor counts this tick. A station that `tickHeat` ignited earlier in the same tick is included, so its spread timer is 1 after that tick. `igniteStation` on a station that is already burning or not flammable is a no-op. Task 22.
- **G8 (§5.7 landing).** "`findFreeFloorTile` from the current tile, or from `lastFreeTile`". Decision: current tile first, then `lastFreeTile`. Task 21.
- **G9 (§3.4 dash).** A head-on wall can zero the velocity during a dash, and then `normalise(v)` is undefined. Decision: use `facingVector(facing)` when `|v| = 0`. Task 4.
- **G10 (§3.4 push).** The direction for two chefs with identical centres is undefined. Decision: `(1, 0)` from the lower array index to the higher. Task 7.
- **G11 (§3.1 arrows).** Modules below `match/` may not import it at runtime, but they need "the player in slot s". Decision: `items/` exports `playerOf(state, slot)`. Task 11.
- **G12.** `network-protocol.md` (and the doc comment on `Snapshot.players` in `packages/shared/src/protocol/match.ts`) says "always all players", while contracts §4.1 says present players only. Ruling: snapshots carry **present players only**, in slot order. Task 12.
- **G13 (cross-track, no change here).** `track-server.md` Task 14's `FakeEngine` started play at tick 180 with the keyframe rule `tick − lastKeyframeTick >= 300`. Ruling: the contract wins. Play starts at `startsAtTick = 1 + ticks(countdownSeconds) = 181` (O-18: `createMatch` is tick 0, `countdown 3` at tick 1, the phase changes at the start of tick 181); snapshots are built after a tick with `tick % SNAPSHOT_EVERY_TICKS === 0` or the finishing tick, and they are keyframes when `tick % KEYFRAME_EVERY_TICKS === 0` or the match just finished (contracts §3.15, last paragraph). This track's engine follows it (Tasks 9, 10, 19); the server changes its fake engine.
- **G14 (§3.9 `TargetCandidates`).** The comment "stations that are not removed" has no meaning, because stations are never removed. Every station is passed.

## Global Constraints

- Change only `packages/game-core/**`. Never edit a `package.json`, the lockfile or any root configuration (`eslint.config.js`, `vitest.config.ts`, `tsconfig.base.json`), and never run `pnpm add` or `pnpm install`: everything is installed.
- `contracts.md` §3 is binding: every exported name, parameter, field and unit. Where a spec document differs, the contract wins. Where the contract is silent, the decision is in "Contract gaps" above. Content and wire names are the real exports listed under "Needs from other tracks".
- **Purity, as the repository enforces it.** game-core is pure TypeScript:
  - No Node built-ins (`fs`, `node:*`, …), no rendering, UI, network or database modules (`three`, `react`, `react-dom`, `@react-three/*`, `socket.io`, `socket.io-client`, `socket.io-msgpack-parser`, `express`, `@prisma/*`), and none of `@kc/game-renderer`, `@kc/server`, `@kc/web`: ESLint's `no-restricted-imports` rule for `packages/game-core/**` fails `pnpm lint` on any of them (pinned by `tests/lint/import-boundaries.test.ts`).
  - No DOM or Node globals: the package is compiled with `lib: ["ES2023"]` and `types: []`, so `window`, `document`, `process`, `Buffer` and even `console` do not type-check.
  - No `Math.random`, no `Date` (`Date.now`, `new Date`), no `performance`, timers, `process`, `crypto` or `require`: the purity test of Task 10 fails on them in any non-test file under `src`.
  - Randomness only from the seeded generator `state.rng` (`createRng`, mulberry32), consumed only at the two points of contracts §5.6.
- **Imports.** `@kc/shared` and `@kc/game-content`, plus relative imports that stay inside `packages/game-core/src`. Runtime values from `@kc/game-content` are imported **only** in `src/content/index.ts`; everything else goes through `content()`, `tuning()`, `ticks()` and `transitionFor()` from `../content`. Type-only imports from `@kc/game-content` are allowed everywhere. Test files (`*.test.ts`) may also import `vitest`, `@kc/game-content` runtime values, and the content test-support helper by relative path (Task 5).
- **Determinism.** Iterate players by slot, stations by id, items by id (`state.items` insertion order), orders oldest first, and mechanics in level order. Never iterate an object built from untrusted keys.
- **Test command:** `pnpm exec vitest run --project @kc/game-core [path]`, from the repository root, with repo-relative paths (`packages/game-core/src/...`).
- **No gameplay number literals in `src`.** Speeds, durations, ranges, thresholds, capacities and counts come from `tuning()`, content definitions, the profile, or `@kc/shared` constants. Seconds become ticks only through `ticks(s) = Math.round(s * TICK_RATE)`. Structural constants (256 facing steps, the 1e-9 epsilons, the neighbour order) are named constants in the file that uses them. Tests may restate the fixture numbers they assert.
- **Module layout (Task 1).** Each module is a folder with `types.ts` (the contract types), `index.ts` (a barrel that only re-exports) and the implementation files listed in Task 1's skeleton table. Task 1 creates **every** barrel and every implementation file (as an empty module, `export {};`). Later tasks fill only the files they own and **never edit a barrel**. Cross-module imports go through the barrel (`../items`); imports within a module go to the file (`./store`).
- **Runtime import direction** follows contracts §3.1. Below `match/`, no module imports `../match` or `../snapshot` at runtime (type imports are fine). Lower modules use `playerOf` from `../items`.
- **Narrow surfaces.** A file exports only the contract names of its module, plus the extra names listed in its task's **Produces**. Helpers stay unexported.
- **Errors.** A function documented as throwing throws `Error` with a message that starts with its own name (for example `"moveItem: station 12 is occupied"`). Rules check first and then call the primitives, so a primitive that throws during a rule is a bug.
- **State.** Functions mutate `MatchState` in place. Nothing copies the whole state, except tests.
- **Tests.** Vitest, colocated as `<file>.test.ts`. Write the tests first. Any test that touches content calls `useFixtureContent()` (Task 1) at the top of the file, except the files that run on the real content on purpose (`level/load.content.test.ts`, Task 5; `match/recipes.content.test.ts`, Task 27). Test output must be clean: no warnings and no console output.
- **Standing guards.** These must pass at the end of every task from the one that introduces them: the determinism test (Task 10), the purity test (Task 10), `checkInvariants` (Task 11), and the match fuzz (Task 20).
- TypeScript `strict` with `noUncheckedIndexedAccess`, no `any`, named exports only.
- Each task ends with one commit of only its own files. Commit messages carry no trailer.
- Never `git push`.

## Schedule: parallel groups and shared files

Tasks in one group may run at the same time. A group starts when every task it depends on is done.

| Group | Tasks | Notes |
|---|---|---|
| A | 1 | Skeleton, types, content adapter, fixtures |
| B | 2, 3 | Pure helpers, recipe matching |
| C | 4, 5, 6 | Movement, level loader, rules table |
| D | 7, 8, 9 | Push, targeting, match creation and inputs |
| E | 10 | `tickMatch`: **a headless match ticks and moves chefs** |
| F | 11 | Items |
| G | 12, 13, 14, 15 | Snapshots (**the match now emits snapshots**), orders, Space work, heat |
| H | 16 | Applying E |
| I | 17, 18, 21, 25 | Space per player, returns and respawns, throwing, client prompts |
| J | 19, 22, 23 | Wiring A (**the kitchen is playable through inputs**), fire, environment |
| K | 20 | Fuzz and simultaneous actions |
| L | 24 | Wiring B |
| M | 26 | Stats, `buildResult`, public surface |
| N | 27, 28 | Real-content recipe tests, balance script (content data is built) |

Task 28 depends only on Tasks 3 and 5, so the orchestrator may also run it alongside any group after C; it is listed last because nothing waits for it.

Files edited by more than one task (every other file has exactly one owner). These tasks never share a group:

| File | Created by | Later edited by |
|---|---|---|
| `src/index.ts` | 10 | 12, 25, 24, 26 |
| `src/index.test.ts` | 10 | 26 |
| `src/match/tick.ts` | 10 | 11, 19, 24 |
| `src/match/create.ts` | 9 | 11, 24 |
| `src/match/players.ts` | 9 | 11 |

`tick.ts` uses a **wiring pattern** that keeps feature tasks off it. Task 10 writes `tickMatch` with every step of contracts §3.15 in order, and each step that is not built yet is an anchor comment, `// step N: <name> — wired by Task M`. Feature tasks (13–18, 21–23) build and unit-test their step functions by calling them directly on a match state. Then exactly two wiring tasks replace the anchors with calls: Task 19 for steps 2 (orders), 5 (E and Space), 8, 10 and 12, and Task 24 for steps 4, 5 (Q), 7 and 9. Task 11 wires step 11 while no other task touches the file.

---

### Task 1: Skeleton, contract types, content adapter and fixtures

**Difficulty:** medium. It is mostly transcription, but every later task builds on these exact types, file names and fixture coordinates.
**Milestone:** 3.4 (groundwork for all of them)
**Depends on:** foundation 1.2 and 1.6 (built); content Tasks 1, 3 and 7 (built: the types, `TUNING`, `MAP_SYMBOLS`, `STATION_TYPES`, the accessors and `findTransition`).
**Files:**
- `packages/game-core/src/content/index.ts`, `packages/game-core/src/content/content.test.ts`
- `packages/game-core/src/{rng,level,physics,scoring,recipes,items,orders,interaction,environment,match,snapshot}/types.ts`
- `packages/game-core/src/{rng,level,physics,difficulty,scoring,recipes,items,processing,orders,interaction,environment,match,snapshot}/index.ts` (barrels)
- every implementation file in the skeleton table below, each containing only `export {};`
- `packages/game-core/src/testing/fixtures.ts`, `packages/game-core/src/testing/content.ts`, `packages/game-core/src/testing/fixtures.test.ts`

**Skeleton table.** Each barrel is `export * from "./types";` (where the module has types), then `export * from "./<file>";` for each implementation file, in this order.

| Module | `types.ts` holds (contracts §) | Implementation files (owner task) |
|---|---|---|
| `rng` | `Rng` (§3.2) | `rng.ts` (2) |
| `level` | `TilePos`, `FireState`, `StationInstance`, `InitialEquipment`, `LevelRuntime` (§3.3) | `load.ts` (5), `query.ts` (5) |
| `physics` | `ChefBody`, `MoveInput`, `CollisionWorld` (§3.4) | `world.ts` (2), `facing.ts` (4), `movement.ts` (4), `collision.ts` (4), `push.ts` (7) |
| `difficulty` | — | `select.ts` (2) |
| `scoring` | `ScoreState` (§3.10) | `scoring.ts` (2) |
| `recipes` | `Component`, `Dish` (§3.7) | `components.ts` (3), `dish.ts` (3) |
| `items` | `DirtyCounts`, `ItemLocation`, `Item`, `NewItem` (§3.6) | `store.ts` (11), `floor.ts` (11), `invariants.ts` (11) |
| `processing` | — | `predicates.ts` (6), `dirtyReturn.ts` (13), `work.ts` (14), `heat.ts` (15), `respawn.ts` (18), `fire.ts` (22) |
| `orders` | `Order` (§3.10) | `draw.ts` (13), `orders.ts` (13), `serve.ts` (13) |
| `interaction` | `Target`, `TargetCandidates`, `ItemView`, `StationView`, `InteractView`, `RejectReason`, `InteractRule`, `PrepKind`, `SnapViewInput`, `Prompt` (§3.9) | `rules.ts` (6), `targeting.ts` (8), `view.ts` (16), `apply.ts` (16), `prep.ts` (17), `throw.ts` (21), `prompt.ts` (25) |
| `environment` | `EnvRuntime`, `EnvMechanic` (§3.11) | `snaps.ts` (12), `mechanics.ts` (23). `gangplank.ts` is created by Task 23 and is **not** in the barrel. |
| `match` | `Slot`, `MatchPhase`, `MatchPlayerInit`, `InputQueueState`, `PlayerState`, `PendingReturn`, `PendingRespawn`, `MatchState` (§3.12) | `create.ts` (9), `inputQueue.ts` (9), `players.ts` (9), `tick.ts` (10), `result.ts` (26) |
| `snapshot` | `SnapshotCache` (§3.13) | `convert.ts` (12), `build.ts` (12) |

**Interfaces:**
- Consumes: types from `@kc/shared` and `@kc/game-content`. Runtime, only in `content/index.ts`: `TUNING`, `MAP_SYMBOLS`, `STATION_TYPES`, `getIngredient`, `getRecipe`, `getCookware`, `findTransition` from `@kc/game-content`; `TICK_RATE` from `@kc/shared`. In `fixtures.test.ts` only (a test file): `TuningSchema`, `MapSymbolDefSchema`, `StationTypeDefSchema`, `IngredientDefSchema`, `CookwareDefSchema`, `RecipeDefSchema`, `LevelDefSchema`, `parseEntry`, `MAP_SYMBOLS`, `STATION_TYPES` from `@kc/game-content`.
- Produces: every type above, character for character as in the contract sections named (comments may be shortened). Also:
```ts
// src/content/index.ts
import type { Tuning, MapSymbolDef, StationType, StationTypeDef, IngredientDef, RecipeDef,
  CookwareDef, CookwareId, ItemState, ProcessVia, Transition } from "@kc/game-content";
export interface ContentSource {
  readonly tuning: Readonly<Tuning>;
  readonly mapSymbols: Readonly<Record<string, MapSymbolDef>>;
  readonly stationTypes: Readonly<Record<StationType, StationTypeDef>>;
  ingredient(id: string): IngredientDef;     // throws Error("unknown ingredient: <id>")  (content's getIngredient message)
  recipe(id: string): RecipeDef;             // throws Error("unknown recipe: <id>")      (content's getRecipe message)
  cookware(id: CookwareId): CookwareDef;     // throws Error("unknown cookware: <id>")    (content's getCookware message)
}
export function content(): ContentSource;                       // the installed source, else the default
export function setContentSource(source: ContentSource | null): void;  // null restores the default
export function tuning(): Readonly<Tuning>;                     // content().tuning
export function ticks(seconds: number): number;                 // Math.round(seconds * TICK_RATE)
export function transitionFor(ing: IngredientDef, from: ItemState, via: ProcessVia): Transition | undefined;
  // = content's findTransition: `export { findTransition as transitionFor } from "@kc/game-content";`

// src/testing/fixtures.ts
export const FIXTURE_TUNING: Readonly<Tuning>;
export const FIXTURE_MAP_SYMBOLS: Readonly<Record<string, MapSymbolDef>>;
export const FIXTURE_STATION_TYPES: Readonly<Record<StationType, StationTypeDef>>;
export const FIXTURE_INGREDIENTS: readonly IngredientDef[];
export const FIXTURE_COOKWARE: readonly CookwareDef[];
export const FIXTURE_RECIPES: readonly RecipeDef[];
export const LEVEL_OPEN: LevelDef;      // id "fx-open"
export const LEVEL_KITCHEN: LevelDef;   // id "fx-kitchen"
export const LEVEL_WATER: LevelDef;     // id "fx-water"
/** Copy of `level` with menu = recipeIds and, in every profile, recipeWeights = weights (default: 1 each). */
export function withMenu(level: LevelDef, recipeIds: string[], weights?: Record<string, number>): LevelDef;
/** Copy of `level` with the given fields replaced (profiles replaced whole when given). */
export function withLevel(level: LevelDef, patch: Partial<LevelDef>): LevelDef;

// src/testing/content.ts
export const FIXTURE_CONTENT: ContentSource;
/** Registers vitest beforeEach(setContentSource(FIXTURE_CONTENT)) and afterEach(setContentSource(null)). */
export function useFixtureContent(): void;
```

**Behaviour:**
- `content()` builds the default source lazily on its first call, from the `@kc/game-content` runtime names: `tuning = TUNING`, `mapSymbols = MAP_SYMBOLS`, `stationTypes = STATION_TYPES`, `ingredient = getIngredient`, `recipe = getRecipe`, `cookware = getCookware` (their own error messages already have the form above). Importing `@kc/game-content` validates its data once at module load; the lazy build only defers creating the source object. `transitionFor` is `findTransition`: the transition whose `from` and `via` both match, else `undefined`.
- All fixture values are typed with the content types (`Readonly<Tuning>`, `LevelDef`, …), so a renamed content field fails `typecheck`.
- `FIXTURE_TUNING` holds exactly the values in the `Tuning` comments of contracts §2.1 (equal to today's `TUNING`): chefRadius 0.35, walkSpeed 4.2, acceleration 40, dashSpeed 11, dashSeconds 0.15, dashCooldownSeconds 0.6, chefPushFraction 0.5, targetRange 1.1, targetHalfAngleDeg 60, dropReach 0.75, extinguisherRange 2.0, throwSpeed 8, throwRange 5, catchRadius 0.5, burnWarnSeconds 4, burnSeconds 8, igniteSeconds 6, fireSpreadSeconds 10, extinguishSeconds 1.5, dirtyReturnSeconds 7, washSeconds 2.5, equipmentRespawnSeconds 3, countdownSeconds 3, secondOrderDelaySeconds 3, repeatRecipeWeightFactor 0.35, disconnectDropSeconds 3, tipHigh 12, tipMid 8, tipLow 4, maxCombo 4, expiryPenalty 10.
- `FIXTURE_MAP_SYMBOLS` is the table of contracts §2.2 (22 symbols, with the `MapSymbolDef` shapes of `stations.ts`: `C` `{ kind: "station", station: "counter" }`, `X` the same plus `extinguisher: true`, `U`/`F`/`M` `stove` with `cookware` pot/pan/steamer, `1`–`4` `{ kind: "spawn", spawnIndex: 0–3 }`, `#` `.` `~` `=` `{ kind: "tile", tile }`; no lowercase letters). `FIXTURE_STATION_TYPES` has `type` and `nameKey "station.<type>"`. `holdsItem` is true for counter, crate, board, stove and grill. `flammable` is true for counter, board, stove and grill.
- `FIXTURE_INGREDIENTS` holds the 18 ingredients of `game-design.md` §3 with their exact transitions and seconds, `nameKey "ingredient.<id>"`, and a `cookedNameKey` for `soup-bones` and `curry-block`. Egg has both `raw→fry 6` and `raw→boil 7`, and `rice-paper` has `[]`. `FIXTURE_COOKWARE`: pot boil 4, pan fry 1, steamer steam 2.
- `FIXTURE_RECIPES` holds the 6 recipes of `game-design.md` §6 (container, components with method for every cooked one, base, deadline, difficulty), with `icon "dish:<id>"`. `stations` and `cookware` are: banh-mi `[crate, board, grill, plate-stack, serving-window]`, `[]`; fried-rice `[crate, board, stove, plate-stack, serving-window]`, `[pot, pan]`; pho-bo `[crate, board, stove, bowl-stack, serving-window]`, `[pot]`; spring-rolls `[crate, board, stove, plate-stack, serving-window]`, `[pot, steamer]`; ramen `[crate, board, stove, bowl-stack, serving-window]`, `[pot]`; curry-rice `[crate, board, stove, plate-stack, serving-window]`, `[pot]`.
- Fixture levels (grids exactly as below; `nameKey "level.<id>"`, `testOnly: true`; every profile override targets a plain counter `C`, as the ruling requires):
```text
LEVEL_OPEN  "fx-open"      7 × 7, durationSeconds 5, crates {}, menu ["fried-rice"], environment []
#######
#.....#
#.1.2.#
#..C..#
#.3.4.#
#.....#
#######
profiles 2/3/4 (same): orderInterval 20, maxActiveOrders 3, recipeWeights {fried-rice: 1},
  deadlineMultiplier 1, starThresholds [20, 40, 60], plateCount 0, bowlCount 0, extraStations []

LEVEL_KITCHEN "fx-kitchen"  10 × 9, durationSeconds 240, environment []
crates {r: rice, e: egg, c: carrot, o: onion, k: pork, b: bread, u: cucumber}
menu ["fried-rice", "banh-mi", "ramen"]
##########
#recokOPW#
#1......2#
#B..CC..U#
#B..CC..F#
#G......M#
#3......4#
#CKDTXbuS#
##########
profile "2": orderInterval 20, maxActiveOrders 3, recipeWeights {fried-rice: 2, banh-mi: 1, ramen: 1},
  deadlineMultiplier 1, starThresholds [20, 60, 100], plateCount 3, bowlCount 2, extraStations []
profile "3": as "2" but maxActiveOrders 4, extraStations [{x: 4, y: 3, symbol: "B"}]
profile "4": as "2" but maxActiveOrders 5, extraStations [{x: 4, y: 3, symbol: "B"}, {x: 5, y: 3, symbol: "G"}]

LEVEL_WATER "fx-water"  9 × 6, durationSeconds 120, crates {k: pork}, menu ["banh-mi"]
environment [{id: "gangplank", extendedSeconds: 10, retractedSeconds: 8, startsExtended: true}]
#########
#X..~..U#
#1..=..2#
#3..~.B4#
#kC.~..P#
#########
profiles 2/3/4 (same): orderInterval 20, maxActiveOrders 2, recipeWeights {banh-mi: 1},
  deadlineMultiplier 1, starThresholds [20, 40, 60], plateCount 2, bowlCount 0, extraStations []
```
- Reference coordinates that later tasks rely on (they follow from contracts §2.2 and must hold):
  - LEVEL_KITCHEN station ids: 1 r (1,1), 2 e (2,1), 3 c (3,1), 4 o (4,1), 5 k (5,1), 6 O (6,1), 7 P (7,1), 8 W (8,1), 9 B (1,3), 10 C (4,3), 11 C (5,3), 12 U (8,3), 13 B (1,4), 14 C (4,4), 15 C (5,4), 16 F (8,4), 17 G (1,5), 18 M (8,5), 19 C (1,7), 20 K (2,7), 21 D (3,7), 22 T (4,7), 23 X (5,7), 24 b (6,7), 25 u (7,7), 26 S (8,7). Spawns (1,2), (8,2), (1,6), (8,6).
  - LEVEL_WATER station ids: 1 X (1,1), 2 U (7,1), 3 B (6,3), 4 k (1,4), 5 C (2,4), 6 P (7,4). Gangplank tile (4,2). Spawns (1,2), (7,2), (1,3), (7,3).
  - LEVEL_OPEN: station 1 C (3,3). Spawns (2,2), (4,2), (2,4), (4,4).

**Tests:**
- `content.test.ts`: after `setContentSource(FIXTURE_CONTENT)`, `content()` is that source and `tuning().walkSpeed === 4.2`; after `setContentSource(null)`, `content()` is not the fixture source; `ticks(1.5) === 90`, `ticks(0.15) === 9`, `ticks(2.5) === 150`, `ticks(0.6) === 36`; `transitionFor(pork, "raw", "chop")?.seconds === 2`, `transitionFor(pork, "chopped", "grill")?.seconds === 8`, `transitionFor(pork, "raw", "grill") === undefined`; `FIXTURE_CONTENT.ingredient("nope")` throws `"unknown ingredient: nope"`. With the default source (after `setContentSource(null)`): `content().tuning` is `TUNING` (same object), `content().ingredient("nope")` throws `"unknown ingredient: nope"`, and `content().cookware("pan").capacity === 1`.
- `fixtures.test.ts`: each fixture grid is rectangular, with `1`–`4` each exactly once; every lowercase letter is in `crates`; `FIXTURE_TUNING` equals the list above; every recipe component's ingredient exists, and every cooked component has a `method` for which the ingredient has a transition ending in `cooked`; `withMenu(LEVEL_KITCHEN, ["fried-rice"])` has menu `["fried-rice"]` and `recipeWeights {fried-rice: 1}` in all three profiles and leaves `LEVEL_KITCHEN` unchanged.
- `fixtures.test.ts`, schema check: every fixture passes the content zod schema with `parseEntry` (`FIXTURE_TUNING` with `TuningSchema`; each ingredient, cookware, recipe, map symbol and station type with its schema; `LEVEL_OPEN`, `LEVEL_KITCHEN`, `LEVEL_WATER` and `withMenu(LEVEL_KITCHEN, ["fried-rice"])` with `LevelDefSchema`, which also checks integer, positive, strictly ascending `starThresholds` and `recipeWeights` keys equal to `menu`). `FIXTURE_MAP_SYMBOLS` deep-equals `MAP_SYMBOLS` and `FIXTURE_STATION_TYPES` deep-equals `STATION_TYPES` (these tables are structure, not tuning).

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/content packages/game-core/src/testing` passes, and `pnpm typecheck` and `pnpm lint` pass (the empty skeleton files and barrels compile).

---
### Task 2: Pure helpers: rng, difficulty, collision world, scoring

**Difficulty:** easy. Four small pure modules, with the exact formulas given.
**Milestone:** 3.4 (rng), 4.5 (difficulty, scoring)
**Depends on:** Task 1.
**Files:** `packages/game-core/src/rng/rng.ts`, `packages/game-core/src/rng/rng.test.ts`, `packages/game-core/src/difficulty/select.ts`, `packages/game-core/src/difficulty/select.test.ts`, `packages/game-core/src/physics/world.ts`, `packages/game-core/src/physics/world.test.ts`, `packages/game-core/src/scoring/scoring.ts`, `packages/game-core/src/scoring/scoring.test.ts`

**Interfaces:**
- Consumes: `tuning()` from `../content`; contract types.
- Produces (contracts §3.2, §3.4, §3.5, §3.10):
```ts
export function createRng(seed: number): Rng;
export function selectProfile(def: LevelDef, playerCount: 2 | 3 | 4): DifficultyProfile;
export function createCollisionWorld(width: number, height: number, solidAt: (x: number, y: number) => boolean): CollisionWorld;
export function setTileSolid(world: CollisionWorld, x: number, y: number, solid: boolean): void;  // throws out of bounds
/** Extra export: out of bounds → true. */
export function isSolid(world: CollisionWorld, x: number, y: number): boolean;
export function createScoreState(): ScoreState;
export function tipFor(ticksLeft: number, durationTicks: number): number;
export function applyServe(s: ScoreState, wasOldest: boolean, base: number, tip: number): { combo: number; total: number };
export function applyExpiry(s: ScoreState): number;
export function starsFor(score: number, thresholds: readonly [number, number, number]): 0 | 1 | 2 | 3;
```

**Behaviour:**
- `createRng` is mulberry32 with the state `a = seed >>> 0`. Each `next()` runs exactly:
  `a = (a + 0x6D2B79F5) | 0; t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296;`
  `int(n) = Math.floor(next() * n)`, which is exactly one `next()` call.
- `selectProfile` returns `def.profiles[String(playerCount) as "2" | "3" | "4"]` (the same object, not a copy; `profiles` has exactly the keys `"2"`, `"3"`, `"4"`, so the cast is needed under `noUncheckedIndexedAccess`).
- `createCollisionWorld` sets `solid[y * width + x] = solidAt(x, y) ? 1 : 0` in row-major order.
- Scoring (contracts §3.10, §5.6, O-14):
  - `createScoreState` = `{ score: 0, combo: 1, bestCombo: 1, ordersCompleted: 0, ordersFailed: 0, tipsTotal: 0 }`.
  - `tipFor` is `tipHigh` if `ticksLeft*3 > durationTicks*2`, else `tipMid` if `ticksLeft*3 > durationTicks`, else `tipLow`.
  - `applyServe`: if `wasOldest`, the multiplier is the current `combo`, then `combo = min(maxCombo, combo + 1)`. Otherwise `combo = 1` and the multiplier is 1. Then `total = base + tip × multiplier`, `score += total`, `tipsTotal += tip × multiplier`, `bestCombo = max(bestCombo, multiplier)`, `ordersCompleted += 1`.
  - `applyExpiry`: `removed = min(score, expiryPenalty)`, `score −= removed`, `combo = 1`, `ordersFailed += 1`; it returns `removed`.
  - `starsFor` is the number of thresholds ≤ score.

**Tests:**
- rng:
  - `createRng(1)` gives `0.6270739406`, `0.0027357212`, `0.5274470400` (to 1e-10).
  - `createRng(42)` gives `0.6011037519`, `0.4482905590`, `0.8524657935`.
  - `createRng(-1)` equals `createRng(4294967295)` over 10 draws.
  - `createRng(42).int(6)` five times gives `3, 2, 5, 4, 1`.
  - Two rngs with the same seed stay equal over 1000 draws.
- difficulty: `selectProfile(LEVEL_KITCHEN, 3).maxActiveOrders === 4`, and 2 and 4 players give 3 and 5.
- world:
  - A 3 × 2 world from `(x, y) => x === 1` has `solid` `[0,1,0,0,1,0]`.
  - `setTileSolid(w, 0, 0, true)` sets index 0.
  - `isSolid(w, -1, 0)` and `isSolid(w, 3, 1)` are true.
  - `setTileSolid(w, 3, 0, true)` throws.
- scoring:
  - With duration 300: `tipFor(201) = 12`, `tipFor(200) = 8`, `tipFor(101) = 8`, `tipFor(100) = 4`, `tipFor(0) = 4`.
  - Five oldest-order serves of base 20 and tip 12 use multipliers 1, 2, 3, 4, 4 (totals 32, 44, 56, 68, 68). `tipsTotal` is 12+24+36+48+48 and `bestCombo` is 4.
  - After an out-of-order serve, the multiplier is 1 and `combo` is 1, and the next oldest-order serve uses 1.
  - `applyExpiry` at score 4 returns 4 and leaves 0; at score 30 it returns 10 and leaves 20. Both reset `combo` to 1 and add 1 to `ordersFailed`.
  - `starsFor` with thresholds `[60, 120, 180]` gives 0 at 59, 1 at 60, 2 at 179 and 3 at 180.

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/rng packages/game-core/src/difficulty packages/game-core/src/physics/world packages/game-core/src/scoring` passes, and `pnpm typecheck` and `pnpm lint` pass.

---

### Task 3: Recipe matching

**Difficulty:** medium. Multiset matching with optional methods needs a real bipartite matching to stay correct for any data.
**Milestone:** 4.5
**Depends on:** Task 1.
**Files:** `packages/game-core/src/recipes/components.ts`, `packages/game-core/src/recipes/components.test.ts`, `packages/game-core/src/recipes/dish.ts`, `packages/game-core/src/recipes/dish.test.ts`

**Interfaces:**
- Consumes: `content().recipe` from `../content`; the `Order` type from `../orders`.
- Produces exactly contracts §3.7: `componentOf`, `componentMatches`, `isValidPartial`, `isExactDish`, `matchOrder`.

**Behaviour:**
- `componentOf` returns `{ ingredient: def, state, method }` when `kind === "ingredient"` and the state is non-null, else `null`.
- `componentMatches(c, r)` is `c.ingredient === r.ingredient && c.state === r.state && (r.method === undefined || r.method === c.method)`.
- Matching: build the bipartite graph between the dish components and the recipe components, with an edge wherever `componentMatches` holds. Compute a maximum matching with augmenting paths (Kuhn's algorithm, visiting dish components in order and recipe components in order). `contents` is a sub-multiset when every content component is matched. An exact dish needs equal lengths and a perfect matching.
- `isValidPartial(contents, container, menu)`: true if some recipe in `menu` that uses `container` takes `contents` as a sub-multiset. With empty `contents`: true if any menu recipe uses the container.
- `matchOrder(dish, openOrders)`: the first order in array order whose `content().recipe(order.recipeId)` is an exact match, else `null`.

**Tests** (fixture recipes; the menu is [fried-rice, banh-mi] unless a test says otherwise):
- `[]` with a plate → true; `[]` with a bowl → false; `[]` with a bowl and ramen in the menu → true.
- `[carrot chopped]` on a plate → true. `[carrot raw]` → false. `[rice cooked boil]` → true. `[rice cooked fry]` → false. `[carrot chopped, carrot chopped]` → false. `[bread cooked grill, rice cooked boil]` → false (two different recipes).
- All 4 fried-rice components → true; those 4 plus `onion chopped` → false; `[egg burnt fry]` → false.
- `[egg cooked boil]` on a plate → false; with the menu [ramen] and a bowl → true.
- A component with `method: null` matches a recipe component that has no method (`carrot chopped`).
- `isExactDish`:
  - The 4 fried-rice components on a plate, in each of 3 permutations → true; on a bowl → false; 3 of them → false.
  - A test-local recipe with two `carrot chopped` matches a dish with two, and not a dish with one.
- `matchOrder`: orders `[#1 banh-mi, #2 fried-rice, #3 fried-rice]` with a fried-rice dish → #2; a wrong dish → `null`; an empty list → `null`.
- `componentOf` of a `pot` item → `null`.

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/recipes` passes, and `pnpm typecheck` and `pnpm lint` pass.

---

### Task 4: Facing, movement, dash and tile collision

**Difficulty:** hard. Client prediction runs this same code. It must be exactly reproducible and read only its declared inputs, and its collision must never tunnel, snag or oscillate.
**Milestone:** 3.4
**Depends on:** Task 2.
**Files:** `packages/game-core/src/physics/facing.ts`, `packages/game-core/src/physics/facing.test.ts`, `packages/game-core/src/physics/movement.ts`, `packages/game-core/src/physics/movement.test.ts`, `packages/game-core/src/physics/collision.ts`, `packages/game-core/src/physics/collision.test.ts`

**Interfaces:**
- Consumes: `tuning()` and `ticks()` from `../content`; `isSolid` from `./world`; `TICK_RATE` from `@kc/shared`; the `InputMsg` and `PlayerSnap` types.
- Produces exactly contracts §3.4: `TICK_DT`, `toMoveInput`, `stepMovement`, `resolveTileCollision`, `quantizeFacing`, `facingVector`, `bodyFromSnap`.

**Behaviour** (contracts §3.4 and §5.3; `game-design.md` §2):
- `TICK_DT = 1 / TICK_RATE`.
- `quantizeFacing(mx, my) = ((Math.round(Math.atan2(my, mx) * 128 / Math.PI) % 256) + 256) % 256`.
- `facingVector(f)` reads a 256-entry table at index `((f % 256) + 256) % 256`. The first octant (steps 0 to 32) is embedded as numeric literals for cos and sin of k·2π/256, each within 1e-15 of the true value; step 0 is (1, 0); step 32 uses 0.7071067811865476 for both coordinates. Step j = 33…63 is (sin, cos) of step 64 − j. Step k = 64q + j maps (c, s) to (c, s), (−s, c), (−c, −s), (s, −c) for q = 0…3. Negation is `0 − v`, so the table holds no −0. No trigonometric function runs at load.
- `toMoveInput`: a non-finite `mx` or `my` becomes 0. Both are first divided by the larger absolute component (so tiny vectors normalise correctly); if `len = sqrt(mx² + my²) > 1`, both are divided by `len`. `dash = msg.dash === true`.
- `stepMovement(body, input, world, dt)`:
  - Throws if `dt !== TICK_DT`.
  - Then runs the five steps of contracts §3.4 in order. At dash start, `dashTicks = ticks(dashSeconds)` (9) and `dashCooldownTicks = ticks(dashCooldownSeconds)` (36).
  - Velocity step when not dashing: `target = (mx, my) × walkSpeed` and `d = target − v`. If `|d| ≤ acceleration × dt`, then `v = target`; otherwise `v += d / |d| × acceleration × dt`.
  - While dashing with `|v| ≤ 1e-9` tiles/s (G9), use `facingVector(facing) × dashSpeed`; otherwise `v/|v| × dashSpeed`.
  - Dash start direction: with `m = max(|mx|, |my|) > 0` it is `(mx/m, my/m)` normalised; with `m = 0` it is `facingVector(facing)`.
  - Dash end: on the tick whose step brings `dashTicks` to 0, after integration and collision, a speed above `walkSpeed` is scaled to `(v/|v|) × walkSpeed`. A dash from rest with no input travels 110.2/60 ≈ 1.84 tiles over 15 moving ticks (9 dash ticks, then 6 of deceleration).
  - Throws unless `dashSpeed × dt < chefRadius < 0.5`.
  - Only `+ − × ÷` and `Math.sqrt` run on this path.
- `resolveTileCollision(body, world)`, exact algorithm (`r = chefRadius`):
  1. Repeat up to 4 passes. Each pass collects the solid tiles under the bounding box `floor(x − r) … floor(x + r)` by `floor(y − r) … floor(y + r)` (recomputed for every pass), sorted by squared distance from the centre at the start of the pass, ties in row-major scan order.
  2. For each tile where `isSolid`: `cx = clamp(x, tx, tx + 1)`, `cy = clamp(y, ty, ty + 1)`, `dx = x − cx`, `dy = y − cy`, `d² = dx² + dy²`.
  3. If `d² < r²` and `d² > 1e-12`: `n = (dx, dy) / d` and `push = r − d`.
  4. If `d² < r²` and `d² ≤ 1e-12` (the centre is inside the tile): take the nearest tile edge (ties in the order −x, +x, −y, +y), `n` = its outward normal, and `push = r + the distance to that edge`.
  5. Then `x += n.x × push` and `y += n.y × push`. If `vn = v·n < 0`, then `v −= vn × n`.
  6. Stop early after a pass that changes none of x, y, vx, vy.
  7. Centre inside a solid tile (squared distance ≤ 1e-12): leave across the nearest edge whose neighbouring tile is free, to a distance of `r` beyond it (ties −x, +x, −y, +y); if no edge is open, use the nearest edge overall and let later passes continue. NaN or far-outside bodies are not repaired. Anything that makes a tile solid under a chef must relocate the chef itself.
- `bodyFromSnap(snap)`: `x = snap.x / 100`, `y = snap.y / 100`, `vx = (snap.vx ?? 0) / 100`, `vy = (snap.vy ?? 0) / 100`, `facing = snap.facing`, `dashTicks = snap.dashT ?? 0`, `dashCooldownTicks = snap.dashCd ?? 0`.

**Tests** (`useFixtureContent()`. Each test builds LEVEL_OPEN's world itself with `createCollisionWorld`, from the grid characters: `#` and `C` are solid):
- Facing:
  - `quantizeFacing(1,0) = 0`, `(0,1) = 64`, `(−1,0) = 128`, `(0,−1) = 192`, `(1,1) = 32`, `(−1,−1) = 160`.
  - `facingVector(0)` is `(1, 0)`; `facingVector(64)` is within 1e-12 of `(0, 1)`; `facingVector(256)` equals `facingVector(0)`.
- Inputs: `toMoveInput({ mx: 3, my: 4 })` gives `(0.6, 0.8)` (the parameter is `Pick<InputMsg, "mx" | "my" | "dash">`, so an object literal with `prep` would be an excess-property error; passing a whole `InputMsg` variable is fine); `NaN` gives 0; `dash` absent gives false, `dash: true` gives true.
- Walking from rest with `mx = 1` in open space: `vx` after ticks 1…7 is `0.6667, 1.3333, 2.0, 2.6667, 3.3333, 4.0, 4.2` (to 1e-4), and the displacement after 7 ticks is `0.303333…` (to 1e-9). Releasing the input slows the chef to exactly 0 within 7 ticks.
- Dash:
  - From rest, with zero move and facing 0: each of the first 9 ticks moves exactly `11/60` (1.65 in total, to 1e-9), and `dashTicks` is 8 after the first tick.
  - Holding dash on every tick starts dashes at ticks 1, 37 and 73 only.
  - A dash with move input `(0, 1)` goes down, whatever the facing.
- Facing changes only with a non-zero move; a zero move keeps it.
- Collision:
  - Wall: a chef at (2.5, 1.5) moving left for 60 ticks ends at `x = 1.35` (to 1e-9) with `vx = 0`.
  - Slide: moving `(−1, 1)/√2` for 60 ticks ends at `x = 1.35`, and `y` grows by more than 2.
  - Corner: moving `(−1, −1)` into the top-left corner ends at (1.35, 1.35).
  - Station: moving right from (1.5, 3.5) toward the C at (3, 3) stops at `x = 2.65`.
  - Map edge: in a 3 × 1 world with no solid tile, moving up stops at `y = 0.35`.
  - A chef whose centre is inside a solid tile is pushed out across the nearest edge.
- Purity:
  - With a `Proxy`-wrapped body, `stepMovement` writes only `x, y, vx, vy, facing, dashTicks, dashCooldownTicks`.
  - With a `Proxy`-wrapped world, it reads only `width`, `height`, `solid`.
  - `dt = 1/30` throws.
- Determinism: 600 ticks of a fixed pseudo-random input script (from `createRng(7)`), run twice on two bodies, give bit-identical bodies.
- `bodyFromSnap({ slot: 0, x: 250, y: 150, facing: 64, flags: 0 })` gives `(2.5, 1.5)`, `v = 0` and both dash fields 0.

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/physics` passes, and `pnpm typecheck` and `pnpm lint` pass.

---

### Task 5: Level loader

**Difficulty:** medium. A parser with a binding id order, overrides and validation.
**Milestone:** 3.4
**Depends on:** Task 2; content Tasks 4–6 and 9 (built: the four real levels and the grid test-support helper, used only by `load.content.test.ts`).
**Files:** `packages/game-core/src/level/load.ts`, `packages/game-core/src/level/load.test.ts`, `packages/game-core/src/level/load.content.test.ts`, `packages/game-core/src/level/query.ts`, `packages/game-core/src/level/query.test.ts`

**Interfaces:**
- Consumes: `content().mapSymbols` and `content().stationTypes` from `../content`; `createCollisionWorld` and `isSolid` from `../physics`. The profile is read directly as `def.profiles[String(playerCount) as "2" | "3" | "4"]` (contracts §3.1: `level/` calls only `physics/` and content at run time, so it does not import `../difficulty`).
- In `load.content.test.ts` only: `listLevels` from `@kc/game-content`, and `parseGrid` from the content package's test-support helper, imported by relative path: `import { parseGrid } from "../../../game-content/src/test-support/grid";` (the package's `exports` map only has `"."`, so a package-name import cannot reach it; ESLint's game-core rule restricts only named packages and Node/platform modules, so this relative import lints clean, and the Task 10 purity test scans non-test files only).
- Produces exactly contracts §3.3: `loadLevel`, `stationAt`, `isWalkableTile`.

**Behaviour** (the parsing order of contracts §2.2 is binding):
1. Copy `grid`. Apply the profile's `extraStations` in list order (ruling: overrides replace **plain counters only**, so station ids are the same at 2, 3 and 4 players). For each override: `(x, y)` must be in bounds; the same `(x, y)` must not appear twice in the list; the character there must be exactly `C`; the replacement `symbol` must be a station symbol (a `MAP_SYMBOLS` entry with `kind: "station"`) or a crate letter that is a key of `crates`.
2. Validate:
   - There is at least one row, and all rows have the same length.
   - Every character is in `mapSymbols`, or is a lowercase letter in `crates`.
   - Each spawn `1`–`4` appears exactly once.
   - `=` appears only when `environment` has a `gangplank` entry.
3. Scan rows top to bottom, and each row left to right. Every station character gets the next id, starting at 1. Each `StationInstance` gets `symbol` = the character, `crateIngredient` from `crates` (crates only, else `null`), `itemId null`, `clean 0`, `dirtyPlates 0`, `dirtyBowls 0`, `workTicks 0`, `fire null`.
4. Build the rest of the runtime:
   - `tiles`: `#` is wall, `~` is water, `=` is gangplank; everything else (spawns and stations included) is floor.
   - `spawns[i]` is the tile of the symbol whose `MapSymbolDef` is `{ kind: "spawn", spawnIndex: i }` (`1`–`4`).
   - `dynamicTiles` is every `=` in row-major order, with mechanic `"gangplank"`.
   - `initialEquipment` lists, in station id order, the station of each `U`/`F`/`M` (pot, pan or steamer, from the symbol's `cookware`) and each `X` (`extinguisher`).
5. `world` is solid for walls, water and every station tile. Gangplank tiles are solid too when the gangplank def has `startsExtended: false`.
- Every failure throws `Error("loadLevel(<id>): <reason>")`.
- `stationAt` returns `stations[stationIdAt[y*width+x] − 1]`, or `null` for 0 or out of bounds. `isWalkableTile` is `in bounds && !isSolid(level.world, x, y)`.

**Tests** (`useFixtureContent()`):
- LEVEL_KITCHEN at 2 players:
  - It is 10 × 9 and has 26 stations with the ids, types and positions listed in Task 1, and `stations[0].crateIngredient === "rice"`.
  - The spawns are as listed in Task 1.
  - `initialEquipment` is `[{12, pot}, {16, pan}, {18, steamer}, {23, extinguisher}]`.
  - `world` is solid at (0,0), (4,3) and (8,7), and walkable at (1,2).
- At 3 players station 10 is a `board` with symbol `B`. At 4 players station 10 is a `board` and 11 is a `grill`. The station count stays 26.
- LEVEL_WATER: tile (4,2) is `gangplank` and walkable; `dynamicTiles` is `[{ pos: (4,2), mechanic: "gangplank" }]`; (4,1) is water and solid. With `startsExtended: false` (via `withLevel`), (4,2) is solid.
- Each of these throws, with a message that starts `loadLevel(`: rows of unequal length; an unknown symbol `Z`; a lowercase letter missing from `crates`; spawn `3` missing; spawn `2` twice; an override on a floor tile; an override on a station that is not a plain counter (LEVEL_KITCHEN's board at (1,3)); the same override tile twice in one profile; an override with symbol `Q`; an override out of bounds; `=` without a gangplank mechanic.
- Queries:
  - `stationAt(level, 8, 3).type === "stove"`; `stationAt(level, 2, 2) === null`; `stationAt(level, -1, 0) === null`.
  - `isWalkableTile` is false for walls, stations, water and out of bounds, and true for floor and spawns.
- Purity: loading the same def twice gives deep-equal results, and the def is unchanged (the real levels are deep-frozen, so a write would throw).
- `load.content.test.ts` (**required cross-check**, real content, no `useFixtureContent()`): for each of the four real levels (`listLevels({ includeTest: true })`: starter-kitchen, night-market, floating-restaurant, test-kitchen) at 2, 3 and 4 players, `loadLevel(def, n)` does not throw, and `level.stations.map(s => ({ id: s.id, x: s.x, y: s.y, type: s.type }))` equals `parseGrid(def, n).stations.map(s => ({ id: s.id, x: s.x, y: s.y, type: s.type }))`. Also each station's `crateIngredient` equals the helper's, and its `symbol` equals the helper's. For each level the station ids and positions are identical at 2, 3 and 4 players.

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/level` passes (including the content cross-check), and `pnpm typecheck` and `pnpm lint` pass.

---

### Task 6: Processing predicates and the E/Space rules table

**Difficulty:** hard. This is the heart of the game: one pure function that encodes the whole precedence table of contracts §5.4, shared by the server and the client prompts.
**Milestone:** 4.3; 4.4 (predicates); 5.2 (the grill, stove and trash rows)
**Depends on:** Task 3.
**Files:** `packages/game-core/src/processing/predicates.ts`, `packages/game-core/src/processing/predicates.test.ts`, `packages/game-core/src/interaction/rules.ts`, `packages/game-core/src/interaction/rules.test.ts`

**Interfaces:**
- Consumes: `content().ingredient`, `content().cookware` and `transitionFor` from `../content`; `isValidPartial` and `componentOf` from `../recipes`; contract types.
- Produces exactly `canChop`, `canGrill` and `cookwareRejects` (contracts §3.8), and `selectInteractRule` and `selectPrepKind` (contracts §3.9).

**Behaviour:**
- `canChop(item)`: an ingredient with a `chop` transition from its current state. `canGrill`: the same with `grill`.
- `cookwareRejects(cookware, contents, ingredient)`, checked in this order:
  1. `"burnt"` if any content is burnt.
  2. `"full"` if `contents.length ≥ capacity`.
  3. `"cannot_process"` if the ingredient is not an ingredient, or has no transition from its state via the cookware's method.
  4. Otherwise `null`.
- `selectInteractRule(view)` implements exactly the 14 rows of contracts §5.4, and the first match wins. Terms:
  - H = `view.held`; T = `view.target`; S = T's station (null for a floor item); I = `S.item`, or the floor item. "Container" means `kind === "container"`.
  - A "partial" check calls `isValidPartial(components, container.def, view.menu)` with `componentOf` of each item view. Any non-ingredient makes the partial invalid.
  - In row 10, the "same checks" for both pours are: every poured content must be `cooked` (if not: `burnt` when any is burnt, else `not_cooked`), then the partial check (`not_in_recipe`).
  - For `addToContainer` and `scoopIngredient`: the ingredient that moves must not be burnt (`burnt`), then the partial check.
- `selectPrepKind(view, fireTargetId)`:
  - `"spray"` when H is the extinguisher and `fireTargetId !== null` (G2).
  - Otherwise, with H empty: `"chop"` when S is a board that is not burning and its item `canChop`; `"wash"` when S is a sink with `count > 0`.
  - Otherwise `null`.

**Tests** (`rules.test.ts` builds views with local helpers `ing(def, state, method?)`, `cw(def, contents)`, `ct(def, contents)` and `st(type, { item, count, onFire, crate })`; the menu is the fixture [fried-rice, banh-mi, ramen]). One test per row and branch, each asserting the exact rule:
- Row 1: empty hands at a burning counter with a plate → `pickUp`; at a burning empty counter → `reject on_fire`.
- Row 2: an empty `rice` crate → `takeFromCrate`; a crate with an egg on top → `pickUp`.
- Row 3: a counter with a pot → `pickUp`; a floor-item target → `pickUp`.
- Row 4: plate stack with count 2 → `takeClean`; count 0 → `nothing_to_take`; bowl stack with count 1 → `takeClean`.
- Row 5: dirty return with count 3 → `takeDirty`; count 0 → `nothing_to_take`.
- Row 6: no target → `no_target`; an empty sink (count 0) → `nothing_to_take`; the serving window → `nothing_to_take`.
- Row 7: holding a carrot at a burning board → `on_fire`.
- Row 8, holding a dirty stack:
  - At the sink → `loadSink`.
  - At a dirty return with count 2 → `takeDirty`; with count 0 → `not_accepted`.
  - At an empty counter → `putDown` (falls through to row 9).
  - At the trash → `nothing_to_trash`.
- Row 9:
  - A plate onto an empty counter → `putDown`; a pot onto an empty crate top → `putDown`.
  - A raw carrot onto an empty board → `putDown`; a chopped carrot onto a board → `cannot_process`; a plate onto a board → `not_accepted`.
  - Raw bread onto a grill → `putDown`; raw pork onto a grill → `cannot_process`; chopped pork onto a grill → `putDown`.
  - A pot onto an empty stove → `putDown`; a carrot onto an empty stove → `not_accepted`.
- Row 10, cookware:
  - Raw rice into an empty pot → `addToCookware`.
  - A fifth item into a full pot → `full`.
  - Raw pork into a pot → `cannot_process`.
  - Anything into a pot that holds a burnt item → `burnt`.
- Row 10, containers:
  - A chopped carrot onto a plate on a counter → `addToContainer`.
  - A burnt carrot onto a plate → `burnt`.
  - A raw carrot onto a plate → `not_in_recipe`.
  - Holding chopped carrot, target a plate on the floor → `addToContainer`.
- Row 10, pours and scoops:
  - A pan with a fried egg onto a plate → `pourIntoContainer`.
  - A pot with cooked rice and raw rice onto a plate → `not_cooked`.
  - A pot with burnt rice → `burnt`.
  - A pot with a boiled egg onto a plate (fried rice wants a fried egg) → `not_in_recipe`.
  - Holding a plate, target a stove's pot with cooked rice → `pourFromCookware`.
  - Holding a plate, target chopped carrot on a board → `scoopIngredient`; raw carrot on a board → `not_in_recipe`.
- Row 10, `occupied`:
  - Holding a carrot, target an egg on a counter.
  - Holding an empty pot, target a plate.
  - Holding a plate, target an empty pot on a stove.
  - Holding a plate, target a plate on the floor.
- Row 11: a plate with contents at the serving window → `serve`; an empty plate → `nothing_to_serve`; holding a carrot → `nothing_to_serve`.
- Row 12: a carrot at the trash → `trash`; a plate with contents → `trash`; a pot with contents → `trash`; an empty plate → `nothing_to_trash`; the extinguisher → `nothing_to_trash`.
- Row 13: holding a carrot with no target and drop tile (2,2) → `drop`; with no drop tile → `no_target`.
- Row 14: holding a plate at the sink → `not_accepted`; holding a pot at a plate stack → `not_accepted`.
- `selectPrepKind`:
  - The extinguisher with fire target 5 → `spray`; with `null` → `null`.
  - Empty hands at a board with a raw carrot → `chop`; with a chopped carrot → `null`; at a burning board → `null`; holding anything at a board → `null`.
  - Empty hands at a sink with count 1 → `wash`; with count 0 → `null`.
- `predicates.test.ts`:
  - `canChop`: raw carrot true, chopped carrot false, raw rice false, a pot false.
  - `canGrill`: raw bread true, raw pork false, chopped pork true.
  - `cookwareRejects` returns each of the three reasons, in their order of precedence (a full pot holding a burnt item → `burnt`).

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/processing/predicates packages/game-core/src/interaction/rules` passes, and `pnpm typecheck` and `pnpm lint` pass.

---
### Task 7: Chef-to-chef soft push

**Difficulty:** medium. A small algorithm, but its order and tie rules must be fixed so the server stays deterministic.
**Milestone:** 3.4
**Depends on:** Task 4.
**Files:** `packages/game-core/src/physics/push.ts`, `packages/game-core/src/physics/push.test.ts`

**Interfaces:**
- Consumes: `tuning()`; `resolveTileCollision` from `./collision`.
- Produces: `resolveChefPushes(bodies: ChefBody[], world: CollisionWorld): void` (contracts §3.4).

**Behaviour:**
- `r = chefRadius`. Visit the pairs `(i, j)` with `i < j` in array order (i ascending, then j ascending). For each pair:
  - `d` = the distance between the two centres; `overlap = 2r − d`.
  - If `overlap > 0`: `n = (bj − bi) / d` when `d > 1e-9`, else `(1, 0)` (G10). Then `s = overlap × chefPushFraction / 2`; `bi −= n × s` and `bj += n × s`.
  - Positions update immediately, so later pairs see them.
- Each chef's total displacement from one call's pair phase is limited to `chefRadius / 2` by scaling the displacement vector, before tile collision (a safety bound, not a tuning value: four coincident chefs would otherwise move the lowest slot by about 0.405, above the radius).
- Then `resolveTileCollision` for each body in array order.
- Velocities are not changed by the push itself; tile collision afterwards may remove the velocity component into a wall. Facing and dash fields are never changed.

**Tests** (`useFixtureContent()`):
- Two chefs 0.2 apart horizontally: after one call they are 0.45 apart (each moved 0.125). After 20 calls the overlap is below 1e-6.
- Identical centres: after one call the first body is at a smaller `x` than the second, and both `y` are unchanged.
- Two chefs that don't overlap are untouched.
- A chef pushed toward a wall stays outside it: `x ≥ 1.35` next to the left wall of LEVEL_OPEN's world.
- Velocities are unchanged.
- Three chefs in a row, 0.5 apart: the result equals a hand-computed sequence of pair pushes (0,1), (0,2), (1,2).
- The same input run twice gives bit-identical output.

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/physics/push` passes, and `pnpm typecheck` and `pnpm lint` pass.

---

### Task 8: Targeting geometry

**Difficulty:** medium. The cone, range and tie-break rules must be exact, because the client prompt and the server must agree on the target.
**Milestone:** 4.3; 5.4 (fire target)
**Depends on:** Task 4.
**Files:** `packages/game-core/src/interaction/targeting.ts`, `packages/game-core/src/interaction/targeting.test.ts`

**Interfaces:**
- Consumes: `tuning()`; `facingVector` from `../physics`.
- Produces exactly contracts §3.9: `findTarget`, `findFireTarget`, `findDropTile`.

**Behaviour** (contracts §3.9, O-8):
- `findTarget(body, c, range = tuning().targetRange)`:
  - Let `f = facingVector(body.facing)` and `cosLimit = Math.cos(targetHalfAngleDeg × π / 180)`.
  - For each candidate, take its tile centre `p = (x + 0.5, y + 0.5)` (floor items use `tx`, `ty`), `d = |p − body|` and `cos = d < 1e-9 ? 1 : f·(p − body) / d`.
  - Keep the candidate if `d ≤ range + 1e-9` and `cos ≥ cosLimit − 1e-9`.
  - Pick by: larger `cos` (counted larger only when it differs by more than 1e-9), then smaller `d` (same epsilon), then a station before a floor item, then the lower id.
- `findFireTarget(body, burning)`: the same geometry with `range = extinguisherRange`, over the given stations only; returns the chosen station's id or `null`.
- `findDropTile(body, isFree)`: the tile containing `body + f × dropReach`, if `isFree`; else the chef's own tile `(floor(x), floor(y))`, if `isFree`; else `null`.

**Tests** (`useFixtureContent()`):
- A chef at (2.5, 3.5) facing 128 with LEVEL_KITCHEN's stations as candidates → station 9. The same chef facing 64 → `null`. At (3.0, 3.5) facing 128 → `null` (1.5 away).
- A candidate at distance exactly 1.1 is kept; at 1.1001 it is not.
- With facing 0, a candidate at exactly 60° (within 1e-9) is kept; at 61° it is not.
- Tie-breaks (`range` 3): of two candidates at the same angle, the nearer wins; a station and a floor item at the same point → the station; two stations at the same point → the lower id; a smaller angle beats a smaller distance.
- A floor item under the chef (distance 0) is a valid target.
- `findFireTarget`: a burning station 1.9 tiles ahead → its id; 2.1 tiles ahead → `null`; stations not in the list are ignored.
- `findDropTile`: a chef at (2.5, 2.5) facing 64 → (2, 3) when free; when (2, 3) is not free → (2, 2); when neither is free → `null`.

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/interaction/targeting` passes, and `pnpm typecheck` and `pnpm lint` pass.

---

### Task 9: Match creation, players and the input queue

**Difficulty:** hard. The input queue rules (validation, budget, overflow, catch-up, repeat, staleness) are subtle and protect both fairness and prediction.
**Milestone:** 3.5 (game-core half)
**Depends on:** Tasks 2 and 5.
**Files:** `packages/game-core/src/match/create.ts`, `packages/game-core/src/match/create.test.ts`, `packages/game-core/src/match/inputQueue.ts`, `packages/game-core/src/match/inputQueue.test.ts`, `packages/game-core/src/match/players.ts`, `packages/game-core/src/match/players.test.ts`, `packages/game-core/src/testing/match.ts`

**Interfaces:**
- Consumes: `loadLevel`; `selectProfile`; `createRng`; `createScoreState`; `content()`, `tuning()`, `ticks()`; `INPUT_*` constants from `@kc/shared`.
- Produces (contracts §3.12): `createMatch`, `queueInput`, `setPlayerConnected`, `removePlayer`, `getPlayer`. Extra exports:
```ts
// match/inputQueue.ts
export interface TickInput { input: InputMsg; real: boolean }
/** Takes this tick's inputs from the queue (§5.2). With an empty queue, one synthesized input (real: false). */
export function takeTickInputs(q: InputQueueState): TickInput[];
// testing/match.ts
export function newMatch(opts?: { level?: LevelDef; slots?: Slot[]; seed?: number }): MatchState;
  // defaults: LEVEL_KITCHEN, slots [0, 1], seed 1; userId "u<slot>", chefId "tomato", displayName "P<slot>"
export function placeChef(state: MatchState, slot: Slot, x: number, y: number, facing: number): void;  // v = 0, dash fields 0
export function input(seq: number, fields?: Partial<Omit<InputMsg, "seq">>): InputMsg;           // { seq, mx: 0, my: 0, prep: false, ...fields }
```

**Behaviour:**
- `createMatch` (contracts §3.12 doc comment, O-12, O-18):
  - Throws unless there are 2–4 players, each slot is an integer 0–3, and no slot repeats.
  - `playerCount = players.length`; `level = loadLevel(def, playerCount)`; `profile = selectProfile(...)`; `menu = def.menu.map(id => content().recipe(id))`; `rng = createRng(seed)`.
  - `tick = 0`, `phase = "countdown"`, `startsAtTick = 1 + ticks(countdownSeconds)` (181), `endsAtTick = startsAtTick + ticks(durationSeconds)`.
  - Players are sorted by slot; `spawnIndex` is the index in that order. The body starts at the centre of `spawns[spawnIndex]`, facing 64, with zero velocity and dash fields.
  - Input state: `queue []`, `lastQueuedSeq 0`, `ackSeq 0`, `credits = INPUT_CREDITS_MAX`, `lastMx/lastMy 0`, `lastPrep false`, `ticksSinceReceived 0`.
  - Each player: `connected true`, `present true`, `disconnectedAtTick null`, all activity false, all stats 0.
  - `plateCount` is spread round-robin over the plate stacks in id order (`clean += 1` each); `bowlCount` likewise over the bowl stacks. A non-zero count with no stack of that kind throws.
  - `items` empty, `nextItemId 1`, `orders []`, `nextOrderId 1`, `nextOrderTick = startsAtTick`, `lastRecipeId null`, `scoring = createScoreState()`, `pendingReturns []`, `pendingRespawns []`, `env []` (Task 24 adds the environment), `pendingEvents []`, `snapshot = { items: new Map(), stations: new Map(), orderIds: "", env: "", removedItems: [] }`.
- `queueInput(state, slot, input)` (contracts §5.2): the input is ignored unless all of these hold: `phase === "playing"` (ruling: inputs count only from `startsAtTick`; the phase becomes `"playing"` inside the `tickMatch` call that simulates tick `startsAtTick`, so an input that arrives before that call is ignored, changes nothing and does not advance `lastQueuedSeq`, and the first real input is applied in tick `startsAtTick + 1` at the earliest; clients start sending from the first snapshot at or after `startsAtTick`); `slot` is an integer whose player exists, is present and is connected; `seq` is a non-negative safe integer, `mx` and `my` are finite numbers; `seq > lastQueuedSeq`. If `credits < 1` it is dropped. Otherwise `credits −= 1`, `lastQueuedSeq = seq`, `ticksSinceReceived = 0`, and the input is appended; while the queue is longer than `INPUT_QUEUE_MAX`, the oldest is removed. It never throws.
- `takeTickInputs(q)`:
  - With an empty queue: one input `{ seq: q.ackSeq, mx, my, prep }` with `real: false`. It uses `lastMx`, `lastMy` and `lastPrep`, or zeros and `false` once `ticksSinceReceived ≥ INPUT_STALE_TICKS`, and it has no presses.
  - Otherwise, if at least `INPUT_CATCHUP_THRESHOLD` inputs are waiting, it removes and returns `min(INPUT_MAX_PER_TICK, waiting)` of them; else one.
  - It does not touch `ackSeq` or the `last*` fields: `tickMatch` does that (Task 10).
- `setPlayerConnected(state, slot, connected)`, effective only for a present player whose flag actually changes:
  - On `false`: `queue = []`, `lastQueuedSeq = ackSeq`, `lastMx = 0`, `lastMy = 0`, `lastPrep = false`, `connected = false`, `disconnectedAtTick = tick`, and push `playerLeft {slot}` to `pendingEvents`.
  - On `true`: `connected = true`, `disconnectedAtTick = null`, and push `playerBack {slot}`.
- `removePlayer(state, slot)`, for a present player: `present = false`, `queue = []`; if it was connected, `connected = false` and `playerLeft` goes to `pendingEvents`. (Task 11 adds the held-item drop.)
- `getPlayer(state, slot)` returns the player with that slot, present or not, or `null`.

**Tests** (`useFixtureContent()`):
- `create.test.ts`:
  - LEVEL_KITCHEN with slots [0, 1]: `startsAtTick 181`, `endsAtTick 14581`, `phase "countdown"`, `tick 0`; bodies at (1.5, 2.5) and (8.5, 2.5) facing 64; `credits 12`; station 7 `clean 3` and station 8 `clean 2`; `menu` ids `[fried-rice, banh-mi, ramen]`.
  - Slots given as [2, 0] → players are sorted [0, 2], and slot 2 starts at (8.5, 2.5).
  - 4 players → station 11 is a grill (the profile "4" overrides).
  - A grid with two `P` and `plateCount 5` → the stacks get 3 and 2.
  - It throws for 1 player, for 5 players, for duplicate slots and for slot 4.
  - `state.rng.next()` equals `createRng(1).next()`.
- `inputQueue.test.ts` (after setting `phase = "playing"`):
  - An input during countdown is ignored.
  - An accepted input gives queue length 1, `credits 11`, `lastQueuedSeq 1` and `ticksSinceReceived 0`.
  - These are ignored: the same seq again; a lower seq; `mx NaN`; `seq Infinity`; slot 3 (not in the match); slot 1.5; a disconnected slot; a removed slot.
  - With `credits 0` the input is dropped.
  - With `credits 100` and 13 inputs, the queue holds the newest 12 (first seq 2).
  - `takeTickInputs`: an empty fresh queue → one zero input, `real: false`. With `lastMx 1` and `ticksSinceReceived 14` → synthesized `mx 1`; at 15 → `mx 0` and `prep false`. With 1 or 2 waiting it takes 1; with 3 it takes 2; with 6 it takes 2.
- `players.test.ts`:
  - Disconnect: the queue is cleared, `lastQueuedSeq` equals `ackSeq`, `disconnectedAtTick` equals `tick`, and `pendingEvents` is `[playerLeft 1]`. A second disconnect adds nothing. Reconnect adds `playerBack 1`.
  - Removing a connected player → `present false` and `playerLeft`; removing a disconnected one → no event.
  - `getPlayer` returns the removed player, and `null` for slot 3.

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/match` passes, and `pnpm typecheck` and `pnpm lint` pass.

---

### Task 10: tickMatch skeleton, determinism and purity guards

**Difficulty:** hard. The tick order, input consumption, ack rules and phase timing must match contracts §3.15 exactly, and the two standing guards created here protect every later task.
**Milestone:** 3.5 (game-core half), 3.4 ("the same inputs give the same positions")
**Depends on:** Tasks 4, 7 and 9.
**Files:** `packages/game-core/src/match/tick.ts`, `packages/game-core/src/match/tick.test.ts`, `packages/game-core/src/match/determinism.test.ts`, `packages/game-core/src/purity.test.ts`, `packages/game-core/src/testing/run.ts`, `packages/game-core/src/testing/digest.ts`, `packages/game-core/src/index.ts` (overwrite), `packages/game-core/src/index.test.ts` (overwrite the foundation smoke test)

**Interfaces:**
- Consumes: `stepMovement`, `toMoveInput`, `resolveChefPushes`, `TICK_DT` from `../physics`; `takeTickInputs` from `./inputQueue`; `INPUT_CREDITS_MAX` from `@kc/shared`.
- Produces: `tickMatch(state: MatchState, dt: number): GameEvent[]` (contracts §3.12). Test support:
```ts
// testing/run.ts
export function startPlaying(state: MatchState): GameEvent[];   // ticks until state.tick === state.startsAtTick; returns all events
export function runTicks(state: MatchState, n: number): GameEvent[];
/** Queues one input for `slot` with seq = lastQueuedSeq + 1 and returns it. */
export function feed(state: MatchState, slot: Slot, fields?: Partial<Omit<InputMsg, "seq">>): InputMsg;
// testing/digest.ts
/** Canonical JSON of the whole state: Maps as [key, value] arrays in insertion order, Uint8Array as a plain array, `rng` replaced by "rng", functions dropped. */
export function stateDigest(state: MatchState): string;
```
- `src/index.ts` becomes exactly the contracts §3.14 lines for `rng`, `level`, `physics`, `difficulty`, `scoring`, and the `match` line **without** `buildResult` (Task 26 adds it). The foundation's `FIXED_DT` export is removed (nothing else imports it; `TICK_DT` replaces it).

**Behaviour** (contracts §3.15):
- Step 1: if `phase === "finished"`, return `[]`. Throw if `dt !== TICK_DT`. `tick += 1`. The tick's events start as `pendingEvents`, which is then emptied.
- Step 2:
  - Emit `countdown n` at `t === startsAtTick − 60·n` for n = 3, 2, 1.
  - At `t === startsAtTick`: `phase = "playing"` and emit `countdown 0`.
  - At `t === endsAtTick`: `phase = "finished"`; return the events.
  - Still in `countdown`: return the events.
- Step 3: for each present player, `credits = min(INPUT_CREDITS_MAX, credits + 1)` and `ticksSinceReceived += 1`.
- Step 5: for each present player in slot order:
  1. Reset `activity` to all false.
  2. Get the inputs: `takeTickInputs(p.input)` if connected; for a disconnected player, one zero input with `real: false`.
  3. For each input in order: `stepMovement(p.body, toMoveInput(input), state.level.world, dt)`, then the interact and throw anchors. If `real`: `ackSeq = seq`, `lastMx = mx`, `lastMy = my`, `lastPrep = prep === true`.
  4. After the player's inputs: the prep anchor, using the `prep` of the last input.
- Step 6: `resolveChefPushes` over the bodies of present players, in slot order.
- Step 13: return the events.
- Every other step is an anchor comment, exactly one line each, in §3.15 order:
  `// step 2: first order (spawnOrder, nextOrderTick) — wired by Task 19`,
  `// step 4: environment (tickEnvironment) — wired by Task 24`,
  `// step 5: interact (resolveInteract) — wired by Task 19`,
  `// step 5: throw (resolveThrow) — wired by Task 24`,
  `// step 5: prep (resolvePrep) — wired by Task 19`,
  `// step 7: flights (stepFlights) — wired by Task 24`,
  `// step 8: heat (tickHeat) — wired by Task 19`,
  `// step 9: fire (tickFire) — wired by Task 24`,
  `// step 10: returns and respawns (tickReturnsAndRespawns) — wired by Task 19`,
  `// step 11: disconnect drops (dropHeldNearChef) — wired by Task 11`,
  `// step 12: orders (tickOrders) — wired by Task 19`.
- Purity test (`src/purity.test.ts`): reads every non-test `.ts` file under `src` with `import.meta.glob("./**/*.ts", { query: "?raw", import: "default", eager: true })`. Declare the `glob` signature locally on `ImportMeta` if the types are missing. It fails, naming the file, on any of:
  - Any of these patterns (regular expressions): `Math\.random`, `\bDate\b`, `\bperformance\.`, `\bsetTimeout\(`, `\bsetInterval\(`, `\bprocess\.`, `\bcrypto\.`, `\brequire\(`. Use these exact patterns, so that words like `processing` or `cannot_process` do not match.
  - An import specifier that is not relative, `@kc/shared` or `@kc/game-content`, or a relative specifier that resolves outside `packages/game-core/src`. `vitest` is allowed only under `src/testing/`.
  - A non-type import from `@kc/game-content` outside `src/content/index.ts`.
  - A non-type import from `../match` or `../snapshot` inside `rng`, `level`, `physics`, `difficulty`, `scoring`, `recipes`, `items`, `processing`, `orders`, `interaction` or `environment`.
  - A dynamic `import(` of a disallowed module (the same module rules as for static imports).
  - `import.meta.glob` in any file outside test files.
  - A non-test source file importing from `../testing` (or any `testing` path).
- The purity test replaces Task 1's narrower content-import test, reusing its checker function.
- This task adds a compile-time check that the simulation's `ItemState` and `CookMethod` types are mutually assignable with the content package's `IngredientState` and `CookingMethod`.
- This task deep-freezes the test fixtures, so a test that mutates a fixture fails.
- Each fixture level gets a doc comment listing what it lacks: the fixture levels are deliberately incomplete kitchens and cannot complete their menus.

**Tests** (`useFixtureContent()`):
- `tick.test.ts`:
  - Start of play (ruling: inputs count only from `startsAtTick`): with the state after 180 ticks, `queueInput` of `{seq 1, mx 1}` is ignored (queue empty, `lastQueuedSeq 0`); tick 181 sets `phase "playing"` and leaves the chefs where they were; the same input queued after tick 181 is accepted and moves the chef in tick 182, with `ack 1` after it.
  - Phases: tick 1 returns `[countdown 3]`, tick 61 `[countdown 2]` and tick 121 `[countdown 1]`. Tick 181's events **contain** `countdown 0` (use `toContainEqual`, because Task 19 adds `orderNew` to that tick), and `phase` is `"playing"`. On LEVEL_OPEN (`endsAtTick 481`), tick 481 sets `phase "finished"`; after that `tickMatch` returns `[]` and `tick` stays 481.
  - `dt = 1/30` throws.
  - During the countdown, inputs are ignored and the bodies do not move.
  - One input `{seq 1, mx 1}` fed after `startPlaying` → after the next tick, the chef equals a body copy stepped once with `stepMovement`, and `ackSeq === 1`.
  - Empty queue: for the next 5 ticks the chef keeps following `mx 1` (compared with a copy), and `ackSeq` stays 1.
  - Stale input: from the tick where `ticksSinceReceived` reaches 15, the synthesized input is zero, and the chef is at rest within 7 more ticks.
  - Burst: 6 inputs fed at once → `ackSeq` is 2, 4, 5, 6 after the next four ticks.
  - Budget: in a test-local 50 × 5 corridor level, feeding 2 inputs per tick for 300 ticks (all `mx 1`) gives at most 312 accepted inputs. That chef's `x` exceeds a 1-per-tick chef's `x` by at most `12 × 4.2/60` (+1e-9).
  - An input with `seq ≤ ackSeq` fed later is ignored.
  - A disconnected moving chef stops within 7 ticks.
  - A removed chef's body never changes.
  - Two chefs placed 0.2 apart are farther apart after one tick.
  - Events queued by `setPlayerConnected` come back from the next `tickMatch`.
- `determinism.test.ts`: two matches on LEVEL_KITCHEN with seed 5 and 2 players are fed the same script after `startPlaying`. The script comes from `createRng(99)`: each tick and slot gets `mx, my ∈ {−1, 0, 1}`, dash 5%, interact 10%, throw 2%, prep 30%. Over 1200 ticks, the two matches have equal `stateDigest` every 60 ticks, equal event logs, and equal next 4 `rng.next()` values. (Later tasks add features but never change this test; it must keep passing.)
- `purity.test.ts`: passes on the current tree. A string fixture containing `Math.random()` is flagged by the same checker function.
- `index.test.ts`: `createRng`, `createMatch`, `tickMatch` and `stepMovement` imported from `./index` are functions.

**Done when:** `pnpm exec vitest run --project @kc/game-core` passes (the whole package), and `pnpm typecheck` and `pnpm lint` pass. A headless match now counts down, starts, moves chefs from inputs and ends.

---

### Task 11: Items: single location, atomic moves, floor, water and invariants

**Difficulty:** hard. Every later feature relies on these primitives never duplicating or losing an item, and the property test written here guards that from now on.
**Milestone:** 4.2; 5.5 (water loss and respawn scheduling); 3.5 (disconnect drop)
**Depends on:** Task 10.
**Files:**
- `packages/game-core/src/items/store.ts`, `packages/game-core/src/items/store.test.ts`
- `packages/game-core/src/items/floor.ts`, `packages/game-core/src/items/floor.test.ts`
- `packages/game-core/src/items/invariants.ts`, `packages/game-core/src/items/invariants.test.ts`
- `packages/game-core/src/items/property.test.ts`
- `packages/game-core/src/testing/items.ts`
- `packages/game-core/src/match/create.ts` (modify: create the initial equipment)
- `packages/game-core/src/match/players.ts` (modify: `removePlayer` drops the held item)
- `packages/game-core/src/match/tick.ts` (modify: replace the step 11 anchor)
- `packages/game-core/src/match/disconnect.test.ts`

**Interfaces:**
- Consumes: `isWalkableTile`, `stationAt` from `../level`; `content()`, `ticks()`, `tuning()`.
- Produces exactly contracts §3.6: `createItem`, `moveItem`, `destroyItem`, `getItem`, `heldItem`, `stationItem`, `floorItemAt`, `contentsOf`, `isFreeFloorTile`, `findFreeFloorTile`, `dropHeldNearChef`, `loseToWater`, `checkInvariants`. Extra exports (`store.ts`):
```ts
export function playerOf(state: MatchState, slot: Slot): PlayerState | null;   // G11; present or not
export function stationOf(state: MatchState, stationId: number): StationInstance;  // throws on an unknown id
```
Test support (`testing/items.ts`):
```ts
export type ItemExtra = Partial<Pick<Item, "method" | "progressVia" | "progressTicks" | "burnTicks" | "lastHandler">>;
export function ingredientInit(def: string, state?: ItemState): Omit<NewItem, "loc">;   // kind "ingredient", state default "raw"
export function give(state: MatchState, slot: Slot, init: Omit<NewItem, "loc">, extra?: ItemExtra): Item;
export function putOn(state: MatchState, stationId: number, init: Omit<NewItem, "loc">, extra?: ItemExtra): Item;
export function putIn(state: MatchState, parentId: number, init: Omit<NewItem, "loc">, extra?: ItemExtra): Item;
export function putOnFloor(state: MatchState, tx: number, ty: number, init: Omit<NewItem, "loc">, extra?: ItemExtra): Item;
```

**Behaviour:**
- **Destination check** (shared by `createItem` and `moveItem`). It throws unless the destination is valid:
  - `held`: the player exists, is present and holds nothing.
  - `onStation`: the station exists, its type `holdsItem`, and `itemId === null`.
  - `inContainer`: the parent exists, is `cookware` or `container`, is not the item and not inside the item; the item is an ingredient; and cookware has room (`contents.length < capacity`).
  - `onFloor`: `isFreeFloorTile`.
  - `flying`: all numbers are finite.
- **`createItem`:**
  - The new item gets `id = nextItemId`; `state = init.state ?? ("raw" for ingredients, else null)`; `method null`, `progressVia null`, `progressTicks 0`, `burnTicks 0`, `contents []`; `dirty` = a copy of `init.dirty` (required for `dirty-stack`, else `null`); `home = init.home ?? null`; `lastHandler = init.lastHandler ?? null`.
  - It is inserted into `items`, the location index is set, and `nextItemId += 1`.
  - On a throw, nothing changes.
- **`moveItem`:**
  - Validates the destination first. A move to the item's own current location throws.
  - Then removes the item from its old index (`heldItemId = null`, `station.itemId = null`, or a splice out of `parent.contents`), sets `loc`, and adds it to the new index (`contents.push`).
  - G5: an ingredient that leaves a grill station gets `burnTicks = 0`.
  - On a throw, nothing changes.
- **`destroyItem`:** removes the item from its parent index, deletes it and, recursively, its contents from `items`, and appends their ids to `state.snapshot.removedItems` in pre-order (the item, then its contents in order).
- **`floorItemAt`** scans `items` in id order.
- **`isFreeFloorTile`:** `isWalkableTile`, and no station, and no floor item there.
- **`findFreeFloorTile`:** BFS from the start tile, which is always visited first even when it isn't walkable. Neighbours are visited in the order +x, +y, −x, −y, and only walkable in-bounds tiles are enqueued. It returns the first free tile, or `null`.
- **`dropHeldNearChef`:** if the slot holds an item, find `findFreeFloorTile` of the chef's tile. With a tile: `moveItem` onto the floor, `lastHandler = slot`, and emit `place {slot, itemId}` (G6). Without one: `loseToWater`.
- **`loseToWater`:**
  - An ingredient is destroyed.
  - Any other kind first pushes `PendingRespawn { def, homeStationId: home, atTick: tick + ticks(equipmentRespawnSeconds), dirty: a copy for dirty-stack, else null }` (it throws if `home === null`), then is destroyed together with its contents.
- **Initial equipment** (in `createMatch`): for each `level.initialEquipment` entry in order, `createItem({ kind: "cookware" | "extinguisher", def, loc: onStation, home: stationId })`. On LEVEL_KITCHEN this gives items 1 pot (12), 2 pan (16), 3 steamer (18), 4 extinguisher (23).
- **`removePlayer`** calls `dropHeldNearChef` first; its events go to `pendingEvents`.
- **Tick step 11:** for each present, disconnected player with `t − disconnectedAtTick ≥ ticks(disconnectDropSeconds)` who holds an item, call `dropHeldNearChef`.
- **`checkInvariants(state)`** returns one message per violation:
  1. Each `items` key equals its item's `id`, and `id < nextItemId`.
  2. Every `loc` agrees with its index:
     - `held`: the player is present and `heldItemId === id`.
     - `onStation`: the station `holdsItem` and `itemId === id`.
     - `inContainer`: the parent exists and is cookware or a container, its `contents` holds the id exactly once, and the item is an ingredient.
     - `onFloor`: the tile is walkable, has no station, and has no other floor item.
     - `flying`: all fields are finite.
  3. The reverse direction: every `heldItemId`, `station.itemId` and `contents` id points back to an item with that location. A non-present player holds nothing. Stations that don't hold items have `itemId null`. No id appears in two `contents` lists.
  4. Cookware has `contents.length ≤ capacity`; ingredients have no contents; a dirty stack has `dirty` with `plates + bowls ≥ 1`, and every other item has `dirty null`.
  5. An ingredient not lying directly on a grill has `burnTicks 0`; containers, the extinguisher and dirty stacks have `burnTicks 0`.
  6. Plate and bowl conservation, contracts §5.8 plus G1: clean on stacks + washed on racks + live container items + `pendingReturns` + dirty counts on dirty returns and sinks + `dirty` of dirty-stack items + plate (bowl) respawns + `dirty.plates` (`bowls`) of pending dirty-stack respawns equals `profile.plateCount` (`bowlCount`).
  7. Equipment: for each def in `level.initialEquipment`, live items of that def plus pending respawns of that def equal the initial count.
  8. Every station count (`clean`, `dirtyPlates`, `dirtyBowls`, `workTicks`) is ≥ 0.

**Tests** (`useFixtureContent()`):
- `store.test.ts`:
  - A fresh LEVEL_KITCHEN match has items 1–4 as listed, each with `home` set, and `checkInvariants` returns `[]`.
  - `createItem` allocates 5, 6, 7. On an occupied station, held slot or floor tile it throws, and `nextItemId` is unchanged.
  - `moveItem` covers each pair of kinds: held → station, station → held, held → container, container → held, held → floor, floor → held, held → flying, flying → station and flying → held. Each updates both indexes.
  - Moving onto an occupied station, into a full pan, into itself, into its own child, or into a removed player's hands throws, and `stateDigest` is unchanged.
  - `destroyItem` on a pot holding 2 ingredients removes 3 items and appends `[pot, a, b]` to `removedItems`.
  - An ingredient with `burnTicks 50` on station 17 (grill), moved to a hand, has `burnTicks 0`.
- `floor.test.ts`:
  - `isFreeFloorTile` is true on floor, and false on a station, a wall, water, or a tile with an item. A chef standing on the tile doesn't matter.
  - `findFreeFloorTile` from (2,2) holding an item returns (3,2) (+x first). Surrounded cases fall back in BFS order.
  - `dropHeldNearChef`: onto the chef's tile when it is free, emitting `place`; onto the BFS tile when it is taken; with no free tile at all (a test-local 3 × 3 level whose only floor tile is occupied), the held plate goes to `loseToWater` and a plate `PendingRespawn` appears.
  - `loseToWater`: an ingredient leaves no respawn. A pot with 2 ingredients → 3 ids removed and `PendingRespawn { pot, 12, tick + 180, null }`. A dirty stack `{plates 2, bowls 1}` → a respawn with that copy.
- `invariants.test.ts`: `[]` for a fresh match. Each corruption gives at least one message naming the problem: `station.itemId` pointing to the wrong item; an id twice in `contents`; two floor items on one tile; clean plates off by one; the pan deleted from `items`; a carrot with `burnTicks 5` on a counter.
- `property.test.ts`: for seeds 1–20, a 4-player LEVEL_KITCHEN match and `createRng(seed)` run 1500 random operations. The mix is: 40% move a random item to a random destination (held by a random slot, a random holds-item station, a random cookware or container, a random floor tile, or flying); 20% create an ingredient at a random destination; 10% destroy a random ingredient; 10% `loseToWater` a random item that is not inside another; 10% take a clean plate (`clean −= 1` with `createItem` held, when a hand and a plate are free); 10% `tick += 1`.
  - For moves and creates, an independent `legal` predicate written in the test from the rules above decides the outcome. Legal operations must succeed; illegal ones must throw and leave `stateDigest` unchanged.
  - After every operation, `checkInvariants` returns `[]`.
- `disconnect.test.ts`:
  - A player holding a plate, disconnected at tick t, still holds it after `t + 179` and drops it at `t + 180`, with a `place` event.
  - `removePlayer` drops the held item immediately, and the `place` event is in the next tick's events.

**Done when:** `pnpm exec vitest run --project @kc/game-core` passes (the whole package, including the Task 10 guards), and `pnpm typecheck` and `pnpm lint` pass.

---

### Task 12: Snapshots: keyframes and deltas

**Difficulty:** hard. Delta correctness against a shared commit point is subtle, and a missed dirty entity desynchronises every client.
**Milestone:** 3.5 (game-core half)
**Depends on:** Task 11.
**Files:** `packages/game-core/src/snapshot/convert.ts`, `packages/game-core/src/snapshot/convert.test.ts`, `packages/game-core/src/snapshot/build.ts`, `packages/game-core/src/snapshot/build.test.ts`, `packages/game-core/src/snapshot/prediction.test.ts`, `packages/game-core/src/environment/snaps.ts`, `packages/game-core/src/index.ts` (modify: add the §3.14 `snapshot` line)

**Interfaces:**
- Consumes: `getPlayer` from `../match`; `content()`, `ticks()`, `transitionFor`; `PLAYER_FLAG` from `@kc/shared`.
- Produces exactly contracts §3.13 (`buildSnapshot`, `commitSnapshot`, `playerToSnap`, `itemToSnap`, `stationToSnap`, `orderToSnap`), and `envSnaps(state: MatchState): EnvSnap[]` (contracts §3.11) in `environment/snaps.ts`.

**Behaviour** (contracts §4.1, §4.2):
- Field-by-field mapping exactly as the §4.1 table. Optional fields are omitted when they are 0, `false` or `null`. Object properties are always created in the order of the wire interface, so `JSON.stringify` of equal snaps is equal.
  - `progress`: `findTransition` is `transitionFor(content().ingredient(def), state, progressVia)`; the value is clamped to 0–100.
  - `burn`: for any item with `burnTicks > 0` (only vessels can have it, by the invariants).
  - `round1(s) = Math.round(s * 10) / 10`.
- `envSnaps(state)`: `state.env.map(e => ({ id: e.id, phase: e.phase, since: e.sinceTick }))`.
- `buildSnapshot(state, forSlot, full)` never mutates the state.
  - `players`: present players in slot order. Own entries (`slot === forSlot`) add `vx`, `vy`, `dashT`, `dashCd`.
  - `ack`: that slot's `ackSeq`, or 0 if the slot is not in the match.
  - `full`: every item (id order), every station (id order), every open order (possibly `[]`), and `env` (possibly `[]`); no `removedItems`.
  - Delta: the items whose `JSON.stringify(itemToSnap)` differs from `snapshot.items.get(id)` or is missing from it, plus every flying item; `removedItems` = a copy of the cache list when it is non-empty; the stations whose serialised form differs; `orders` (the full list) when `orders.map(o => o.id).join(",") !== cache.orderIds`; `env` (the full list) when `JSON.stringify(envSnaps) !== cache.env`. Empty optional arrays are omitted.
- `commitSnapshot(state)` rebuilds `cache.items` and `cache.stations` from the current wire forms (so destroyed ids leave the cache), sets `orderIds` and `env`, and empties `removedItems`.
- The broadcast rhythm is the server's, exactly as contracts §3.15 (last paragraph) says, and core tests that simulate it use the same rule: after a tick with `tick % SNAPSHOT_EVERY_TICKS === 0` or the tick that finished the match, build one snapshot per connected player, `full` when `tick % KEYFRAME_EVERY_TICKS === 0` or the match just finished, then `commitSnapshot` once. Keyframes for `match:start`, rejoin and resync are built with `full = true` and are not committed. `buildSnapshot` itself has no notion of the rhythm.

**Tests** (`useFixtureContent()`):
- `convert.test.ts`:
  - Players: `playerToSnap` rounds positions (2.345 → 235). A chef with `vx 0.06, vy 0.08` is not `moving` (hypot exactly 0.1 is `moving`). `dashing`, `chopping`, `washing`, `spraying` and `connected` set the right bits. The own entry has `vx/vy/dashT/dashCd`; others don't.
  - Item locations: `itemToSnap` maps each `loc` kind as in §4.1 (`floor` (3,4) → `{x: 350, y: 450}`; `flying` dir (1, 0) → `dx 800`; `in` → `index` = the position in the parent).
  - Progress: a carrot with `progressVia "chop"` and `progressTicks 45` → `progress 50`; `progressTicks 0` → no `progress` field.
  - Burn: a pan with `burnTicks 240` → `burn 50`; with 900 → `burn 100`.
  - Dirty stack: `stack` is set.
  - Stations: a sink with `workTicks 75` → `progress 50`; a burning counter with `sprayTicks 45` → `onFire true, progress 50`; a plate stack → `plates`; a dirty return → `plates` and `bowls`.
  - Orders: `orderToSnap` rounds `timeLeft` and `duration` to 0.1.
- `build.test.ts`:
  - A keyframe has every item, station and order and `env []`, and no `removedItems`.
  - `timeLeft` is 240 during the countdown, `(endsAtTick − tick)/60` while playing, and 0 once finished.
  - After `commitSnapshot`, a delta with no change has no `items`, `stations`, `orders` or `env` key.
  - Moving one item → `items` holds exactly that item. Destroying it → `removedItems [id]`, and after a commit the next delta has none.
  - A flying item appears in two consecutive deltas, even with no change.
  - Changing a station's clean count → only that station.
  - Pushing an order → the full `orders` list.
  - `buildSnapshot` leaves `stateDigest` unchanged.
  - Two slots get the same delta except for `ack` and the own-player fields.
- `prediction.test.ts`: a server match on LEVEL_KITCHEN is fed 120 ticks of a fixed input script for slot 0. A client copy starts from `bodyFromSnap` of the own `PlayerSnap` in a keyframe built after `startPlaying`, uses its own `loadLevel` world, and replays the same inputs with `stepMovement`. Its final position is within 0.005 tiles of the server's (no other chef is near, so no push happens).

**Done when:** `pnpm exec vitest run --project @kc/game-core` passes, and `pnpm typecheck` and `pnpm lint` pass. A headless match now ticks, moves chefs and emits snapshots.

---
### Task 13: Orders and serving

**Difficulty:** medium. The order timing, weighted draw, combo rules and the serve sequence are precise, but each piece is small.
**Milestone:** 4.5; 4.6 (scheduling the dirty return)
**Depends on:** Tasks 2, 3 and 11.
**Files:** `packages/game-core/src/orders/draw.ts`, `packages/game-core/src/orders/draw.test.ts`, `packages/game-core/src/orders/orders.ts`, `packages/game-core/src/orders/orders.test.ts`, `packages/game-core/src/orders/serve.ts`, `packages/game-core/src/orders/serve.test.ts`, `packages/game-core/src/processing/dirtyReturn.ts`, `packages/game-core/src/processing/dirtyReturn.test.ts`

**Interfaces:**
- Consumes: `content().recipe`, `tuning()`, `ticks()`; `applyServe`, `applyExpiry`, `tipFor` from `../scoring`; `matchOrder`, `componentOf` from `../recipes`; `getItem`, `contentsOf`, `destroyItem`, `playerOf` from `../items`.
- Produces exactly contracts §3.10 `drawRecipe`, `spawnOrder`, `tickOrders`, `tryServe`, and §3.8 `scheduleDirtyReturn`.

**Behaviour** (contracts §5.6, O-14, O-15):
- `drawRecipe(rng, menu, weights, last)`:
  - The weight of r is `weights[r] ?? 0`. If `r === last` and at least two menu recipes have a positive weight, it is multiplied by `repeatRecipeWeightFactor`.
  - `x = rng.next() × Σw`. The pick is the first recipe in menu order whose running total is `> x`. If none qualifies (for floating-point reasons), the pick is the last recipe with a positive weight.
  - It throws if `Σw ≤ 0`. It makes exactly one `next()` call.
- `spawnOrder(state, events)`:
  - `recipeId = drawRecipe(state.rng, state.level.def.menu, state.profile.recipeWeights, state.lastRecipeId)`.
  - The order is `{ id: nextOrderId++, recipeId, spawnTick: tick, durationTicks: ticks(recipe.deadlineSeconds × profile.deadlineMultiplier), expiresAtTick: spawnTick + durationTicks }`, appended to `orders`.
  - `lastRecipeId = recipeId`; emit `orderNew {id, recipeId}`; return the order.
- `tickOrders(state, events)`, with `t = state.tick`:
  1. Expiry: every order with `t ≥ expiresAtTick`, in list order, is removed; `penalty = applyExpiry(scoring)`; emit `orderExpired {id, penalty}`.
  2. Spawning: if no orders are open, `spawnOrder` (and `nextOrderTick` is unchanged). Otherwise, if `t ≥ nextOrderTick`: spawn when `orders.length < maxActiveOrders`, and in either case `nextOrderTick += ticks(orderInterval)`.
- `tryServe(state, slot, containerId, events)`:
  1. `dish = { container: def, contents: contentsOf(item).map(componentOf) }`. Any `null` component, or no match from `matchOrder(dish, orders)`, means `dishRejected {slot}` is emitted, nothing changes, and it returns `false`.
  2. On a match: `wasOldest = order === orders[0]`, `tip = tipFor(expiresAtTick − tick, durationTicks)`, `{combo, total} = applyServe(scoring, wasOldest, recipe.baseScore, tip)`. The order is removed, and `stats.ordersDelivered += 1` for `slot`.
  3. Emit `orderServed {id, slot, base, tip, combo, total}`, `destroyItem(container)` (its contents go with it), `scheduleDirtyReturn(state, def)`, and return `true`.
- `scheduleDirtyReturn(state, kind)` appends `{ kind, atTick: tick + ticks(dirtyReturnSeconds) }` to `pendingReturns`.

**Tests** (`useFixtureContent()`; `newMatch`, with `state.tick` set directly):
- `draw.test.ts` (a stub rng returning set values and counting calls):
  - Weights {a: 1, b: 1}: 0.49 → a; 0.5 → b.
  - With `last = a`: 0.25 → a (x = 0.3375 < 0.35); 0.26 → b.
  - Weights {a: 1, b: 0} with `last = a` → no factor, and 0.99 → a.
  - Exactly one call per draw; all-zero weights throw.
- `orders.test.ts`:
  - `spawnOrder` on LEVEL_KITCHEN: id 1, and a fried-rice order gets `durationTicks 4800`; `orderNew` is emitted and `lastRecipeId` is set.
  - With an empty list, `tickOrders` spawns, and `nextOrderTick` is unchanged.
  - `t < nextOrderTick` → no spawn. `t ≥ nextOrderTick` with room → spawn, and `nextOrderTick += 1200`. When full → no spawn, but `nextOrderTick += 1200`.
  - Expiry at `t === expiresAtTick` → removed, with `orderExpired {penalty 10}` (score 30 → 20); with score 4 the penalty is 4. The combo resets to 1.
  - Expiring the only order spawns a new one in the same call, after the expiry.
  - Over 20 000 ticks of `tickOrders` with no serves, `orders.length ≤ maxActiveOrders` at every tick.
- `serve.test.ts`:
  - A plate with the 4 fried-rice components, held by slot 0, with the order `#1 fried-rice` open since tick `t0`, served at `t0 + 10` → `true`. `orderServed {id 1, slot 0, base 20, tip 12, combo 1, total 32}`; the score is 32 and the combo 2. The plate and its 4 contents are in `removedItems`; `pendingReturns` is `[{plate, t0 + 10 + 420}]`; `stats[0].ordersDelivered` is 1.
  - Two open fried-rice orders → the oldest is filled. Serving a match that is not `orders[0]` → combo multiplier 1 and the combo resets.
  - A wrong dish → `dishRejected {slot 0}`, `false`, and the plate and order unchanged (`stateDigest` equal apart from the events).
  - Tip tiers at a third and two thirds of the duration left; a serve at `t === expiresAtTick` → tip 4.
- `dirtyReturn.test.ts`: `scheduleDirtyReturn(state, "bowl")` at tick 500 → `{bowl, 920}`.

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/orders packages/game-core/src/processing/dirtyReturn` passes, and `pnpm typecheck` and `pnpm lint` pass.

---

### Task 14: Space work: chop, wash and spray

**Difficulty:** medium. Three small per-tick work functions with exact completion rules.
**Milestone:** 4.4 (chop), 4.6 (wash), 5.4 (spray)
**Depends on:** Tasks 6 and 11.
**Files:** `packages/game-core/src/processing/work.ts`, `packages/game-core/src/processing/work.test.ts`

**Interfaces:**
- Consumes: `canChop` from `./predicates`; `transitionFor`, `ticks()`, `content()`; `stationOf`, `stationItem`, `playerOf` from `../items`.
- Produces exactly contracts §3.8 `workChop`, `workWash`, `workSpray`.

**Behaviour** (contracts §5.5):
- `workChop(state, slot, stationId, events)`:
  - Returns `false` unless the station is a board that is not burning and holds an ingredient that `canChop`.
  - If `progressVia !== "chop"`, set `progressVia = "chop"` and `progressTicks = 0`. Then `progressTicks += 1`.
  - At `ticks(transition.seconds)`: `state = "chopped"`, `progressTicks = 0`, `progressVia = null`, emit `chopDone {itemId}`, and add 1 to `itemsChopped` of `slot`.
  - Returns `true`.
- `workWash`:
  - Returns `false` unless the station is a sink with `dirtyPlates + dirtyBowls > 0`.
  - `workTicks += 1`. At `ticks(washSeconds)`: wash a plate if `dirtyPlates > 0`, else a bowl. Decrement that count, add 1 to `rackPlates` or `rackBowls` of the dish rack beside the sink (it throws if there is none), set `workTicks = 0`, emit `washDone {stationId}`, and add 1 to `dishesWashed` of `slot`.
  - Returns `true`.
- `workSpray`:
  - Returns `false` unless the station is burning.
  - `fire.sprayTicks += 1`. At `ticks(extinguishSeconds)`: `fire = null`, emit `fireOut {stationId}`. The vessel on the station (cookware, or an ingredient on a grill) gets `burnTicks = min(burnTicks, ticks(burnSeconds))`.
  - Returns `true`.
- Progress stays where it was when work stops: on the item for chopping, on the station for washing and spraying.

**Tests** (`useFixtureContent()`; LEVEL_KITCHEN; helpers from `testing/items.ts`):
- A raw carrot on board 9: 89 calls leave it raw with `progressTicks 89`; the 90th chops it, with exactly one `chopDone` and `stats[0].itemsChopped === 1`. 45 calls, a pause, then 45 more also chop it.
- A raw rice on a board → `false` (no chop transition). A chopped carrot → `false`. A burning board → `false`. An empty board → `false`. A counter → `false`.
- Sink 20 with `dirtyPlates 1` and `dirtyBowls 1`: 150 calls → dish rack 19 `rackPlates +1`, `dirtyPlates 0`, one `washDone {stationId 20}`. 150 more → `rackBowls +1`. An empty sink → `false`. `stats[0].dishesWashed === 2`.
- With two sinks (a test-local grid), each fills the dish rack beside it.
- A burning counter: 89 calls leave it burning with `sprayTicks 89`; the 90th → `fire null` and `fireOut`. A non-burning station → `false`.
- Extinguishing stove 16 with a pan at `burnTicks 840` → 480; with `burnTicks 300` → it stays 300.

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/processing/work` passes, and `pnpm typecheck` and `pnpm lint` pass.

---

### Task 15: Heat, cooking, burning and ignition

**Difficulty:** hard. Independent per-ingredient clocks, the shared burn timer and its thresholds, pausing off heat, and ignition all interact.
**Milestone:** 4.4; 5.2 (grill, steamer, movable cookware on an empty stove); 5.4 (ignition)
**Depends on:** Task 11.
**Files:** `packages/game-core/src/processing/heat.ts`, `packages/game-core/src/processing/heat.test.ts`

**Interfaces:**
- Consumes: `content()`, `ticks()`, `transitionFor`; `stationItem`, `contentsOf`, `playerOf` from `../items`.
- Produces exactly contracts §3.8 `tickHeat`, `igniteStation`, `burnEverythingOn`.

**Behaviour** (contracts §5.5, O-13, G3):
- `tickHeat` visits the stations in id order and skips burning ones.
  - A **stove** whose item is cookware heats that cookware: vessel = the cookware, `via` = its method, ingredients = its contents.
  - A **grill** whose item is an ingredient heats it: vessel = that ingredient, `via = "grill"`, ingredients = `[it]`.
  - Nothing else is heated. Items off heat keep their `progressTicks` and `burnTicks` unchanged.
- For each heated vessel, in this order:
  1. **Burn step:** if there is at least one ingredient and every one is `cooked` or `burnt`, then `burnTicks += 1`.
     - At `ticks(burnWarnSeconds)`: emit `burnWarning {itemId: vessel}`.
     - At `ticks(burnSeconds)`: every ingredient becomes `burnt` (`method` kept, `progressTicks 0`, `progressVia null`); emit `burnt {itemId: vessel}`.
     - At or past `ticks(burnSeconds + igniteSeconds)` (`burnTicks >= 840`; **as built, Milestone 5:** `>=`, not `===`, because the burn timer is kept off heat, O-13, so a vessel already past 840 ignites when it is put back on a stove; warning 240 and burnt 480 stay exact): `igniteStation(station)`. A burning station is skipped, so `>=` cannot repeat `fireStart`; a burnt vessel carried from a burning stove ignites the next stove on its first heated tick.
  2. **Cooking step:** each `raw` or `chopped` ingredient, in contents order, that has `transitionFor(def, state, via)`:
     - If `progressVia !== via`, reset `progressVia = via` and `progressTicks = 0`. Then `progressTicks += 1`.
     - At `ticks(seconds)`: `state = "cooked"`, `method = via`, `progressTicks = 0`, `progressVia = null`; emit `cookDone {itemId}`; add 1 to `itemsCooked` of `lastHandler` when it is not null.
- `igniteStation`: no-op if the station is already burning or not `flammable` (G7). Otherwise `fire = { spreadTicks: 0, sprayTicks: 0 }`, emit `fireStart {stationId}`, then `burnEverythingOn`.
- `burnEverythingOn`: the item on the station (an ingredient), or every ingredient inside the cookware or container on it, becomes `burnt` (`method` kept, progress reset). It emits nothing and is idempotent.

**Tests** (`useFixtureContent()`; LEVEL_KITCHEN; items placed with `testing/items.ts`; each "call" is one `tickHeat`):
- Pot (item 1 on stove 12) with raw rice handled by slot 0: cooked at call 600 (`method "boil"`), one `cookDone`, and `stats[0].itemsCooked 1`. The chefs stay at their spawns throughout (nobody nearby).
- Pan (item 2 on 16) with a raw egg: cooked at call 360 (`method "fry"`); `burnWarning` at call 600; `burnt` at 840 (egg `burnt`, `method "fry"` kept); `fireStart {16}` at call 1200, with station 16 burning.
- Pot with raw rice (boil 10 s) and chopped carrot (boil 6 s): the carrot is cooked at 360 and the rice at 600. `burnTicks` stays 0 through call 600, and is 1 at call 601.
- While any ingredient is still raw, `burnTicks` does not advance.
- A pot taken off the stove (moved to a counter) at call 300: its rice keeps `progressTicks 300` for 100 calls. Back on empty stove 26 (`S`), it finishes 300 calls later (movable cookware).
- Off heat, `burnTicks 100` is kept.
- Steamer (item 3 on 18) with two raw shrimp: both cooked at call 480 (`steam`).
- Grill 17 with raw bread: cooked at 300 (`grill`), `burnWarning` at 540, `burnt` at 780, ignition at 1140. Chopped pork on the grill cooks at 480.
- A burning stove heats nothing.
- `burnEverythingOn`: a board with a carrot → burnt; a counter holding a plate with 2 ingredients → both burnt; a stove with a pot → its contents burnt.
- `igniteStation` on a burning station emits no second `fireStart`; on the sink (not flammable) it does nothing.
- `checkInvariants(state) === []` after every scenario.

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/processing/heat` passes, and `pnpm typecheck` and `pnpm lint` pass.

---

### Task 16: Applying E: buildInteractView and resolveInteract

**Difficulty:** hard. Each of the 14 rule kinds must apply atomically, with the right events, `lastHandler` and burn-timer side effects, and the same view must drive the client prompt.
**Milestone:** 4.3; 4.6 (takeClean, takeDirty, loadSink, serve); 5.2 (bowl stack, trash rules)
**Depends on:** Tasks 6, 8, 11 and 13.
**Files:** `packages/game-core/src/interaction/view.ts`, `packages/game-core/src/interaction/view.test.ts`, `packages/game-core/src/interaction/apply.ts`, `packages/game-core/src/interaction/apply.test.ts`

**Interfaces:**
- Consumes: `findTarget`, `findDropTile` from `./targeting`; `selectInteractRule` from `./rules`; `createItem`, `moveItem`, `destroyItem`, `getItem`, `heldItem`, `stationItem`, `contentsOf`, `isFreeFloorTile`, `playerOf`, `stationOf` from `../items`; `tryServe` from `../orders`.
- Produces exactly contracts §3.9 `buildInteractView`, `resolveInteract`. Extra export (`apply.ts`), also used by Task 21:
```ts
/** Moves an ingredient into cookware, sets lastHandler = slot, and sets the cookware's burnTicks = 0 if the ingredient is not cooked (§5.5). Caller has checked cookwareRejects. */
export function addIngredientToCookware(state: MatchState, ingredientId: number, cookwareId: number, slot: Slot): void;
```

**Behaviour:**
- `buildInteractView(state, slot)`:
  - `held`: the item view of the held item (recursive `contents`), or `null`.
  - Candidates: every station `{id, x, y}`, and every `onFloor` item `{id, tx, ty}`. `target = findTarget(body, candidates)`.
  - A station view is `{ id, type, onFire: fire !== null, item, count, crateIngredient }`. `count` is `clean` for plate and bowl stacks, `rackPlates + rackBowls` for a dish rack, `dirtyPlates + dirtyBowls` for the sink and dirty return, and 0 otherwise.
  - `dropTile = findDropTile(body, (x, y) => isFreeFloorTile(state, x, y))`; `menu = state.menu`.
- `resolveInteract(state, slot, events)` does nothing for a non-present slot. Otherwise it builds the view, selects the rule, and applies it. In the list below, H = the held item, I = the target item and S = the target station; "pickup" and "place" mean the events `{slot, itemId}`; `lastHandler = slot` is set on every item that moves.
  - `takeFromCrate`: `createItem({ ingredient, def: S.crateIngredient, state: raw, loc: held, lastHandler })` → pickup.
  - `pickUp`: move I to held → pickup.
  - `takeClean`: `S.clean −= 1`, then `createItem({ container, def: "plate" | "bowl", loc: held, home: S.id })` → pickup.
  - `takeDirty`: with empty hands, `createItem({ "dirty-stack", dirty: {S.dirtyPlates, S.dirtyBowls}, home: S.id, loc: held })`; otherwise add the counts to `H.dirty`. Then zero S's counts → pickup of the held stack.
  - `loadSink`: add `H.dirty` to the sink's counts, `destroyItem(H)` → place `{itemId: H}`.
  - `putDown`: move H onto S → place. `drop`: move H onto `dropTile` → place.
  - `addToCookware`: `addIngredientToCookware(H → I)` → place `{H}`. `addToContainer`: move H into I → place `{H}`. `scoopIngredient`: move I into H → place `{I}`.
  - `pourIntoContainer`: move each id of a copy of `H.contents`, in order, into I; then `H.burnTicks = 0` → place `{I}`.
  - `pourFromCookware`: move each id of a copy of `I.contents` into H; then `I.burnTicks = 0` → place `{H}`.
  - `serve`: `tryServe(state, slot, H.id, events)`.
  - `trash`: an ingredient H is destroyed. Otherwise each content is destroyed, and cookware gets `burnTicks = 0`. → `trash {slot, itemId: H}`.
  - `reject`: emit `interactRejected {slot, reason}`.

**Tests** (`useFixtureContent()`; LEVEL_KITCHEN with slots [0, 1]. Chefs stand with `placeChef` at these points, which target the station named, at distance 1 and angle 0:
crate 1 from (1.5, 2.5) facing 192; serving window 6 from (6.5, 2.5) facing 192; plate stack 7 from (7.5, 2.5) facing 192; bowl stack 8 from (8.5, 2.5) facing 192; board 9 from (2.5, 3.5) facing 128; counter 10 from (3.5, 3.5) facing 0; stove 12 from (7.5, 3.5) facing 0; stove 16 from (7.5, 4.5) facing 0; grill 17 from (2.5, 5.5) facing 128; sink 20 from (2.5, 6.5) facing 64; dirty return 21 from (3.5, 6.5) facing 64; trash 22 from (4.5, 6.5) facing 64; counter 23 from (5.5, 6.5) facing 64. Every test also asserts `checkInvariants(state) === []` afterwards.)
- View: the chef at board 9's point with a carrot on it → `target.station.id 9` with the carrot item view; at plate stack 7 → `count 3`; facing 64 from (2.5, 2.5) with an empty hand → `target null` and `dropTile (2, 3)`.
- One test per rule kind, each with its exact events:
  - `takeFromCrate` at crate 1 → item 5 raw rice held, `pickup {0, 5}`, `lastHandler 0`.
  - `pickUp` of the pot from stove 12.
  - `takeClean` at 7 → `clean 2` and a plate with `home 7`; at bowl stack 8 → a bowl.
  - `takeDirty` at 21 with `{plates 2, bowls 1}` → a stack holding those counts and the station zeroed; a second take with 1 more plate merges into the held stack (`plates 3`), with no new item.
  - `loadSink` at 20 → the sink holds the counts and the stack is destroyed.
  - `putDown` of a plate on counter 10.
  - `addToCookware` of raw rice into pot 1 on stove 12, when the pot's `burnTicks` was 100 → 0.
  - `addToContainer` of chopped carrot onto a plate on counter 10.
  - `scoopIngredient`: holding a plate, at board 9 with chopped carrot → the carrot is in the plate.
  - `pourIntoContainer`: holding pan 2 with a fried egg, at counter 10 with a plate → the egg is in the plate and the pan's `burnTicks` is 0.
  - `pourFromCookware`: holding a plate, at stove 12 whose pot holds cooked rice.
  - `serve`: a full fried-rice plate at window 6 with a matching order → `orderServed` and the plate is gone. A non-matching dish → `dishRejected`, the plate is still held, and there is no `interactRejected`.
  - `trash`: a carrot → `trash` and gone; a plate with 2 items → the contents are gone and the plate is kept; a pot holding burnt rice with `burnTicks 900` → emptied with `burnTicks 0`.
  - `drop`: facing open floor → the item is on the drop tile.
- Rejections: out of range (1.5 tiles away) with empty hands → `interactRejected no_target`; wrong facing → `no_target`; a burning board while holding a carrot → `on_fire`; a full steamer (2 shrimp) and a third shrimp → `full`; raw carrot onto a plate → `not_in_recipe`. In each case `stateDigest` is unchanged apart from the events.
- The curry walk-through of contracts §7 on a test-local level with two pots and the menu `[curry-rice]`: two pours fill a plate with the exact curry-rice dish.
- Atomic simultaneity basics: slots 0 and 1 both at counter 10 holding a plate (approaching from (3.5, 3.5) and (4.5, 2.5)) and both pressing E in one simulated sequence (slot 0 first) → slot 0 `pickUp`, slot 1 `interactRejected nothing_to_take`. The full 4.7 suite is Task 20.

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/interaction` passes, and `pnpm typecheck` and `pnpm lint` pass.

---

### Task 17: Space per player: resolvePrep

**Difficulty:** medium. The dispatch is simple, but the one-worker-per-station rule must be exact without any new state.
**Milestone:** 4.4, 4.6, 5.4 (holding Space)
**Depends on:** Tasks 14 and 16.
**Files:** `packages/game-core/src/interaction/prep.ts`, `packages/game-core/src/interaction/prep.test.ts`

**Interfaces:**
- Consumes: `buildInteractView` from `./view`; `selectPrepKind` from `./rules`; `findFireTarget` from `./targeting`; `workChop`, `workWash`, `workSpray` from `../processing`; `heldItem`, `playerOf` from `../items`.
- Produces `resolvePrep(state: MatchState, slot: Slot, prep: boolean, events: GameEvent[]): void` (contracts §3.9).

**Behaviour** (contracts §5.4, G2, G4):
- Nothing happens if the slot is not present or `prep` is false. `activity` was already reset by the tick.
- **Holding the extinguisher:** `activity.spraying = true`. `fire = findFireTarget(body, burning stations)`. If `fire !== null` and no earlier present slot with `activity.spraying` has the same fire target (recomputed from its own body), call `workSpray`.
- **Empty hands:** `view = buildInteractView`; `kind = selectPrepKind(view, null)`; S = the target station.
  - For `chop`: if no earlier present slot with `activity.chopping` targets S, then `activity.chopping = workChop(state, slot, S, events)`.
  - For `wash`: the same with `washing` and `workWash`.
- Anything else: nothing. Space never emits `interactRejected`.

**Tests** (`useFixtureContent()`; LEVEL_KITCHEN; the standing points of Task 16; each "tick" here is a test helper that resets every player's activity and then calls `resolvePrep` for each slot in order):
- An empty-handed chef at board 9 with a raw carrot: 90 ticks with `prep true` → chopped, with `chopping` set on each of those ticks. With `prep false` → no progress.
- Holding a plate at board 9 → no progress, no flag, no event.
- Holding the extinguisher with no fire in range → `spraying` is set and nothing else changes. With counter 10 burning, from (3.5, 3.5) facing 0 → after 90 ticks `fireOut`.
- Slots 0 and 1 at the same board (from (2.5, 3.5) facing 128 and from (1.5, 2.5) facing 64): the carrot gains exactly 1 per tick, and only slot 0 has `chopping`. On two different boards (9 and 13), both progress.
- Two players at one sink → 1 per tick. Two extinguishers on one fire → 1 per tick, and both have `spraying`.
- No `interactRejected` event in any of these.

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/interaction/prep` passes, and `pnpm typecheck` and `pnpm lint` pass.

---

### Task 18: Dirty returns and respawns (the plate and bowl cycle)

**Difficulty:** medium. Simple scheduling, but it closes the conservation loop and must respect the occupied or burning home station.
**Milestone:** 4.6; 5.5 (equipment returning to its home station)
**Depends on:** Tasks 13, 14 and 16.
**Files:** `packages/game-core/src/processing/respawn.ts`, `packages/game-core/src/processing/respawn.test.ts`, `packages/game-core/src/processing/cycle.test.ts`

**Interfaces:**
- Consumes: `createItem`, `stationOf`, `stationItem` from `../items`.
- Produces `tickReturnsAndRespawns(state: MatchState, events: GameEvent[]): void` (contracts §3.8).

**Behaviour** (contracts §5.8, O-16):
- **Returns:** every `pendingReturns` entry with `atTick ≤ tick`, in list order, is removed and adds 1 to `dirtyPlates` or `dirtyBowls` of the lowest-id `dirty-return` (it throws if the level has none).
- **Respawns:** every `pendingRespawns` entry with `atTick ≤ tick`, in list order:
  - A `plate` or `bowl` adds 1 to `clean` of its home stack, and is removed.
  - A `dirty-stack` adds its counts to its home dirty return, and is removed.
  - Cookware or the extinguisher is created on its home station (`createItem({ kind, def, loc: onStation home, home })`, a new id) **if** the home station holds no item and is not burning, or the item is the extinguisher (**as built, Milestone 5:** the extinguisher respawns onto an empty home even while it burns, because rule 1 lets it be taken off and otherwise a fire on its flammable home could leave no way to put out any fire; cookware still waits for the fire); then it is removed. Otherwise it stays and is retried next tick.
- It emits no events (the clients see the station and item changes in snapshots).

**Tests** (`useFixtureContent()`; LEVEL_KITCHEN):
- `respawn.test.ts`:
  - A return `{plate, 500}`: nothing at tick 499; at 500, dirty return 21 has `dirtyPlates 1`. Two returns due in the same tick both arrive.
  - A plate respawn with home 7 → `clean +1`.
  - A pot respawn with home 12, on an empty stove 12 → a new pot item with a new id and `home 12`.
  - Stove 12 holding the pan → the pot waits; the pan is removed → the pot appears on the next call.
  - Stove 12 burning → the pot waits until `fire = null`; an extinguisher whose home counter burns and is empty is created at once; an occupied home waits for everyone.
  - A dirty-stack respawn `{plates 2, bowls 1}` with home 21 → added to 21.
  - `checkInvariants` is `[]` after each call.
- `cycle.test.ts` (the contracts §7 walk-through, by direct calls):
  1. A fried-rice plate is served with `tryServe`.
  2. 420 ticks of `tickReturnsAndRespawns` (with `state.tick` advanced) bring `dirtyPlates 1` to 21.
  3. `resolveInteract` `takeDirty` at 21, then `loadSink` at 20.
  4. 150 `workWash` calls → dish rack 19 has the plate, with `washDone {20}`; taken from there and put on stack 7 its `clean` is back to 3.
  - `checkInvariants` is `[]` after every tick of the sequence, including the conservation sum (3 plates).

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/processing` passes, and `pnpm typecheck` and `pnpm lint` pass.

---
### Task 19: Wiring A: the playable kitchen through tickMatch, and the input driver

**Difficulty:** hard. It joins orders, E, Space, heat and returns into the tick in contract order, and proves the whole loop by inputs alone, with a navigation driver that later tasks reuse.
**Milestone:** 4.3–4.6 end to end; 3.5 (the order of operations)
**Depends on:** Tasks 12, 13, 15, 17 and 18.
**Files:** `packages/game-core/src/match/tick.ts` (modify: replace the step 2, step 5 interact, step 5 prep, step 8, step 10 and step 12 anchors), `packages/game-core/src/testing/driver.ts`, `packages/game-core/src/testing/driver.test.ts`, `packages/game-core/src/match/playable.test.ts`

**Interfaces:**
- Consumes: `spawnOrder`, `tickOrders` from `../orders`; `resolveInteract`, `resolvePrep` from `../interaction`; `tickHeat`, `tickReturnsAndRespawns` from `../processing`; `ticks()`, `tuning()`.
- Produces test support (`testing/driver.ts`):
```ts
export interface Navigator { next(): { mx: number; my: number } | "arrived" | "blocked" }
/** Walks one slot to the centre of tile (tx, ty) along a BFS path over currently walkable tiles. */
export function createNavigator(state: MatchState, slot: Slot, tx: number, ty: number): Navigator;
/** The walkable 4-neighbour of the station with the shortest path from the slot's chef (ties: +x, +y, −x, −y), or null. */
export function accessTile(state: MatchState, slot: Slot, stationId: number): TilePos | null;
export interface Driver {
  readonly state: MatchState;
  readonly events: GameEvent[];                                           // every event since creation
  step(inputs: Partial<Record<Slot, Partial<Omit<InputMsg, "seq">>>>): void;  // one tick; each listed slot gets one input
  idle(ticks: number): void;
  until(pred: (s: MatchState) => boolean, maxTicks: number): void;        // idles until pred; throws after maxTicks
  walkTo(slot: Slot, tx: number, ty: number, maxTicks?: number): void;    // default 900
  walkToStation(slot: Slot, stationId: number, maxTicks?: number): void;  // to accessTile, then faces the station
  interact(slot: Slot): void;
  throwItem(slot: Slot): void;
  holdPrep(slot: Slot, ticks: number): void;
}
/** checkInvariants defaults to true: after every tick the driver throws on the first violation, naming the tick. */
export function createDriver(state: MatchState, opts?: { checkInvariants?: boolean }): Driver;
```

**Behaviour:**
- **Wiring** (contracts §3.15):
  - Step 2: at `t === startsAtTick`, after `countdown 0`: `spawnOrder` and `nextOrderTick = t + ticks(secondOrderDelaySeconds)`.
  - Step 5: after `stepMovement` for each **real** input with `interact`, call `resolveInteract` (synthesized inputs have no presses). After the player's inputs, `resolvePrep(state, slot, lastInput.prep === true, events)`, exactly once.
  - Step 8 `tickHeat`; step 10 `tickReturnsAndRespawns`; step 12 `tickOrders`.
  - The remaining anchors (steps 4, 5 throw, 7, 9) stay for Task 24.
- **Navigator:**
  - The path is a BFS over `isWalkableTile` (neighbours +x, +y, −x, −y) from the chef's tile to the goal, as a list of tile centres.
  - The current waypoint advances when the chef's centre is within 0.2 of it, so the chef never cuts corners. The move is the unit vector to the waypoint, scaled by `min(1, d / 0.6)` on the last waypoint.
  - It returns `"arrived"` when the chef is within 0.08 of the goal centre with speed below 0.3, and `"blocked"` when there is no path.
  - It recomputes the path when the chef's tile is not on the remaining path, and every 60 calls.
- **Driver:**
  - `step` queues one input per listed slot (`feed`), calls `tickMatch(state, TICK_DT)` once, and records the events.
  - `walkTo` steps with the navigator's vector, idling while it is `"blocked"`.
  - `walkToStation` ends with one input whose vector points at the station's tile centre with length 0.05 (this sets the facing), then one zero input, and then throws unless `findTarget` for that chef is the station.
  - `interact`, `throwItem` and `holdPrep` send zero-move inputs with the press, for 1 tick or n ticks.
  - Slots not listed in a step get no input (their queue repeats the last move).

**Tests** (`useFixtureContent()`):
- `driver.test.ts`: on LEVEL_KITCHEN, slot 0 walks from spawn (1,2) to (7,6) in under 300 ticks and stops on the tile centre (within 0.08). `walkToStation(0, 12)` ends with station 12 as the target. `accessTile(state, 0, 12)` from spawn (1,2) is (8,2).
- `playable.test.ts` (with `withMenu(LEVEL_KITCHEN, ["fried-rice"])`, slots [0, 1] and seed 3; slot 1 is removed with `removePlayer` right after `startPlaying` so it never blocks a path):
  - **Fried rice by inputs only.** Slot 0, in this order:
    1. Takes rice at crate 1 and adds it to the pot at stove 12.
    2. Takes a plate at stack 7 and puts it on counter 10.
    3. Takes a carrot at crate 3, puts it on board 9, holds Space 90 ticks, picks it up, and adds it to the plate.
    4. Does the same with an onion from crate 4.
    5. Takes an egg at crate 2 and adds it to the pan at stove 16.
    6. Waits (`until`) for the rice and the egg to be cooked, picks up the pan, pours it onto the plate, and puts it back on 16; then the same with the pot on 12.
    7. Picks up the plate and serves it at window 6.
    - **As built (Milestone 4):** this order cannot finish as written. It waits for both the rice and the egg to be cooked before pouring, but cooked food burns 480 ticks after it is done: the rice goes in at tick 304, is cooked at 903 and is burnt at 1383, while the egg (in at 1026) is cooked only at 1385. The working order, which the test uses, is: plate, carrot, onion, rice, egg, wait, pan, pot, serve; that is, the rice goes into the pot just before the egg goes into the pan (or the player pours the rice as soon as it is cooked). Lifting a vessel off the stove pauses its burn timer. That leaves about 300 ticks of margin before anything burns.
    - Expect exactly one `orderServed` for order 1, with `base 20` and `combo 1`, and the score equal to its `total`. No `interactRejected`. No `burnt` event. The driver's invariant check passes on every tick.
  - Orders by the tick (no inputs): `orderNew` at tick 181 and 361, a third at 1561, and no fourth while 3 are open. Order 1 expires at `181 + 4800` with `orderExpired {penalty 0}`.
  - A serve on the expiry tick counts. A complete plate is held facing window 6 and `interact` is fed so it is applied at `t === expiresAtTick` of order 1 → `orderServed` with `tip 4`, and no `orderExpired` for order 1.
  - Through the tick, a pot of rice added at tick t reports `cookDone` at `t + 600` while its chef walks away (**as built:** t is the tick when E is pressed, so E pressed at t is applied at t+1, heated that tick, and `cookDone` comes at t+600; likewise a stove put out by `fireOut` re-ignites 359 ticks after `fireOut`, which is 360 heated ticks counting the `fireOut` tick), and the served plate returns dirty to station 21 exactly 420 ticks after the serve.
  - Determinism: the fried-rice script run twice gives equal `stateDigest` and event logs. **(As built:** the digest also carries an rng draw counter, `rngDraws`, written next to `"rng"`; `countRngDraws` in `testing/digest.ts` and `newMatch` in `testing/match.ts` wrap the match rng, and a match built with `createMatch` directly has `rngDraws: null`.)

**Done when:** `pnpm exec vitest run --project @kc/game-core` passes (all earlier guards included), and `pnpm typecheck` and `pnpm lint` pass. The Starter-Kitchen-style loop is now playable by inputs.

---

### Task 20: Match fuzz harness and simultaneous actions

**Difficulty:** hard. Random play must reach real interactions, check every invariant on every tick, and stay reproducible. The simultaneous cases pin down slot-order resolution.
**Milestone:** 4.2, 4.6 ("at every tick of a long random match"), 4.7
**Depends on:** Task 19.
**Files:** `packages/game-core/src/testing/fuzz.ts`, `packages/game-core/src/match/fuzz.test.ts`, `packages/game-core/src/interaction/simultaneous.test.ts` (as built, Milestone 4: also `testing/plans.ts` and `testing/guided.ts`, split out of `fuzz.ts`)

**Interfaces:**
- Consumes: `createDriver`, `createNavigator`, `accessTile` from `../testing/driver`; `stateDigest`; `checkInvariants`; `setPlayerConnected`, `removePlayer`.
- Produces test support:
```ts
export interface FuzzOptions { level: LevelDef; slots: Slot[]; seed: number; ticks: number; removeAtTick?: number; roles?: Role[]; traceHashes?: boolean; check?: (state: MatchState) => string[] } // as built, Milestone 4: roles ("random" | "cook" | "washer" | "firefighter"), traceHashes and check (extra per-tick checks, reported like invariant violations) are additions
export interface FuzzResult { digest: string; eventLog: string; violations: string[]; eventCounts: Record<string, number> }
export function runFuzz(o: FuzzOptions): FuzzResult;
```

**Behaviour:**
- **Setup:** `createMatch` with the given slots and seed, then `startPlaying`. Inputs come from a separate rng, `createRng((seed ^ 0x5bd1e995) >>> 0)`, so they never touch `state.rng`.
- **Plans:** each present, connected player follows a plan, drawing a new one when the current one ends.
  - **"visit"** (70%; as built, three odds were tuned so the 4-player runs reach `chopDone` and `cookDone`: `REVISIT_CHANCE` 0.5, `FOCUS_CHANCE` 0.85, and with empty hands at a board holding an item or a sink with dishes E 20% / Space 70% / Q 5% / nothing 5%): pick a random station; navigate to its access tile; face it; then press E (60%), hold Space for 20–150 ticks (25%), press Q (10%), or do nothing (5%).
  - **"wander"** (30%): 10–40 ticks in one of 8 directions or standing still, with E at 5% per tick, Q 1%, dash 2%, and Space held 30% of the time.
- **Each tick:** one input per player from its plan, then `tickMatch`, then `checkInvariants`. Each violation is recorded as `"tick N: message"`, up to 20.
- **Disruptions:** at 0.05% per tick a random present player's connection is toggled. At `removeAtTick`, the highest slot is removed.
- **Result:** `eventLog` is the JSON of all events, `eventCounts` counts events by `e`, and `digest` is the final `stateDigest`. **(As built:** the result also has `hashes`, `replay` (how to replay the first failure: options, tick and the inputs fed) and `refusedInputs`; `Driver.refused` in `testing/driver.ts` lists every input `step()` fed that `queueInput` refused, and the fuzz tests assert 0.)
- **Guided mode (as built, Milestone 4):** `testing/plans.ts` holds the plan machinery (walk, wait, face, act) and `testing/guided.ts` the role plans: a cook (makes fried rice), a washer (brings dirty plates through the sink) and a firefighter (puts fires out), each with seeded perturbations (dropped steps, inserted wandering, delays, wrong presses), mixed with random chefs in the same match. A guided chef that a connection toggle disconnects comes back after 60–600 ticks. They only read the state; every effect goes through inputs. Random play alone almost never serves an order, so the guided runs (12000 ticks, menu fried-rice 3 : banh-mi 1) must reach `orderServed`, a dirty return, `washDone`, `fireStart`, `fireOut` and `orderExpired` at least once, summed over the runs. This guided fuzz also meets the plate-conservation requirement of master item 4.6.

**Tests** (`useFixtureContent()`):
- `fuzz.test.ts`:
  - LEVEL_KITCHEN with 2, 3 and 4 players × seeds 1–8 × 4000 ticks → `violations` is empty in every run (item locations, plate and bowl conservation, equipment, one item per station).
  - 3 players with `removeAtTick 2000` → no violations.
  - Determinism: three seeds run twice give equal `digest` and `eventLog`.
  - Coverage: summed over the 4-player runs, `eventCounts` has at least one each of `pickup`, `place`, `chopDone`, `cookDone`, `trash` and `interactRejected`. If not, the plan probabilities in `fuzz.ts` are tuned; the engine is not changed to suit the fuzz.
- `simultaneous.test.ts` (all through `tickMatch`, using `driver.step` with inputs for two slots in the same tick, and `placeChef` with the standing points of Task 16). Two chefs may be placed on the same standing point, because pushes run in step 6, after every interaction of the tick. Each case also asserts `checkInvariants === []` and the expected item count:
  1. Both press E at counter 10, which holds a plate → slot 0 gets `pickup`, slot 1 gets `interactRejected nothing_to_take`, and exactly one plate exists.
  2. With sparse slots [1, 3], slot 1 wins case 1, even though slot 3's input was fed first and has a higher seq.
  3. Both hold a raw onion and press E at empty counter 10 → slot 0 `putDown`, slot 1 `occupied`.
  4. Both press E at crate 1 → two new raw rice items; slot 0 gets the lower id.
  5. Plate stack 7 with `clean 1`: both take → one `takeClean`, one `nothing_to_take`, and `clean 0`.
  6. A plate on counter 10 holding cooked rice. Slot 0 pours a pan with a fried egg and slot 1 pours a pot with cooked rice into it, in the same tick → slot 0 succeeds; slot 1 gets `not_in_recipe` (a second rice); the pot keeps its rice.
  7. One open fried-rice order, and two complete fried-rice plates served in the same tick → one `orderServed` (slot 0) and one `dishRejected` (slot 1); slot 1 still holds its plate.
  8. Both hold Space at board 9 with a raw carrot → `progressTicks` grows by exactly 1 per tick, and only slot 0 has the `chopping` flag in its `PlayerSnap`.
  9. One chef with two queued inputs in one catch-up tick, both with E, facing crate 1 with empty hands → `takeFromCrate`, then `putDown` on the crate top, in that order in the events.
  - **As built (Milestone 4):** the file also has case 6 on an empty plate (slot 0 adds grilled bread, slot 1 pours a pot of rice: slot 1 is refused with `not_in_recipe` only after slot 0, and succeeds when alone), case 10 (a plate on counter 10 is taken while a raw onion is put there in the same tick, in both slot orders), and rows for one player with several inputs in a catch-up tick (every E in order, prep once per tick with the last input's value, E before Space within one input).

**Done when:** `pnpm exec vitest run --project @kc/game-core` passes, and `pnpm typecheck` and `pnpm lint` pass. From now on the fuzz is a standing guard.

---

### Task 21: Throwing and catching

**Difficulty:** hard. Per-tick flight with catch, station, wall, range and water outcomes in a fixed order, plus the landing fallbacks.
**Milestone:** 5.3
**Depends on:** Tasks 6, 11 and 16.
**Files:** `packages/game-core/src/interaction/throw.ts`, `packages/game-core/src/interaction/throw.test.ts`

**Interfaces:**
- Consumes: `facingVector` from `../physics`; `canChop`, `canGrill`, `cookwareRejects` from `../processing`; `addIngredientToCookware` from `./apply`; `moveItem`, `heldItem`, `stationItem`, `contentsOf`, `isFreeFloorTile`, `findFreeFloorTile`, `loseToWater`, `playerOf` from `../items`; `stationAt`, `isWalkableTile` from `../level`.
- Produces exactly contracts §3.9 `resolveThrow`, `stepFlights`, `canReceiveThrown`.

**Behaviour** (contracts §5.7, O-19, G6, G8):
- `resolveThrow(state, slot, events)`:
  - If the slot holds an ingredient: `moveItem` to `flying { x, y: the chef's centre, dirX, dirY: facingVector(facing), travelled: 0, thrower: slot, lastFreeTile: the chef's tile if isFreeFloorTile, else null }`. Set `lastHandler = slot`, emit `throw {slot, itemId}`, and add 1 to `itemsThrown`.
  - Anything else, including empty hands → `interactRejected {slot, reason: "not_throwable"}`.
- `canReceiveThrown(state, stationId, ingredientId)`: false if the station is burning. True for an empty counter or crate top; for an empty board when `canChop`; for an empty grill when `canGrill`; and for a station holding cookware when `cookwareRejects(cookware, contents, ingredient) === null`. False otherwise (a plate on a counter never receives, O-19).
- `stepFlights(state, events)`, for each flying item in id order:
  1. `d = min(throwSpeed / 60, throwRange − travelled)`; advance by `dir × d`; `travelled += d`. The current tile is `(floor(x), floor(y))`.
  2. **Catch:** the first present, connected chef in slot order that is not the thrower, has empty hands, is within `catchRadius` of the item, whose facing is within `targetHalfAngleDeg` of the direction from the chef to the item (`cos ≥ cos(limit) − 1e-9`), and towards whom the item is still moving (**as built, Milestone 5:** `dir · (item − chef) < 0`, a chef the item has already passed does not catch it; the radius is compared without tolerance). The item moves to `held`, `lastHandler` = the catcher, emit `catch {slot: catcher, itemId}`. Done.
  3. **Station on the current tile:** if `canReceiveThrown`, the item goes onto it (into its cookware with `addIngredientToCookware(..., thrower)`, else onto the station), and emit `place {slot: thrower, itemId}`. Otherwise land. Done either way.
  4. **Wall or out of bounds:** land. Done.
  5. If the current tile is free floor, it becomes `lastFreeTile`. Then, if `travelled ≥ throwRange`: when the current tile is not walkable (water, or a retracted gangplank), `loseToWater`; otherwise land.
- **Known gap (recorded, not fixed):** each step is 0.133 tiles and only the tile under the item after the step is tested, so a diagonal flight can clip between two diagonally touching walls or stations. The 10 plain corner counters without a walkable side on the real levels are accepted (an item landing there is only wasted).
- **Land:** onto `lastFreeTile` if it is still free; else onto `findFreeFloorTile(current tile)`; else onto `findFreeFloorTile(lastFreeTile)` when it is not null; else `loseToWater`. A floor landing emits no event.

**Tests** (`useFixtureContent()`; `stepFlights` called once per simulated tick; `checkInvariants === []` after every call):
- On LEVEL_WATER, slot 0 at (3.5, 3.5) facing 0 throws raw pork → it crosses the water and lands on board 3, with `place {slot 0}`, after 19 calls.
- On LEVEL_WATER from (2.5, 1.5) facing 0 → the pot on stove 2 rejects raw pork, so it lands on (6, 1).
- On LEVEL_KITCHEN from (1.5, 2.5) facing 0, with nobody in the way → after `travelled` reaches 5 it lands on (6, 2).
- On LEVEL_OPEN from (4.5, 1.5) facing 0 → it hits the wall and lands on (5, 1).
- Water at range: on a test-local level whose row 1 is `#1.~~~~~~.#`, thrown from (1.5, 1.5) facing 0, the pork ends over water at range → destroyed, with no respawn.
- Catch: on LEVEL_KITCHEN, slot 0 at (1.5, 2.5) facing 0 throws; slot 1 at (4.5, 2.5) facing 128 with empty hands → `catch {slot 1}` and slot 1 holds the pork.
  - If slot 1 faces 0 instead, or holds a plate → no catch, and the item lands farther on.
  - The thrower never catches its own item.
- A plate, a pot, the extinguisher or empty hands → `interactRejected not_throwable` and nothing moves.
- A raw rice thrown into the pot on stove 12, whose `burnTicks` was 100 → the rice is in the pot and `burnTicks` is 0.
- A thrown item landing on a counter that already holds a plate → it lands on the floor before it.
- `canReceiveThrown`: a burning counter → false; a board with chopped carrot (not choppable) → false; an empty grill with raw bread → true.
- `stats.itemsThrown` counts each throw.

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/interaction/throw` passes, and `pnpm typecheck` and `pnpm lint` pass.

---

### Task 22: Fire spread and the extinguisher

**Difficulty:** hard. Spread consumes the shared rng, so its order and timing must be exact, and the safety properties (no trapped item, an extinguisher that can always be used) must be proven.
**Milestone:** 5.4
**Depends on:** Tasks 15 and 17.
**Files:** `packages/game-core/src/processing/fire.ts`, `packages/game-core/src/processing/fire.test.ts`

**Interfaces:**
- Consumes: `igniteStation`, `burnEverythingOn` from `./heat`; `content().stationTypes`; `ticks()`; `stationAt` from `../level`.
- Produces `tickFire(state: MatchState, events: GameEvent[]): void` (contracts §3.8).

**Behaviour** (contracts §5.5, G7):
- Collect the ids of the stations burning when `tickFire` starts, in id order. For each:
  1. `burnEverythingOn`.
  2. `spreadTicks += 1`.
  3. At `ticks(fireSpreadSeconds)` (600): `spreadTicks = 0`. The candidates are the orthogonal neighbour stations (tiles (x±1, y) and (x, y±1)), sorted by id, that are `flammable` and not burning. With n ≥ 1 candidates, `igniteStation(candidates[state.rng.int(n)])`; with none, the rng is not used.
- A station ignited by this loop's own spread does not spread or count until the next call. **As built, Milestone 5:** a station lit by heat (`tickHeat`, step 8, earlier in the same tick) is counted by `tickFire` in that tick, so it first spreads 599 ticks after its ignition tick; one lit by a spread first spreads 600 ticks after. Ignition is at or past 840 heated ticks (Task 15), and the extinguisher can respawn onto its burning home (Task 17).

**Tests** (`useFixtureContent()`; LEVEL_KITCHEN; seed s; `igniteStation` used to start fires):
- Stove 16 burning: 599 calls spread nothing. Call 600 ignites `[12, 18][createRng(s).int(2)]` for s = 1, 2, 3 (the expectation is computed in the test with a fresh rng, because nothing else has used `state.rng`).
- A counter whose only neighbour station is the trash burning: after 1200 calls nothing else burns, and `state.rng.next()` equals `createRng(s).next()` (the rng was untouched).
- A station ignited during a call (by the spread) has `spreadTicks 0` after that call.
- A raw carrot put on burning counter 10 is `burnt` after one call.
- Fire never reaches a station that can't burn: for 20 seeds, ignite a random flammable station and run 6000 calls. Every burning station is a counter, board, stove or grill.
- An item can always be taken off a burning station: the pot on burning stove 12 is picked up by `resolveInteract` (rule 1).
- The extinguisher can always be used: with every flammable station burning (counter 23 included), a chef picks the extinguisher off counter 23 (rule 1, `resolveInteract` from (5.5, 6.5) facing 64), is placed at (7.5, 4.5) facing 0, and holds Space 90 ticks with `resolvePrep` → stove 16 gets `fireOut`.
- After that `fireOut`, the burnt pan on stove 16 has `burnTicks 480`. With `tickHeat` and `tickFire` alternating, it re-ignites exactly 360 calls later (`fireStart {16}`).

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/processing/fire` passes, and `pnpm typecheck` and `pnpm lint` pass.

---

### Task 23: Environment plug-ins and the gangplank

**Difficulty:** hard. A plug-in interface whose phase extrapolation must agree between the server tick and client prediction, plus the retract push-off, water losses and equipment returning home.
**Milestone:** 5.5
**Depends on:** Tasks 4, 11 and 18.
**Files:** `packages/game-core/src/environment/mechanics.ts`, `packages/game-core/src/environment/mechanics.test.ts`, `packages/game-core/src/environment/gangplank.ts`, `packages/game-core/src/environment/gangplank.test.ts`

**Interfaces:**
- Consumes: `setTileSolid`, `resolveTileCollision` from `../physics`; `isWalkableTile` from `../level`; `loseToWater`, `floorItemAt` from `../items`; `ticks()`.
- Produces exactly contracts §3.11: `ENV_MECHANICS`, `initEnvironment`, `tickEnvironment`, `applyEnvSnaps` (`mechanics.ts`) and `gangplank` (`gangplank.ts`). `envSnaps` already exists (Task 12).

**Behaviour** (contracts §3.11, §5.9):
- `ENV_MECHANICS = { gangplank }`. `initEnvironment(level, startsAtTick)` maps `level.def.environment`, in order, through `ENV_MECHANICS[def.id].init`. `tickEnvironment` calls each mechanic's `tick`, in `state.env` order.
- `gangplank.init`: `tiles` = the positions of `level.dynamicTiles` with mechanic `gangplank`; `phase = startsExtended ? 0 : 1`; `sinceTick = startsAtTick`.
- `gangplank.tick(env, state, events)`, with `t = state.tick`: the phase duration is `ticks(extendedSeconds)` for phase 0 and `ticks(retractedSeconds)` for phase 1. When `t − sinceTick ≥ duration`, toggle the phase and set `sinceTick = t`.
  - **On retract:**
    1. `setTileSolid` every tile.
    2. Each present chef whose centre tile is one of the tiles moves to the centre of the walkable, non-dynamic tile whose centre is nearest to the chef's own position (**as built, Milestone 5:** Euclidean distance from the chef's position, not from the centre of the plank tile; ties go to the lower y, then the lower x; other chefs are not considered), with `v = 0`.
    3. `resolveTileCollision` for every present chef.
    4. `loseToWater` every `onFloor` item on the tiles.
  - **On extend:** every tile becomes walkable.
- `isWalkableAt(env, x, y, atTick)`: start from `phase` and `elapsed = atTick − sinceTick`. While `elapsed ≥` the current phase's duration, subtract it and toggle. The tile is walkable when the resulting phase is 0. A negative `elapsed` keeps the current phase.
- `toSnap(env) = { id, phase, since: sinceTick }`. `fromSnap(snap, level)` rebuilds the runtime from `level.def.environment` and `level.dynamicTiles`.
- `applyEnvSnaps(world, level, snaps, atTick)`: for each snap, `env = ENV_MECHANICS[snap.id].fromSnap(snap, level)`, and each of its tiles gets `setTileSolid(world, x, y, !isWalkableAt(env, x, y, atTick))`.

**Tests** (`useFixtureContent()`; LEVEL_WATER; `state.env = initEnvironment(state.level, state.startsAtTick)` set in the test, since Task 24 wires it into `createMatch`; `state.tick` advanced by hand):
- `init` → `phase 0`, `sinceTick 181`, tiles `[(4,2)]`.
- `tick` with `t` from 181 to 780 → no change. At 781 → `phase 1`, `sinceTick 781`, and (4,2) is solid. At 1261 → `phase 0` again and walkable.
- A chef centred at (4.5, 2.5) at 781 → moved to (3.5, 2.5) (equidistant from (3.5, 2.5) and (5.5, 2.5): the tie goes to the lower x), with `v = 0`.
- A chef centred at (3.6, 2.5), overlapping the plank → pushed out by the collision (`x ≤ 3.65`).
- On retract, a raw pork on (4,2) is destroyed; a plate there becomes a `PendingRespawn` that, after 180 ticks of `tickReturnsAndRespawns`, adds `clean +1` on stack 6; the pot there becomes a new pot on stove 2 after 180 ticks.
- `isWalkableAt(env, 4, 2, t)` for `t` = 700 (true), 781 (false), 1260 (false), 1261 (true), 2000 (2000 − 181 = 1819 → phase 0 after 1080, phase 1 from 1680 → false).
- `toSnap` then `fromSnap` round-trips.
- `applyEnvSnaps`: a client world from its own `loadLevel(LEVEL_WATER)`, given the server snap at tick 770, matches the server's walkability of (4,2) at each tick 771–800, while the server ticks the mechanic.
- `initEnvironment` on LEVEL_KITCHEN → `[]`; `tickEnvironment` with no mechanics does nothing.

**As built, Milestone 5 (follow-up, e735b20): the client's settle step.** Steps 2–3 of the retract moved into `environment/settle.ts` as `settleChefsOffTiles(level, tiles, bodies)` (relocate each body centred on `tiles` to the walkable, non-dynamic tile whose centre is nearest to the body's own position, ties lower y then lower x, `v = 0`; then `resolveTileCollision` for every body passed, in order), and `retract` calls it. `mechanics.ts` gains `predictEnvStep(level, snaps, atTick, body)`: what `applyEnvSnaps(level.world, ...)` does, plus `settleChefsOffTiles` for the tiles that are walkable at `atTick − 1` and solid at `atTick`, so the push-off happens on the flip tick only. `applyEnvSnaps` is unchanged; the public index has 43 names. `predict.test.ts` compares a predicted body with the server's chef float for float at every tick across retract 781, extend 1261 and retract 1861. The relocation distance is measured from the chef's own position to the candidate tile centres, so a chef nearly across lands on the deck they were heading for; `settle.content.test.ts` checks this on the real Floating Restaurant plank (8, 5) with its own tie rule.

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/environment` passes, and `pnpm typecheck` and `pnpm lint` pass.

---

### Task 24: Wiring B: environment, throwing and fire in the tick

**Difficulty:** medium. Four call sites and the environment init, proven through tickMatch, prediction and the fuzz.
**Milestone:** 5.3, 5.4, 5.5 end to end
**Depends on:** Tasks 20, 21, 22 and 23.
**Files:** `packages/game-core/src/match/tick.ts` (modify: replace the remaining anchors), `packages/game-core/src/match/create.ts` (modify: `env = initEnvironment(level, startsAtTick)`), `packages/game-core/src/index.ts` (modify: add the §3.14 `environment` line), `packages/game-core/src/match/world.test.ts`, `packages/game-core/src/match/fuzz-world.test.ts`

**Interfaces:**
- Consumes: `initEnvironment`, `tickEnvironment`, `applyEnvSnaps` from `../environment`; `resolveThrow`, `stepFlights` from `../interaction`; `tickFire` from `../processing`.
- Produces: no new names. `src/index.ts` now exports `applyEnvSnaps`, `ENV_MECHANICS`, `EnvMechanic` and `EnvRuntime` (**as built, Milestone 5:** `cosOfDegrees` lives once in `physics/angles.ts`, shared by targeting and catching, and is not exported from the package; a follow-up added `predictEnvStep` and `settleChefsOffTiles`, below).

**Behaviour:** step 4 `tickEnvironment`; step 5 `resolveThrow` for each real input with `throw` (after `resolveInteract`); step 7 `stepFlights`; step 9 `tickFire`. No anchor comment remains in `tick.ts`.

**Tests** (`useFixtureContent()`):
- `world.test.ts`:
  - On LEVEL_WATER, driven with the broadcast rhythm of Task 12 (snapshot every 3 ticks, keyframe when `tick % 300 === 0`): a keyframe built (not committed) at tick 181 has `env [{gangplank, 0, 181}]`; the keyframe at tick 300 carries the same; the delta at tick 783 (the first broadcast after the toggle at 781) carries `{gangplank, 1, 781}`; the deltas at 786 and 789 carry no `env`; and the delta at 1263 carries `{gangplank, 0, 1261}`.
  - A chef driven across the plank while it is extended reaches the right deck. A chef parked on the plank at tick 781 ends that tick at (3.5, 2.5).
  - Prediction: a client world updated with `applyEnvSnaps(world, level, snap.env, snap.tick + k)` before each replayed input agrees with the server's `level.world` at (4,2) for every k from 1 to 30, across the toggle at 781.
  - Throw by input: slot 0 presses Q holding pork and slot 1 catches it (the positions of Task 21's catch test) → `throw`, then `catch`.
  - Fire by the tick: an egg left in the pan on stove 16 from tick t gives `fireStart {16}` at `t + 1200`. With seed 4, the spread at +600 matches a second run exactly (equal `stateDigest`), while orders also draw from the rng.
- `fuzz-world.test.ts`: `runFuzz` on LEVEL_WATER and LEVEL_KITCHEN with 2, 3 and 4 players × seeds 1–6 × 5000 ticks → no violations. Two seeds run twice → equal digests. **As built, Milestone 5:** the fuzz also throws, catches and fights fires, and `fuzz-real.test.ts` runs the real Floating Restaurant (8000 ticks, random, thrower, catcher and late-firefighter chefs) with asserted minimum totals; `gangplank-tick.test.ts` drives the plank through `tickMatch` by inputs; the tick-step order 4 before 5, 6 before 7 and 9 before 10 is pinned by tests that fail with the steps swapped.

**Done when:** `pnpm exec vitest run --project @kc/game-core` passes, and `pnpm typecheck` and `pnpm lint` pass.

---

### Task 25: Client prompts (promptFor) and the client-facing exports

**Difficulty:** medium. A view built from snapshot data that must select exactly the server's rule; equivalence is proven by a property test.
**Milestone:** 4.3 (prompts, O-22)
**Depends on:** Tasks 12 and 16.
**Files:** `packages/game-core/src/interaction/prompt.ts`, `packages/game-core/src/interaction/prompt.test.ts`, `packages/game-core/src/index.ts` (modify: add the §3.14 `items`, `recipes`, `interaction` and `orders` lines, with `finishedDishOf` added to the `interaction` line after `promptFor`)

**Interfaces:**
- Consumes: `findTarget`, `findFireTarget`, `findDropTile` from `./targeting`; `selectInteractRule`, `selectPrepKind` from `./rules`; `isWalkableTile`, `stationAt` from `../level`; `componentOf`, `isExactDish` from `../recipes`; the `ItemSnap` and `StationSnap` types.
- Produces `promptFor(input: SnapViewInput): Prompt` (contracts §3.9), and one extra client export in `prompt.ts`, the finished-dish lookup the web client needs to choose a `dish:<recipeId>` model (`track-web.md` Task 16; the matching rules stay in game-core, written once):
```ts
/**
 * Display only: the first recipe in `menu` order whose exact dish (isExactDish) the container holds, else null.
 * `container` must be a plate or bowl snap; its contents are the snaps with loc { t: "in", item: container.id }, sorted by index,
 * converted with the same snap → ItemView rules as promptFor, then componentOf. Any non-ingredient content, an empty container
 * or any other def gives null.
 */
export function finishedDishOf(container: ItemSnap, items: ReadonlyMap<number, ItemSnap>, menu: readonly RecipeDef[]): RecipeDef | null;
```

**Behaviour:**
- **Item views from snaps:**
  - `kind` comes from `def`: `pot`/`pan`/`steamer` → cookware; `plate`/`bowl` → container; `extinguisher`; `dirty-stack`; anything else → ingredient. This equals content's `itemKindOf` for every known def; it is written locally because only `src/content/index.ts` may import content runtime values, and an unknown def must not throw in a client prompt.
  - `state` and `method` are copied (`null` when missing).
  - `contents` = the snaps with `loc.t === "in"` and `loc.item === id`, sorted by `index`.
- **Station views:** `onFire = snap.onFire === true`. `count`: a plate stack uses `plates ?? 0`, a bowl stack `bowls ?? 0`, a sink or dirty return `(plates ?? 0) + (bowls ?? 0)`, anything else 0. `crateIngredient` comes from `level`. A station missing from the map uses the defaults.
- **The view:**
  - `held` = the snap with `loc { t: "held", slot }`.
  - Floor candidates are the snaps with `loc.t === "floor"`, at `tx = (x − 50) / 100` and `ty = (y − 50) / 100`; stations come from `level.stations`. `target = findTarget(body, candidates)`.
  - `dropTile = findDropTile(body, (x, y) => isWalkableTile(level, x, y) && !stationAt(level, x, y) && there is no floor snap at (x, y))`.
- **The prompt:**
  - `interact = selectInteractRule(view)`.
  - `fireTarget = findFireTarget(body, the burning stations)`; `prep = selectPrepKind(view, fireTarget)`.
  - `subject` is the def the action is about: `takeFromCrate` → the crate's ingredient; `pickUp`, `scoopIngredient` and `pourFromCookware` → I's def; `takeClean` → `"plate"` or `"bowl"`; `takeDirty` and `loadSink` → `"dirty-stack"`; `putDown`, `drop`, `addToCookware`, `addToContainer`, `pourIntoContainer`, `trash` and `serve` → H's def; `reject` → `null`.

**Tests** (`useFixtureContent()`):
- Equivalence (the core property): 300 random states on LEVEL_KITCHEN from `createRng(11)`. Each places random items with the `testing/items.ts` helpers (ingredients in random states, plates with partial contents, cookware moved around, some stations burning) and random chef poses on walkable tiles with random facings. Then, for every present slot, with `items` and `stations` maps built from `buildSnapshot(state, slot, true)`, `promptFor(...).interact` deep-equals `selectInteractRule(buildInteractView(state, slot))`, and `.target` equals the server's `findTarget` result.
- Subjects: at crate 5 with empty hands → `{takeFromCrate, subject "pork"}`; at plate stack 7 → `{takeClean, "plate"}`; holding a carrot at board 9 → `{putDown, "carrot"}`; holding a plate facing a pot with cooked rice → `{pourFromCookware, "pot"}`.
- Prep: empty hands at board 9 with a raw carrot → `prep "chop"`; holding the extinguisher facing burning counter 10 → `"spray"`; holding it with no fire in range → `null`.
- A rejected interact is still returned (the client hides it), with `subject null`.
- `finishedDishOf`: plate snap 10 with four `in` snaps (rice cooked boil, egg cooked fry, carrot chopped, onion chopped; any index order) and the fixture menu → the `fried-rice` recipe; three of them → `null`; the same four in a bowl snap → `null`; egg cooked with `boil` instead → `null`; a pot snap → `null`; an empty plate → `null`. For each of the 300 random states of the equivalence test, every plate or bowl gives the same answer as `matchOrder`-style matching on the server items (`menu.find(r => isExactDish({ container, contents: contentsOf(item).map(componentOf) }, r))`, with any `null` component meaning no dish).

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/interaction` passes, and `pnpm typecheck` and `pnpm lint` pass.

---

### Task 26: Player stats, buildResult and the public surface

**As built (Milestone 4), split in three:** **26a** (`buildResult` and `result.test.ts`): done. **26b** (the stats test end to end without throwing, `stats.test.ts`, and the public-surface test in `index.test.ts` with `NOT_YET = ["applyEnvSnaps", "ENV_MECHANICS"]`, so 39 of the 41 names today): done. In 26b the scripted fried-rice match gives `stats[0] = { ordersDelivered: 1, itemsChopped: 2, itemsCooked: 1, dishesWashed: 1, itemsThrown: 0 }` and `stats[1]` with `itemsCooked: 1` and the rest 0, and the score assertion is the served total minus the expiry penalties (later orders expire before the 120 s end), not the served total alone. **26c** (Milestone 5): the full 41-name list with `NOT_YET` removed, `itemsThrown` asserted as 1 for slot 1's throw, and the environment exports `applyEnvSnaps` and `ENV_MECHANICS`.

**Difficulty:** medium. A small result builder, an end-to-end statistics check, and an exact export-list test.
**Milestone:** 7.2 (per-player stats collected in game-core); 3.5 (`match:end` data)
**Depends on:** Tasks 24 and 25.
**Files:** `packages/game-core/src/match/result.ts`, `packages/game-core/src/match/result.test.ts`, `packages/game-core/src/match/stats.test.ts`, `packages/game-core/src/index.ts` (modify: add `buildResult` to the `match` line), `packages/game-core/src/index.test.ts` (modify: the public-surface test)

**Interfaces:**
- Consumes: `starsFor` from `../scoring`.
- Produces `buildResult(state: MatchState): MatchResult` (contracts §3.12, §5.10).

**Behaviour:**
- `buildResult` throws unless `phase === "finished"`. It returns `{ matchId, levelId, playerCount, score, stars: starsFor(score, profile.starThresholds), starThresholds: [...profile.starThresholds], ordersCompleted, ordersFailed, tipsTotal, bestCombo, players }`, typed as `@kc/shared`'s `MatchResult` (`stars` is `Stars`; the thresholds are the profile's integers, which content's schema guarantees). `players` is every `PlayerState`, removed ones included, in slot order, as `{ userId, slot, stats: { ...stats } }`, plus `chefId` and `displayName`. `MatchResult.players[].chefId` is required by the shared schema (`packages/shared/src/protocol/match.ts`), so `buildResult` always sets it.
- The statistics are already counted by their owners: `itemsChopped` and `dishesWashed` (Task 14), `itemsCooked` (Task 15), `ordersDelivered` (Task 13), `itemsThrown` (Task 21). This task only proves them end to end.

**Tests** (`useFixtureContent()`):
- `result.test.ts`: throws during `countdown` and `playing`. A finished LEVEL_OPEN match (`endsAtTick 481`) with score 0 → `stars 0`, `bestCombo 1`, and players in slot order, including a player removed mid-match.
- `stats.test.ts`, on `withLevel(withMenu(LEVEL_KITCHEN, ["fried-rice"]), { durationSeconds: 120 })` with slots [0, 1], driven by inputs, then idled to the end:
  - Slot 1 takes the rice and adds it to the pot (so `itemsCooked` goes to slot 1 when it cooks), and also throws one extra onion onto the floor.
  - Slot 0 chops the carrot and an onion, adds the egg to the pan (it cooks for slot 0), plates and serves, then takes the returned dirty stack to the sink and washes it.
  - At the end, `buildResult` has `stats[0] = { ordersDelivered: 1, itemsChopped: 2, itemsCooked: 1, dishesWashed: 1, itemsThrown: 0 }` and `stats[1] = { ordersDelivered: 0, itemsChopped: 0, itemsCooked: 1, dishesWashed: 0, itemsThrown: 1 }`. `ordersCompleted` is 1, and `score` equals the `total` of the `orderServed` event.
- `index.test.ts`: the sorted `Object.keys` of `import * as core from "./index"` is exactly these 41 names (**as built, Milestone 5:** 43 names, adding `predictEnvStep` and `settleChefsOffTiles`; the `NOT_YET` list is gone and a compile-time import checks the 34 public type names): `createRng, loadLevel, stationAt, isWalkableTile, TICK_DT, toMoveInput, stepMovement, resolveTileCollision, resolveChefPushes, quantizeFacing, facingVector, setTileSolid, createCollisionWorld, bodyFromSnap, selectProfile, checkInvariants, componentOf, componentMatches, isValidPartial, isExactDish, matchOrder, findTarget, findFireTarget, findDropTile, selectInteractRule, selectPrepKind, promptFor, finishedDishOf, tipFor, starsFor, applyEnvSnaps, ENV_MECHANICS, createMatch, queueInput, tickMatch, setPlayerConnected, removePlayer, buildResult, getPlayer, buildSnapshot, commitSnapshot`. A type-only import of every §3.14 type name from `./index` compiles.
- `index.test.ts`, the web client's needs (`track-web.md` "Needs from other tracks"): `loadLevel`, `stationAt`, `isWalkableTile`, `toMoveInput`, `stepMovement`, `bodyFromSnap`, `createCollisionWorld`, `setTileSolid`, `applyEnvSnaps`, `selectProfile`, `facingVector`, `promptFor`, `findTarget`, `selectInteractRule`, `selectPrepKind`, `isExactDish`, `componentOf` and `finishedDishOf` are functions, and `TICK_DT === 1 / 60`.

**Done when:** `pnpm exec vitest run --project @kc/game-core` passes, and `pnpm typecheck` and `pnpm lint` pass. `src/index.ts` now matches contracts §3.14 exactly, plus `finishedDishOf` on the `interaction` line.

---

### Task 27: Whole-recipe tests with the real content

**Difficulty:** hard. A generic bot cooks every recipe step by step by inputs on the real levels (including gangplank crossings and two-pot curry) and must stay deterministic and diagnosable.
**Milestone:** 5.1 (the headless recipe tests), 5.2 (every station used for real)
**Depends on:** Tasks 19 and 24; content track: the data for all 6 recipes and 18 ingredients and the 3 levels with profiles (built: content Tasks 2, 4, 5, 6, 7).
**Files:** `packages/game-core/src/testing/bot.ts`, `packages/game-core/src/match/recipes.content.test.ts`

**Interfaces:**
- Consumes: the driver (`createDriver`, `accessTile`); `content()`; `listRecipes` and `listLevels` from `@kc/game-content` (in the test file only; test files are outside the purity scan, and `bot.ts` uses only `content()`).
- Produces test support:
```ts
/** Cooks and serves one dish of recipeId with `slot`, by inputs only, through `driver`. Throws a message naming the step that failed. */
export function cookAndServe(driver: Driver, slot: Slot, recipeId: string): void;
```

**Behaviour:**
- This test file does **not** call `useFixtureContent()`: it runs on the real `@kc/game-content` data.
- For each recipe in `listRecipes()` order (banh-mi, fried-rice, pho-bo, spring-rolls, ramen, curry-rice), take the first level in `listLevels()` (starter-kitchen, night-market, floating-restaurant) whose menu contains it. The real `LevelDef`s are deep-frozen; `withMenu` returns a copy, and nothing in core writes to a def. Build a match on `withMenu(level, [recipeId])`, 2 players, seed 1. Call `startPlaying`, then `removePlayer(1)` so the idle chef never blocks an aisle. Then run `cookAndServe(driver, 0, recipeId)`.
- `cookAndServe` uses only driver actions (inputs) and reads the state only to choose targets and to wait:
  1. Find the stations it needs:
     - the recipe container's stack;
     - an assembly counter: the free `counter` with the shortest path to a serving window;
     - for each component, a crate of its ingredient;
     - a free board for chopping;
     - for cooked components: a grill, or the stoves holding cookware of the right method. Components are assigned to cookware in recipe order, respecting each cookware's capacity, so curry's five boiled components use two pots.
  2. Take the container and put it on the assembly counter.
  3. For each cookware group, prepare each of its components (take from the crate; chop on a board first when its route needs `chopped`) and add it to the cookware. **As built, Milestone 5:** the bot lifts each cookware off its stove onto a staging counter, fills it there off the heat, puts them all back on their stoves together and pours each as soon as it is done: adding each ingredient to cookware already on a stove burned ramen and curry when one chef did it across the plank waits (the burn timer runs while a heated vessel holds only cooked ingredients).
  4. For each grilled component: prepare it, put it on a free grill, wait until it is cooked, and add it to the container.
  5. For each component used as is, raw or chopped: prepare it and add it to the container.
  6. For each cookware, in assignment order: wait until all its contents are `cooked`, pick it up, pour it into the container, and put it back on a free stove.
  7. Pick up the container and serve it at the nearest serving window.
- Waiting uses `until` with explicit tick limits computed from the content data (the cooking seconds plus 600 ticks). Crossing a retracted gangplank is handled by the navigator's `"blocked"` idling.

**Tests:**
- One test per recipe (`banh-mi`, `fried-rice`, `pho-bo`, `spring-rolls`, `ramen`, `curry-rice`): exactly one `orderServed` for an order of that recipe, a positive score, no `interactRejected` for slot 0, no `burnt` event, and the driver's per-tick `checkInvariants` never fails.
- Running the `curry-rice` test twice gives equal `stateDigest`. **As built, Milestone 5:** every recipe is served on the real levels by inputs, wrong dishes are refused and then the right one accepted, a washed bowl is served again, and 3- and 4-player runs keep the extra chefs present.
- **Test helpers added by the fix round (all under `src/testing/`, never imported by non-test source):**
  - `kitchenMap.ts`: the static map of a level for planning (floor and dynamic tiles counted walkable whatever their phase, stations excluded), path lengths between stations, the open tiles, and how a recipe component is reached from a crate.
  - `coop.ts`: two scripted chefs stepped in the same ticks (`runRoles`, generators yielding one input per tick): a `supplier` on the crate deck takes, chops and passes ingredients over the pass-through counters, a `cook` on the stove deck cooks, assembles and serves; neither crosses the gangplank (the Floating Restaurant's intended play).
  - `idlers.ts`: background chefs that are present but idle and step aside when the cook has to wait for them, driven from the driver's `onTick`.
  - `driver.ts`: the navigator option `avoidChefs` treats a tile holding another present chef's centre as blocked when a path is planned; when only chefs block the way it waits 90 calls, then walks through them (the chef push moves them aside). Optional `stats` counts detours, waits and walks through chefs.
  - `environment/settle.content.test.ts` (Task 23): `settleChefsOffTiles` on the real Floating Restaurant plank (8, 5): the target is the walkable, non-dynamic tile nearest to the chef's own position.

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/src/match/recipes.content` passes against the real content, and `pnpm typecheck` and `pnpm lint` pass. All six recipes can be cooked and served headlessly.

---

### Task 28: Balance model script

**Difficulty:** medium. A documented, deterministic estimate from real path distances and content timings; the arithmetic is simple, and the assumptions are the point.
**Milestone:** 5.8
**Depends on:** Tasks 3 and 5; content track: the 3 levels and profiles (built: content Tasks 4–6). It may run any time after Tasks 3 and 5; it is listed last.
**Files:** `packages/game-core/scripts/balance.ts`, `packages/game-core/scripts/balance/model.ts`, `packages/game-core/scripts/balance/model.test.ts`, `packages/game-core/scripts/balance/report.ts`, `packages/game-core/tsconfig.json` (modify: `"include": ["src", "scripts"]`, nothing else). No Vitest config is needed: the root project `@kc/game-core` already includes `scripts/**/*.test.ts`.

**Interfaces:**
- Consumes: `loadLevel`, `isWalkableTile` from `../src/level`; `content()`, `ticks()`; `listLevels` from `@kc/game-content` (CLI only).
- Produces:
```ts
// scripts/balance/model.ts
export const MODEL: {
  interactSeconds: 0.4; walkOverhead: 1.25; averageEfficiency: 0.55; fastEfficiency: 0.8;
  averageCombo: 1.5; fastCombo: 3; oneStarOfAverage: 0.6; threeStarShareOfGap: 0.5;
};
export interface RecipeEstimate {
  recipeId: string; handsOnSeconds: number; walkTiles: number; interactions: number;
  labourSeconds: number; cookWaitSeconds: number; stationBusy: Record<string, number>;
}
export interface LevelEstimate {
  levelId: string; players: 2 | 3 | 4; ordersAverage: number; ordersFast: number;
  scoreAverage: number; scoreFast: number; bottleneck: string;
  suggested: [number, number, number]; current: [number, number, number];
}
/** BFS steps between the closest access tiles of two stations (dynamic tiles counted as walkable). */
export function stationDistance(level: LevelRuntime, fromStationId: number, toStationId: number): number;
export function estimateRecipe(level: LevelRuntime, recipe: RecipeDef): RecipeEstimate;
export function estimateLevel(def: LevelDef, players: 2 | 3 | 4): LevelEstimate;
// scripts/balance/report.ts
export function renderReport(estimates: readonly LevelEstimate[]): string;   // Markdown: assumptions, then one table row per level × player count
```

**Behaviour:**
- **Access tiles** of a station are its walkable 4-neighbours. Distances are BFS steps with gangplank tiles walkable. A path that uses a gangplank tile adds the expected wait `retracted² / (2 × (extended + retracted))` seconds per crossing.
- **Route of one dish** (`estimateRecipe`):
  - The assembly point is the counter closest to a serving window.
  - Each component walks: its nearest crate → (a board, if it needs chopping) → (its cook station: a grill, or the nearest stove whose cookware has the method) → the assembly point.
  - Each cookware used adds one round trip stove → assembly → stove (the pour). The container adds stack → assembly and assembly → window. The dirty dish adds dirty-return → sink.
- **Times per dish:**
  - `handsOnSeconds` = the sum of the chop seconds + `washSeconds`.
  - `interactions` = 2 per component, +2 if chopped, +2 if grilled; +3 per cookware (pick up, pour, put back); +4 for the container (take, put, pick up, serve); +2 for the dirty stack (take, load).
  - `labourSeconds = handsOn + walkTiles × walkOverhead / walkSpeed + interactions × interactSeconds`.
  - `cookWaitSeconds` = the largest cook seconds of any component.
  - `stationBusy` is the busy seconds per station group: `board` (chop seconds), `grill` (grill seconds), `stove:<method>` (the longest cook in that cookware), `sink` (wash seconds).
- **One level and player count** (`estimateLevel`): weighted by `recipeWeights`:
  - `teamRate = players × efficiency / E[labour]`.
  - `stationRate = min over groups of (count of that group in the level / E[busy])`.
  - `rate = min(teamRate, stationRate)`, and `bottleneck` names the limiting term.
  - `orders = floor((durationSeconds − E[cookWait]) × rate)`.
  - `score = orders × E[base + tip × combo] − expired × expiryPenalty`. The tip is `tipMid` for average teams and `tipHigh` for fast teams, and `expired = max(0, floor(durationSeconds / orderInterval) − orders)`. **Replaced since:** both teams are now played with the engine's own orders, tips, combo and expiry, and 2 stars is what the average team scores in half of 200 draws (`docs/balance.md`, Assumptions).
  - `suggested = [round5(oneStarOfAverage × scoreAverage), round5(scoreAverage), round5(scoreAverage + threeStarShareOfGap × (scoreFast − scoreAverage))]` (**as built, Milestone 5:** `threeStarShareOfGap` is 0.5: the model's near-perfect score is the ceiling, not a target), made strictly ascending by +5 steps, with the first at least 5. The values are integers (multiples of 5), positive and strictly ascending, because the content track copies them into `starThresholds`, which content's `DifficultyProfileSchema` and the wire `MatchResult` require to be integers. `current` = the profile's `starThresholds`.
- **CLI:** `scripts/balance.ts` loads every level from `listLevels()` (test-kitchen excluded) for 2, 3 and 4 players, and prints `renderReport` to stdout. It writes no file and imports no Node module (ESLint forbids Node built-ins in `packages/game-core/**`). Because the package has no DOM or Node types, it declares the one global it uses at the top: `declare const console: { log(message: string): void };`. The orchestrator saves the printed Markdown as `docs/balance.md`; the content track then copies the suggested `starThresholds` into the level data.

**Tests** (`model.test.ts`, with `useFixtureContent()` from `../../src/testing/content` on LEVEL_KITCHEN):
- `stationDistance(level, 1, 12) === 7`, and the distance from a station to itself is 0.
- `estimateRecipe(fried-rice)`: `handsOnSeconds 5.5` and `interactions 24`.
- `estimateLevel` at 3 players gives `ordersAverage` ≥ that at 2 players; `suggested` is three positive integers, strictly ascending; `scoreFast ≥ scoreAverage`.
- `renderReport` of 3 estimates has 3 table rows and lists every `MODEL` constant.

**Done when:** `pnpm exec vitest run --project @kc/game-core packages/game-core/scripts` passes, `pnpm --filter @kc/game-core exec tsx scripts/balance.ts` prints a table with a row for each real level × 2, 3 and 4 players, and `pnpm typecheck` and `pnpm lint` pass.
