# Kitchen Chaos Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a complete, playable, online 3D co-op cooking game for 2–4 authenticated players, with 6 recipes, 3 levels, persistent progress and a deployable server.

**Architecture:** A pnpm monorepo. A pure, deterministic simulation (`game-core`) runs on an authoritative Node server at 60 Hz. Browsers send one input per tick and receive snapshots at 20 Hz over Socket.IO, predict their own movement with the same code at the same fixed step, and render with React Three Fiber using procedural Three.js models. Accounts and finished match results are stored in PostgreSQL through Prisma.

**Tech Stack:** TypeScript, React, Vite, Three.js, React Three Fiber, Zustand, Node.js, Express, Socket.IO, PostgreSQL, Prisma, Argon2id (`@node-rs/argon2`), zod, Vitest, Playwright, Docker Compose, ESLint, Prettier.

**Spec:** [`game-design.md`](game-design.md), [`architecture.md`](architecture.md), [`database-schema.md`](database-schema.md), [`network-protocol.md`](network-protocol.md). These four documents are the specification. This plan says in what order to build them.

**How this plan is used:** this is the master plan. It is too large for one step-by-step document, so each milestone gets its own detailed plan (`docs/plans/mN-<name>.md`, with test-first steps and code) written at the start of that milestone from the task list below. The task lists, file paths and interface names here are binding for those plans.

## Global Constraints

- Node 24 or newer, pnpm 12, PostgreSQL 17. Dependency versions are the latest **stable** at install time and are pinned by `pnpm-lock.yaml`. Never install a pre-release, even when npm's `latest` tag points at one: check with `npm view <pkg> version` first. Prisma stays on 7.x (its `latest` tag was an 8.0 release candidate when this was written).
- TypeScript `strict` everywhere, including `noUncheckedIndexedAccess`. No `any` in `game-core`, `game-content` or `shared`.
- `game-core` and `game-content` import no rendering, UI, network, database or Node-only modules (ESLint enforces this).
- The server is authoritative. Clients send inputs only: never positions, item ids, scores or results.
- Never store or log plaintext passwords or session tokens. Never commit secrets: `.env` is git-ignored and `.env.example` holds placeholders.
- No database writes per tick, movement or animation. The only match write is the result transaction at match end.
- Rooms hold 2–4 players. A match needs at least 2 connected players, all ready.
- All content is original. Recipes, levels and ingredients are data in `game-content`; adding one must not need engine changes.
- All visible text goes through i18n (`en` default, `vi`). Dish names stay Vietnamese in both languages.
- The 3D game is rendered with Three.js. No 2D canvas or CSS stand-in for gameplay.
- Out of scope: public matchmaking, voice chat, friends, global leaderboards, ranked play, monetisation, AI chefs, story campaign, map editor, inventories.
- Every task is test-first where it has logic (write the failing test, see it fail, implement, see it pass, commit).
- Each milestone ends with `pnpm check` green, then a push to `origin/main`.

## Commands (defined in Milestone 1)

| Command | Does |
|---|---|
| `pnpm db:up` / `pnpm db:down` | Start or stop the Compose PostgreSQL container. |
| `pnpm db:migrate` | `prisma migrate dev` on the development database. |
| `pnpm dev` | Server on `:3000` (`tsx watch`) and web on `:5173` (Vite, proxying `/api` and `/socket.io` to `:3000`). |
| `pnpm lint` / `pnpm typecheck` / `pnpm test` | ESLint + Prettier check / `tsc --noEmit` in all packages / Vitest unit tests. |
| `pnpm test:integration` | Vitest server tests against the `kitchen_chaos_test` database. |
| `pnpm check` | `lint`, `typecheck`, `test`, `test:integration`. |
| `pnpm e2e` | Playwright, which starts the server and web app in test mode. |
| `pnpm build` / `pnpm start` | Production build (web `dist` + bundled server) / run it on `:3000`. |

## File structure

