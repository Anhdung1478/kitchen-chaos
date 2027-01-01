# Kitchen Chaos Implementation Plan

**Goal:** Build a complete, playable, online 3D co-op cooking game for 1–4 authenticated players, with 37 dishes, 30 stages in six chapters, persistent progress and a deployable server. **Platform:** PC (desktop and laptop) browsers only, by the owner's decision of 2026-12-17: no phone, tablet or touch support is planned or tested; small desktop windows, down to 640×360, remain supported as a PC case. Macs and the Safari browser are not supported and not tested for now (nobody in the owner's group plays on a Mac); the game is built and tested in Chromium only (the real-browser passes and the end-to-end suite run in Chromium), and Firefox and Edge were not tested. Support is deferred: it is to be added later, if it is needed (when someone in the group plays on a Mac).

**Architecture:** A pnpm monorepo. A pure, deterministic simulation (`game-core`) runs on an authoritative Node server at 60 Hz. Browsers send one input per tick and receive snapshots at 20 Hz over Socket.IO, predict their own movement with the same code at the same fixed step, and render with React Three Fiber using procedural Three.js models. Accounts and finished match results are stored in PostgreSQL through Prisma.

**Tech Stack:** TypeScript 6.0.3, React, Vite, Three.js, React Three Fiber, Zustand, Node.js, Express, Socket.IO, PostgreSQL, Prisma, Argon2id (`@node-rs/argon2`), zod, Vitest, Playwright, Docker Compose, ESLint, Prettier.

**Spec:** [`game-design.md`](game-design.md), [`architecture.md`](architecture.md), [`database-schema.md`](database-schema.md), [`network-protocol.md`](network-protocol.md). These four documents are the specification. Cross-package names, types and shared rules are in [`plans/contracts.md`](plans/contracts.md), which wins where a spec document is less exact; shared ids are in [`plans/id-registry.md`](plans/id-registry.md).

**How this plan is used:** this is the master plan. After the foundation (Milestone 1, `plans/m1-foundation.md`), the work runs as parallel **tracks**, each with its own plan in `docs/plans/` and its own set of paths (see `plans/README.md`):

| Track | Plan | Owns |
|---|---|---|
| Content | `plans/track-content.md` | `packages/game-content/**` |
| Simulation | `plans/track-core.md` | `packages/game-core/**` |
| Renderer | `plans/track-renderer.md` | `packages/game-renderer/**` |
| Server | `plans/track-server.md` | `apps/server/**`, `tests/integration/**`, `packages/shared/src/**` |
| Web client | `plans/track-web.md` | `apps/web/**` except `apps/web/src/audio/**` |
| Audio | `plans/track-audio.md` | `apps/web/src/audio/**` |

Each track task names the master-plan tasks below that it serves (its `**Milestone:**` line). The task lists below say **what** each milestone must deliver and which track tasks deliver it; the files, interfaces and tests are in the track plans, which win over this summary. The milestones are **integration points**, not phases: tracks run ahead as far as their dependencies allow, and a milestone is done when its "Done when" line is true. At each gate the orchestrator runs `pnpm check`, runs the gate's integration tasks, and pushes to `origin/main`.

**Integration tasks** are the tasks marked *(gate)* below. They belong to no track: end-to-end specs in `tests/e2e/**` and `playwright.config.ts`, manual playtests, performance checks and the release work of Milestone 8. The orchestrator dispatches each one, with its text here as the brief, once the track tasks it depends on are done.

## Global Constraints

- Node 24 or newer, pnpm 12, PostgreSQL 17, TypeScript 6.0.3 (typescript-eslint 8.75.0 does not support 7.x). Dependency versions are the latest **stable** at install time and are pinned by `pnpm-lock.yaml`. Never install a pre-release, even when npm's `latest` tag points at one. Prisma stays on 7.x.
- Dependencies are installed centrally by the orchestrator. Tasks never run `pnpm add` or `pnpm install`, and never edit a `package.json`, the lockfile or root configuration.
- TypeScript `strict` everywhere, including `noUncheckedIndexedAccess`. No `any` in `game-core`, `game-content` or `shared`.
- `game-core` and `game-content` import no rendering, UI, network, database or Node-only modules (ESLint enforces this).
- The server is authoritative. Clients send inputs only: never positions, item ids, scores or results.
- Never store or log plaintext passwords or session tokens. Never commit secrets: `.env` is git-ignored and `.env.example` holds placeholders.
- No database writes per tick, movement or animation. The only match write is the result transaction at match end.
- Rooms hold 1–4 players (2–4 until Milestone 9). With 2 or more connected, all must be ready; a host who is the only player holding a slot can start at once.
- All content is original. Recipes, levels and ingredients are data in `game-content`; adding one must not need engine changes.
- All visible text goes through i18n (`en` default, `vi`). Dish names follow the language: each of the 37 dishes has an English and a Vietnamese name (game-design §6, `plans/id-registry.md`).
- The 3D game is rendered with Three.js. No 2D canvas or CSS stand-in for gameplay.
- Out of scope: public matchmaking, voice chat, friends, global leaderboards, ranked play, monetisation, AI chefs, story campaign, map editor, inventories. (The chapters and stages of [Milestone 11](plans/milestone-11.md) are not a story campaign: they have no story and no map.)
- Every task is test-first where it has logic (write the failing test, see it fail, implement, see it pass, commit).
- Each task commits only its own paths (`git commit … -- <paths>`). Tasks never push; the orchestrator pushes at milestone gates after `pnpm check` is green.

## Commands (root `package.json`)

| Command | Does |
|---|---|
| `pnpm db:up` / `pnpm db:down` | `docker compose up -d --wait` / `docker compose down`: start or stop the Compose PostgreSQL container. |
| `pnpm db:migrate` | `prisma migrate dev` on the development database. |
| `pnpm dev` | Server on `:122` (`tsx watch`) and web on `:5173` (Vite, proxying `/api` and `/socket.io` to `:122`), in parallel. |
| `pnpm lint` | `eslint .` and `prettier --check .`. `pnpm format` writes Prettier's fixes. |
| `pnpm typecheck` | `tsc --noEmit` in every package (`pnpm -r typecheck`), then the root `tsconfig.json`. |
| `pnpm test` | `vitest run`: the unit tests of every package (one Vitest project per package, named after it) plus `tests/lint`. |
| `pnpm exec vitest run --project @kc/<name> [path]` | The unit tests of one package (for example `--project @kc/game-content`), optionally one file. Packages have no `test` script of their own. |
| `pnpm test:integration` | Vitest with `vitest.integration.config.ts`: `tests/integration/**` against the `kitchen_chaos_test` database, one file at a time. |
| `pnpm check` | `lint`, `typecheck`, `test`, `test:integration`. |
| `pnpm e2e` | `playwright test`. The Playwright config, `@playwright/test` and the first specs come with the first E2E gate task (2.8). |
| `pnpm build` / `pnpm start` | `pnpm -r --if-present build` (only the web app has a build script until Milestone 8) / `pnpm --filter @kc/server start`, on port 122. |

## File structure

```
package.json  pnpm-workspace.yaml  tsconfig.base.json  tsconfig.json  eslint.config.js  .prettierrc
vitest.config.ts  vitest.integration.config.ts  docker-compose.yml  .env.example  scripts/postinstall.mjs
prisma/schema.prisma  prisma/migrations/  prisma.config.ts
docker/postgres-init/01-create-test-db.sql
packages/shared/        @kc/shared         (contracts.md §1)
packages/game-content/  @kc/game-content   (track-content.md; contracts.md §2)
packages/game-core/     @kc/game-core      (track-core.md; contracts.md §3–§5)
packages/game-renderer/ @kc/game-renderer  (track-renderer.md, "Public API")
apps/server/            @kc/server         (track-server.md)
apps/web/               @kc/web            (track-web.md; audio: track-audio.md)
tests/integration/      server integration tests (server track)
tests/e2e/              Playwright specs (integration tasks)
docs/                   the four spec documents, this plan, plans/, and later balance.md, deployment.md, known-limitations.md
```