```
package.json  pnpm-workspace.yaml  tsconfig.base.json  eslint.config.js  .prettierrc
docker-compose.yml  docker-compose.prod.yml  Dockerfile  .env.example
prisma/schema.prisma  prisma/migrations/
docker/postgres-init/01-create-test-db.sql
packages/shared/src/        protocol/{rest,room,match}.ts  validation.ts  constants.ts  index.ts
packages/game-content/src/  ingredients.ts  cookware.ts  stations.ts  recipes.ts  chefs.ts
                            levels/{starter-kitchen,night-market,floating-restaurant,test-kitchen}.ts
                            schema.ts  index.ts
packages/game-core/src/     rng/  level/  physics/  items/  interaction/  processing/  recipes/
                            orders/  scoring/  difficulty/  environment/  match/  snapshot/  index.ts
packages/game-renderer/src/ registry.ts  materials.ts  geometry.ts  chefs/  ingredients/  stations/
                            cookware/  environments/  fx/  animation/  index.ts
apps/server/src/            config/  db/  auth/  profile/  realtime/  rooms/  match/  persistence/
                            app.ts  server.ts
apps/web/src/               app/  screens/  ui/  state/  net/  game/  scene/  audio/  i18n/  main.tsx
tests/integration/          auth.test.ts  rooms.test.ts  match-flow.test.ts  persistence.test.ts
tests/e2e/                  auth.spec.ts  lobby.spec.ts  match-2p.spec.ts  match-3p.spec.ts
                            match-4p.spec.ts  reconnect.spec.ts  persistence.spec.ts  helpers/
docs/                       this file, the four spec documents, deployment.md, plans/
```

## Core interfaces (names used across milestones)

```ts
// packages/game-content
getLevel(id: string): LevelDef
listLevels(): LevelDef[]                     // excludes test-kitchen unless NODE_ENV === "test"
getRecipe(id: string): RecipeDef
getIngredient(id: string): IngredientDef
CHEFS: readonly ChefDef[]

// packages/game-core
createRng(seed: number): Rng
loadLevel(def: LevelDef, playerCount: 2 | 3 | 4): LevelRuntime
selectProfile(def: LevelDef, playerCount: 2 | 3 | 4): DifficultyProfile
stepMovement(body: ChefBody, input: MoveInput, world: CollisionWorld, dt: number): void
createMatch(opts: { matchId: string; level: LevelDef; players: MatchPlayerInit[]; seed: number }): MatchState
queueInput(state: MatchState, slot: number, input: InputMsg): void
tickMatch(state: MatchState, dt: number): GameEvent[]
buildSnapshot(state: MatchState, forSlot: number, full: boolean): Snapshot
buildResult(state: MatchState): MatchResult
isValidPartial(contents: Component[], container: ContainerKind, menu: RecipeDef[]): boolean
matchOrder(dish: Dish, openOrders: Order[]): Order | null

// packages/game-renderer
registry.register(key: string, factory: ModelFactory): void
registry.create(key: string): Object3D | Promise<Object3D>

// apps/server
SessionService: create(userId) → token; resolve(token) → SessionUser | null; revoke(token)
RoomManager: create(user) / join(user, code) / leave(userId) / get(code)
MatchRunner: start(room) / stop()
MatchResultService.save(result: MatchResult, startedAt: Date, endedAt: Date): Promise<SaveOutcome>
```

`InputMsg`, `Snapshot`, `GameEvent`, `MatchResult`, `RoomState` are defined in `network-protocol.md` and live in `packages/shared`.

---

## Milestone 1 — Project foundation

Detailed plan: `docs/plans/m1-foundation.md`.

- [ ] **1.1 Workspace.** Root `package.json` (scripts above, `"packageManager": "pnpm@12.x"`), `pnpm-workspace.yaml`, `tsconfig.base.json`, ESLint flat config with the import-boundary rules, Prettier, `.gitignore`, `.editorconfig`. Check: `pnpm install` and `pnpm lint` pass on an empty tree.
- [ ] **1.2 Packages.** Create `shared`, `game-content`, `game-core`, `game-renderer` with `package.json` (source exports), `tsconfig.json`, an `index.ts`, and one Vitest smoke test each. Check: `pnpm test` and `pnpm typecheck` pass.
- [ ] **1.3 Database.** `docker-compose.yml` with `postgres:17-alpine`, a named volume, a health check and the init script that creates `kitchen_chaos_test`. `prisma/schema.prisma` exactly as in `database-schema.md`, `prisma.config.ts`, the `pg` driver adapter, the generated client folder git-ignored, the first migration including the raw-SQL check constraints, `.env.example`. Check: `pnpm db:up && pnpm db:migrate` succeeds and a test inserts and reads a `User`.
- [ ] **1.4 Server skeleton.** `config/env.ts` (zod), `db/prisma.ts`, `app.ts` with `helmet`, JSON body limit and `GET /api/health`, `server.ts` with HTTP + Socket.IO (msgpack parser, WebSocket transport). Integration test: health returns `{ ok: true }`.
- [ ] **1.5 Web skeleton.** Vite + React + TypeScript app, R3F canvas rendering one lit rounded box, Zustand store, Vite proxy, base theme tokens. Check: `pnpm dev` shows the page, and the browser console has no errors.
- [ ] **1.6 Shared protocol types.** All types and zod schemas from `network-protocol.md` in `packages/shared`, with schema round-trip tests. Check: `pnpm check` green.
- [ ] **1.7** README with local setup. Commit and push.