Milestone 8 adds `Dockerfile` and `docker-compose.prod.yml`. The files inside each package are listed in its track plan.

## Core interfaces

The binding names and signatures are in `plans/contracts.md` (shared, content, core), `plans/track-renderer.md` "Public API", `plans/track-audio.md` "Public API" and `plans/track-server.md`. The names most often referred to:

```ts
// packages/game-content
getLevel(id: string): LevelDef
listLevels(opts?: { includeTest?: boolean }): LevelDef[]   // test-kitchen only with { includeTest: true }
getRecipe(id: string): RecipeDef
getIngredient(id: string): IngredientDef
CHEFS: readonly ChefDef[]

// packages/game-core
createRng(seed: number): Rng
loadLevel(def: LevelDef, playerCount: PlayerCount): LevelRuntime
selectProfile(def: LevelDef, playerCount: PlayerCount): DifficultyProfile
stepMovement(body: ChefBody, input: MoveInput, world: CollisionWorld, dt: number): void
createMatch(opts: { matchId: string; level: LevelDef; players: MatchPlayerInit[]; seed: number }): MatchState
queueInput(state: MatchState, slot: number, input: InputMsg): void
tickMatch(state: MatchState, dt: number): GameEvent[]
buildSnapshot(state: MatchState, forSlot: number, full: boolean): Snapshot
buildResult(state: MatchState): MatchResult
isValidPartial(contents: Component[], container: ContainerKind, menu: RecipeDef[]): boolean
matchOrder(dish: Dish, openOrders: Order[]): Order | null

// packages/game-renderer
createRendererKit(options?: { quality?: QualityLevel }): RendererKit
kit.registry.register(key: string, factory: ModelFactory, options?: RegisterOptions): void
kit.registry.create(key: string, variant?: ModelVariant): Object3D | Promise<Object3D>

// apps/server
MatchResultService.save(result: MatchResult, startedAt: Date, endedAt: Date): Promise<SaveOutcome>   // chef ids come from result.players[].chefId
```

`InputMsg`, `Snapshot`, `GameEvent`, `MatchResult`, `RoomState` are defined in `network-protocol.md` and `contracts.md` §1 and live in `packages/shared`.

---

## Milestone 1 — Project foundation (done)

Plan: `plans/m1-foundation.md`. Pushed to `origin/main` at `41e5647`.

- [x] **1.1 Workspace.** Root `package.json` (the scripts above), `pnpm-workspace.yaml`, `tsconfig.base.json`, ESLint flat config with the import-boundary rules, Prettier, `.gitignore`, `.editorconfig`.
- [x] **1.2 Packages.** `shared`, `game-content`, `game-core`, `game-renderer` with source exports, `tsconfig.json`, an `index.ts` and a smoke test each.
- [x] **1.3 Database.** Compose `postgres:17-alpine` with the test-database init script, `prisma/schema.prisma` exactly as in `database-schema.md`, `prisma.config.ts`, the `pg` driver adapter, the first migration with the check constraints, `.env.example`.
- [x] **1.4 Server skeleton.** `config/env.ts`, `db/prisma.ts`, `app.ts` with `helmet`, the JSON body limit and `GET /api/health`, HTTP + Socket.IO (msgpack parser, WebSocket transport) on port 122.
- [x] **1.5 Web skeleton.** Vite + React + R3F canvas, Zustand, the Vite proxy to `:122`, base theme tokens.
- [x] **1.6 Shared protocol types.** Every type and zod schema of `network-protocol.md` plus `contracts.md` §1 in `packages/shared`, with round-trip tests.
- [x] **1.7** README with local setup.

**Done when:** a fresh clone can run `pnpm install`, `pnpm db:up`, `pnpm db:migrate`, `pnpm dev` and `pnpm check` with no errors. (Met.)

## Milestone 2 — Account system (done)

- [x] **2.1 Validation rules** for username, email, password and display name, table-driven tests for every rule in `network-protocol.md` §1. Server Task 1 (done: the REST schemas live in `shared/protocol/rest.ts`, the field rules in `shared/validation.ts`).
- [x] **2.2 Password hashing** (Argon2id, OWASP parameters, dummy verify for unknown users). Server Task 4 (done).
- [x] **2.3 Sessions:** create, resolve with sliding expiry, revoke, purge expired; only the hash is stored. Server Tasks 2 (injected clock, done) and 6.
- [x] **2.4 Auth routes** register, login, logout, me, with the rate limiter and the same-origin check (a missing or foreign `Origin` gets `403 forbidden_origin`). Server Tasks 3 (app composition and errors, done), 5, 7, 8.
- [x] **2.5 Profile and settings routes** (`GET/PATCH /api/profile`, `GET/PUT /api/settings`), with the chef id checked against `CHEFS`. Server Task 9.
- [x] **2.6 i18n** in `en` and `vi` (`vi` typed against `en`), `useT()`, language from `PlayerSettings.language`. Web Tasks 2 and 3 (done).
- [x] **2.7 UI theme and screens:** game-style components, Login, Register and Main menu, route guards, the session store (with the `unreachable` state), field errors from the API error shape. Web Tasks 1, 4, 6 (done), 5, 7.
- [x] **2.8 E2E** *(gate)* `tests/e2e/auth.spec.ts`: register, log out, log in, reload keeps the session, a duplicate username error is shown, a wrong password error is shown. Includes `playwright.config.ts` (starts the server and `vite --mode test`) and the root `@playwright/test` dependency, installed by the orchestrator.
- [x] **2.9** *(gate)* `pnpm check` green; push.

**Done when:** a user can register, log out, log in, and still be logged in after a server restart.

## Milestone 3 — Multiplayer foundation (done)

- [x] **3.1 Socket auth:** handshake same-origin check, cookie → session, one socket per user, periodic session re-check, per-socket rate limits. Server Tasks 5 and 12.
- [x] **3.2 Room manager:** create, join, leave, ready, chef, level, host migration, capacity, cleanup timers on an injected clock. Server Tasks 10 and 11.
- [x] **3.3 Room events:** the `room:*` events with payload validation and acks, `room:state` broadcasts, `room:none` on connect for a user with no slot. Server Tasks 13 and 15.
- [x] **3.4 Level and physics:** the level schema and data (content Tasks 1–4), `rng/`, `level/`, `physics/` (core Tasks 1, 2, 4, 5, 7, 10). Tests: a chef can't pass a wall, slides along it, can't leave the map; dash distance and cooldown; two chefs don't overlap after pushing; the same inputs give the same positions.
- [x] **3.5 Match skeleton:** phases, the input queue, the timer and snapshots in `game-core` (core Tasks 9, 10, 12); the server's `MatchRunner` (fixed timestep on an injected clock) and the `match:*` events (server Tasks 14, 15, 20).
- [x] **3.6 Client networking:** socket client, room store, the fixed 60 Hz input step with key bindings, prediction and reconciliation (one 0.05-tile threshold), render blending, remote interpolation, a clock estimated from snapshot arrival, a zero input on window blur; inputs start on the first snapshot at or after `startsAtTick`. Web Tasks 8–13.
- [x] **3.7 Lobby and blockout scene:** Lobby screen and a Game screen with the orthographic camera, a blockout kitchen and capsule chefs moving in sync. Web Tasks 14 and 15.
- [x] **3.8 Reconnect:** slot hold, server-driven rejoin (the client stores no room code), the Reconnecting overlay, routing by room phase. Server Task 16; web Tasks 12, 13, 15. A user with no slot gets `room:none`.
- [x] **3.9 E2E** *(gate)* `tests/e2e/lobby.spec.ts`: two contexts create and join by code, both ready, the host starts, each sees the other's chef move. A third account can't join the running match. `tests/e2e/reconnect.spec.ts`: a player reloads mid-match and is back in the same slot with the match running; a player whose room was cleaned up sees "Your room has closed".
- [x] **3.10** *(gate)* `pnpm check` green; push.

**Done when:** 2–4 logged-in players in separate browsers can meet in a room and see each other move smoothly.

## Milestone 4 — Playable kitchen (done)

- [x] **4.1 Content.** Schemas, ingredient, cookware, station, recipe and level data. The Starter Kitchen ships its final menu (Bánh mì and Fried rice) from the start. Content Tasks 1–4 and 7.
- [x] **4.2 Items** with the single-location invariant and atomic moves. Core Tasks 11 and 20.
- [x] **4.3 Interaction:** targeting, the E rules table (`contracts.md` §5.4) and the client prompts. Core Tasks 6, 8, 16, 19, 25.
- [x] **4.4 Processing:** chopping, the heat tick, the burn timer and warning. Core Tasks 6, 14, 15, 17.
- [x] **4.5 Recipes, orders, scoring, difficulty.** Core Tasks 2, 3, 13.
- [x] **4.6 Plates:** stacks, serving, the dirty return, the sink and washing, plate conservation at every tick. Core Tasks 13, 14, 16, 17, 18, 20. (As built, Milestone 4: plate conservation under fuzz is met by the guided fuzz of core Task 20, which brings dirty plates through the sink over long runs while `checkInvariants` runs after every tick.)
- [x] **4.7 Simultaneous actions.** Core Task 20.
- [x] **4.8 Renderer** for the Starter Kitchen and test kitchen: keys, materials, geometry, registry and kit, camera and lighting, gallery, chefs, the ingredients, cookware, containers, stations, the level builder and environments. Renderer Tasks 1–15 and 21; content Task 8 (model keys).
- [x] **4.9 Scene and HUD:** kitchen scene, items and carried items, target highlight and prompts, progress rings, order queue, score, combo, timer, connection badge, the 3-2-1 countdown. Web Tasks 5, 11, 16–19; renderer Tasks 7, 19, 20.
- [x] **4.10 Results:** `match:end` handling, Results screen; Play again and Back to lobby for the host, "Waiting for host" and Leave room for the others. Web Task 20.
- [x] **4.11 Test kitchen and E2E.** The `test-kitchen` level (content Task 4), the `window.__kcDebug` read-only hook (web Task 13, with `vite --mode test`), the server in test mode (server Task 20). *(gate)* `tests/e2e/match-2p.spec.ts`, `match-3p.spec.ts`, `match-4p.spec.ts`: real accounts in separate contexts complete an order in `test-kitchen` by key presses and the score rises on every screen; the match ends and shows results; restart works. The specs never run the one-chef script while idle chefs stand on their spawns: they use the cooperative split (each chef works the stations next to its own spawn: chef 1 bones and noodles, chef 2 chicken, chef 3 bowls, the pour and the serve, chef 4 the egg, as `docs/plans/track-content.md` "Split between chefs" has it) or first walk idle chefs to parking tiles, and they wait on state through `window.__kcDebug`, never on blind timing. (As built, Milestone 4: the match specs run in a small browser window, as configured in each spec with `test.use({ viewport })`, because software WebGL renders every page on the CPU and fewer pixels keep the frame rate, which paces the 60 Hz input steps, up.)
- [x] **4.12** *(gate)* Manual playtest in two browser windows, with screenshots of the kitchen checked in a real browser; `pnpm check` green; push.

**Done when:** 2, 3 and 4 real players can finish a whole match in the Starter Kitchen (Fried rice and Bánh mì orders), and the E2E specs pass in `test-kitchen`.

## Milestone 5 — Content expansion (done)

- [x] **5.1 All ingredients and recipes** as data (content Tasks 1, 2, 7, 10), and a headless test that builds each recipe and serves it (core Task 27).
- [x] **5.2 Remaining stations:** grill, steamer, empty stove with movable cookware, bowl stack, trash rules. Core Tasks 6, 15, 16, 27; content Task 3.
- [x] **5.3 Throwing:** flight, catch, landing on stations, floor and water. Core Tasks 21 and 24.
- [x] **5.4 Fire:** ignition, spread, blocked stations, the extinguisher. Core Tasks 8, 14, 15, 17, 22, 24.
- [x] **5.5 Environment mechanics:** the plug-in interface and the gangplank; equipment lost in water returns home after 3 s. Core Tasks 11, 18, 23, 24; content Tasks 3 and 6.
- [x] **5.6 Levels:** Night Market and Floating Restaurant, and the content tests for every level (grid, spawns, reachability of every non-decorative station, deck rules, completability, profiles). Content Tasks 4–7, 9, 10.
- [x] **5.7 Difficulty profiles** for every level and player count, with `extraStations` (plain counters only). Content Tasks 4–6 and 10.
- [x] **5.8 Balance model** (`packages/game-core/scripts/balance.ts`): core Task 28. The orchestrator writes its report to `docs/balance.md`, and the content track copies the suggested star thresholds (whole numbers) into the level data. It is an estimate, not a playtest: the thresholds stay easy-to-edit data.
- [x] **5.9 Models and UI** for all new ingredients, stations, the two new environments, recipe icons and the map picker's difficulty panel. Renderer Tasks 8–13, 16, 17, 21; content Task 8; web Task 21.
- [x] **5.10** *(gate)* E2E smoke test loads each level with 2 players; `pnpm check` green; push. (As built: `tests/e2e/levels-smoke.spec.ts` has three walking tests, one per real level with two players, and three medium-quality render checks, one per level. Software rendering is slow: the Night Market and Floating Restaurant walking tests and the 4-player match, `match-4p.spec.ts`, run at low graphics quality, and the specs use a small window.)

**Done when:** all six recipes can be cooked and served, and all three maps are playable by 2–4 players.

**Decisions during Milestone 5** (the documents were synced to them: `contracts.md` §3.11, §3.14, §5.5, §5.7, §5.8, §5.9, O-16; `game-design.md`; the track plans):
- Fire: ignition is at or past 840 heated ticks (`>=`); a station lit by heat spreads 599 ticks after its ignition tick, one lit by a spread 600 ticks after; only counter, board, stove and grill burn.
- The extinguisher respawns onto its home even while the home burns, if the home holds no item; other equipment still waits.
- A chef catches a thrown item only while it is still approaching them. A flying item can clip diagonally between two diagonally touching walls or stations: recorded, not fixed; the 10 plain corner counters without a walkable side on the real levels are accepted; floor items have no cap.
- The gangplank push-off exists once, in game-core: `settleChefsOffTiles` and `predictEnvStep` are two more public names (43 in all), and the web client's prediction calls `predictEnvStep` with the server tick of each input.
- Star thresholds of the three levels come from the balance model (`docs/balance.md`, 1 star = 0.6 of the average team score, 2 stars = the average, 3 stars = halfway between the average and the near-perfect score; since Milestone 10 the Starter Kitchen asks 40% for 1 star, with 2 and 3 stars lower in proportion): an estimate, to be retuned by playtest.
- The Results table gains a Cooked column (Served, Chopped, Cooked, Washed).
- The Night Market stall pot shipped without steam in Milestone 5; Milestone 6 added a steam column (off at Low). The water plane stays out of the Floating Restaurant's static totals, while the busy-frame budget is asserted for every level with the water counted.
- Open items from the Milestone 5 gate playtest, for Milestone 6: the Results table does not show the Thrown stat (the result carries `itemsThrown`); the HUD's "Combo ×N" is the multiplier of the next serve while Results' "Best combo" is the one applied; HUD and name-tag sizes at 640×360; the retracted plank's visibility and the fire's size at 720p; the smoke test wants two debug-hook additions (`env.gangplank` and `scene.blockout`; the hook has `graphics()` today); star thresholds need a human playtest (scripted teams scored 36 / 190 / 0 / 0 against first stars of 105 / 300 / 170 / 335).
- On the Floating Restaurant a lone cook who tops up a hot pot across plank waits burns the dish: intended difficulty (two chefs, or filling the pot off the heat, manage); lengthen the plank's extended time before changing the global burn time if playtests show otherwise.