**Done when:** a fresh clone can run `pnpm install`, `pnpm db:up`, `pnpm db:migrate`, `pnpm dev` and `pnpm check` with no errors.

## Milestone 2 — Account system

Detailed plan: `docs/plans/m2-accounts.md`.

- [ ] **2.1 Validation rules** in `shared/validation.ts` (username, email, password, display name) with table-driven tests for every rule in `network-protocol.md` §1.
- [ ] **2.2 Password hashing** `auth/password.ts`: `hashPassword`, `verifyPassword` (Argon2id, OWASP parameters), plus the dummy verify for unknown users. Tests: a hash is never the plaintext, verify succeeds and fails correctly, the stored format starts with `$argon2id$`.
- [ ] **2.3 Sessions** `auth/sessionService.ts`: create, resolve (sliding expiry), revoke, purge expired. Tests with fake time: an expired session resolves to `null`; only the hash is in the database.
- [ ] **2.4 Auth routes** register, login, logout, me, with the rate limiter and the same-origin check (a request with a foreign `Origin` gets `403`; one arriving through a proxy host passes with `TRUST_PROXY`). Integration tests: register then me; duplicate username (any letter case) and duplicate email return `409`; bad credentials return `401` with one generic message; the 6th failed login returns `429`; the cookie has `HttpOnly` and `SameSite=Lax`; logout invalidates the cookie; an expired session returns `401`.
- [ ] **2.5 Profile and settings routes** (`GET/PATCH /api/profile`, `GET/PUT /api/settings`) with zod validation, including the chef id against `CHEFS`. Integration tests for auth requirement, validation and persistence.
- [ ] **2.6 i18n** `i18n/en.ts`, `i18n/vi.ts` (typed against `en`), `useT()`, a language store that reads `PlayerSettings.language`.
- [ ] **2.7 UI theme and screens.** Game-style components (`Panel`, `Button`, `TextField`, `Toast`), Login, Register and Main menu screens, route guards, the session store. Field errors come from the API error shape.
- [ ] **2.8 E2E** `auth.spec.ts`: register, log out, log in, reload keeps the session, duplicate username error is shown, wrong password error is shown.
- [ ] **2.9** Commit and push.

**Done when:** a user can register, log out, log in, and still be logged in after a server restart.

## Milestone 3 — Multiplayer foundation

Detailed plan: `docs/plans/m3-multiplayer.md`.