## Milestone 6 — Visual and audio polish (done)

- [x] **6.1 Models:** the detail level of every model family is built into its renderer task the first time (renderer Tasks 6, 8–17, 21).
- [x] **6.2 Animation:** the chef rig (renderer Task 7).
- [x] **6.3 Effects:** particles, score pop-ups, countdown text, overlays (renderer Tasks 18–20).
- [x] **6.4 Lighting and quality:** lighting rigs and quality presets (renderer Task 4); applying them in the scene (web Task 22).
- [x] **6.5 Audio:** the procedural engine, sounds, music and event mapping (audio Tasks 1–8).
- [x] **6.6 Settings screen and overlay:** volumes, quality, key rebinding (two keys per action, conflict detection), fullscreen, language; saved to `PlayerSettings`; the overlay doesn't pause the match. Web Tasks 6, 8, 23.
- [x] **6.7 How to play** in both languages. Web Tasks 3 and 24.
- [x] **6.8 UI polish:** display font, transitions, responsive layout down to 1280 × 720 (small desktop windows down to 640 × 360 are a PC case; no phone, tablet or touch layout, by the owner's decision), focus states, the Vietnamese pass. Web Tasks 1, 3, 4, 5, 26.
- [x] **6.9** *(gate)* Performance check on this PC with a 4-player match on each level: frame times at Low, Medium and High, fixing anything that keeps Medium under 60 fps; screenshots of every screen and level in a real browser; `pnpm check` green; push. (Gate passed on 2026-12-17 at commit bce4b7d: eslint, prettier and typecheck clean; unit 352 files / 6352 tests; integration 12 files / 268 tests; end-to-end 20 of 20 (Chromium). Real-browser pass with 4 logged-in players on the development PC's GPU: all three levels hold 60 fps at Low, Medium and High (median 16.7 ms, p95 at most 18.0 ms, no frame over 33 ms at Medium); the busiest frame at High is 123 draw calls and 278,293 triangles (Floating Restaurant) against the 140 / 300,000 budget; no snapped corrections. The findings of the pass were fixed and independently confirmed at the final commit.)

**Done when:** the game looks and sounds coherent, and every setting works and is saved.

**Decisions during Milestone 6** (the documents were synced to them: `network-protocol.md`, `game-design.md`, `plans/track-web.md` Tasks 22–28, `plans/track-renderer.md`, `plans/track-audio.md`):
- A joining player whose chef look is already worn in the room gets the first unused look in content order, for that room only; the saved profile is untouched and an explicit `room:setChef` is always honoured, duplicates included.
- The shared reduced-motion helper follows the operating system's preference (no setting of its own); the renderer kit holds looping decorative motion still while it is on.
- The `/dev/sound` page exists only on the Vite dev server (`DEV` and mode `development`), is loaded with a dynamic import and is not re-exported from `audio/index.ts`.
- Quality settings apply live except edge smoothing (next match); at High the post-processing chain is ambient occlusion and bloom, and the scene's materials do the tone mapping as at the other qualities (changed in Milestone 12: a NEUTRAL tone-mapping effect at the end of the chain was removed); the match scene is held back behind the match backdrop until its shader programs (scene, shadow depth, composer) report ready (exits: play starts, a rejoin, a 6 s cap), and the order-card icons are drawn in staged, non-blocking slices on a context made at match entry (held until the scene has settled; no context is made during play; a page entering a match in play makes one at entry), so the first frames and the countdown no longer freeze.
- Carried items clear the counter top (anchor height 0.64; ingredients 1.2, containers and cookware 0.85); at 640×360 the HUD is compact and one toast is shown (the newest error, else the newest); a thrown item's flight may still clip a tile corner (accepted).
- Scope (the owner, 2026-12-17): PC browsers only; no phone, tablet or touch support is planned or tested, and small desktop windows down to 640×360 remain supported. Safari and Macs: the owner decided on 2026-12-17 that they are out of scope for now and that support is to be added later, when needed; a small fallback that draws order-card icons in a browser without `requestIdleCallback` had already landed (commit 9799181) before the decision and stays in the code, unused and untested in a real Safari; no further Safari or Mac work is planned. Milestones 7 and 8 have no mobile or touch item; 8.2's known-limitations list now names this.
- The prediction's tick keeps advancing when the input ring is full (it counts inputs sent since the last ack).

**End-to-end specs added in Milestone 6** (`tests/e2e/**`): `chefs.spec.ts` (two fresh accounts get different chefs; an explicit duplicate pick is kept; the match starts with the chefs the lobby showed), `settings.spec.ts` (a language and a rebound key survive a reload; in a match the overlay opens over a running clock and gives the keys back when closed; the scene's shaders are warmed up early), `how-to-play.spec.ts` (five sections, one card per recipe in the content package, the heading takes focus, Back returns to the menu). `levels-smoke.spec.ts` now waits until each page's scene is built and drawn (`render.warmedUp` and programs compiled) before asserting that no placeholder model is shown and that it stays so for two seconds, and watches the Floating Restaurant's gangplank from the start of play through one whole cycle. `lobby-4p.spec.ts` asserts that four fresh accounts get four different chefs, equal on every page and still equal once the match is playing. Global setup warms the Vite dev server's dependency pre-bundling before the tests (`support/viteWarmup.ts`, bounded to 180 s and failing on server errors): with a cold or invalidated cache Vite discovers some dependencies only when the lazily loaded match scene is first transformed, re-bundles, and answers requests already in flight with "504 Outdated Optimize Dep", so the first page to open a match would fail to load the scene.

**Open items after Milestone 6** (not done; Milestone 6 is complete, its gate 6.9 passed):
- A thrown item's flight can clip a tile corner (accepted); the Results table has no Thrown column (the result carries `itemsThrown`).
- Safari and Macs (owner decision, 2026-12-17): out of scope for now and to be added later, when needed (nobody in the group plays on a Mac); the timer fallback that draws order-card icons without `requestIdleCallback` (commit 9799181) landed before the decision and is left in the code, unused and untested in a real Safari; no further Safari or Mac work is planned.
- The first time High is switched on in a page mid-match, the hand-over to post-processing costs one frame gap of about 130–180 ms (GPU-side buffer set-up; measured on the development PC; accepted).
- Switching to Medium mid-match still costs one task of about 120–135 ms (the first frame with shadows on; accepted).
- Star thresholds, the Floating Restaurant's burn pressure and the Night Market's aisle jams need a human playtest.
- Sounds need retuning by ear: the fanfare balance, and the "done" sounds (about 2.3 dB quiet). Cooked rice looks unchanged.
- Shadow depth programs and materials created late still compile on first use; the input jitter buffer is not built.
- The repo's `.env` sets `NODE_ENV=development`, so a plain web build is a development-flavoured bundle (fix at deployment, Milestone 8).
- Vietnamese strings added in Milestones 5 and 6 await the owner's confirmation.
- Accepted: the level build is 230–530 ms of JavaScript at match entry (a long task about 0.4 s after entering the game screen; splitting it over frames is a renderer change, open); at High in a cold browser with four pages on one GPU the last countdown digit can appear up to about 170 ms late while the GPU is busy with the first post-processing frames (no main-thread task); the console warning X3595 from the ambient-occlusion pass's blur at High in non-production modes; Login and the Main menu scroll as pages at 640×360; a toast outside a match can cover the Results title for its few seconds; with three or more order cards at 640×360 during the controls hint the compact toast uses the bottom strip; the compact HUD scale stays 0.55 until a real-browser pass judges legibility.
- Open: the end-to-end blockout check does not cover item models that load late (it needs a pending-models count in the debug hook).
- Nothing claims a public deployment: Milestone 8.5 checks a quick tunnel only.

## Milestone 7 — Progress persistence (done)

- [x] **7.1 MatchResultService:** the transaction of `database-schema.md` §5. Server Task 17.
- [x] **7.2 Wiring:** save on match end with retry and backoff, `match:saved`, per-player stats from `game-core`. Server Tasks 18 and 20; core Task 26.
- [x] **7.3 History and profile API.** Server Tasks 9 and 19.
- [x] **7.4 Screens:** Profile, Match history, the personal-best badge and the "saving…" state on Results. Web Tasks 20 and 25. (As built: `/profile` and `/history`; the history badge reads "New best" / "Kỷ lục mới" with a hidden description, because the stored flag means a personal best when the match was played; below 700 px wide the History table uses a compact layout that fits a 640×360 window; after "Load more" loads the last page, focus moves to the labelled scroll region.)
- [x] **7.5 E2E** *(gate)* `tests/e2e/persistence.spec.ts`: play a match, see it in history and on the profile for every player, restart the server, and it is still there. A second, better match updates the best score. (Result: `pnpm e2e` 21 passed in 12.2 min, including `persistence.spec.ts`: results, best score and stars survive a real restart of the game server. A real-browser pass at 431cc63 (a frozen production build, 4 logged-in players, the test database, Chromium) passed 25 of 28 items. After two real server restarts with all four pages open, the screens, `/api/profile`, `/api/matches`, `/api/auth/me` and the database rows agreed, and the old room code answered "no room with that code"; the "saving…" state showed on every page (29–70 ms); a player who closed the tab mid-match still got the match; paging showed 22 matches as 20, then 22 after "Load more", with no duplicates; Floating Restaurant at Medium with 4 players held a median of 16.7 ms and p95 of 18.0 ms with no frame over 33 ms. Not seen in the browser: no match reached a star threshold, so the total-stars rule was proven only by the integration tests. Three findings were fixed in 82f07b4, listed under 7.4.)
- [x] **7.6** *(gate)* `pnpm check` green; push. (Checks at 82f07b4: `pnpm exec eslint .`, `pnpm typecheck` and `pnpm exec prettier --check .` clean; `pnpm test` 357 files / 6419 tests; `pnpm test:integration` 14 files / 296 tests; `pnpm e2e` 21 passed. Milestone 7 was pushed to `origin/main` at dfd677d on 2026-12-18. No deployment is recorded here.)

**Persistence tests (as built):** `tests/integration/saving-failures.test.ts` (saving through database failures: retry, a lost commit acknowledgement, a leaver, a reload, giving up), `tests/integration/profile-live.test.ts` (a profile edit reaches the live socket), and `tests/integration/database.test.ts` (all ten check constraints, each tested by name with a valid control row). The end-to-end game server runs under a small supervisor (`tests/e2e/support/gameServerSupervisor.ts`) with a control API on 127.0.0.1:4124 (`POST /restart` stops the server process for real and starts a fresh one), so `tests/e2e/persistence.spec.ts` can restart it.

**Done when:** match results, best scores and stars survive a server restart and show on the profile.

## Milestone 8 — Testing and deployment (done)

All tasks in this milestone are integration tasks *(gate)*.

- [x] **8.1 Test matrix.** Fill any gap against the table below, then run everything. (Result: every case in the table is covered, 46 of 46, audited. Added in this milestone: the per-level difficulty profile test (`packages/game-core/src/difficulty/select.test.ts`), two chefs pressing E at the same pot in one tick on the real engine (`tests/integration/match-flow.test.ts`), and session expiry in the browser (three tests in `tests/e2e/auth.spec.ts`, helper `tests/e2e/support/database.ts`). Not added, by ruling: a 3-player synchronized-movement end-to-end test. Gate numbers on 2026-12-18 at cb4b385: eslint, typecheck and prettier clean; `pnpm test` 362 files / 6504 tests (at 0502701); `pnpm test:integration` 14 files / 297 tests; `pnpm e2e` 24 tests in 12 spec files, all passing, run as two invocations because one long run was stopped by low memory.)
- [x] **8.2 Bug pass.** Fix every critical or gameplay-blocking bug found. List the rest in `docs/known-limitations.md`, together with the known design limits: single server process, rooms lost on restart, no email verification or password reset, star thresholds not yet tuned by real play, the save and restart limits (`database-schema.md` §5), PC browsers only (no phone, tablet or touch support, by the owner's decision); Macs and Safari not supported or tested, to be added later if needed (tested in Chromium only). The list is in `docs/known-limitations.md`. (Result: the backlog audit of everything deferred since Milestone 3 found no critical or gameplay-blocking bug still open, and `docs/known-limitations.md` is written. Fixed in this milestone: a global room cap (`LIMITS.maxRooms` 200, error `too_many_rooms`); Ctrl and Alt can no longer be bound to actions; a keyboard focus ring on option cards; one "Profile updated!" toast per burst of chef changes; a malformed Range request or an encoded dotfile path on a page URL no longer returns a 500 or the app page.)
- [x] **8.3 Production build.** `Dockerfile` (multi-stage; Express serves the built web app), `docker-compose.prod.yml` (app + postgres, migrations on start), secure cookie and `TRUST_PROXY` hop-count settings, server start-up error and signal handling, `.env.example` completed. (Result: a multi-stage `Dockerfile` with `runtime` and `migrate` images and a separate Compose project; the `app` and `migrate` containers run as the `node` user with a read-only file system and no capabilities, PostgreSQL has no published port and the game is published on `127.0.0.1` only. Built and run in containers on 2026-12-22. The runtime image still carries the repository's development tools; see `docs/known-limitations.md`.)
- [x] **8.4 Deployment docs.** `docs/deployment.md`: local development, environment variables, migrations, production build, running with Compose, HTTPS and WebSocket setup behind a reverse proxy (Caddy example), hosting from this PC with a Cloudflare quick tunnel (`cloudflared tunnel --url http://localhost:8080`, the port the Compose stack publishes by default (`KC_HOST_PORT`), with `TRUST_PROXY=1`), and how to invite friends. (Result: `docs/deployment.md`.)
- [x] **8.5 Production check.** Build the image, run it, connect through a quick tunnel from a second browser profile, and confirm login, cookies and WebSockets work over HTTPS. Report exactly what was and wasn't verified. (Result, 2026-12-22: the Compose stack ran on a Windows PC and two Chromium browser contexts (software WebGL) played a full match through a Cloudflare quick tunnel, with login, the `Secure` cookie, `wss` and no Content-Security-Policy violations. Not verified, among others: an order served through the tunnel, other networks or machines, Firefox, a Linux host, Caddy or nginx, backup and restore, an update by `git pull`. Details: "What was verified" in `docs/deployment.md`.)
- [x] **8.6 Final report.** README with project structure, the database schema, test results, known limitations and next steps. Push. (Result: the README is the final report, with `docs/known-limitations.md`. Gate on 2026-12-22, on the tree at f1b717b: eslint, typecheck and prettier clean; `pnpm test` 362 files / 6504 tests; `pnpm test:integration` 14 files / 297 tests; `pnpm e2e` 24 tests in 12 spec files, all passing, run as two invocations; `pnpm e2e:prod` 3/3.)

**Done when:** every milestone's "Done when" line is met, and the docs let someone else run and host the game.

### Required test coverage → where it lives

| Area | Cases | File |
|---|---|---|
| Authentication | register, login, logout, duplicates, invalid credentials, session expiry (also in the browser: an expired session returns to Login) | `tests/integration/auth.test.ts`, `tests/e2e/auth.spec.ts` |
| | unauthorized room access | `tests/integration/rooms.test.ts` |
| Multiplayer | create, join, capacity, readiness, host departure, cleanup | `apps/server/src/rooms/*.test.ts`, `tests/integration/rooms.test.ts` |
| | 2, 3 and 4 player matches, synchronized movement | `tests/e2e/match-{2,3,4}p.spec.ts`, `tests/e2e/lobby-4p.spec.ts` |
| | each real level loads and plays with two players; distinct chefs per room; settings and rebinding; how to play | `tests/e2e/levels-smoke.spec.ts`, `tests/e2e/chefs.spec.ts`, `tests/e2e/settings.spec.ts`, `tests/e2e/how-to-play.spec.ts` |
| | simultaneous interactions (including two chefs pressing E at one pot in the same tick on the real engine) | `packages/game-core/src/interaction/*.test.ts`, `tests/integration/match-flow.test.ts` |
| | disconnect and reconnect, restart | `tests/integration/match-flow.test.ts`, `tests/e2e/reconnect.spec.ts` |
| Gameplay | pickup, placement, chopping, cooking, burning, assembly, deliveries, expiry, scoring, difficulty, timer, level loading | `packages/game-core/src/**/*.test.ts` (difficulty profile per level: `difficulty/select.test.ts`), `packages/game-content/src/**/*.test.ts` |
| Persistence | accounts, profile, history, best scores, stars, duplicate result prevention, saving through database failures, a profile edit reaching the live socket, every check constraint | `tests/integration/persistence.test.ts`, `match-results.test.ts`, `saving-failures.test.ts`, `profile-live.test.ts`, `database.test.ts`, `tests/e2e/persistence.spec.ts` |

## Milestone 9 — Single player and password reset (done)

Design, rules and tasks: [plans/milestone-9.md](plans/milestone-9.md). Rooms of 1–4 players, where a host who is alone starts at once, and password reset with a code sent by email. All tasks 9.1 to 9.5 are done. (Result: gate on 2026-12-22 at 03cd08f: eslint, typecheck and prettier clean; `pnpm test` 370 files / 6785 tests; `pnpm test:integration` 15 files / 342 tests; `pnpm e2e` 28 of 28; `pnpm e2e:prod` 3/3; real-browser pass passed. Not verified: real Gmail delivery, and a finished solo match in the browser on Night Market and Floating Restaurant.)

**Done when:** one logged-in player can play and save a match on all three levels, and a player with a real address can reset a forgotten password with an emailed code. (How far each is verified: [plans/milestone-9.md](plans/milestone-9.md).)

## Milestone 10 — More dishes (done)

Design, rules and tasks: [plans/milestone-10.md](plans/milestone-10.md). All tasks 10.1 to 10.5 are done. (Result: gate on 2026-12-22 at bd57a48, one run without retries: eslint, typecheck and prettier clean; `pnpm test` 372 files / 7685 tests; `pnpm test:integration` 15 files / 350 tests; `pnpm e2e` 28 of 28; `pnpm e2e:prod` 3/3; real-browser pass, played by a script, passed. Not verified: human play and sound.)

- [x] **10.1 Dishes as data:** 37 dishes of 2 to 4 ingredients in six families (bánh mì, rice, phở, rolls, ramen, curry), with English and Vietnamese names. The content check refuses two dishes with the same contents in the same container.
- [x] **10.2 Dish models:** one builder per family that shows exactly what is in the dish.
- [x] **10.3 Order cards and menus on screen:** the order card and the lobby menu show each dish's ingredients; How to play groups the dishes by family.
- [x] **10.4 Balance:** six dishes per kitchen, points and deadlines from the work of each dish, an eased Starter Kitchen, star scores from the model. A scripted chef serves every dish of every menu in time. No human has played the new menus.
- [x] **10.5** *(gate)* Documents and gate.

**Done when:** all 37 dishes can be cooked and told apart on the order card at 640×360 and larger, every kitchen offers at least 4 dishes, the Starter Kitchen has none with 4 ingredients, and the full gate passes.

## Milestone 11 — Chapters and stages (done)

Three chapters with 3, 5 and 7 stages that open one after another, filling grilled bread without a plate, and a flag that opens all stages for one account. Design, rules and tasks: [plans/milestone-11.md](plans/milestone-11.md). All tasks 11.1 to 11.9 are done; the owner's own try of Chapter 1 is still open. (Result: gate on 2026-12-22 at 3bf85b2, one run without retries: eslint, typecheck and prettier clean; `pnpm test` 386 files / 9130 tests; `pnpm test:integration` 16 files / 363 tests; `pnpm e2e` 28 of 28; `pnpm e2e:prod` 3/3; real-browser pass, scripted key presses, no defects. Not verified: human play, sound, 3 players, a reconnect in the new stages, a throw over the water in 3-5, a team win in Chapter 3, and full matches of 2-4, 2-5, 3-1 and 3-3 to 3-6.)

## Milestone 12 — Chapters 4 to 6 (done)

Three more chapters of five stages each: Busy Street (people walk through the kitchen and push; cars knock a chef out for 2 s), Sky Balloons (planks turn between baskets over open sky) and Volcano Rim (eruptions set floor tiles on fire). The game has six chapters, 30 stages and 90 stars; the dishes, ingredients and stations are unchanged. Design, rules and tasks: [plans/milestone-12.md](plans/milestone-12.md). All tasks 12.1 to 12.18 are done, and the gate passed on 2026-12-23.

- [x] **12.1 to 12.4 Simulation:** the shared shapes and seams; walkers, cars and the knock-out; turning planks; eruptions and floor fire.
- [x] **12.5 Layouts:** the 15 stages.
- [x] **12.6 to 12.11 Looks, sounds and texts:** what moves in the renderer and the three themes, the new sounds, texts in English and Vietnamese, menu screens.
- [x] **12.12 and 12.15 In the client:** prediction beside walkers and on moving or burning tiles; the match on screen.
- [x] **12.13 and 12.14 Proof and balance:** a scripted chef plays every stage alone; star scores and order numbers from the balance model.
- [x] **12.16** The chapters opened in the campaign.
- [x] **12.17** Server and end-to-end tests.
- [x] **12.18** *(gate)* Documents and gate.

**First gate run** (2026-12-23, at 9fbf977, one run): eslint, typecheck and prettier clean; `pnpm test` 456 files / 12,233 tests passed (5 skipped); `pnpm test:integration` 16 files / 378 tests; `pnpm e2e` 34 of 34 (24 and 10); `pnpm e2e:prod` 3/3.

**Real-browser pass** (at 9fbf977; Playwright's Chromium on an RTX 2060 SUPER at 165 Hz, scripted key presses, not human play): no critical or important finding, seven minor ones. Frame times with four players at the screen's rate on 4-5, 5-5 and 6-5 were as on 3-7, apart from single freezes of about 0.4 s on 4-5; with one player and no frame cap a frame cost 0.9 to 1.1 ms (median) at Medium and 1.7 to 1.8 ms at High, the same as on 3-7. Not checked: how anything sounds; a match of chapters 4 to 6 played to its natural end in the browser, and its scoring; stages 5-2, 5-4, 6-2 and 6-4 in play; the new backdrops behind the title screen; a reload while embers fall; an item falling from a plank in motion; slow or stalling networks; other graphics cards and browsers.

**Fixed after the pass:** stage names and stars cut at 640×360 (73d4004); an outdated "disconnected" notice after the player was back, and the returning player being told so (96c2e00); the freeze when an order card's time bar or the eruption warning's plate was drawn, which Chromium pays once per drawing variant of a gradient in a rounded box (96b601b); colours of lava, flames, lamps and water at High (83b7f0a). Left open and listed in the known limitations: the key hint over the own chef while spraying upwards, and the loudness of the rumble.

**Second gate run** (2026-12-23, at 474dde1, after the fixes): eslint, typecheck and prettier clean; `pnpm test` 457 files / 12,246 tests passed (5 skipped); `pnpm test:integration` 16 files / 378 tests; `pnpm e2e` 34 of 34 (12 stage tests, the other 12 of the first half, 10 in the second half); `pnpm e2e:prod` 3/3. The system stopped the run's background part for low memory during the browser tests, and those were then run again in full, in three pieces; no test failed in either run.

Open:

- No person has played or looked at the chapters in a running app.
- The balance has had no playtest; the star scores are estimates (`balance.md`).
- The owner has not checked the Vietnamese texts.
- Deferred, small: the CSS gradient test (`cssRules.test.ts`) does not scan the key-cap and icon-button sheets (both flat today); the rejoin test checks that tiles are distinct only among the fires; the wording of the comment at `SceneRenderPass.test.ts:88-89`.

What is known to fall short: [known-limitations.md](known-limitations.md), "Chapters 4 to 6".

**Done when:** all 15 new stages can be won alone and in a group; a stage opens only after the one before it; people, cars, planks and eruptions look the same on every screen of a match and after a reload; the old stages play as before; and the full gate passes.

## Visual round 4 — looks judged until ready (done)

The owner found the interface, the dishes and the ingredient models not attractive enough and asked for rounds of judging, by one judge, until that judge finds the game attractive and good enough to deploy. The round started on 2026-12-24 at b4f9fdf and was gated on 2026-12-25 at 9e9c40f (82 commits).

**How:** the judge looked at every screen and model from its own pictures (headless Chromium on an RTX 2060 SUPER) and wrote twelve findings, the first eleven each with an "accepted when" line. Findings 1 to 9 were built as packages A to I, each code-reviewed, and a package J redrew the pictures and closed the build. The judge then judged again against its own lines. The first verdict was NOT YET. The second was READY TO DEPLOY at 371535a, with all nine built findings met. A polish batch followed, and the judge confirmed READY TO DEPLOY at 9e9c40f with nothing made worse.

**What was built:**

- A drawn title picture (a night market, four chefs holding dishes) and a logo behind the sign-in screens and the main menu.
- The Starter Kitchen in new colours, with a garden, finished wall tops and tree shadows.
- Order cards as paper tickets with the picture of the dish.
- Chefs drawn 1.18 times larger in a match.
- Fire, smoke and steam rebuilt: flames of several tongues, only thin pale wisps beside food that is cooking or done, steam in two plumes beside a pot, puffs drawn as shaded squares, and lighter flames once more than eight fires burn.
- Cucumber, onion, shrimp and herbs remodelled; raw shrimp pale pink.
- Kitchen pictures in the lobby, with a "Preview only, not chosen" strip on a kitchen only looked at.
- Picture rows in How to play.
- A results screen with the team's portraits, large stars, a counted score and falling paper.
- Chef portraits drawn at 256 px.
- The outline of a faced counter as a whole square.

**Found and fixed on the way:**

- Steam had been lost in the first rebuild of the effects.
- The first burnt food of a match compiled a shader program in the middle of the match (older than this round).
- The draw-call budget test for Sky Balloons passed or failed by the order of its cases, and its worst-case scene was over 140 (141 before the round, 142 in it). The test now holds every stage at its busiest, with four chefs, 40 loose items and one outline: the worst counts for chapters 1 to 6 are 128, 136, 138, 138, 138 and 139. This was reached by drawing each kitchen's floor as one mesh and repeated things together, and the redrawn pictures came out byte for byte the same.
- The four-player lobby test stalled, because four software-drawn pages share one graphics process and a test build read shader logs at the first draw. The logs are now read in development only, and that test plays at Low. For a real player on this PC (a test build with the logs off) a match was playing 3.2 s after Start, against a countdown of 3 s.

**Gate** (2026-12-25, at 9e9c40f, one run, no retries): eslint, typecheck and prettier clean; `pnpm test` 464 files / 12,399 tests passed (5 skipped); `pnpm test:integration` 16 files / 378 tests; `pnpm e2e` 35 of 35 (25 and 10); `pnpm e2e:prod` 3/3.

**Frame times measured by the judge:** at 1920×1080 High about 19 to 20 ms a frame with no fire, with one fire and with eight to ten fires; at Low 16.6 ms at 1280×720.

Open:

- No person has looked at or played the result of this round.
- Sound was not judged.
- In the judge's second and third looks at most two players were in a match at once, not four.
- Steam at Low was not looked at.
- Three findings were never built: a reflection on steel; a lighter floor for the Night Market; and small things (the curry pictures, the stair-stepped sticker edge of the food pictures, the empty History screen, the size of the in-match display at 2560×1440).
- What the judge lists as able to wait is in [known-limitations.md](known-limitations.md), "Looks, round 4".
- A chef's larger head hides a quarter to a third of a plate on a back counter. The judge had asked for no more hiding than before and withdrew that clause.
- Nothing was pushed or deployed at the time of writing.

**Done when:** the judge that set the findings finds the game ready from its own pictures, nothing it passed before was lost, and the full gate passes.

## Play notes 1 — the owner's seven changes (done)

The owner played the game at f67cacf on 2026-12-25 and asked for seven changes to how it plays. They are built, up to 6385706 (2026-12-26). The rules as they now stand are in [game-design.md](game-design.md), the numbers in [balance.md](balance.md).

**What the owner asked, and what was built:**

1. **Nothing is thrown or dropped onto the floor.** E with something in hand and nothing in front does nothing. A throw that nobody and no station takes goes on to a free counter on the side where it ended, the one with the shortest walk from the last floor it flew over; the homes of the extinguisher and of cookware stay free, and an ingredient is lost only when no counter can take it. A chef hit by a car keeps what they hold, and the item of a player who leaves or disconnects goes to the nearest free counter. A "Q Throw" label shows over a teammate who would catch, a station that would use the ingredient, or a counter across a gap. Every throw is seen to leave the hands and arrive.
2. **English dish names put the Vietnamese dish word first,** in 13 names ("Bánh mì pork", "Phở beef special"). The Vietnamese names are unchanged.
3. **Cooking takes longer:** every grill, pan, pot and steamer time is 2 s longer. The longer cooking changes neither the points nor the wait of a dish.
4. **Orders wait half as long.** Alone, seven stages keep more than half: 2-5 (51% of the old wait), 6-4 (55%), 3-6 (60%), 4-5 (62%), 5-5 (65%), 3-7 (75%) and 6-5 (the whole of it). The star scores were worked out again by a balance model that now plays average and fast teams with the game's own orders, tips, combo and lost orders.
5. **A dish rack stands beside every sink,** joined to it as one washing place. A washed dish hops onto it, and a chef takes it from there. With plates and bowls both on it, it gives the kind that the oldest order without a dish needs. The last plate or bowl of a stack takes food where it stands, and the piles of dishes were redrawn taller so that they can be told apart. All 30 stages have one plain counter fewer.
6. **An arrow over the serving window** shows while your chef holds a dish that an open order wants.
7. **The music hurries:** the last 30 s play at 150 beats per minute (before, 132) with a kick on every beat, and a short rising "hurry" cue sounds once at the 30 s mark.

With these, the lobby says how long orders wait in seconds instead of as a multiplier, its floor plan draws the rack, "How to play" shows the rack and has a tip about the last dish of a stack, and the pictures of the kitchens and the title picture were drawn again.

**Decided by the owner:**

- A missed throw goes to a counter.
- Every dish with a Vietnamese name gets the dish word first.
- Orders wait about half as long, instead of the 3 s less first asked for.
- Faster music and also a "hurry" cue.
- The harder tuning stays as built, after seeing what it does to the stages (below).

**Decided for the owner, who may overturn any of these:**

- A chef hit by a car keeps what they hold.
- The arrow is 70% opaque (the "30% transparent" asked for), and shows only for a dish that an open order wants, not for any dish on the menu.
- The rack takes a clean, empty plate or bowl back from a chef's hands, so that hands can always be freed.
- Which kind the rack gives, as above.
- The piles keep their small counts, although the owner said the number need not be shown.
- Twelve kitchens changed by more than one counter: another station moved too.
- The lobby's close-up pictures of the kitchens keep their framing, so most do not show the rack.
- The star model was rewritten. For teams of two to four, 2 stars is a median 34% lower than before and 3 stars 39% lower, for two reasons: the shorter waits, and a model that now takes a team to be slower and plays its matches out.

**What the tuning does:** orders that used to be safe now run out. In the model an average team loses some on the later stages, an average player alone mostly gets no star on 5-5 and 6-4, and several late stages are on a knife edge for one who is a little slower. The scripted solo chef of the tests now has to make every dish with 15% of its wait to spare instead of half. See [known-limitations.md](known-limitations.md), "Gameplay and balance".

**Gate:** not run yet.

Open:

- No person has played or listened to the result.
- What is known and left is in [known-limitations.md](known-limitations.md): "Play notes 1", "Gameplay and balance" and "Graphics and performance".

**Done when:** the seven changes work as the owner asked and the full gate passes.

## Food redesign — every ingredient and dish painted (built)

The owner asked for a redesign of every ingredient and dish so that the food looks better, chosen by them from options. It is built in `packages/game-renderer/src/` (2027-01-01).

**How it was chosen:**

1. Four looks on twelve samples. The owner chose the hand-painted look, with three exceptions: the red onion and the shrimp keep their old models in every state, and the raw egg is a plain glossy "toy" egg.
2. The whole set, 36 ingredient looks and 6 dishes (one per family), shown before and after. The owner accepted all of it.
3. The look built into the game, with the other 31 dishes and the filled breads laid out in the same way. The owner accepted all 31 dishes and all 15 filled breads on 2027-01-01.

**What was built:**

- `paint.ts`, the toolkit of the look: lofted and revolved surfaces with a handmade wobble, colour ramps painted per vertex, crisp marks as ribbons and dabs 1.6 mm above the surface in the same mesh, and one baked "painter's light" per model.
- The painted ingredients and the pieces that the dishes use (`ingredients/painted.ts` and the `paint/` folders of `ingredients/`), with their colours in `style/`.
- Every dish family rebuilt from the painted pieces. A dish is still one food mesh, lit and held inside its plate or bowl, and keeps its draw calls: 2 on a plate, 3 in a bowl. Faces that the camera can never see are dropped.
- 16 files of the old ingredient models and the helpers only they used (about 2,400 lines), about 95 colours of the `FOOD` palette, and `dishes/compose.ts`, `parts.ts` and `soup.ts` were removed.
- The dish tests find a component by its range of triangles instead of an exact vertex colour, because painted food has gradients. A new test holds on the built models that green food is lighter than the Night Market's jade counter.
- The menu pictures were built again (`pnpm pictures:build`).

**What differs from what the owner accepted in step 2.** Both were shown to them in step 3, and they kept both:

- Bánh mì special: the carrot is a heap of pickled shreds that spills from the loaf onto the plate. The accepted tangle showed 59 clear pixels on the order icon, the rule asks for 100, and it now shows 106.
- Chopped herbs on a counter have lighter greens. On the Night Market's jade counter the accepted heap measured 1.29 times the counter's luminance by the rule's formula (1.6 asked); it is now 1.91. The herbs on the two phở dishes keep the accepted tones.

**Measured** on 2027-01-01 (vitest, one PC):

| | Before | As first built | Now |
|---|---|---|---|
| The 37 dishes together, triangles | 108,466 | 124,110 | 101,343 |
| The 59 ingredient looks, triangles | — | 60,501 | about 55,900 |
| Building 156 food models, each once | 2,081 ms | 4,206 ms | 2,248 ms |
| The slowest model to build | 44 ms | about 100 ms (a ramen bowl) | 37 ms |

- The 30 filled breads have 65,110 triangles and the 30 plated breads 75,190. The largest dish is the special ramen (3,421), and the largest food of a filled bread has 2,977. Build times are the least of three fresh kits for each model.
- To fit the budget, forms got fewer segments where the screen does not show them, undersides became plain, and dishes lost the faces that look further down than the camera can see. Before this, the painted food put four frames over 300,000 triangles, up to 317,185.
- All stages pass the frame audit. The busiest frame (3-7 with a fire on every place that can burn) draws 299,784 triangles and 139 calls; 3-6 with fires draws 296,653 and 3-7 without fires 290,348. The most draw calls are still 140.
- The whole kitchens without players, because each crate shows its raw ingredient three times: Starter Kitchen from 78,375 to 80,343 triangles, Night Market from 92,428 to 95,620, Floating Restaurant from 120,569 to 123,950. The test kitchen draws 4 calls instead of 3.
- The renderer's tests pass (89 files, 3,121 tests) and the web app type-checks.

**Gate:** run in pieces on 2027-01-01 on the uncommitted tree, on a busy PC (another game's client open). Passed: eslint, typecheck, prettier; the unit tests (481 files; the title picture's contrast was measured again first); the integration tests (16 files, 378 tests); the production-build tests (3 of 3); and all browser tests but two. Not passed: `match-3p` and `levels-smoke` "starter-kitchen loads and plays with two players". Both were stopped by the test helper's speed guard (202 to 290 ms a frame with software drawing, limit 200), never by an assertion, and both were stopped the same way at the commit before this work on a busy PC. The other five kitchens drew at the same speed as on that day. Run again the same evening with the other game closed (2 to 10 % load): `match-3p` passed at once. The Starter Kitchen test was stopped again, so it ran in turns on a copy of the commit before this work and on this tree, four times each: the old code was stopped four times (201 to 229 ms), the new code three times (210 to 266 ms) and passed once (191 ms). After the first second both draw the Starter Kitchen at the same speed (old 149 to 167 ms, new 146 to 165 ms, two pages at medium). So every test of the gate has passed on this tree, and this one test sits at its limit on this PC with or without the redesign.

Open:

- `levels-smoke` "starter-kitchen loads and plays with two players" measures the first second of a match at about 190 to 270 ms a frame on this PC even when it is idle, against a limit of 200. It passes or not by chance. Nobody has found out why the first second is slower than the rest.
- No person has played with the result.
- What is known and left is in [known-limitations.md](known-limitations.md): "Food models" and "Graphics and performance".

**Done when:** the owner has seen the 31 dishes, the filled breads and the two changes, and the full gate passes.

## Risks

| Risk | Handling |
|---|---|
| Movement feels laggy or rubber-bands | The client and server step movement with the same code at the same fixed 60 Hz, one input per tick, so prediction matches the server up to the wire's rounding, which the 0.05-tile reconciliation threshold absorbs. This is built and unit-tested in Milestone 3, before any gameplay depends on it. |
| The models look like plain boxes | A dedicated model pass in Milestones 4 and 6, with screenshots checked in a real browser. |
| Balance is off for some player count | The balance model in 5.8 gives a starting point. Real tuning needs real players, and is a data-only change. |
| E2E tests of real-time play are flaky | The tiny test level, generous timeouts, assertions on server-confirmed state, not on pixels. |
| Docker Desktop isn't running | Check and start it at the beginning of every session. |