- [ ] **3.1 Socket auth.** Handshake middleware (same-origin check, cookie → session), one socket per user, periodic session re-check, per-socket rate limiter. Integration tests: no cookie is refused; a valid cookie connects; a second connection replaces the first; a logged-out session is disconnected.
- [ ] **3.2 Room manager.** `rooms/RoomManager.ts`, `rooms/Room.ts`, `rooms/codes.ts`: create, join, leave, ready, chef, level, host migration, capacity, cleanup timers (injected clock). Unit tests for every rule in `network-protocol.md` §3, including: the 5th player gets `room_full`; start is refused with one player or an unready player; the host leaving promotes the lowest slot; an empty room is deleted after 60 s.
- [ ] **3.3 Room events.** Wire the `room:*` events with payload validation and acks, and broadcast `room:state`. Integration test with 4 socket clients walking through create, join, ready, start.
- [ ] **3.4 Level and physics.** `game-content` level schema and `starter-kitchen` layout. `game-core` `rng/`, `level/` (ASCII parser, validation) and `physics/` (`stepMovement`, circle-vs-tile, soft push, dash). Tests: a chef can't pass a wall, slides along it, can't leave the map; dash distance and cooldown; two chefs don't overlap after pushing; the same inputs give the same positions.
- [ ] **3.5 Match skeleton.** `match/` with phases (countdown, playing, finished), input queue, timer. `snapshot/` with keyframes and deltas. Server `MatchRunner` (fixed timestep with an injected clock) and the `match:*` events. Tests: tick count over simulated time is exact; one input moves a chef by exactly one tick; an old `seq` is ignored; a non-member's input is ignored; with an empty queue the last move repeats, and after 250 ms without input the chef stops; a burst is caught up at 2 inputs per tick; sending inputs at twice the tick rate does not move a chef faster (input budget).
- [ ] **3.6 Client networking.** Socket client, room store, a fixed 60 Hz input and prediction step (accumulator) with key bindings, prediction buffer, reconciliation, render blending between steps, remote interpolation, a zero input on window blur. Unit tests: a client and a headless server fed the same inputs reach the identical position (no correction needed); replay after a forced server correction gives the server's position; interpolation gives the midpoint between two snapshots.
- [ ] **3.7 Lobby and blockout scene.** Lobby screen (code, copy, 4 slots, ready, host crown, map picker, start). Game screen with an orthographic camera, a blockout kitchen from the level grid, and capsule chefs moving in sync.
- [ ] **3.8 Reconnect.** Slot hold, server-driven rejoin on connection (the server finds the user's slot; the client stores no room code), the Reconnecting overlay, routing by the room phase received. Integration tests: a client drops mid-match, connects again, and receives `room:state` and a keyframe with its old slot without asking; the same works from a brand-new socket (a page reload); a user with no slot gets nothing.
- [ ] **3.9 E2E** `lobby.spec.ts`: two contexts create and join by code, both ready, the host starts, each sees the other's chef move. A third account can't join the running match.
- [ ] **3.10** Commit and push.

**Done when:** 2–4 logged-in players in separate browsers can meet in a room and see each other move smoothly.

## Milestone 4 — Playable kitchen

Detailed plan: `docs/plans/m4-playable-kitchen.md`.

- [ ] **4.1 Content for one recipe.** Ingredient, cookware, station and recipe schemas in `game-content/schema.ts`. Data for rice, egg, carrot, onion, the pot, pan, plate, and **Fried rice**. Schema tests. Until Milestone 5, the Starter Kitchen's menu is Fried rice only, and its Bánh mì crates and grills are present but unused.
- [ ] **4.2 Items.** `items/` with the single-location invariant and atomic moves. Property-style test: after any random sequence of valid moves, every item has exactly one location and no id appears twice.
- [ ] **4.3 Interaction.** `interaction/` targeting and the E rules table from `game-design.md` §5 (crates, pick up, put down, floor drop, add to cookware, add to plate, pour cookware into plate, trash). One test per table row, plus rejected cases (out of range, wrong facing).
- [ ] **4.4 Processing.** `processing/` chopping with Space (progress kept when leaving), the heat tick for pot and pan, the burn timer and warning. Tests: chopping takes its exact duration; a pot cooks with no player nearby; food burns 8 s after cooking finishes; the warning event fires at 4 s; in a pot with two ingredients each cooks on its own clock, the burn timer starts only when both are cooked, and adding a raw one resets it; a pot can't be poured until everything in it is cooked.
- [ ] **4.5 Recipes, orders, scoring.** `recipes/`, `orders/`, `scoring/`, `difficulty/`. Tests: partial validity; exact dish match; the oldest matching order is filled; wrong dish is rejected; expiry penalty; tip tiers; combo rise and reset; star thresholds; an order never spawns above `maxActiveOrders`.
- [ ] **4.6 Plates.** Plate stack, serving window, the dirty stack at the dirty return after 7 s, carrying it to the sink, washing, and washed dishes returning to their stack. Tests: the full cycle; and at every tick of a long random match, clean + in use + waiting to return + dirty + in the sink equals the starting plate count.
- [ ] **4.7 Simultaneous actions.** Tests: two players take the same item in one tick and exactly one gets it; two players put items on one counter and one is rejected; no item is duplicated or lost.
- [ ] **4.8 Renderer.** `registry.ts`, `materials.ts`, `geometry.ts`, and generators for the 6 chefs, the Starter Kitchen stations, the pot, pan, plate and the four ingredients in every state. Tests: every model key used by the Starter Kitchen content resolves, and each model's bounding box fits its tile.
- [ ] **4.9 Scene and HUD.** `KitchenScene`, `StationView`, `ItemView`, `Chef` (carry pose), target highlight and prompts, progress rings, the order queue, score, combo, timer, connection badge, and the 3-2-1 countdown.
- [ ] **4.10 Results.** `match:end` handling, Results screen, restart and back to lobby.
- [ ] **4.11 Test kitchen and E2E.** A tiny `test-kitchen` level (test mode only) and the `window.__kcDebug` read-only hook. `match-2p.spec.ts`, `match-3p.spec.ts`, `match-4p.spec.ts`: real accounts in separate contexts complete an order by key presses and the score rises on every screen; the match ends and shows results; restart works.
- [ ] **4.12** Manual playtest in two browser windows, with screenshots of the kitchen checked in a real browser. Commit and push.

**Done when:** 2, 3 and 4 real players can finish a whole match of Fried rice in the Starter Kitchen.

## Milestone 5 — Content expansion

Detailed plan: `docs/plans/m5-content.md`.

- [ ] **5.1 All ingredients and recipes** from `game-design.md` §3 and §6 as data. A test builds each recipe step by step in a headless match and serves it.
- [ ] **5.2 Remaining stations.** Grill, steamer, empty stove with movable cookware, bowl stack, trash rules for containers. Tests per station.
- [ ] **5.3 Throwing.** Flight, catch, landing on stations, floor and water. Tests for each landing case and for the rule that containers can't be thrown.
- [ ] **5.4 Fire.** Ignition, spread, blocked stations, the extinguisher. Tests with fixed seeds, including: fire never reaches a station type that can't burn; an item can always be taken off a burning station; the extinguisher can always be reached.
- [ ] **5.5 Environment mechanics.** `environment/` plug-in interface and the gangplank (timer, walkability, push-off). Tests, including: equipment that falls in water returns to its home station after 3 s, and an ingredient is lost.
- [ ] **5.6 Levels.** Night Market and Floating Restaurant layouts and menus. Content tests for every level: the grid parses; 4 spawns exist and are on floor; every floor tile is reachable from some spawn even with the gangplank retracted (so each deck of the Floating Restaurant has its own spawns, also at 2 players); **every menu recipe is completable** with the level's crates and stations; all profiles (2, 3, 4) exist.
- [ ] **5.7 Difficulty profiles** for all three levels and player counts, with `extraStations`. Test: 2, 3 and 4 players get different, expected values.
- [ ] **5.8 Balance model.** A script (`packages/game-core/scripts/balance.ts`) estimates, for each level and player count, how many orders a team can finish: per recipe it adds the hands-on time (chopping, washing), the waiting time (cooking), and a walking estimate from the level's real path distances between the stations used, then applies the station bottlenecks and the order rate. Set the star thresholds from it so an average team earns 1–2 stars and a fast team 3. Record the numbers and assumptions in `docs/balance.md`. This is an estimate, not a playtest: no bot plays the game (AI chefs are out of scope), so the thresholds stay easy-to-edit data and are expected to be tuned after real sessions with friends.
- [ ] **5.9 Models and UI** for all new ingredients, states, stations, the two new environments, recipe icons, and the map picker's difficulty panel.
- [ ] **5.10** E2E smoke test loads each level with 2 players. Commit and push.

**Done when:** all six recipes can be cooked and served, and all three maps are playable by 2–4 players.

## Milestone 6 — Visual and audio polish

Detailed plan: `docs/plans/m6-polish.md`.

- [ ] **6.1 Models.** Rounded detail pass on chefs, ingredients, stations and environment dressing (stalls, lanterns, water shader). Shared geometry, instancing for repeated parts.
- [ ] **6.2 Animation.** `animation/` rig driven by player flags: idle, walk, run, dash, pick up, carry, chop, cook, throw, serve.
- [ ] **6.3 Effects.** `fx/` particle pools: steam, fry spatter, chop flecks, smoke and flames, extinguisher spray, confetti, score pop-ups, countdown.
- [ ] **6.4 Lighting and quality.** Warm key light, soft shadows, N8AO on High, and the Low/Medium/High settings.
- [ ] **6.5 Audio.** `audio/engine.ts`, the SFX synths listed in `game-design.md` §12, the music sequencer, volume buses, unlock on first gesture. Events from `match:events` trigger sounds.
- [ ] **6.6 Settings screen and overlay.** Volumes, quality, key rebinding (with conflict detection), fullscreen, language. Saved to `PlayerSettings`. The in-match overlay doesn't pause the match (test: the timer still runs while it is open).
- [ ] **6.7 How to play** screen with the controls and the cooking loop, in both languages.
- [ ] **6.8 UI polish.** Display font, transitions, responsive layout down to 1280 × 720, focus states, the Vietnamese pass.
- [ ] **6.9** Performance check on this PC with a 4-player match on each level: record frame times at Low, Medium and High, and fix anything that keeps Medium under 60 fps. Screenshots of every screen and level checked in a real browser. Commit and push.

**Done when:** the game looks and sounds coherent, and every setting works and is saved.

## Milestone 7 — Progress persistence

Detailed plan: `docs/plans/m7-progress.md`.

- [ ] **7.1 MatchResultService.** The transaction from `database-schema.md` §5. Integration tests: one save writes all four tables; a second save of the same match id changes nothing; a failure in the middle leaves no partial rows; `personalBest` and the `totalStars` difference are right.
- [ ] **7.2 Wiring.** The room saves on match end with retry and backoff, and emits `match:saved`. Per-player stats are collected in `game-core`.
- [ ] **7.3 History and profile API.** `GET /api/matches` (cursor paging), the profile with level progress. Integration tests, including that a user can't read another user's history.
- [ ] **7.4 Screens.** Profile (stats, best score and stars per level, chef and display name editing), Match history, the personal-best badge and "saving…" state on Results.
- [ ] **7.5 E2E** `persistence.spec.ts`: play a match, see it in history and on the profile for every player, restart the server, and it is still there. A second, better match updates the best score.
- [ ] **7.6** Commit and push.

**Done when:** match results, best scores and stars survive a server restart and show on the profile.

## Milestone 8 — Testing and deployment

Detailed plan: `docs/plans/m8-release.md`.

- [ ] **8.1 Test matrix.** Fill any gap against the table below, then run everything.
- [ ] **8.2 Bug pass.** Fix every critical or gameplay-blocking bug found. List the rest in `docs/known-limitations.md`, together with the known design limits: single server process, rooms lost on restart, no email verification or password reset, star thresholds not yet tuned by real play.
- [ ] **8.3 Production build.** `Dockerfile` (multi-stage; Express serves the built web app), `docker-compose.prod.yml` (app + postgres, migrations on start), secure cookie and `trust proxy` settings, `.env.example` completed.
- [ ] **8.4 Deployment docs.** `docs/deployment.md`: local development, environment variables, migrations, production build, running with Compose, HTTPS and WebSocket setup behind a reverse proxy (Caddy example), hosting from this PC with a Cloudflare quick tunnel, and how to invite friends.
- [ ] **8.5 Production check.** Build the image, run it, connect through a quick tunnel from a second browser profile, and confirm login, cookies and WebSockets work over HTTPS. Report exactly what was and wasn't verified.
- [ ] **8.6 Final report.** README with project structure, the database schema, test results, known limitations and next steps. Commit and push.

**Done when:** every item in the spec's definition of done is met, and the docs let someone else run and host the game.

### Required test coverage → where it lives

| Area | Cases | File |
|---|---|---|
| Authentication | register, login, logout, duplicates, invalid credentials, session expiry | `tests/integration/auth.test.ts`, `tests/e2e/auth.spec.ts` |
| | unauthorized room access | `tests/integration/rooms.test.ts` |
| Multiplayer | create, join, capacity, readiness, host departure, cleanup | `apps/server/src/rooms/*.test.ts`, `tests/integration/rooms.test.ts` |
| | 2, 3 and 4 player matches, synchronized movement | `tests/e2e/match-{2,3,4}p.spec.ts` |
| | simultaneous interactions | `packages/game-core/src/interaction/*.test.ts`, `tests/integration/match-flow.test.ts` |
| | disconnect and reconnect, restart | `tests/integration/match-flow.test.ts`, `tests/e2e/reconnect.spec.ts` |
| Gameplay | pickup, placement, chopping, cooking, burning, assembly, deliveries, expiry, scoring, difficulty, timer, level loading | `packages/game-core/src/**/*.test.ts`, `packages/game-content/src/**/*.test.ts` |
| Persistence | accounts, profile, history, best scores, stars, duplicate result prevention | `tests/integration/persistence.test.ts`, `tests/e2e/persistence.spec.ts` |

## Risks

| Risk | Handling |
|---|---|
| Movement feels laggy or rubber-bands | The client and server step movement with the same code at the same fixed 60 Hz, one input per tick, so prediction is exact by design. This is built and unit-tested in Milestone 3, before any gameplay depends on it. |
| The models look like plain boxes | A dedicated model pass in Milestones 4 and 6, with screenshots checked in a real browser. |
| Balance is off for some player count | The balance model in 5.8 gives a starting point. Real tuning needs real players, and is a data-only change. |
| E2E tests of real-time play are flaky | The tiny test level, generous timeouts, assertions on server-confirmed state, not on pixels. |
| Docker Desktop isn't running | Check and start it at the beginning of every session. |
