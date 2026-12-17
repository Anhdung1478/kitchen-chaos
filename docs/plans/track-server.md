# Server Plan

**Goal:** Build the authoritative Node server: accounts and sessions, profile, settings and history routes, cookie-authenticated Socket.IO, in-memory rooms, the fixed-timestep match loop around `@kc/game-core`, server-driven rejoin, and the idempotent match-result transaction. Every security rule and room rule gets a test.
**Owns:** `apps/server/**`, `tests/integration/**`, `packages/shared/src/validation.ts` and `validation.test.ts`, and, by ruling D-2, all of `packages/shared/src/**` after the foundation (Task 1 wrote the request schemas in `protocol/rest.ts`; the orchestrator's shared protocol update adds `room:none` and `MatchResult.players[].chefId`).
**Spec:** `architecture.md` §4 (all of it) and §7; `network-protocol.md` §1, §2, §3, §4 ("Client → server", "How the server consumes inputs", "Server-side input checks", the server → client events and timing table), §6; `database-schema.md` §5 (all) and §4; `implementation-plan.md` tasks 2.1–2.5, 3.1–3.3, server half of 3.5 and 3.8, 7.1–7.3, and the server rows of "Required test coverage". Cross-package names and the snapshot/tick rules follow `docs/plans/contracts.md` §1, §2.5, §3.12–§3.15, §4.2, §5.2, §5.10.

## Dependencies

Every package this track needs is already installed (commit 80bf54e): in `@kc/server` `@node-rs/argon2` 2.2.2, `cookie` 2.0.2 (exports `parseCookie`, `stringifySetCookie`), `express` 5.3.0, `socket.io` 4.8.4, `socket.io-msgpack-parser` 3.0.2, `helmet` 9.0.0, `zod` 4.6.7, `@prisma/client` and `@prisma/adapter-pg` 7.10.1, `pg` 8.23.1, `@kc/shared`, `@kc/game-content`, `@kc/game-core`; dev `socket.io-client` 4.8.4, `supertest` 7.3.2, `@types/supertest` 7.2.1, `@types/express` 5.0.6, `tsx`. The root has `socket.io-client`, `socket.io-msgpack-parser`, `supertest` and `@types/supertest` for `tests/integration/`. TypeScript is 6.0.3. Never install, update or remove a package and never edit a `package.json` or root configuration; if something is missing, stop and report it. This track writes its own rate limiter (no `express-rate-limit`) so that time can be injected.

## Needs from other tracks

From the foundation (complete; see "Facts from the built code" below for the exact names):
- `apps/server` is `@kc/server` with a `typecheck` script; its unit tests run as the Vitest project `@kc/server`.
- The Prisma schema `prisma/schema.prisma` and its first migration match `database-schema.md` §2–§3. The generated client is `apps/server/src/generated/prisma/client.ts` (exports `PrismaClient` and the `Prisma` namespace, including `Prisma.TransactionIsolationLevel.Serializable` and `Prisma.PrismaClientKnownRequestError`). Server code imports the client type from `apps/server/src/db/prisma.ts` (`createPrismaClient`, `type PrismaClient`).
- `vitest.integration.config.ts` runs `tests/integration/**/*.test.ts` against the migrated `kitchen_chaos_test` database (`DATABASE_URL` inside the workers, `NODE_ENV=test`), one file at a time (`fileParallelism: false`), with `tests/integration/global-setup.ts` applying migrations first.
- `@kc/shared` exports everything in `packages/shared/src/{constants,validation}.ts` and `protocol/{rest,room,match}.ts` from its `index.ts`, plus the combined `ClientToServerEvents` and `ServerToClientEvents` maps. This track's Task 1 wrote `validation.ts` and the request schemas in `protocol/rest.ts`.

From `contracts.md` §1 (in `@kc/shared`, built): `DifficultyProfile`, `PlayerMatchStats` (`ordersDelivered`, `itemsChopped`, `itemsCooked`, `dishesWashed`, `itemsThrown`), `PLAYER_FLAG` (`connected` = bit 5), and the constants `TICK_RATE` (60), `SNAPSHOT_EVERY_TICKS` (3), `KEYFRAME_EVERY_TICKS` (300), `COUNTDOWN_SECONDS` (3).

From the content track (`track-content.md`; `contracts.md` §2.5; built, content Task 7). Used only in Task 20; earlier tasks use the static catalog of Task 3: `getLevel(id): LevelDef`, `hasLevel(id)`, `listLevels(opts?: { includeTest?: boolean }): LevelDef[]` (`test-kitchen` only with `includeTest: true`, decision O-6), `isChefId(id)`, `CHEFS`, and the `test-kitchen` level (8×6, menu `["ramen"]`, `durationSeconds: 60`). `LevelDef.durationSeconds` is the match length.

From the core track (`track-core.md`; `contracts.md` §3.12–§3.15, §4.2, §5.2, §5.10). Used only through the adapter in Task 20, which waits for core Task 26 (the public surface, `contracts.md` §3.14):
- `createMatch`, `queueInput`, `tickMatch`, `buildSnapshot`, `commitSnapshot`, `setPlayerConnected`, `removePlayer`, `buildResult`, `TICK_DT`, and the types `MatchState` (read-only fields `phase`, `tick`, `startsAtTick`, `endsAtTick`, `profile`, `players`), `MatchPlayerInit` and `Slot`.
- Behaviour the server relies on: `createMatch` is tick 0, `countdown 3/2/1` at ticks 1/61/121, play starts at `startsAtTick` = 181 and the player step runs in that tick (O-18), but because `queueInput` refuses inputs during the countdown, the first real input is accepted after tick 181 and applied in tick 182; at `endsAtTick` the phase becomes `finished` and nothing else runs; once finished `tickMatch` returns `[]` and the tick no longer advances; `setPlayerConnected` and `removePlayer` queue the `playerLeft`/`playerBack` events, which the next `tickMatch` returns (so the server never emits those two events itself), and `setPlayerConnected` does nothing when the flag does not change; on disconnect core sets `lastQueuedSeq = ackSeq`, so a rejoining client resumes at `ack + 1`; `queueInput` ignores every input unless the phase is `playing` and enforces presence, connection, `seq` order, finiteness and the input budget (§5.2), and `tickMatch` applies the queue rules of `network-protocol.md` §4 (one input per tick, repeat on empty, stop after 15 ticks, catch-up, drop beyond 12); snapshots list **present** players only (core gap G12, ruled); `buildResult` includes removed players, each as `{ userId, slot, chefId, stats }` (D-1).
- The snapshot rhythm of `contracts.md` §3.15 last paragraph and §4.2: after a tick with `tick % 3 === 0` or the finishing tick, build one snapshot per connected player (`full` when `tick % 300 === 0` or finishing), then `commitSnapshot` once; rejoin and resync keyframes are built without a commit. The server's `MatchRunner` (Task 14) owns this rhythm; the engine never decides when a keyframe is sent.

From the orchestrator's shared protocol update (dispatched separately, before Task 12; contracts.md §1.7): the server → client event `room:none` `{}` in `RoomServerEvents` and `roomServerPayloadSchemas` (ruling), and `MatchResult.players[]` gaining `chefId: string` (`MatchResultSchema` adds `chefId: chefIdSchema`; ruling D-1). Tasks 12, 14, 15, 16 and 17 rely on both.

## Schedule: parallel groups and shared files

Tasks 1–5 are built. The orchestrator runs up to four server tasks at once. A stage starts when every task it depends on is done; tasks in one stage never edit the same file.

| Stage | Tasks | Notes |
|---|---|---|
| 1 | 6, 10, 14 | Sessions; Room; engine port and `MatchRunner` |
| 2 | 7, 11 | Auth service; `RoomManager` |
| 3 | 8, 17 | Auth routes; `MatchResultService` |
| 4 | 9, 12 | Profile and settings; socket auth |
| 5 | 13 | Room events |
| 6 | 15, 19 | Match coordination; match history |
| 7 | 16 | Disconnect, rejoin, `room:none` |
| 8 | 18 | Saving on match end |
| 9 | 20 | Real engine and content catalog, short test matches, entry-point hardening |

Files edited by more than one task (every other file has one owner):

| File | Built by | Later edited by |
|---|---|---|
| `apps/server/src/services.ts` | 3, 5 | 6, 7, 9, 13, 17, 19 |
| `apps/server/src/bootstrap.ts` | 3, 5 | 6, 12 |
| `apps/server/src/app.ts` | 3, 5 | 8, 9, 19 |
| `apps/server/src/deps.ts` | 3 | 14 |
| `apps/server/src/server.ts` | 3 | 14, 20 |
| `apps/server/src/testing/deps.ts` | 3 | 14, 20 |
| `apps/server/src/config/env.ts`, `env.test.ts` | 3 | 20 |
| `apps/server/src/content/catalog.ts`, `catalog.test.ts` | 3 | 20 |
| `tests/integration/helpers/testServer.ts` | 3 | 14, 20 |
| `tests/integration/database.test.ts` | foundation | 6 |
| `apps/server/src/realtime/socketServer.ts` | 12 | 13, 15, 16, 18 |
| `apps/server/src/realtime/roomHandlers.ts` | 13 | 16 |
| `apps/server/src/realtime/presence.ts` | 16 | 18 |
| `apps/server/src/match/MatchCoordinator.ts`, `MatchCoordinator.test.ts` | 15 | 16 |
| `apps/server/src/profile/routes.ts` | 9 | 19 |
| `tests/integration/auth.test.ts` | 7 | 8 |
| `tests/integration/persistence.test.ts` | 9 | 19 |
| `tests/integration/match-flow.test.ts` | 15 | 16, 18, 20 |

Task 17 depends only on Task 3 in substance, but it edits `services.ts`, so it runs after Task 7 (stage 3).

## Global Constraints

- **Time is injected.** Every module that reads the time or schedules work receives a `Clock` (`apps/server/src/time/clock.ts`, Task 2). Production passes `systemClock`; tests pass `ManualClock` and move time with `advance(ms)` / `advanceAsync(ms)`. No file under `apps/server/src` except `time/clock.ts` and `time/manualClock.ts` may call `Date.now()`, `new Date()` with no argument, `performance.now()`, or the global `setTimeout`/`setInterval`/`setImmediate`; a guard test (Task 2) fails the build if one does. Database timestamps the server writes (`expiresAt`, `lastUsedAt`, `startedAt`, `endedAt`) come from `new Date(clock.now())`. No code or test may rely on the order in which an interval and a timeout due at the same instant fire (ruling on Task 2).
- **Every timer is cleared on `close()`.** `RunningServer.close()` must leave `ManualClock.pendingTimers()` at 0. Task 5 (built) added `Services.disposers` and `disposeServices`: `close()` runs every disposer after Socket.IO has disconnected the sockets. Every task that starts a timer, interval or loop pushes its stop function onto `services.disposers` (Task 6: the session purge; Task 12: `realtime.close()`, which Tasks 13, 15 and 18 extend to stop rooms, runners and save retries), and tests that `pendingTimers()` is 0 after `close()`.
- **Randomness is injected** through `RandomSource` (`apps/server/src/util/random.ts`, Task 2) for room codes, match ids and seeds. Session tokens always use `RandomSource.bytes`, which is `crypto.randomBytes` in every implementation.
- **No module-level state.** Services are classes or factories that take their dependencies as constructor arguments. `createApp(deps, services)` and `startServer(deps)` build everything; tests build a fresh server per test.
- **Rooms and matches are pure first.** `Room`, `RoomManager`, `MatchRunner`, `MatchCoordinator`, `ResultSaver` import nothing from `socket.io`, `express` or Prisma; the Socket.IO layer in `realtime/` is a thin adapter on top.
- **The simulation is a port.** The server talks to `@kc/game-core` only through `MatchEngine` (`apps/server/src/match/engine.ts`, Task 14). `FakeEngine` implements it for every test before Task 20; Task 20 adds the real adapter.
- **Every server-only number lives in `apps/server/src/config/limits.ts`** (Task 2). Code reads `LIMITS.<name>`; tests import the same constants. Tick and snapshot rates come from `@kc/shared` (`TICK_RATE`, `SNAPSHOT_EVERY_TICKS`, `KEYFRAME_EVERY_TICKS`) and are never redefined here.
- **Validation:** every HTTP body and query and every socket payload is parsed with its zod schema from `@kc/shared` before use; the server defines no second schema for a payload. The HTTP request schemas in `protocol/rest.ts` are strict (unknown keys are rejected). The socket payload schemas in `protocol/room.ts` and `protocol/match.ts` are plain `z.object` (unknown keys are stripped, not rejected); a missing payload fails them, so clients always send `{}` for the empty ones. HTTP failures return `400 validation` with `fields`; socket failures ack `invalid_payload` and count toward the abuse limit (20 invalid messages in 10 s are allowed; the 21st disconnects the socket, ruling).
- **Errors:** every HTTP error body is the shared `ApiError` shape `{ "error": { "code", "message", "fields"? } }`, built by `apps/server/src/http/errors.ts` (`ApiError` class, `parseOrThrow`). HTTP error codes come from the shared `API_ERROR_CODES`. Socket acks use the shared `AckResponse<T>`: `{ ok: true, ... }` or `Err` `{ ok: false, code: SocketErrorCode }`.
- **Secrets:** never log or return a password, a password hash, a session token or a token hash. `user` objects in responses are exactly the shared `UserDto` `{ id, username, displayName, chefId }`. Loggers are injected (`Logger`); tests use `silentLogger`, so test output stays clean.
- **Shared names.** Use the names `@kc/shared` really exports (listed under "Facts from the built code"); never redefine a shared constant, type or schema in the server.
- **Express 5 facts (verified):** an async handler's rejection reaches the error middleware; `req.body` is `undefined` when no JSON body was sent; `req.query` is read-only (parse it into a local); `req.host` includes the port, and with `trust proxy` it is taken from the first `X-Forwarded-Host` value; route wildcards must be named (`/*splat`), so the API 404 is `app.use("/api", notFound)`.
- **Prisma errors:** detect a unique violation with `code === "P2002"` and a serialization failure with `code === "P2034"` or a Postgres `40001` anywhere in the error chain. Never read `meta.target` to find which column collided (driver adapters report it differently); re-query instead.
- **Test commands** (run from the repository root): unit tests with `pnpm exec vitest run --project @kc/server [path]` (`--project @kc/shared` for shared files); integration tests with `pnpm exec vitest run --config vitest.integration.config.ts [path]`. Type checks: `pnpm --filter @kc/server typecheck` for `apps/server`, and `pnpm exec tsc --noEmit -p tsconfig.json` for `tests/integration/**`. Lint: `pnpm exec eslint <your files>` and `pnpm exec prettier --check <your files>`. A whole-repo `pnpm check` can fail because of other tracks' work in progress; only Task 20 requires it. Unit tests never touch the database or open a port, except `apps/server/src/realtime/*.test.ts` and `bootstrap.test.ts`, which may listen on port 0. Unit tests that need `ServerDeps` use `createUnitTestDeps()` from `apps/server/src/testing/deps.ts`.
- **Integration tests:** each file calls `resetDatabase(prisma)` in `beforeEach` and starts its own server with `startTestServer()` (Task 3) on port 0 with a `ManualClock`; `afterAll` calls `server.close()` and then `server.prisma.$disconnect()`. Integration test files import shared code by relative path (`../../packages/shared/src`), because the root has no `@kc/shared` link, and server code by relative path (`../../apps/server/src/...`). Because the clock only moves when the test moves it, tests that send more than 10 lobby requests or 90 inputs from one socket advance the clock 1 s between bursts.
- **Short matches in tests.** The `FakeEngine` (Task 14) takes `playTicks`, so integration tests of the results flow choose their own match length. The real `test-kitchen` level lasts 60 s; for a test that needs a shorter real match, Task 20 adds `GameCoreEngine({ matchSecondsOverride })` and the environment variable `KC_TEST_MATCH_SECONDS`, which `loadConfig` accepts only when `NODE_ENV=test` and refuses in every other mode, so production cannot reach it.
- TypeScript `strict`, `noUncheckedIndexedAccess`, no `any`, named exports only. Relative imports in `apps/server/src` are extensionless (`./deps`, `../config/limits`), as in `app.ts` and `bootstrap.ts`. When a parameter that carries an `eslint-disable … no-unused-vars` comment (Task 3: `createApp`'s `_services`, `createServices`' `_deps`) or the `no-empty-object-type` comment on `Services` becomes used, rename it and delete the comment.
- Each task ends with one commit of only its own files (`git add <paths>`, then `git commit … -- <paths>`). Commit messages carry no trailer.
- Never `git push`. Never install packages, edit configuration, or stop a process you did not start.

## New ids

Registered already (shared `API_ERROR_CODES`, Task 3) or to register (they become `error.<code>` i18n keys for the web track):
- HTTP error codes not in `network-protocol.md`, now in the shared `API_ERROR_CODES`: `forbidden_origin` (403), `payload_too_large` (413), `not_found` (404), `internal_error` (500). `too_many_attempts` is also used for the registration limit (the spec names only the status).
- Socket handshake refusal for a failed same-origin check: `forbidden_origin` (a missing or bad session stays `unauthorized`).
- Field error codes used in `fields`: the shared `FIELD_ERROR_CODES` (`required`, `invalid`, `too_short`, `too_long`, `invalid_chars`, `invalid_format`, `same_as_username`, `too_common`), plus `username_taken`, `email_taken`.
- `room:closed` reasons: `idle` (the only one a connected client can receive).
- Server → client event `room:none` with payload `{}` (ruling): sent on connect when the user holds no room slot (Task 16); in `@kc/shared` through the orchestrator's shared protocol update.
- Environment variable `KC_TEST_MATCH_SECONDS` (Task 20): test mode only.

## Facts from the built code

Tasks 1–5 and the foundation are built. Later tasks use exactly these names (read the files when in doubt; they win over this list).

- **`@kc/shared` field rules** (`packages/shared/src/validation.ts`): `USERNAME_MIN_LENGTH` 3, `USERNAME_MAX_LENGTH` 20, `EMAIL_MAX_LENGTH` 254, `PASSWORD_MIN_LENGTH` 8, `PASSWORD_MAX_LENGTH` 128, `DISPLAY_NAME_MIN_LENGTH` 2, `DISPLAY_NAME_MAX_LENGTH` 24, `CHEF_ID_MAX_LENGTH` 32, `LEVEL_ID_MAX_LENGTH` 48, `LOGIN_FIELD_MAX` 254, `FIELD_ERROR_CODES`, `type FieldErrorCode`, `COMMON_PASSWORDS`, `checkUsername`, `normalizeEmail`, `checkEmail`, `checkPassword(password, username)`, `normalizeDisplayName`, `checkDisplayName`, `usernameSchema`, `emailSchema` (outputs the normalised email), `displayNameSchema` (outputs the trimmed name), `chefIdSchema`, `levelIdSchema` (lowercase letters, digits, dashes), `roomCodeSchema` (trims and uppercases, then 6 alphabet characters), `uuidSchema`, `issuesToFieldErrors(issues)`.
- **`@kc/shared` constants** (`constants.ts`): `TICK_RATE`, `SNAPSHOT_EVERY_TICKS`, `KEYFRAME_EVERY_TICKS`, `COUNTDOWN_SECONDS`, the `INPUT_*` queue constants, `POSITION_SCALE`, `MIN_PLAYERS` 2, `MAX_PLAYERS` 4, `ROOM_CODE_LENGTH` 6, `ROOM_CODE_ALPHABET` `"ABCDEFGHJKLMNPQRSTUVWXYZ23456789"`, `SESSION_COOKIE_NAME` `"kc_session"`, and the room timer seconds. Server-only numbers stay in `LIMITS`.
- **`@kc/shared` REST** (`protocol/rest.ts`): `API_ERROR_CODES`, `type KnownApiErrorCode`, `interface ApiError` (the body; the server imports it as `type ApiError as ApiErrorBody`), `UserDto` `{ id, username, displayName, chefId }`, `UserResponse` `{ user }`, `RegisterRequest` + `RegisterRequestSchema` (strict; runs `checkPassword` at path `["password"]`), `LoginRequest` + `LoginRequestSchema` (strict; identifier trimmed, both 1–254), `ProfileDto` `{ userId, username, displayName, chefId, matchesPlayed, ordersCompleted, ordersFailed, totalScore, bestScore, totalStars }`, `LevelProgressDto` `{ levelId, bestScore, bestStars: Stars, matchesCompleted }`, `ProfileResponse` `{ profile, levelProgress }`, `UpdateProfileRequest` + `UpdateProfileRequestSchema` (strict; `{}` gives a `required` issue at path `[]`), `UpdateProfileResponse` `{ profile }`, `KEY_ACTIONS` + `type KeyAction`, `LANGUAGES`, `GRAPHICS_QUALITIES`, `SettingsDto` `{ audio: { master, music, sfx }, graphics: { quality }, keyBindings: Partial<Record<KeyAction, string[]>>, language }` (each binding is an array of one or two `KeyboardEvent.code` values, ruling), `SettingsDtoSchema` (strict; typed `z.ZodType<SettingsDto>`, so it has no `.shape`), `DEFAULT_SETTINGS`, `UpdateSettingsRequestSchema` (= `SettingsDtoSchema`), `SettingsResponse` `{ settings }`, `MATCH_HISTORY_DEFAULT_LIMIT` 20, `MATCH_HISTORY_MAX_LIMIT` 50, `MatchHistoryQuery` + `MatchHistoryQuerySchema` (strict; `cursor` 1–200 chars, `limit` coerced 1–50, default 20), `MatchHistoryEntry`, `MatchHistoryResponse` `{ matches, nextCursor }`, `HealthResponse`.
- **`@kc/shared` rooms** (`protocol/room.ts`): `SOCKET_ERROR_CODES` + `type SocketErrorCode`, `Ok<T>`, `Err`, `AckResponse<T>`, `Ack<T>`, `ROOM_PHASES`, `RoomPhase`, `RoomPlayer`, `RoomState`, `EmptyPayload` + `EmptyPayloadSchema`, `RoomJoinPayload(Schema)`, `RoomSetReadyPayload(Schema)`, `RoomSetChefPayload(Schema)`, `RoomSetLevelPayload(Schema)`, `RoomResult` (the ack body `{ room }` — not a server result type), `RoomResyncResult` `{ room, keyframe? }`, `RoomClosed` `{ reason }`, `RoomClientEvents`, `RoomServerEvents` (with `room:none` once the shared protocol update lands), `roomClientPayloadSchemas`, `roomServerPayloadSchemas`.
- **`@kc/shared` match** (`protocol/match.ts`): `PLAYER_FLAG`, `Stars`, `DifficultyProfile`, `PlayerSnap`, `ItemSnap`, `StationSnap`, `OrderSnap`, `EnvSnap`, `Snapshot`, `MatchStartPlayer`, `MatchStart` (`playerCount: 2 | 3 | 4`), `GameEvent`, `PlayerMatchStats`, `MatchResult` (`players: { userId, slot, chefId, stats }[]` once the shared protocol update lands, ruling D-1), `MatchSaved` `{ matchId, personalBests }`, `InputMsg` + `InputMsgSchema`, `MatchServerEvents`, `MatchClientEvents`, `matchServerPayloadSchemas`, `matchClientPayloadSchemas`. `index.ts` adds `ClientToServerEvents` and `ServerToClientEvents`.
- **Server, as built** (`apps/server/src`): `config/env.ts` `parseEnv`, `type Env`, `AppConfig`, `loadConfig`; `config/limits.ts` `LIMITS`; `db/prisma.ts` `createPrismaClient(databaseUrl)`, `type PrismaClient`; `deps.ts` `ServerDeps { config, prisma, clock, random, logger, catalog }`; `services.ts` `Services { limiters, disposers }`, `createServices(deps)`, `disposeServices(services)`; `app.ts` `createApp(deps, services)`; `bootstrap.ts` `RunningServer { app, httpServer, io, services, port, close() }` and `startServer(deps, opts?)`; `server.ts` the entry (`import.meta.main`); `http/errors.ts` `ApiErrorCode`, `ApiFieldCode`, `ApiError`, `parseOrThrow`, `notFound`, `createErrorHandler`; `content/catalog.ts` `ContentCatalog`, `createStaticCatalog`; `time/clock.ts`, `time/manualClock.ts`; `util/random.ts`; `util/logger.ts` (`createConsoleLogger`, `consoleLogger`, `silentLogger`); `auth/password.ts`; `auth/rateLimiter.ts` `SlidingWindowLimiter`, `startLimiterPruning`; `auth/origin.ts` `isAllowedOrigin`, `createSameOriginMiddleware`; `testing/deps.ts` `createUnitTestDeps()`.
- **Integration harness, as built** (`tests/integration/helpers/`): `db.ts` `getTestPrisma()`, `resetDatabase(prisma)`, `assertTestDatabaseUrl(url)`; `testServer.ts` `TestServer`, `startTestServer(overrides?)`.

---

### Task 1: Validation rules
**Status:** done (d391d17)

**As built:** by ruling, there is one schema per payload. `validation.ts` holds the field rules only (the list under "Facts from the built code"); the limit constants are named `USERNAME_MIN_LENGTH`, `USERNAME_MAX_LENGTH`, `EMAIL_MAX_LENGTH`, `PASSWORD_MIN_LENGTH`, `PASSWORD_MAX_LENGTH`, `DISPLAY_NAME_MIN_LENGTH`, `DISPLAY_NAME_MAX_LENGTH` (plus `LOGIN_FIELD_MAX`); there are no `USERNAME_MIN`-style aliases. The request schemas below live in `packages/shared/src/protocol/rest.ts` under their PascalCase names, with the behaviour described here: `registerRequestSchema` → `RegisterRequestSchema`, `loginRequestSchema` → `LoginRequestSchema`, `profilePatchSchema` → `UpdateProfileRequestSchema` (type `ProfilePatch` → `UpdateProfileRequest`; `chefId` is `chefIdSchema`), `settingsSchema` → `SettingsDtoSchema` (type `Settings` → `SettingsDto`; `keyBindings` is `Partial<Record<KeyAction, string[]>>` with one or two codes per action, keys from `KEY_ACTIONS`), `matchesQuerySchema` → `MatchHistoryQuerySchema` (type `MatchesQuery` → `MatchHistoryQuery`); `DEFAULT_SETTINGS` is in `rest.ts`. Their tests are in `packages/shared/src/protocol/rest.test.ts`. Everything is exported from `@kc/shared`.

**Difficulty:** easy. One pure module and its table test; every rule is listed here.
**Milestone:** 2.1
**Depends on:** foundation 1.2 (`@kc/shared` package with zod).
**Files:** `packages/shared/src/validation.ts`, `packages/shared/src/validation.test.ts`, `packages/shared/src/protocol/rest.ts` (request schemas), `packages/shared/src/protocol/rest.test.ts`

**Interfaces:**
- Consumes: `z` from `zod` 4.6.7.
- Produces (as built: field rules in `validation.ts`; request schemas, their types and `DEFAULT_SETTINGS` in `protocol/rest.ts`; all exported from `@kc/shared`):
```ts
export const FIELD_ERROR_CODES = ["required", "invalid", "too_short", "too_long", "invalid_chars",
  "invalid_format", "same_as_username", "too_common"] as const;
export type FieldErrorCode = (typeof FIELD_ERROR_CODES)[number];
export const USERNAME_MIN_LENGTH = 3, USERNAME_MAX_LENGTH = 20, EMAIL_MAX_LENGTH = 254, PASSWORD_MIN_LENGTH = 8,
  PASSWORD_MAX_LENGTH = 128, DISPLAY_NAME_MIN_LENGTH = 2, DISPLAY_NAME_MAX_LENGTH = 24, LOGIN_FIELD_MAX = 254;
export const COMMON_PASSWORDS: ReadonlySet<string>;            // lowercase entries
export function checkUsername(value: string): FieldErrorCode | null;
export function normalizeEmail(value: string): string;          // trim + toLowerCase
export function checkEmail(value: string): FieldErrorCode | null;   // checks normalizeEmail(value)
export function checkPassword(password: string, username: string): FieldErrorCode | null;
export function normalizeDisplayName(value: string): string;    // trim
export function checkDisplayName(value: string): FieldErrorCode | null; // checks normalizeDisplayName(value)
export const usernameSchema: z.ZodType<string>;
export const emailSchema: z.ZodType<string>;                    // output is normalized
export const displayNameSchema: z.ZodType<string>;              // output is trimmed
// protocol/rest.ts
export const RegisterRequestSchema: z.ZodType<RegisterRequest>;
export const LoginRequestSchema: z.ZodType<LoginRequest>;
export const UpdateProfileRequestSchema: z.ZodType<UpdateProfileRequest>;
export const SettingsDtoSchema: z.ZodType<SettingsDto>;          // also exported as UpdateSettingsRequestSchema
export const MatchHistoryQuerySchema: z.ZodType<MatchHistoryQuery, unknown>;
export interface RegisterRequest { username: string; email: string; password: string }
export interface LoginRequest { identifier: string; password: string }
export interface UpdateProfileRequest { displayName?: string; chefId?: string }
export interface SettingsDto {
  audio: { master: number; music: number; sfx: number };
  graphics: { quality: GraphicsQuality };                       // "low" | "medium" | "high"
  keyBindings: Partial<Record<KeyAction, string[]>>;            // one or two KeyboardEvent codes per action
  language: Language;                                           // "en" | "vi"
}
export const DEFAULT_SETTINGS: SettingsDto;   // master 0.8, music 0.6, sfx 0.9, quality "medium", {}, "en"
export interface MatchHistoryQuery { cursor?: string; limit: number }
// validation.ts
export function issuesToFieldErrors(issues: readonly { path: readonly PropertyKey[]; message: string }[]): Record<string, FieldErrorCode>;
```

**Behaviour:**
- Lengths count Unicode code points (`[...value].length`), not UTF-16 units.
- Username (`network-protocol.md` §1): empty → `required`; fewer than 3 → `too_short`; more than 20 → `too_long`; any character outside `A–Z a–z 0–9 _` → `invalid_chars`. Checks run in that order and return the first failure.
- Email: normalized first (trim, lowercase). Empty → `required`; more than 254 → `too_long`; not accepted by `z.email()` → `invalid_format`.
- Password: empty → `required`; fewer than 8 → `too_short`; more than 128 → `too_long`; equal to the username ignoring case → `same_as_username`; its lowercase form in `COMMON_PASSWORDS` → `too_common`. `COMMON_PASSWORDS` holds at least 100 well-known passwords of 8+ characters (for example `password`, `12345678`, `qwertyuiop`, `iloveyou`, `password1`, `11111111`, `abc12345`, `sunshine`, `football`, `princess`), all lowercase.
- Display name: trimmed first. Empty → `required`; fewer than 2 → `too_short`; more than 24 → `too_long`; contains a control character (`/\p{Cc}/u`) → `invalid_chars`.
- Each field schema is `z.string()` plus a `superRefine` that adds one issue `{ code: "custom", message: <FieldErrorCode> }` when its `check*` function fails; email and display name schemas output the normalized value.
- `RegisterRequestSchema` = `z.strictObject({ username, email, password: z.string() })` with an object-level `superRefine` that runs `checkPassword(password, username)` and adds its issue at path `["password"]`.
- `LoginRequestSchema` = `z.strictObject({ identifier, password })`, both strings of 1–254 code points after trimming the identifier; it does **not** apply the registration rules (a login must not reveal them).
- `UpdateProfileRequestSchema` = `z.strictObject({ displayName?: displayNameSchema, chefId?: chefIdSchema })`; an object with neither key gets a `required` issue at path `[]`. Whether `chefId` is a real chef is checked by the server, not here.
- `SettingsDtoSchema` = strict object: `audio` with `master`, `music`, `sfx` each a number in [0, 1]; `graphics.quality` in `GRAPHICS_QUALITIES`; `keyBindings` a partial record whose keys are `KEY_ACTIONS` and whose values are arrays of one or two codes matching `/^[A-Za-z0-9]{1,32}$/` (KeyboardEvent `code` values such as `KeyW`, `ArrowUp`, `Space`; ruling); `language` in `LANGUAGES`. All four keys required.
- `MatchHistoryQuerySchema` = strict object: `cursor` optional string of 1–200 chars; `limit` optional, coerced from a string to an integer 1–50, default 20.
- `issuesToFieldErrors`: for each issue, key = first path element as a string, or `_form` when the path is empty; value = the issue message if it is a `FieldErrorCode`, otherwise `invalid`. The first issue per key wins.

**Tests:** (`validation.test.ts` for the field rules, `protocol/rest.test.ts` for the request schemas, table-driven)
- `checkUsername`: `""` → `required`; `"ab"` → `too_short`; `"abc"` → null; 20 chars → null; 21 chars → `too_long`; `"bad name"` → `invalid_chars`; `"tên"` → `invalid_chars`; `"Chef_42"` → null.
- `checkEmail`: `"  Foo@Example.COM "` → null and `normalizeEmail` gives `"foo@example.com"`; `"nope"` → `invalid_format`; a 255-char address → `too_long`; `""` → `required`.
- `checkPassword`: 7 chars → `too_short`; 8 chars non-common → null; 128 chars → null; 129 → `too_long`; `("ChefBob99", "chefbob99")` → `same_as_username`; `"Password1"` → `too_common`; `"12345678"` → `too_common`.
- `checkDisplayName`: `" A "` → `too_short`; `"  Chef Bob  "` → null and normalizes to `"Chef Bob"`; 24 chars → null; 25 → `too_long`; `"Bob\u0007"` → `invalid_chars`; `"Bếp Trưởng"` → null.
- `RegisterRequestSchema` with `{ username: "ab", email: "x", password: "ab" }` → `issuesToFieldErrors` gives `{ username: "too_short", email: "invalid_format", password: "too_short" }`; an extra key `isAdmin` → `{ _form: "invalid" }`; a number username → `{ username: "invalid" }`.
- `UpdateProfileRequestSchema`: `{}` → `{ _form: "required" }`; `{ displayName: "  Zed  " }` → output `displayName` `"Zed"`.
- `SettingsDtoSchema`: `DEFAULT_SETTINGS` parses; `master: 1.5` → issue at `audio`; `language: "fr"` → issue at `language`; an unknown action, an empty array or three codes for one action → issue at `keyBindings`; missing `graphics` → issue at `graphics`.
- `MatchHistoryQuerySchema`: `{}` → `{ limit: 20 }`; `{ limit: "5" }` → 5; `"0"` and `"51"` fail; `{ userId: "x" }` fails.

**Done when:** `pnpm exec vitest run --project @kc/shared` passes, and `pnpm --filter @kc/shared typecheck`, `pnpm exec eslint` and `pnpm exec prettier --check` on the task's files pass.

---

### Task 2: Clock, randomness, logger and limits
**Status:** done (6920b6b; logger reworked in 08f1562)

**As built:** `util/logger.ts` also exports the factory `createConsoleLogger(options: { includeStack: boolean; sink?: (level: "info" | "warn" | "error", line: string) => void }): Logger`. It writes one JSON line per call; a caller's fields cannot overwrite `level` or `msg`; `Error` values become `{ name, message, stack? }`, circular references `"[Circular]"`, BigInts strings; it never throws. `consoleLogger` is `createConsoleLogger({ includeStack: false })`. `ManualClock.setInterval` uses a minimum period of 1 ms. Ruling: at equal due times an interval and a timeout may fire in either order; no later task may rely on it.

**Difficulty:** easy. Small utilities whose behaviour is fully specified; the manual clock's ordering rules are the only subtle part.
**Milestone:** support for 2.3, 3.2, 3.5 (injected time)
**Depends on:** foundation 1.4.
**Files:** `apps/server/src/time/clock.ts`, `apps/server/src/time/manualClock.ts`, `apps/server/src/time/manualClock.test.ts`, `apps/server/src/time/noDirectTime.test.ts`, `apps/server/src/util/random.ts`, `apps/server/src/util/random.test.ts`, `apps/server/src/util/logger.ts`, `apps/server/src/config/limits.ts`

**Interfaces:**
- Produces:
```ts
// time/clock.ts
export interface TimerHandle { readonly id: number }
export interface Clock {
  now(): number;                                         // epoch ms
  setTimeout(fn: () => void, ms: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
  setInterval(fn: () => void, ms: number): TimerHandle;
  clearInterval(handle: TimerHandle): void;
}
export const systemClock: Clock;
// time/manualClock.ts
export class ManualClock implements Clock {
  constructor(startMs?: number);                         // default Date.UTC(2026, 0, 1)
  advance(ms: number): void;
  advanceAsync(ms: number): Promise<void>;
  pendingTimers(): number;
  // plus the Clock methods
}
// util/random.ts
export interface RandomSource { int(maxExclusive: number): number; bytes(n: number): Buffer; uuid(): string }
export const systemRandom: RandomSource;                 // crypto.randomInt / randomBytes / randomUUID
export function scriptedRandom(script: { ints?: number[]; uuids?: string[] }): RandomSource;
// util/logger.ts
export interface Logger {
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  error(msg: string, fields?: Record<string, unknown>): void;
}
export const consoleLogger: Logger;
export const silentLogger: Logger;
// config/limits.ts
export const LIMITS: {
  readonly jsonBodyBytes: 16384; readonly socketMaxPayloadBytes: 16384;
  readonly sessionTtlMs: 1209600000; readonly sessionRefreshAfterMs: 3600000;
  readonly sessionPurgeIntervalMs: 3600000; readonly limiterPruneIntervalMs: 600000;
  readonly socketSessionRecheckMs: 60000;
  readonly loginFailuresPerAccount: { readonly limit: 5; readonly windowMs: 900000 };
  readonly loginFailuresPerIp: { readonly limit: 20; readonly windowMs: 900000 };
  readonly registrationsPerIp: { readonly limit: 5; readonly windowMs: 3600000 };
  readonly socketInputs: { readonly limit: 90; readonly windowMs: 1000 };
  readonly socketLobbyRequests: { readonly limit: 10; readonly windowMs: 1000 };
  readonly socketInvalidPayloads: { readonly limit: 20; readonly windowMs: 10000 };
  readonly roomCapacity: 4; readonly minPlayersToStart: 2;
  readonly lobbySlotHoldMs: 20000; readonly hostMigrationMs: 20000;
  readonly emptyRoomMs: 60000; readonly idleLobbyMs: 1800000;
  readonly loopIntervalMs: 4; readonly maxTicksPerWake: 5; readonly maxBacklogTicks: 60;
  readonly saveRetryDelaysMs: readonly [1000, 2000, 4000, 8000, 16000];
  readonly serializableAttempts: 3;
  readonly maxMatchScore: 1000000; readonly maxMatchCounter: 100000;
  readonly saveTransactionMaxWaitMs: 10000; readonly saveTransactionTimeoutMs: 15000;
};
```
**Behaviour:**
- `systemClock` wraps `Date.now` and the global timer functions; the handle wraps the Node timer.
- `ManualClock.advance(ms)`: moves time forward to `now + ms`, firing every timer due in that window in due-time order (ties in creation order). Before running a callback, `now()` equals that timer's due time. Intervals reschedule at `due + interval`. Timers created by a callback that fall inside the window also fire. After the loop, `now()` equals the target.
- `advanceAsync(ms)`: the same, but after each callback it awaits one macrotask turn (`await new Promise(r => setImmediate(r))`) so promise chains, socket writes and database calls started by the callback can progress. Integration tests use this.
- `scriptedRandom`: `int()` returns the next scripted int (taking it modulo `maxExclusive`), then falls back to `crypto.randomInt`; `uuid()` likewise; `bytes()` is always `crypto.randomBytes`.
- `consoleLogger` writes one JSON line per call. Callers never pass tokens, passwords or hashes in `fields`.
- `noDirectTime.test.ts` reads every `.ts` file under `apps/server/src` except `time/clock.ts`, `time/manualClock.ts`, `generated/**` and `*.test.ts`, and fails listing file and line for any match of `/\bDate\.now\s*\(/`, `/new Date\(\s*\)/`, `/\bperformance\.now\s*\(/`, `/(?<![\w.])(setTimeout|setInterval|setImmediate)\s*\(/`, `/globalThis\.(setTimeout|setInterval|setImmediate)/`.

**Tests:**
- `ManualClock`: a 100 ms timeout fires when advancing 100 ms, not at 99 ms; `now()` inside the callback is start + 100.
- A 4 ms interval fires exactly 250 times during `advance(1000)`.
- Two timers due at the same time fire in creation order; a timer scheduled for +5 ms from inside a callback at +10 ms (within `advance(20)`) fires at +15.
- `clearTimeout`/`clearInterval` stop a timer; `pendingTimers()` reflects it.
- `advanceAsync(10)` lets a promise chain started in a 5 ms timer resolve before the call returns.
- `scriptedRandom({ ints: [3, 40] }).int(32)` returns 3 then 8; `bytes(32)` has length 32.
- `noDirectTime`: passes on the current tree; its matcher flags the strings `"Date.now()"` and `"setTimeout(f, 1)"` and does not flag `"clock.setTimeout(f, 1)"` or `"new Date(ms)"` (tested on literal strings).

**Done when:** `pnpm exec vitest run --project @kc/server apps/server/src/time apps/server/src/util` passes, and `pnpm --filter @kc/server typecheck`, `pnpm exec eslint` and `pnpm exec prettier --check` on the task's files pass.

---

### Task 3: App composition, configuration, errors and the integration harness
**Status:** done (08f1562)

**As built:**
- `config/env.ts`: the foundation's validator is `parseEnv(source): Env` (not `loadEnv`); `loadConfig(source): AppConfig` wraps it. `PORT` is still `z.coerce.number().int().min(0).max(65535).default(122)`, so `PORT=""` becomes 0 (fixed in Task 20).
- `http/errors.ts`: `ApiErrorCode = (typeof API_ERROR_CODES)[number]`, using the shared list, which gained `forbidden_origin`, `payload_too_large`, `not_found`, `internal_error`. The body type is the shared `ApiError` interface, imported as `ApiErrorBody`. Unhandled errors are logged as `{ method, path, err }`.
- `bootstrap.ts`: `close()` runs `io.close()` (which disconnects every socket and closes the HTTP server) and `httpServer.closeAllConnections()`. It does **not** yet clear timers registered by services, because `Services` is still empty; Task 5 adds that.
- `server.ts`: loads the repository's `.env` if present, then `loadConfig(process.env)`, `createPrismaClient`, `createConsoleLogger({ includeStack: config.nodeEnv !== "production" })`, `createStaticCatalog`, `startServer`; `SIGINT`/`SIGTERM` call `close()`, then `prisma.$disconnect()`, then exit. A startup failure is not handled yet (Task 20).
- `services.ts`: `export interface Services {}` with an `eslint-disable … no-empty-object-type` comment; `createServices(_deps)` and `createApp(deps, _services)` carry `no-unused-vars` disables until a later task uses the parameter.
- Unit tests: `apps/server/src/testing/deps.ts` exports `createUnitTestDeps(): ServerDeps` (config for `test` on port 0, a Prisma client that never connects, a `ManualClock`, `systemRandom`, `silentLogger`, `createStaticCatalog("test")`). `server.test.ts` became `bootstrap.test.ts`; `app.test.ts` and `content/catalog.test.ts` exist.
- Harness: `resetDatabase(prisma)` refuses unless `SELECT current_database()` ends with `_test`; `getTestPrisma()` checks `DATABASE_URL` the same way (`assertTestDatabaseUrl`); tests are in `tests/integration/helpers/db.test.ts`. `startTestServer` throws if a `clock` override is not a `ManualClock`. Integration tests import `@kc/shared` by relative path (`../../packages/shared/src`). `tests/integration/database.test.ts` still opens its own client and truncates without the guard (Task 6 fixes it).

**Difficulty:** medium. Restructures the foundation's skeleton into injectable factories and builds the harness every later integration test uses.
**Milestone:** support for 2.4, 3.1 (foundation 1.4 reshaped)
**Depends on:** Task 1, Task 2; foundation 1.3, 1.4.
**Files:** `apps/server/src/config/env.ts` (modify), `apps/server/src/config/env.test.ts`, `apps/server/src/http/errors.ts`, `apps/server/src/http/errors.test.ts`, `apps/server/src/content/catalog.ts`, `apps/server/src/deps.ts`, `apps/server/src/services.ts`, `apps/server/src/app.ts` (modify), `apps/server/src/bootstrap.ts`, `apps/server/src/server.ts` (modify), `tests/integration/helpers/db.ts`, `tests/integration/helpers/testServer.ts`, `tests/integration/health.test.ts` (modify or create), `tests/integration/http-basics.test.ts`

**Interfaces:**
- Consumes: `parseEnv`, `createPrismaClient` (foundation); `Clock`, `ManualClock`, `RandomSource`, `Logger`, `LIMITS` (Task 2); `FieldErrorCode`, `issuesToFieldErrors` (Task 1).
- Produces:
```ts
// config/env.ts (added)
export interface AppConfig {
  nodeEnv: "development" | "test" | "production"; port: number; databaseUrl: string;
  trustProxyHops: number; extraOrigins: readonly string[]; cookieSecure: boolean;
}
export function loadConfig(env: Record<string, string | undefined>): AppConfig;
// http/errors.ts
export type ApiErrorCode = "validation" | "username_taken" | "email_taken" | "invalid_credentials"
  | "too_many_attempts" | "unauthorized" | "forbidden_origin" | "payload_too_large"
  | "not_found" | "internal_error";
export type ApiFieldCode = FieldErrorCode | "username_taken" | "email_taken";
export class ApiError extends Error {
  constructor(status: number, code: ApiErrorCode, message?: string,
              fields?: Record<string, ApiFieldCode>, retryAfterMs?: number);
  readonly status: number; readonly code: ApiErrorCode;
  readonly fields: Record<string, ApiFieldCode> | undefined; readonly retryAfterMs: number | undefined;
}
export function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown): T;   // ApiError 400 "validation"
export function notFound(req: Request, res: Response): void;
export function createErrorHandler(logger: Logger): ErrorRequestHandler;
// content/catalog.ts
export interface ContentCatalog { isChef(id: string): boolean; isLevel(id: string): boolean; readonly defaultLevelId: string }
export function createStaticCatalog(nodeEnv: AppConfig["nodeEnv"]): ContentCatalog;
// deps.ts
export interface ServerDeps {
  config: AppConfig; prisma: PrismaClient; clock: Clock; random: RandomSource;
  logger: Logger; catalog: ContentCatalog;
}   // later tasks add: engine (Task 14)
// services.ts
export interface Services {}                                   // later tasks add fields
export function createServices(deps: ServerDeps): Services;
// app.ts
export function createApp(deps: ServerDeps, services: Services): Express;
// bootstrap.ts
export interface RunningServer {
  app: Express; httpServer: http.Server; io: SocketIOServer; services: Services;
  port: number; close(): Promise<void>;
}
export function startServer(deps: ServerDeps, opts?: { port?: number }): Promise<RunningServer>;
// tests/integration/helpers/db.ts
export function getTestPrisma(): PrismaClient;                 // one client per test file
export function resetDatabase(prisma: PrismaClient): Promise<void>;
// tests/integration/helpers/testServer.ts
export interface TestServer extends RunningServer {
  url: string; origin: string; clock: ManualClock; prisma: PrismaClient; deps: ServerDeps;
}
export function startTestServer(overrides?: Partial<Omit<ServerDeps, "config">> & { config?: Partial<AppConfig> }): Promise<TestServer>;
```

**Behaviour:**
- `loadConfig`: wraps `parseEnv`. `TRUST_PROXY`: unset, `""`, `"0"`, `"false"` → 0; `"true"` → 1; an integer 1–10 → that number; anything else throws. It is a hop count, not `true`, because `trust proxy = true` would let any client choose `req.ip` with `X-Forwarded-For` and dodge the per-IP limits. `EXTRA_ORIGINS`: comma-separated; each trimmed entry must parse as an `http:` or `https:` URL with no path other than `/`, and is stored as `new URL(x).origin`; an invalid entry throws. `cookieSecure = nodeEnv === "production"`.
- `app.ts` middleware order: `app.set("trust proxy", trustProxyHops)` (only when > 0); `helmet()`; the same-origin middleware (added in Task 5); `express.json({ limit: LIMITS.jsonBodyBytes })`; routers (added by later tasks); `GET /api/health` → `200 { ok: true }`; `app.use("/api", notFound)`; the error handler.
- Error handler: `ApiError` → its status and body (adds `Retry-After` in whole seconds, rounded up, when `retryAfterMs` is set); a body-parser error with `type === "entity.too.large"` → `413 payload_too_large`; `type === "entity.parse.failed"` → `400 validation`; anything else → `500 internal_error` with message `"Internal error"`, logged through `logger.error` with method and path only (never the body or headers).
- Messages per code are fixed English strings defined in `errors.ts` (for example `invalid_credentials` → `"Wrong username, email or password."`).
- `createStaticCatalog`: chefs `tomato`, `basil`, `blueberry`, `mango`, `taro`, `peach`; levels `starter-kitchen`, `night-market`, `floating-restaurant`, plus `test-kitchen` only when `nodeEnv === "test"`; `defaultLevelId` = `starter-kitchen`. (Task 20 replaces it with the `game-content` data.)
- `startServer`: `createServices`, `createApp`, `http.createServer(app)`, Socket.IO `Server` with `transports: ["websocket"]`, the msgpack parser, `maxHttpBufferSize: LIMITS.socketMaxPayloadBytes`, `serveClient: false`; listens on `opts.port ?? config.port` (0 allowed). `close()` disconnects all sockets, closes `io` and the HTTP server, clears every timer that services registered on the clock, and does not disconnect Prisma (the caller owns it).
- `server.ts` (the entry): `loadConfig(process.env)`, `createPrismaClient`, `systemClock`, `systemRandom`, `consoleLogger`, `createStaticCatalog`, `startServer`; on `SIGINT`/`SIGTERM` calls `close()` then `prisma.$disconnect()`. This is the only file that reads `process.env`.
- `resetDatabase`: `TRUNCATE "MatchParticipant", "Match", "LevelProgress", "Session", "PlayerSettings", "PlayerProfile", "User" CASCADE` through `$executeRawUnsafe`.
- `startTestServer`: config defaults `{ nodeEnv: "test", port: 0, trustProxyHops: 0, extraOrigins: [], cookieSecure: false, databaseUrl: process.env.DATABASE_URL }`; `clock` defaults to a new `ManualClock`; `random` to `systemRandom`; `logger` to `silentLogger`; `prisma` to `getTestPrisma()`. `url` = `http://127.0.0.1:<port>`; `origin` = the same string (what a browser on that page would send).

**Tests:**
- `env.test.ts`: `TRUST_PROXY` `"true"` → 1, `"2"` → 2, unset → 0, `"yes"` throws; `EXTRA_ORIGINS` `"https://a.example, http://b.example:8080/"` → `["https://a.example", "http://b.example:8080"]`; `"ftp://x"` throws; `"https://a.example/path"` throws; `NODE_ENV=production` → `cookieSecure` true.
- `errors.test.ts` (supertest on a tiny Express app using the error handler): `ApiError(409, "username_taken", undefined, { username: "username_taken" })` → status 409 and body `{ error: { code, message, fields } }`; `retryAfterMs: 1500` → header `Retry-After: 2`; a thrown plain `Error("secret detail")` → 500 whose body does not contain `secret detail`.
- `health.test.ts`: `GET /api/health` → `200 { ok: true }` through `startTestServer`.
- `http-basics.test.ts`: `GET /api/nope` → `404` with code `not_found`; a `POST /api/nope` with a 17 kB JSON body and a same-origin `Origin` → `413 payload_too_large`; malformed JSON → `400 validation`; the health response has `X-Content-Type-Options: nosniff` (helmet).

**Done when:** `pnpm exec vitest run --project @kc/server apps/server/src/config apps/server/src/http` and `pnpm exec vitest run --config vitest.integration.config.ts tests/integration/health.test.ts tests/integration/http-basics.test.ts` pass; `pnpm --filter @kc/server typecheck`, `pnpm exec tsc --noEmit -p tsconfig.json`, `pnpm exec eslint` and `pnpm exec prettier --check` on the task's files pass; the server entry still starts and `GET /api/health` answers.

---

### Task 4: Password hashing
**Status:** done (5f7236e, ac9558e)

**As built:** the factory takes an injectable library seam, `createPasswordHasher(argon2: Argon2Functions = realArgon2): PasswordHasher`, with `export interface Argon2Functions { hash(plain: string, options: Options): Promise<string>; verify(storedHash: string, plain: string): Promise<boolean> }`. `verify` returns `false` only when the library reports a malformed stored hash (error `code === "InvalidArg"`, "Decoding failed"); every other error is rethrown (ruling), so a caller sees a real failure as an exception. A failed dummy-hash computation is not cached, so the next `dummyVerify` retries; `dummyVerify` still never throws. `ARGON2_OPTIONS` is `as const satisfies Options`. Tests inject a spy through `createPasswordHasher(spyArgon2)`.

**Difficulty:** medium. Small, but security-critical, and the library has a type trap (verified below) that silently weakens the hash if handled wrongly.
**Milestone:** 2.2
**Depends on:** Task 2.
**Files:** `apps/server/src/auth/password.ts`, `apps/server/src/auth/password.test.ts`

**Interfaces:**
- Consumes: `hash`, `verify`, `type Options` from `@node-rs/argon2` 2.2.2.
- Produces:
```ts
export const ARGON2_OPTIONS: { algorithm: 2; memoryCost: 19456; timeCost: 2; parallelism: 1 }; // `satisfies Options`
export interface PasswordHasher {
  hash(plain: string): Promise<string>;
  verify(storedHash: string, plain: string): Promise<boolean>;
  dummyVerify(plain: string): Promise<void>;
}
export function createPasswordHasher(): PasswordHasher;
export function hashPassword(plain: string): Promise<string>;
export function verifyPassword(storedHash: string, plain: string): Promise<boolean>;
```

**Behaviour:**
- Argon2id with the OWASP minimum from `architecture.md` §4: memory 19 MiB = `memoryCost: 19456` (KiB), `timeCost: 2`, `parallelism: 1`.
- `algorithm` is the literal `2` (Argon2id). In `@node-rs/argon2` 2.2.2, `Algorithm` is a `declare const enum`; its runtime value is `{}`, so `Algorithm.Argon2id` is `undefined` under `tsx`/Vitest/esbuild and is a compile error under `isolatedModules`. `{ algorithm: 2, … } satisfies Options` type-checks (TypeScript 6.0.3).
- `verifyPassword` returns `false` instead of throwing when the stored hash is malformed (the library throws `"Decoding failed"`).
- `dummyVerify(plain)`: verifies `plain` against a dummy hash and ignores the result. The dummy hash is computed once per hasher, lazily, from 32 random bytes encoded as base64url, and the promise is cached so concurrent first calls share one computation. It never throws.
- Plaintext is never logged or stored anywhere.

**Tests:**
- `hashPassword("correct horse battery")` returns a string that does not contain the plaintext and starts with `$argon2id$v=19$m=19456,t=2,p=1$`.
- Two hashes of the same password differ (random salt).
- `verifyPassword(h, "correct horse battery")` → true; with `"wrong"` → false; with a 128-character password hashed and verified → true.
- `verifyPassword("garbage", "x")` → false (no throw).
- `dummyVerify("anything")` resolves to `undefined`; two concurrent first calls both resolve.

**Done when:** `pnpm exec vitest run --project @kc/server apps/server/src/auth/password.test.ts` passes, and `pnpm --filter @kc/server typecheck`, `pnpm exec eslint` and `pnpm exec prettier --check` on the task's files pass.

---

### Task 5: Rate limiter and same-origin check
**Status:** done (637ed16; review pending)

**As built:** `Services` is `{ limiters: SlidingWindowLimiter[]; disposers: Array<() => void> }` and `services.ts` also exports `disposeServices(services): void` (runs every disposer once, last registered first; one that throws does not stop the others; failures are rethrown together as an `AggregateError`). `auth/rateLimiter.ts` exports `SlidingWindowLimiterOptions { limit, windowMs, clock }`, `SlidingWindowLimiter` and `startLimiterPruning(clock, limiters, intervalMs): () => void` (reads the array at every tick, so limiters pushed later are pruned too; the returned stop function is idempotent). `startServer` starts the prune job after a successful listen and pushes its stop function onto `services.disposers`; a failed listen disposes the services. `close()` starts `io.close()` (Socket.IO disconnects every socket synchronously, so `disconnect` handlers have run), calls `httpServer.closeAllConnections()`, then `disposeServices(services)`, then awaits the close. **Every later task that starts a timer, interval or loop pushes its stop function onto `services.disposers`; none edits `close()`.** The bootstrap test is `apps/server/src/bootstrap.pruning.test.ts`; `tests/integration/origin.test.ts` exists. `app.test.ts`'s `POST` helper sends `Origin`. The error handler's `Retry-After` is `max(1, ceil(ms / 1000))`, and any 4xx body-parser error answers that status with `validation`.

**Difficulty:** medium. Two pure security helpers whose edge cases (proxies, default ports, windows sliding) decide whether the protection works.
**Milestone:** 2.4 (abuse protection), 3.1 (handshake origin check)
**Depends on:** Task 2, Task 3.
**Files:** `apps/server/src/auth/rateLimiter.ts`, `apps/server/src/auth/rateLimiter.test.ts`, `apps/server/src/auth/origin.ts`, `apps/server/src/auth/origin.test.ts`, `apps/server/src/app.ts` (modify: mount the origin middleware), `apps/server/src/app.test.ts` (modify: its `POST`s send `Origin`), `apps/server/src/services.ts` (modify: `limiters`, `disposers`, `disposeServices`), `apps/server/src/bootstrap.ts` (modify: limiter prune job, `disposeServices` in `close()`), `apps/server/src/bootstrap.pruning.test.ts`, `tests/integration/origin.test.ts`

**Interfaces:**
- Consumes: `Clock`, `ManualClock`, `LIMITS` (Task 2); `AppConfig`, `ApiError`, `Services`, `startServer`, `createUnitTestDeps` (Task 3).
- Produces:
```ts
// auth/rateLimiter.ts — sliding log of event times per key
export class SlidingWindowLimiter {
  constructor(opts: { limit: number; windowMs: number; clock: Clock });
  count(key: string): number;              // events in (now - windowMs, now]
  isLimited(key: string): boolean;         // count(key) >= limit
  record(key: string): void;
  tryConsume(key: string): boolean;        // records and returns true if not limited, else false
  reset(key: string): void;
  retryAfterMs(key: string): number;       // 0 when not limited
  prune(): void;                           // drops keys with no events in the window
  size(): number;
}
// auth/origin.ts
export interface OriginCheckInput {
  origin: string | undefined; host: string | undefined; forwardedHost: string | undefined;
  trustProxyHops: number; extraOrigins: readonly string[];
}
export function isAllowedOrigin(input: OriginCheckInput): boolean;
export function createSameOriginMiddleware(config: AppConfig): RequestHandler;
// services.ts
export interface Services { limiters: SlidingWindowLimiter[]; disposers: Array<() => void> }   // Task 7 adds its limiters
export function disposeServices(services: Services): void;
```

**Behaviour:**
- Limiter: an event at time `t` counts while `now - t < windowMs`. `retryAfterMs` = time until the oldest counted event leaves the window when `count >= limit`, else 0.
- Timers and `close()`: this is the first task that registers a timer, so it adds `Services.disposers` and `disposeServices`. `startServer` starts one `deps.clock.setInterval` every `LIMITS.limiterPruneIntervalMs` (10 min) that calls `prune()` on every limiter in `services.limiters`, and pushes its stop function onto `services.disposers`; `close()` calls `disposeServices`. After `close()`, `ManualClock.pendingTimers()` is 0.
- `isAllowedOrigin` (`architecture.md` §4): missing `origin` or the literal `"null"` → false; an `origin` that does not parse as a URL, or is not `http:`/`https:` → false. Expected host = the first comma-separated value of `forwardedHost`, trimmed, when `trustProxyHops > 0` and it is present; otherwise `host`. Missing expected host → false. Compare `new URL(origin).host` with the expected host, case-insensitively, after removing a trailing `:80` from both when the origin is `http:` and `:443` when it is `https:`. Allowed also if `new URL(origin).origin` is in `extraOrigins`. The scheme is not compared with the server's own scheme (a tunnel terminates TLS in front of a plain-HTTP server).
- Middleware: for `POST`, `PUT`, `PATCH`, `DELETE` on any path, runs `isAllowedOrigin` with `req.get("origin")`, `req.get("host")`, `req.get("x-forwarded-host")`; false → `ApiError(403, "forbidden_origin")`. `GET`, `HEAD`, `OPTIONS` pass. It is mounted before the JSON parser so foreign requests are refused before their body is read.

**Tests:**
- Limiter (ManualClock): limit 5 / 15 min: 5 `record`s → `isLimited` true; at +15 min − 1 ms still limited; at +15 min after the first event, `count` is 4 and not limited; `retryAfterMs` right after the 5th event at t=0 is 900000; `tryConsume` returns true 5 times then false and does not record the refused attempt; keys are independent; `reset` clears one key; `prune` removes stale keys (`size()` drops to 0).
- Origin: `http://127.0.0.1:122` vs host `127.0.0.1:122` → true; `https://evil.example` vs `127.0.0.1:122` → false; missing origin → false; `"null"` → false; `https://game.example` vs host `game.example:443` → true; `http://GAME.example` vs `game.example` → true; forwarded host `abc.trycloudflare.com` with origin `https://abc.trycloudflare.com` and host `localhost:122`: true with `trustProxyHops: 1`, false with 0; forwarded host `"a.example, b.example"` with hops 1 matches origin `https://a.example`; `extraOrigins: ["http://localhost:5173"]` allows that origin on host `localhost:122`; `"javascript:alert(1)"` → false.
- Middleware, in `origin.test.ts` with supertest on a bare Express app that mounts it and the error handler: `POST` with foreign `Origin` → 403 `forbidden_origin`; `POST` without `Origin` → 403 (ruling: a missing `Origin` on a state-changing request is refused); `GET` without `Origin` → passes.
- `app.test.ts`: its `postJson` helper sends `Origin: <baseUrl>` (the 16 kB / 17 kB body tests keep their 404 / 413 results); a new case: a `POST` without `Origin` → 403 `forbidden_origin`, and a 17 kB `POST` with a foreign `Origin` → 403 (refused before the body is parsed).
- `bootstrap.pruning.test.ts`: a server started with `createUnitTestDeps()` on port 0 has one pending timer (the prune job); after `close()`, `clock.pendingTimers()` is 0. Advancing the clock 10 min prunes a limiter placed in `services.limiters` (its `size()` drops to 0 for a stale key).

**Done when:** `pnpm exec vitest run --project @kc/server apps/server/src/auth apps/server/src/bootstrap.pruning.test.ts apps/server/src/app.test.ts` passes, `pnpm exec vitest run --config vitest.integration.config.ts tests/integration/http-basics.test.ts` still passes (its `POST`s send `Origin: server.origin`), and `pnpm --filter @kc/server typecheck`, `pnpm exec eslint` and `pnpm exec prettier --check` on the task's files pass.

---

### Task 6: Session service

**Difficulty:** hard. Security-critical: token handling, hashing, sliding expiry and cookie refresh must be exactly right, and expiry depends on injected time against a real database.
**Milestone:** 2.3
**Depends on:** Task 2, Task 3, Task 5 (`services.disposers`); foundation 1.3 (the `Session` table).
**Files:** `apps/server/src/auth/sessionService.ts`, `apps/server/src/auth/sessionToken.test.ts`, `apps/server/src/services.ts` (modify), `apps/server/src/bootstrap.ts` (modify: purge job), `tests/integration/sessions.test.ts`, `tests/integration/database.test.ts` (modify: use the guarded helpers)

**Interfaces:**
- Consumes: `PrismaClient` (from `db/prisma.ts`), `Clock`, `RandomSource`, `LIMITS` (`sessionTtlMs`, `sessionRefreshAfterMs`, `sessionPurgeIntervalMs`); `getTestPrisma`, `resetDatabase` (Task 3). The cookie name is the shared `SESSION_COOKIE_NAME` (`"kc_session"`); this task does not define its own.
- Produces:
```ts
export interface SessionUser { sessionId: string; userId: string; username: string; displayName: string; chefId: string }
export interface ResolvedSession { user: SessionUser; expiresAt: Date; refreshed: boolean }
export function hashToken(token: string): string;            // sha256, lowercase hex, 64 chars
export function isWellFormedToken(token: string): boolean;   // /^[A-Za-z0-9_-]{43}$/
export class SessionService {
  constructor(deps: { prisma: PrismaClient; clock: Clock; random: RandomSource });
  create(userId: string): Promise<{ token: string; expiresAt: Date }>;
  resolve(token: string | undefined): Promise<ResolvedSession | null>;
  revoke(token: string): Promise<void>;
  purgeExpired(): Promise<number>;
}
// Services gains: sessions: SessionService
```
(The master plan writes `create(userId) → token`; this returns the token together with its expiry, which the cookie needs.)

**Behaviour** (`architecture.md` §4, `database-schema.md` §2 `Session`):
- `create`: token = `random.bytes(32)` as base64url without padding (43 chars). Inserts `{ tokenHash: hashToken(token), userId, lastUsedAt: now, expiresAt: now + 14 days (1 209 600 000 ms) }`. Returns the raw token; only the hash is stored.
- `resolve`: `undefined` or a malformed token → `null` without a database query. Otherwise looks up by `tokenHash`, including the user and profile. Not found → `null`. `expiresAt <= now` → deletes that row and returns `null`. If `now - lastUsedAt >= 1 hour` (3 600 000 ms) → updates `lastUsedAt = now`, `expiresAt = now + 14 days` and returns `refreshed: true`; otherwise no write and `refreshed: false`. The returned user has `displayName` and `chefId` from `PlayerProfile`.
- `revoke`: `deleteMany` by token hash (no error if absent).
- `purgeExpired`: `deleteMany where expiresAt <= now`, returns the count. `startServer` runs it every `LIMITS.sessionPurgeIntervalMs` (1 h) with `clock.setInterval`, started after a successful listen like the prune job (Task 5), and pushes its stop function onto `services.disposers`; failures are logged, not thrown.
- `createServices` builds `sessions: new SessionService({ prisma, clock, random })` from `deps` (rename `_deps` and drop its `eslint-disable` comment).
- No token or hash is ever logged.
- `database.test.ts` (foundation) stops opening its own client and truncating by hand: it uses `getTestPrisma()` and `resetDatabase(prisma)`, so the `_test` database guard covers it too (deferred finding on foundation Task 3).

**Tests:**
- `sessionToken.test.ts` (unit): `hashToken("abc")` equals the known SHA-256 hex `ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`; `isWellFormedToken` accepts a 43-char base64url string, rejects 42 or 44 chars, `+`, `/`, `=`.
- `sessions.test.ts` (integration, ManualClock):
  - `create` returns a 43-char token; the `Session` row's `tokenHash` equals `hashToken(token)`, and no column of any `Session` row contains the raw token.
  - `resolve(token)` returns the user with username, display name and chef.
  - Fake time, session never used after creation: `resolve` at +14 days − 1 ms → valid (and refreshed, since more than 1 h passed). A second session, also never used, resolved first at exactly +14 days → `null`, and its row is deleted.
  - Sliding: resolve at +30 min → `refreshed: false`, `lastUsedAt` unchanged; resolve at +61 min → `refreshed: true`, `expiresAt` = that time + 14 days; the session is then still valid at (+61 min + 14 days − 1 ms) and `null` at (+61 min + 14 days).
  - `revoke(token)` → later `resolve` gives `null`.
  - A malformed token (`"x"`) → `null`.
  - Two sessions of one user are independent: revoking one leaves the other valid.
  - `purgeExpired` deletes only expired rows and returns their count.
  - Deleting the user (cascade) makes `resolve` return `null`.
  - A server from `startTestServer()` has its purge job registered; after `server.close()`, `server.clock.pendingTimers()` is 0.

**Done when:** `pnpm exec vitest run --project @kc/server apps/server/src/auth/sessionToken.test.ts apps/server/src/bootstrap.test.ts apps/server/src/bootstrap.pruning.test.ts` and `pnpm exec vitest run --config vitest.integration.config.ts tests/integration/sessions.test.ts tests/integration/database.test.ts` pass, and `pnpm --filter @kc/server typecheck`, `pnpm exec tsc --noEmit -p tsconfig.json`, `pnpm exec eslint` and `pnpm exec prettier --check` on the task's files pass.

---

### Task 7: Auth service (register and login)

**Difficulty:** hard. Security-critical: generic failures, the dummy verify, three rate limits and a registration race guarded by the database.
**Milestone:** 2.4
**Depends on:** Task 1, Task 4, Task 5, Task 6.
**Files:** `apps/server/src/auth/authService.ts`, `apps/server/src/services.ts` (modify), `tests/integration/auth.test.ts` (create; `describe("AuthService")`)

**Interfaces:**
- Consumes: `RegisterRequest`, `LoginRequest`, `UserDto`, `normalizeEmail` from `@kc/shared` (Task 1); `PasswordHasher`, `createPasswordHasher` (Task 4); `SlidingWindowLimiter`, `Services.limiters` (Task 5); `PrismaClient`, `Clock`, `LIMITS` (`registrationsPerIp`, `loginFailuresPerAccount`, `loginFailuresPerIp`).
- Produces:
```ts
export type RegisterResult =
  | { ok: true; user: UserDto }
  | { ok: false; code: "username_taken" | "email_taken"; fields: Partial<Record<"username" | "email", "username_taken" | "email_taken">> }
  | { ok: false; code: "too_many_attempts"; retryAfterMs: number };
export type LoginResult =
  | { ok: true; user: UserDto }
  | { ok: false; code: "invalid_credentials" }
  | { ok: false; code: "too_many_attempts"; retryAfterMs: number };
export class AuthService {
  constructor(deps: { prisma: PrismaClient; clock: Clock; passwords: PasswordHasher });
  register(input: RegisterRequest, ip: string): Promise<RegisterResult>;
  login(input: LoginRequest, ip: string): Promise<LoginResult>;
  readonly limiters: readonly SlidingWindowLimiter[];
}
// Services gains: auth: AuthService; passwords: PasswordHasher. createServices builds
// passwords = createPasswordHasher() and pushes auth.limiters into services.limiters (Task 5).
```

**Behaviour:**
- Registration limit (`architecture.md` §4): 5 per hour per IP. `register` first calls `tryConsume("ip:" + ip)` on a limiter built from `LIMITS.registrationsPerIp`; refused → `too_many_attempts` with `retryAfterMs`. Only requests that passed body validation reach `register`, so typos in a form do not use up the allowance.
- Registration (`database-schema.md` §5): the input comes from `RegisterRequestSchema`, so `email` is already trimmed and lowercased. Checks whether `usernameLower = username.toLowerCase()` or `email` already exist and returns both field errors if both are taken (`code` is `username_taken` if the username is taken, else `email_taken`). Otherwise hashes the password, then in one `$transaction` creates `User { username, usernameLower, email, passwordHash }`, `PlayerProfile { displayName: username }` (chef defaults to `tomato`) and `PlayerSettings` (column defaults, which equal `DEFAULT_SETTINGS`). On `P2002` (a concurrent registration won the race) it re-queries both columns and returns the matching taken result; it never reads `meta.target`.
- `PasswordHasher.verify` returns `false` only for a malformed stored hash and rethrows any other error (Task 4, as built); `login` lets such an error propagate (the route answers 500 `internal_error`), and it records no failure for it.
- Login (`network-protocol.md` §1, `architecture.md` §4): limits are 5 failures per 15 min per account and 20 failures per 15 min per IP (`LIMITS.loginFailuresPerAccount`, `LIMITS.loginFailuresPerIp`).
  1. Look up the user: an identifier containing `@` is matched against `email` after `normalizeEmail`; otherwise against `usernameLower`.
  2. Account key = `"user:" + id` when found, else `"name:" + identifier.toLowerCase()`. If the account key or `"ip:" + ip` is limited → `too_many_attempts` with the larger `retryAfterMs`, without verifying anything (even if the password is right).
  3. Unknown user → `passwords.dummyVerify(password)`, record a failure on both keys, `invalid_credentials`.
  4. Wrong password → record a failure on both keys, `invalid_credentials`.
  5. Right password → `reset` the account key (not the IP key), return the user.
- The two `invalid_credentials` cases are indistinguishable to the caller.

**Tests:** (`auth.test.ts`, `describe("AuthService")`, real database, ManualClock, a hasher from `createPasswordHasher(spyArgon2)` whose `spyArgon2` wraps the real `hash`/`verify` and counts calls)
- Register creates `User`, `PlayerProfile` (display name = username, chef `tomato`) and `PlayerSettings` rows; `usernameLower` is lowercase; the email is stored lowercase; `passwordHash` starts with `$argon2id$`.
- Register `"ChefBob"` then `"chefbob"` → `username_taken`; register `Foo@x.com` then `foo@X.COM` → `email_taken`; both taken → both fields.
- Two concurrent registrations of the same username (`Promise.all`) → exactly one `ok`, the other `username_taken`; exactly one `User` row.
- The 6th registration from one IP within an hour → `too_many_attempts`; at +1 hour it is allowed again.
- Login by username in a different case and by email in a different case → ok.
- Login with an unknown username → `invalid_credentials` and `dummyVerify` was called once; with a wrong password → `invalid_credentials` and `verify` was called once.
- 5 failed logins for one account, then a 6th attempt with the right password → `too_many_attempts`; at +15 min it succeeds.
- A success after 4 failures resets the account count (4 more failures still give `invalid_credentials`).
- 20 failures from one IP spread over 5 accounts (4 each) → the 21st attempt from that IP on a 6th account → `too_many_attempts`; the same attempt from another IP → `invalid_credentials`.
- A hasher whose `verify` throws a non-decoding error → `login` rejects with that error, and no failure is recorded on either key.

**Done when:** `pnpm exec vitest run --config vitest.integration.config.ts tests/integration/auth.test.ts` passes, and `pnpm --filter @kc/server typecheck`, `pnpm exec tsc --noEmit -p tsconfig.json`, `pnpm exec eslint` and `pnpm exec prettier --check` on the task's files pass.

---

### Task 8: Auth routes, cookies and the auth middleware

**Difficulty:** hard. The HTTP face of the security design; every flag and status is observable and tested end to end.
**Milestone:** 2.4
**Depends on:** Task 3, Task 5, Task 6, Task 7.
**Files:** `apps/server/src/auth/cookies.ts`, `apps/server/src/auth/cookies.test.ts`, `apps/server/src/auth/middleware.ts`, `apps/server/src/auth/routes.ts`, `apps/server/src/app.ts` (modify), `tests/integration/helpers/users.ts`, `tests/integration/auth.test.ts` (extend; `describe("auth routes")`)

**Interfaces:**
- Consumes: `parseCookie`, `stringifySetCookie` from `cookie` 2.0.2; `SessionService`, `SessionUser` (Task 6); `AuthService` (Task 7); `SESSION_COOKIE_NAME`, `RegisterRequestSchema`, `LoginRequestSchema`, `UserDto`, `UserResponse` from `@kc/shared`; `parseOrThrow`, `ApiError` (Task 3); `Services` (`sessions`, `auth`).
- Produces:
```ts
// auth/cookies.ts
export function readSessionToken(cookieHeader: string | undefined): string | undefined;
export function setSessionCookie(res: Response, token: string, config: AppConfig): void;
export function clearSessionCookie(res: Response, config: AppConfig): void;
// auth/middleware.ts
export function createRequireAuth(deps: { sessions: SessionService; config: AppConfig }): RequestHandler;
export function getSessionUser(res: Response): SessionUser;   // throws if requireAuth did not run
export function getSessionToken(res: Response): string;
// auth/routes.ts
export function createAuthRouter(deps: { auth: AuthService; sessions: SessionService; config: AppConfig }): Router;
// tests/integration/helpers/users.ts
export function seedUser(server: TestServer, opts?: { username?: string; password?: string; email?: string }):
  Promise<{ user: UserDto; token: string; cookie: string; password: string }>;  // via services, no HTTP, no limiter
```

**Behaviour:**
- `createApp(deps, services)` (rename `_services`, drop its `eslint-disable`) builds `requireAuth = createRequireAuth({ sessions: services.sessions, config: deps.config })` and mounts `createAuthRouter(...)` at `/api/auth`, after `express.json` and before `app.use("/api", notFound)`.
- `seedUser` calls `server.services.passwords.hash` and writes the `User`, `PlayerProfile` and `PlayerSettings` rows with `server.prisma` (default username `chef_<n>`, password `"correct horse battery"`), then `server.services.sessions.create`; `cookie` is `kc_session=<token>`.
- Cookie (`architecture.md` §4): name `SESSION_COOKIE_NAME` (`kc_session`), `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=1209600` (14 days), `Secure` only when `config.cookieSecure`. Clearing sends the same attributes with `Max-Age=0` and an empty value. `readSessionToken` uses `parseCookie` and returns `kc_session` or `undefined`.
- `requireAuth`: resolves the cookie token; `null` → `401 unauthorized` (and clears the cookie if one was sent); otherwise stores the session user and token in `res.locals`; when `refreshed` is true it re-sends the cookie so the browser's expiry slides with the server's.
- `POST /api/auth/register`: body through `RegisterRequestSchema` (400 `validation` with `fields`); `auth.register(body, req.ip ?? "unknown")`; `too_many_attempts` → 429 with `Retry-After`; taken → 409 with that code and `fields`; ok → `sessions.create`, set cookie, `201 { user }` (`UserResponse`).
- `POST /api/auth/login`: body through `LoginRequestSchema`; `too_many_attempts` → 429 with `Retry-After`; `invalid_credentials` → `401` with message `"Wrong username, email or password."`; ok → session, cookie, `200 { user }`.
- `POST /api/auth/logout`: `requireAuth`; `sessions.revoke(token)`; clear cookie; `204`.
- `GET /api/auth/me`: `requireAuth`; `200 { user }` from the session user.
- Every `user` in a response has exactly the keys `id`, `username`, `displayName`, `chefId`.
- All state-changing routes are already covered by the same-origin middleware (Task 5).

**Tests:**
- `cookies.test.ts`: `readSessionToken("a=1; kc_session=tok")` → `"tok"`; `undefined` → `undefined`; the set cookie string (captured from a supertest response) contains `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=1209600`, and `Secure` only when `cookieSecure`.
- `auth.test.ts`, `describe("auth routes")` (all `POST`s send `Origin: server.origin`):
  - register → 201, `Set-Cookie` with `HttpOnly` and `SameSite=Lax`, no `Secure`; then `GET /api/auth/me` with that cookie → 200 with the same user; the body keys are exactly `id, username, displayName, chefId`.
  - With `config.cookieSecure: true` the register cookie has `Secure`.
  - The cookie value is not stored anywhere in the database (`Session.tokenHash` ≠ cookie value, and equals `hashToken(cookie value)`).
  - Duplicate username in any letter case → 409 `username_taken` with `fields.username`; duplicate email in any letter case → 409 `email_taken`.
  - Invalid body → 400 `validation` with `fields` (`{ username: "too_short" }` for `"ab"`); unknown key → 400.
  - Bad credentials: unknown user and wrong password both → 401 with byte-identical bodies.
  - The 6th failed login for one account → 429 `too_many_attempts` with a `Retry-After` header.
  - The 6th registration from the same IP within an hour → 429.
  - Logout → 204, `Set-Cookie` with `Max-Age=0`; the old cookie on `/api/auth/me` → 401.
  - Logout without a cookie → 401.
  - Expired session: `clock.advance(14 days)` → `/api/auth/me` → 401.
  - Sliding: `/api/auth/me` at +2 h → 200 with a fresh `Set-Cookie`; at +30 min → no `Set-Cookie`.
  - Same-origin: register with `Origin: https://evil.example` → 403 `forbidden_origin` and no user row; with no `Origin` → 403; with `trustProxyHops: 1`, `X-Forwarded-Host: game.example` and `Origin: https://game.example` → 201; the same headers with `trustProxyHops: 0` → 403; with `extraOrigins: ["http://localhost:5173"]` and that `Origin` → 201.
  - A 17 kB login body → 413 `payload_too_large`.
  - No response body or log line contains the password or `$argon2id$`.
  - Every success body parses with the shared `UserResponseSchema`, every error body with `ApiErrorSchema`.

**Done when:** `pnpm exec vitest run --project @kc/server apps/server/src/auth` and `pnpm exec vitest run --config vitest.integration.config.ts tests/integration/auth.test.ts` pass, and `pnpm --filter @kc/server typecheck`, `pnpm exec tsc --noEmit -p tsconfig.json`, `pnpm exec eslint` and `pnpm exec prettier --check` on the task's files pass.

---

### Task 9: Profile and settings routes

**Difficulty:** medium. Ordinary authenticated CRUD with validation against the content catalog.
**Milestone:** 2.5 (and the level-progress part of the profile read used by 7.3)
**Depends on:** Task 1, Task 3, Task 8.
**Files:** `apps/server/src/profile/profileService.ts`, `apps/server/src/profile/routes.ts`, `apps/server/src/services.ts` (modify), `apps/server/src/app.ts` (modify), `tests/integration/persistence.test.ts` (create; `describe("profile and settings")`)

**Interfaces:**
- Consumes: from `@kc/shared`: `ProfileDto`, `LevelProgressDto`, `ProfileResponse`, `UpdateProfileRequest`, `UpdateProfileRequestSchema`, `UpdateProfileResponse`, `SettingsDto`, `SettingsDtoSchema`, `UpdateSettingsRequestSchema`, `SettingsResponse`, `DEFAULT_SETTINGS`, `StarsSchema`; `createRequireAuth`, `getSessionUser` (Task 8); `ContentCatalog`, `parseOrThrow`, `ApiError` (Task 3).
- Produces:
```ts
export class ProfileService {
  constructor(deps: { prisma: PrismaClient; catalog: ContentCatalog });
  getProfile(userId: string): Promise<ProfileResponse>;
  updateProfile(userId: string, patch: UpdateProfileRequest): Promise<ProfileDto>;   // throws ApiError 400 for an unknown chef
  setChef(userId: string, chefId: string): Promise<void>;                           // used by room:setChef
  getSettings(userId: string): Promise<SettingsDto>;
  putSettings(userId: string, settings: SettingsDto): Promise<SettingsDto>;
}
export function createProfileRouter(deps: { profiles: ProfileService; requireAuth: RequestHandler; profileUpdated?: (userId: string, profile: ProfileDto) => void }): Router;
// Services gains: profiles: ProfileService. createApp mounts the router on "/api" with the requireAuth of Task 8.
```

**Behaviour** (`network-protocol.md` §1):
- All four routes need auth (`401 unauthorized` otherwise). `PATCH` and `PUT` are also under the same-origin check.
- `GET /api/profile` → `200 ProfileResponse` `{ profile, levelProgress }`. `profile` is the shared `ProfileDto`, including `userId` and `username`. `levelProgress` is every `LevelProgress` row of the user, sorted by `levelId`; `bestStars` is narrowed to `Stars` with `StarsSchema.parse` (the column is an integer 0–3).
- `PATCH /api/profile` body through `UpdateProfileRequestSchema`; a `chefId` for which `catalog.isChef` is false → `400 validation` with `fields: { chefId: "invalid" }`. Updates only the given fields. → `200 UpdateProfileResponse` `{ profile }`. `/api/auth/me` reflects the change immediately (it reads the profile per request). After the update the route calls `profileUpdated(userId, profile)` (a synchronous callback from `createApp`'s options, wired in `bootstrap.ts` to `Realtime.profileUpdated`; a throw is ignored): the user's live socket takes the new `chefId` and `displayName`, which the next `room:create` or `room:join` uses; a room the user is already in is unchanged, and a socket that registered after the handshake but before the commit keeps the old values until it reconnects (`tests/integration/profile-live.test.ts`).
- `GET /api/settings` → `200 SettingsResponse` `{ settings }`. The four stored columns are assembled into one object and parsed with `SettingsDtoSchema`. If that fails, each field is tried on its own by parsing `{ ...DEFAULT_SETTINGS, [field]: stored[field] }` and keeping the stored value only if that passes; every other field falls back to `DEFAULT_SETTINGS` (`SettingsDtoSchema` is typed `z.ZodType<SettingsDto>` and has no `.shape` to pick parts from). An empty stored `keyBindings` `{}` is valid; a stored binding in an older form (a string instead of an array) falls back to `{}`.
- `PUT /api/settings` body through `UpdateSettingsRequestSchema` (strict; `keyBindings` maps a `KeyAction` to an array of one or two `KeyboardEvent.code` values, ruling) and replaces all four fields → `200 { settings }`.
- A user can only read and change their own rows: every query is keyed by the session's `userId`, never by a request parameter.

**Tests:** (`persistence.test.ts`, `describe("profile and settings")`, users from `seedUser`)
- All four routes without a cookie → 401.
- `GET /api/profile` for a new user → `userId` and `username` of that user, display name = username, chef `tomato`, all counters 0, `levelProgress: []`; the body parses with `ProfileResponseSchema`.
- `PATCH { displayName: "  Chef Bob  " }` → 200 with `"Chef Bob"`, and a second `GET` shows it.
- `PATCH { displayName: "A" }` → 400 `fields.displayName = "too_short"`; `"Bob\u0007"` → `invalid_chars`; `{}` → 400; `{ chefId: "banana" }` → 400 `fields.chefId = "invalid"`; `{ chefId: "basil" }` → 200, and `/api/auth/me` shows `basil`.
- `PATCH` with a foreign `Origin` → 403.
- `GET /api/settings` for a new user equals `DEFAULT_SETTINGS`.
- `PUT` a valid settings object (Vietnamese, high quality, `keyBindings: { interact: ["KeyF"], moveUp: ["KeyW", "ArrowUp"] }`) → 200; `GET` returns it exactly.
- `PUT` with `audio.master: 1.5` → 400 with `fields.audio`; with `language: "fr"` → 400; with `graphics` missing → 400; with `keyBindings: { interact: "KeyF" }` (not an array), with three codes for one action, or with an unknown action `fly` → 400 with `fields.keyBindings`; nothing changed in the database.
- A `PlayerSettings` row whose stored `keyBindings` is `{ "interact": "KeyF" }` (old string form, written directly with Prisma) → `GET` returns `keyBindings: {}` and the other three stored fields unchanged.
- User A's `PATCH` and `PUT` leave user B's rows unchanged.

**Done when:** `pnpm exec vitest run --config vitest.integration.config.ts tests/integration/persistence.test.ts` passes, and `pnpm --filter @kc/server typecheck`, `pnpm exec tsc --noEmit -p tsconfig.json`, `pnpm exec eslint` and `pnpm exec prettier --check` on the task's files pass.

---

### Task 10: Room codes and the Room state machine

**Difficulty:** hard. The lobby state machine: phases, slots, readiness, host rules and the error precedence are all subtle and all observable by players.
**Milestone:** 3.2
**Depends on:** Task 2, Task 3.
**Files:** `apps/server/src/rooms/codes.ts`, `apps/server/src/rooms/codes.test.ts`, `apps/server/src/rooms/Room.ts`, `apps/server/src/rooms/Room.test.ts`

**Interfaces:**
- Consumes: `RandomSource` (Task 2); `RoomState`, `RoomPhase`, `SocketErrorCode`, `ROOM_CODE_ALPHABET`, `ROOM_CODE_LENGTH`, `roomCodeSchema` from `@kc/shared`; `LIMITS` (`roomCapacity`, `minPlayersToStart`).
- Produces:
```ts
// rooms/codes.ts — the alphabet and length are the shared constants; they are not redefined here
export function generateRoomCode(random: RandomSource): string;
export function normalizeRoomCode(input: string): string | null;       // roomCodeSchema.safeParse: trim + uppercase; null if not 6 alphabet chars
// rooms/Room.ts
export type RoomErrorCode = Exclude<SocketErrorCode, "unauthorized" | "invalid_payload" | "rate_limited">;
  // = room_not_found | room_full | match_in_progress | already_in_room | not_in_room | not_host
  //   | not_enough_players | players_not_ready | invalid_level | invalid_chef | wrong_phase
export type RoomOutcome<T> = { ok: true; value: T } | { ok: false; code: RoomErrorCode };   // not the shared ack type RoomResult
export interface RoomMember { userId: string; displayName: string; chefId: string }
export interface RoomPlayerState extends RoomMember {
  slot: 0 | 1 | 2 | 3; ready: boolean; connected: boolean; disconnectedAt: number | null;
}
export class Room {
  constructor(opts: { code: string; host: RoomMember; levelId: string; now: number });
  readonly code: string;
  get phase(): RoomPhase; get hostUserId(): string; get levelId(): string;
  get matchId(): string | null; get lastActivityAt(): number;
  players(): readonly RoomPlayerState[];                 // ordered by slot
  player(userId: string): RoomPlayerState | undefined;
  connectedPlayers(): readonly RoomPlayerState[];
  addPlayer(member: RoomMember, now: number): RoomOutcome<RoomPlayerState>;
  removePlayer(userId: string, now: number): RoomOutcome<{ slot: number; newHostUserId: string | null; empty: boolean }>;
  setReady(userId: string, ready: boolean, now: number): RoomOutcome<void>;
  setChef(userId: string, chefId: string, isChef: (id: string) => boolean, now: number): RoomOutcome<void>;
  setLevel(userId: string, levelId: string, isLevel: (id: string) => boolean, now: number): RoomOutcome<void>;
  checkStart(userId: string): RoomOutcome<void>;
  beginMatch(matchId: string, now: number): { removedUserIds: string[] };     // → countdown
  markPlaying(): void;                                                         // countdown → playing
  markResults(now: number): void;                                              // playing → results
  checkRestart(userId: string): RoomOutcome<void>;
  checkBackToLobby(userId: string): RoomOutcome<void>;
  backToLobby(now: number): { removedUserIds: string[] };                     // results → lobby
  setConnected(userId: string, connected: boolean, now: number): void;
  migrateHost(): string | null;
  toState(): RoomState;
}
```

**Behaviour** (`network-protocol.md` §3):
- Codes: 6 characters, each `ROOM_CODE_ALPHABET[random.int(32)]`. `normalizeRoomCode(" abc234 ")` → `"ABC234"`; inputs containing `0`, `O`, `1`, `I` or of another length → `null`.
- A new room is in `lobby`, the creator in slot 0 as host, `connected: true`, `ready: false`, `levelId` given, `matchId: null`.
- `addPlayer`: phase not `lobby` → `match_in_progress`; 4 players → `room_full`; takes the lowest free slot. The caller (RoomManager) checks `already_in_room`.
- `removePlayer`: not a member → `not_in_room`. Frees the slot. If the leaver was host, the host passes at once (in any phase) to the connected player with the lowest slot, or, if nobody is connected, the lowest slot; `newHostUserId` reports it. `empty` is true when no players remain.
- Error precedence for every action: `not_in_room`, then `not_host` (for host-only actions), then `wrong_phase`, then the action's own codes.
- `setReady`: lobby only.
- `setChef`: lobby only; `isChef` false → `invalid_chef`. Does not clear ready flags.
- `setLevel`: host only, lobby only; `isLevel` false → `invalid_level`; clears every player's `ready`.
- `checkStart`: host only, lobby only; fewer than 2 connected players → `not_enough_players`; a connected player not ready → `players_not_ready`.
- `beginMatch`: removes every disconnected player (ruling: players disconnected at match start are removed; they were in their 20 s lobby hold, and a match only includes connected players) and returns their ids; sets `matchId`, phase `countdown`.
- `checkRestart` ("Play again"): host only (ruling), `results` phase only, at least 2 connected → else `not_enough_players`. A restart then calls `beginMatch` again (which removes still-disconnected players, as `network-protocol.md` §3 "After a match" requires).
- `checkBackToLobby` ("Back to lobby"): host only (ruling), `results` only. `backToLobby` removes disconnected players, clears all ready flags, sets `matchId: null`, phase `lobby`.
- `setConnected(false)` sets `disconnectedAt = now`; `true` clears it. No phase or slot change here (timers are in RoomManager).
- `migrateHost`: makes the connected player with the lowest slot host and returns their id, or returns `null` (host unchanged) if nobody is connected.
- `lastActivityAt` is updated by every successful mutating call that takes `now`.
- `toState()` returns exactly `RoomState`: `code`, `phase`, `hostUserId`, `levelId`, `players` (slot order, each `{ userId, slot, displayName, chefId, ready, connected }`), `matchId`.

**Tests:** (`codes.test.ts`, `Room.test.ts`; one test per rule)
- `generateRoomCode(scriptedRandom({ ints: [0, 1, 2, 3, 30, 31] }))` → `"ABCD89"`; 1000 generated codes all match `/^[ABCDEFGHJKLMNPQRSTUVWXYZ2-9]{6}$/`.
- `normalizeRoomCode`: `"abcd23"` → `"ABCD23"`; `"ABCD0O"` → null; `"ABC23"` → null.
- Creator is host in slot 0; joiners get slots 1, 2, 3; the 5th → `room_full`; after slot 1 leaves, the next joiner gets slot 1.
- Join while `countdown`, `playing` or `results` → `match_in_progress`.
- `checkStart` with one player → `not_enough_players`; with two where one is not ready → `players_not_ready`; by a non-host → `not_host`; all ready → ok; outside lobby → `wrong_phase`; a disconnected unready player does not block start, and `beginMatch` removes them.
- `setLevel` by non-host → `not_host`; to `"moon-base"` → `invalid_level`; valid → all ready flags false.
- `setChef("banana")` → `invalid_chef`; in `playing` → `wrong_phase`; non-member → `not_in_room`.
- Host leaving promotes the lowest connected slot (slots 0 host, 1 disconnected, 2 connected → slot 2 becomes host); last player leaving → `empty: true`.
- `checkRestart` outside results → `wrong_phase`; by a non-host in results → `not_host`; with one connected → `not_enough_players`; `checkBackToLobby` by a non-host → `not_host`; `backToLobby` removes disconnected players and clears ready.
- `toState()` of a 3-player room matches an expected literal object and parses with the shared `RoomStateSchema` (use real-looking UUIDs for user ids).

**Done when:** `pnpm exec vitest run --project @kc/server apps/server/src/rooms` passes, and `pnpm --filter @kc/server typecheck`, `pnpm exec eslint` and `pnpm exec prettier --check` on the task's files pass.

---

### Task 11: RoomManager with timers

**Difficulty:** hard. Owns every room timer (slot hold, host migration, empty-room deletion, idle close) and the one-room-per-user index; timer races are the classic bug here.
**Milestone:** 3.2
**Depends on:** Task 10.
**Files:** `apps/server/src/rooms/RoomManager.ts`, `apps/server/src/rooms/RoomManager.test.ts`

**Interfaces:**
- Consumes: `Room`, `RoomMember`, `RoomOutcome`, `generateRoomCode`, `normalizeRoomCode` (Task 10); `Clock`, `RandomSource`, `LIMITS` (Task 2); `ContentCatalog` (Task 3).
- Produces:
```ts
export type RoomRemovalReason = "left" | "slot_expired" | "dropped_after_match";
export interface RoomManagerListener {
  roomChanged(room: Room): void;
  roomClosed(room: Room, reason: "idle" | "empty", formerUserIds: readonly string[]): void;
  playerRemoved(room: Room, userId: string, reason: RoomRemovalReason): void;
}
export class RoomManager {
  constructor(deps: { clock: Clock; random: RandomSource; catalog: ContentCatalog });
  addListener(listener: RoomManagerListener): void;
  create(user: RoomMember): RoomOutcome<Room>;
  join(user: RoomMember, code: string): RoomOutcome<Room>;
  leave(userId: string): RoomOutcome<{ room: Room; slot: number; phaseAtLeave: RoomPhase }>;
  get(code: string): Room | undefined;
  findByUser(userId: string): Room | undefined;
  setReady(userId: string, ready: boolean): RoomOutcome<Room>;
  setChef(userId: string, chefId: string): RoomOutcome<Room>;
  setLevel(userId: string, levelId: string): RoomOutcome<Room>;
  start(userId: string): RoomOutcome<{ room: Room; matchId: string }>;
  restart(userId: string): RoomOutcome<{ room: Room; matchId: string }>;
  backToLobby(userId: string): RoomOutcome<Room>;
  markPlaying(code: string): void;
  markResults(code: string): void;
  connect(userId: string): Room | undefined;     // marks connected, cancels that user's hold timers
  disconnect(userId: string): void;
  closeAll(): void;                              // clears every timer (shutdown)
  roomCount(): number;
}
```

**Behaviour** (`network-protocol.md` §3 "Lifecycle rules"):
- `create`: caller already in a room → `already_in_room`. Code from `generateRoomCode`, retried while it collides with a live room. Level = `catalog.defaultLevelId`.
- `join`: `normalizeRoomCode` failing or no such room → `room_not_found`; caller in any room (including this one) → `already_in_room`; then `Room.addPlayer` rules.
- `start` / `restart`: on success, a new match id from `random.uuid()`, `Room.beginMatch`; each removed user gets `playerRemoved(…, "dropped_after_match")` (or `"slot_expired"` for a lobby start) and leaves the user index, and their pending hold timers are cancelled.
- `backToLobby`: removed users get `playerRemoved(…, "dropped_after_match")`.
- Every successful mutation calls `roomChanged(room)` once, after the change.
- `disconnect(userId)` by phase:
  - `lobby`: start a 20 s timer (`LIMITS.lobbySlotHoldMs`); when it fires the player is removed (`playerRemoved(…, "slot_expired")`; host passes per Task 10).
  - `countdown` / `playing`: the slot is held until the match ends; no slot timer.
  - `results`: the slot is held until restart or back to lobby; if the user is host, start the 20 s host-migration timer.
  - In every phase: if no player is connected any more, start the 60 s empty-room timer (`LIMITS.emptyRoomMs`).
- `markResults(code)`: if the host is disconnected, start the host-migration timer for `max(0, 20 s − (now − host.disconnectedAt))`. In `lobby` the host's slot hold already covers migration.
- Host-migration timer firing: `room.migrateHost()`; `roomChanged` if the host changed.
- `connect(userId)`: if the user owns a slot: `setConnected(true)`, cancel their slot-hold and host-migration timers, cancel the empty-room timer, `roomChanged`, return the room. Otherwise `undefined`.
- Empty-room timer firing: the room is deleted, every user index entry removed, `roomClosed(room, "empty", ids)`. This also abandons a running match (the coordinator listens, Task 15).
- A room whose last player leaves (`removePlayer` → `empty`) is deleted at once with `roomClosed(room, "empty", [])`.
- Idle lobby: every successful mutation of a lobby room (and entering `lobby`) restarts a 30 min timer (`LIMITS.idleLobbyMs`); if it fires while the room is still in `lobby`, the room is deleted with `roomClosed(room, "idle", ids)`. Leaving `lobby` cancels it.
- Every timer is created with `clock.setTimeout` and cancelled when its room is deleted; `closeAll` cancels all of them.

**Tests:** (ManualClock, `scriptedRandom` for codes and ids, a recording listener)
- `create` twice by one user → `already_in_room`; a code collision is retried (script the first code to equal an existing room's).
- `join("abc234")` finds room `ABC234`; an unknown code → `room_not_found`; joining while in another room → `already_in_room`; the 5th player → `room_full`.
- `findByUser` tracks join, leave and removal.
- Lobby disconnect: at +19 999 ms the player still holds the slot; at +20 000 ms they are removed and `roomChanged` fires; reconnecting at +10 s cancels the removal.
- Host disconnects in lobby → after 20 s the lowest connected slot is host.
- Disconnect during `playing` → no removal after 10 minutes of fake time while another player is connected.
- Results phase: host disconnected at match end → after 20 s host migrates; a host who reconnects at +5 s stays host.
- An empty room is deleted after 60 s (all players disconnected in `playing`) with `roomClosed(…, "empty")`, and `findByUser` then returns `undefined` for everyone; a reconnect at +59 s cancels it.
- The last player leaving deletes the room immediately.
- Idle: a lobby with no actions for 30 min → `roomClosed(…, "idle")`; an action at +29 min pushes it to +59 min; a room in `playing` is never closed for idleness.
- `restart` removes players still disconnected and reports `dropped_after_match`; `backToLobby` does the same and clears ready flags.
- A lobby `start` with a disconnected, unready member removes them with `playerRemoved(…, "slot_expired")` and cancels their slot-hold timer (`pendingTimers()` drops accordingly).
- `closeAll` leaves `pendingTimers()` at 0.

**Done when:** `pnpm exec vitest run --project @kc/server apps/server/src/rooms` passes, and `pnpm --filter @kc/server typecheck`, `pnpm exec eslint` and `pnpm exec prettier --check` on the task's files pass.

---

### Task 12: Socket authentication, one socket per user, session re-checks and socket limits

**Difficulty:** hard. Security-critical and concurrency-sensitive: the handshake, socket replacement and periodic re-checks interact.
**Milestone:** 3.1
**Depends on:** Task 3, Task 5, Task 6, Task 8; the orchestrator's shared protocol update (`room:none` in `ServerToClientEvents`).
**Files:** `apps/server/src/realtime/types.ts`, `apps/server/src/realtime/socketAuth.ts`, `apps/server/src/realtime/connections.ts`, `apps/server/src/realtime/socketGuard.ts`, `apps/server/src/realtime/socketGuard.test.ts`, `apps/server/src/realtime/socketServer.ts`, `apps/server/src/bootstrap.ts` (modify: create the realtime layer, register its disposer), `tests/integration/helpers/sockets.ts`, `tests/integration/socket-auth.test.ts`

**Interfaces:**
- Consumes: `Server`, `Socket` from `socket.io` 4.8.4; `ClientToServerEvents`, `ServerToClientEvents` from `@kc/shared` (including `room:none` from the shared protocol update); `isAllowedOrigin`, `SlidingWindowLimiter` (Task 5); `SessionService`, `SessionUser` (Task 6); `readSessionToken` (Task 8); `Clock`; `LIMITS` (`socketSessionRecheckMs`, `socketInputs`, `socketLobbyRequests`, `socketInvalidPayloads`); `ServerDeps`, `Services`, `RunningServer` (Task 3); `services.disposers` (Task 5).
- Produces:
```ts
// realtime/types.ts — event names come from @kc/shared; incoming payloads are untrusted, so they are typed unknown
import type { ClientToServerEvents, ServerToClientEvents } from "@kc/shared";
export type RawClientEvents = { [K in keyof ClientToServerEvents]: (payload: unknown, ack?: unknown) => void };
export interface SocketData { user: SessionUser; token: string }
export type KcServer = Server<RawClientEvents, ServerToClientEvents, Record<string, never>, SocketData>;
export type KcSocket = Socket<RawClientEvents, ServerToClientEvents, Record<string, never>, SocketData>;
// realtime/socketAuth.ts
export function createHandshakeMiddleware(deps: { config: AppConfig; sessions: SessionService; logger: Logger }):
  (socket: KcSocket, next: (err?: Error) => void) => void;
// realtime/connections.ts
export class ConnectionRegistry {
  register(socket: KcSocket): KcSocket | undefined;     // returns the socket it replaced
  current(userId: string): KcSocket | undefined;
  isCurrent(socket: KcSocket): boolean;
  unregister(socket: KcSocket): boolean;               // false if the socket was already replaced
}
// realtime/socketGuard.ts
export class SocketGuard {
  constructor(clock: Clock);
  allowInput(socketId: string): boolean;               // 90 per 1 s
  allowLobby(socketId: string): boolean;               // 10 per 1 s
  recordInvalid(socketId: string): boolean;            // records one; true when more than 20 in 10 s → disconnect
  forget(socketId: string): void;
}
// realtime/socketServer.ts
export interface Realtime { io: KcServer; connections: ConnectionRegistry; guard: SocketGuard; close(): void }
export function createRealtime(io: KcServer, deps: ServerDeps, services: Services): Realtime;
// bootstrap.ts: RunningServer gains `realtime: Realtime`; its `io` is typed KcServer
// tests/integration/helpers/sockets.ts
export function connectSocket(server: TestServer, opts: { cookie?: string; origin?: string | null; headers?: Record<string, string> }): Promise<ClientSocket>;
export function connectError(server: TestServer, opts: Parameters<typeof connectSocket>[1]): Promise<string>;  // resolves to connect_error message
export function nextEvent<T>(socket: ClientSocket, event: string): Promise<T>;
export function emitAck<T>(socket: ClientSocket, event: string, payload: unknown): Promise<T>;   // resolves to the ack
```

**Behaviour** (`network-protocol.md` §2, `architecture.md` §4):
- Handshake middleware: `isAllowedOrigin` with `socket.handshake.headers.origin`, `.host` and `["x-forwarded-host"]` → false → `next(new Error("forbidden_origin"))` (a missing `Origin` is refused too, ruling). Then `readSessionToken(headers.cookie)` → `sessions.resolve` → `null` → `next(new Error("unauthorized"))`. Otherwise sets `socket.data.user` and `socket.data.token` (memory only, never logged) and calls `next()`. A database error also refuses with `unauthorized` and is logged without the token. (Verified: a middleware error reaches the client as `connect_error` with `err.message` equal to the given message.)
- The Socket.IO server options set in `startServer` (Task 3) stay: `transports: ["websocket"]`, msgpack parser, `maxHttpBufferSize: LIMITS.socketMaxPayloadBytes` (verified: a larger message closes the connection with "transport error"). `startServer` creates the server as `KcServer`, then calls `createRealtime(io, deps, services)` and returns it as `realtime`.
- On `connection`: `connections.register(socket)`; if it replaced an older socket, the old one gets `session:replaced` `{}` and is disconnected with `disconnect(true)`. The old socket's `disconnect` handler sees `unregister` return false and does nothing else (Task 16 relies on this).
- Session re-check: per socket, `clock.setInterval(LIMITS.socketSessionRecheckMs)` calls `sessions.resolve(socket.data.token)`; `null` → emit `session:expired` `{}` and disconnect. The interval is cleared on disconnect. A database error skips that check (logged) rather than disconnecting.
- `SocketGuard` uses three `SlidingWindowLimiter`s keyed by socket id with the `LIMITS.socketInputs`, `socketLobbyRequests`, `socketInvalidPayloads` values. `allowInput`/`allowLobby` are `tryConsume`. `recordInvalid` records the event and returns `count > LIMITS.socketInvalidPayloads.limit` (ruling: 20 invalid messages in 10 s are tolerated, the 21st disconnects). `forget` resets all three for a socket on disconnect, so these limiters are not added to `services.limiters`.
- `createRealtime` wires the middleware and connection handling; room and match handlers are added by Tasks 13–16. `Realtime.close()` clears every per-socket interval; Tasks 13, 15 and 18 extend it to stop their timers. It is idempotent.
- `startServer` pushes `() => realtime.close()` onto `services.disposers` right after creating it. `close()` (Task 5) runs the disposers after `io.close()` has disconnected every socket, so anything a `disconnect` handler starts (room hold timers from Task 13 on) is stopped too. After `close()`, `pendingTimers()` is 0.
- `connectSocket` uses `socket.io-client` (root dependency) with `transports: ["websocket"]`, the msgpack parser (`socket.io-msgpack-parser`), `reconnection: false`, `forceNew: true`, `extraHeaders` with `Cookie` and `Origin` (default `server.origin`; `null` omits it). Verified: in Node, `extraHeaders` are sent on the WebSocket handshake. `emitAck` uses `socket.timeout(2000).emitWithAck` or an ack callback.

**Tests:**
- `socketGuard.test.ts` (ManualClock): 90 `allowInput` → true, the 91st → false, after `advance(1000)` → true; lobby 10/11; `recordInvalid` false 20 times, true on the 21st; at +10 s the count has dropped; `forget` resets.
- `socket-auth.test.ts`:
  - No cookie → `connect_error` `unauthorized`; a garbage cookie → `unauthorized`; an expired session (advance 14 days) → `unauthorized`.
  - A valid cookie with `Origin: https://evil.example` → `forbidden_origin`; with no `Origin` → `forbidden_origin`.
  - A valid cookie and same origin → connects; with `trustProxyHops: 1`, `X-Forwarded-Host: game.example` and `Origin: https://game.example` → connects.
  - A second connection by the same user → the first receives `session:replaced` and then `disconnect` with reason `io server disconnect`; the second stays connected.
  - Logout through `POST /api/auth/logout`, then `clock.advanceAsync(60 000)` → the socket receives `session:expired` and is disconnected; a socket whose session is still valid stays connected after the same advance.
  - A 20 kB message closes the socket.
  - With two sockets connected, `server.close()` leaves `server.clock.pendingTimers()` at 0.

**Done when:** `pnpm exec vitest run --project @kc/server apps/server/src/realtime apps/server/src/bootstrap.test.ts apps/server/src/bootstrap.pruning.test.ts` and `pnpm exec vitest run --config vitest.integration.config.ts tests/integration/socket-auth.test.ts` pass, and `pnpm --filter @kc/server typecheck`, `pnpm exec tsc --noEmit -p tsconfig.json`, `pnpm exec eslint` and `pnpm exec prettier --check` on the task's files pass.

---

### Task 13: Room events over Socket.IO

**Difficulty:** medium. Wiring validated, rate-limited, acknowledged events onto the RoomManager; the rules themselves are already tested.
**Milestone:** 3.3
**Depends on:** Task 9, Task 11, Task 12.
**Files:** `apps/server/src/realtime/schemas.ts`, `apps/server/src/realtime/handle.ts`, `apps/server/src/realtime/roomHandlers.ts`, `apps/server/src/realtime/socketServer.ts` (modify), `apps/server/src/services.ts` (modify), `tests/integration/rooms.test.ts`

**Interfaces:**
- Consumes: `roomClientPayloadSchemas`, `matchClientPayloadSchemas`, `RoomState`, `RoomResult`, `RoomResyncResult`, `AckResponse`, `Err`, `SocketErrorCode`, `RoomClosed`, `Snapshot` from `@kc/shared`; `Room`, `RoomOutcome`, `RoomManager`, `RoomManagerListener` (Tasks 10–11); `ProfileService.setChef` (Task 9); `SocketGuard`, `ConnectionRegistry`, `KcSocket`, `KcServer`, `Realtime` (Task 12).
- Produces:
```ts
// realtime/schemas.ts — the one place that maps event names to the shared schemas (no server-side schemas)
export const clientPayloadSchemas = { ...roomClientPayloadSchemas, ...matchClientPayloadSchemas } as const;
export type LobbyEvent = keyof typeof roomClientPayloadSchemas;
// realtime/handle.ts
type HandlerResult = Record<string, unknown> | Err;      // a plain object becomes { ok: true, ...result }
export function onLobbyRequest<K extends LobbyEvent>(
  socket: KcSocket, guard: SocketGuard, logger: Logger, event: K,
  handler: (payload: z.output<(typeof clientPayloadSchemas)[K]>) => Promise<HandlerResult> | HandlerResult,
): void;
export const roomChannel: (code: string) => string;     // "room:" + code
// realtime/roomHandlers.ts
export interface MatchLauncher { launch(room: Room): void; keyframeFor(userId: string): Snapshot | undefined }
export const noMatchLauncher: MatchLauncher;            // launch does nothing; keyframeFor → undefined (replaced in Task 15)
export function registerRoomHandlers(socket: KcSocket, deps: { rooms: RoomManager; profiles: ProfileService; guard: SocketGuard; logger: Logger; launcher: MatchLauncher }): void;
export function createRoomBroadcaster(io: KcServer, connections: ConnectionRegistry): RoomManagerListener;
// Services gains: rooms: RoomManager (createServices builds it from deps.clock, deps.random, deps.catalog, deps.logger)
```

**Behaviour** (`network-protocol.md` §2 "Acks", "Rate limits", §3):
- `onLobbyRequest` for every `room:*` event: if `ack` is not a function → `guard.recordInvalid` and ignore (verified: an emit without an ack callback arrives with `ack` undefined). If `!guard.allowLobby(socket.id)` → ack `{ ok: false, code: "rate_limited" }`. Parse the payload with `clientPayloadSchemas[event]`; failure (including a missing payload: clients send `{}`) → ack `{ ok: false, code: "invalid_payload" }` and `recordInvalid`; when `recordInvalid` returns true, disconnect the socket. Then run the handler; a thrown error → ack `{ ok: false, code: "invalid_payload" }` and log (without the payload). Success → ack `{ ok: true, ...result }`. Every ack matches the shared `AckResponse` for that event.
- Handlers (the user is `socket.data.user`, the member is `{ userId, displayName, chefId }` from it):
  - `room:create` → `rooms.create`; socket joins `roomChannel(code)`; ack `{ ok: true, room: RoomState }` (`RoomResult`).
  - `room:join { code }` (the schema has already trimmed and uppercased it) → `rooms.join`; join the channel; ack `{ ok: true, room }`.
  - `room:leave` → `rooms.leave`; socket leaves the channel; ack `{ ok: true }`.
  - `room:setReady { ready }`, `room:setLevel { levelId }` → ack `{ ok: true }`.
  - `room:setChef { chefId }` → on success also `profiles.setChef(userId, chefId)`; a database failure is logged and the ack is still ok.
  - `room:start` → `rooms.start` then `launcher.launch(room)`; ack `{ ok: true }`.
  - `room:restart` ("Play again", host only) → `rooms.restart` then `launcher.launch(room)`; `room:backToLobby` (host only) → `rooms.backToLobby`. A non-host gets `not_host` (ruling).
  - `room:resync` → not in a room → `not_in_room`; else ack `{ ok: true, room, keyframe? }` (`RoomResyncResult`) with `keyframe = launcher.keyframeFor(userId)` when defined.
  - Any `RoomOutcome` failure → ack `{ ok: false, code }`.
- `createRoomBroadcaster`: `roomChanged` → `io.to(roomChannel(code)).emit("room:state", room.toState())`. `roomClosed` → emit `room:closed` `{ reason }` (`RoomClosed`) to the channel, then `io.in(channel).socketsLeave(channel)`. `playerRemoved` → that user's current socket (if any) leaves the channel.
- `createRealtime` registers the broadcaster as a `RoomManager` listener and calls `registerRoomHandlers` for every connection. `Realtime.close()` also calls `services.rooms.closeAll()` (after the sockets are gone, Task 12's order), so no room timer survives `close()`.

**Tests:** (`rooms.test.ts`; 4 seeded users, `connectSocket`)
- Unauthorized room access: a socket without a cookie cannot connect (`unauthorized`); an authenticated user in no room → `room:setReady` acks `not_in_room`, `room:start` acks `not_in_room`; `room:join` with code `ZZZZZZ` → `room_not_found`.
- Walkthrough: A creates (ack room with A in slot 0 as host, phase `lobby`, level `starter-kitchen`); B, C, D join by the lowercase code and get slots 1, 2, 3; after each join all members receive `room:state` with the new player list; a 5th user → `room_full`.
- Readiness: A starts with C not ready → `players_not_ready`; B starts → `not_host`; all ready → `room:start` acks ok and every client receives `room:state` with phase `countdown`.
- A 5th user's `room:join` on the started room → `match_in_progress`.
- `setLevel` by B → `not_host`; to `"moon-base"` → `invalid_level`; by A to `night-market` → everyone's `ready` is false in the broadcast.
- `setChef("banana")` → `invalid_chef`; `setChef("mango")` → ok, broadcast shows it, and `PlayerProfile.chefId` is `mango` in the database.
- Payload `{ code: 5 }` on `room:join` → `invalid_payload`; an emit without an ack function gets no reply and the socket stays usable.
- 11 lobby requests within the same instant → the 11th acks `rate_limited`; after `advance(1000)` requests work again.
- 21 invalid payloads within 10 s (sent in bursts of at most 10 with `advance(1000)` between, so the lobby rate limit does not answer first) → the socket is disconnected; 20 leave it connected.
- Host departure: A leaves → B is host in the next `room:state`. Last player leaves → the code then gives `room_not_found`.
- Cleanup: two players in a lobby both disconnect → after `advanceAsync(20 000)` the room is gone. A connected lobby left idle → after `advanceAsync(30 min)` its clients receive `room:closed { reason: "idle" }`.
- Acks parse with the shared ack schemas (`RoomAckSchema` for create and join, `OkAckSchema` for the others).
- With a room open and one member disconnected (slot hold running), `server.close()` leaves `server.clock.pendingTimers()` at 0.

**Done when:** `pnpm exec vitest run --config vitest.integration.config.ts tests/integration/rooms.test.ts` passes, and `pnpm --filter @kc/server typecheck`, `pnpm exec tsc --noEmit -p tsconfig.json`, `pnpm exec eslint` and `pnpm exec prettier --check` on the task's files pass.

---

### Task 14: Match engine port, fake engine and MatchRunner

**Difficulty:** hard. The fixed-timestep loop with catch-up limits, snapshot and keyframe cadence, event routing and input checks, all under injected time.
**Milestone:** 3.5 (server half)
**Depends on:** Task 2, Task 3; the orchestrator's shared protocol update (`MatchResult.players[].chefId`, ruling D-1).
**Files:** `apps/server/src/match/engine.ts`, `apps/server/src/match/fakeEngine.ts`, `apps/server/src/match/fakeEngine.test.ts`, `apps/server/src/match/inputGate.ts`, `apps/server/src/match/inputGate.test.ts`, `apps/server/src/match/MatchRunner.ts`, `apps/server/src/match/MatchRunner.test.ts`, `apps/server/src/deps.ts` (modify: add `engine`), `apps/server/src/server.ts` (modify: pass `new FakeEngine()` until Task 20), `apps/server/src/testing/deps.ts` (modify: `engine: new FakeEngine()`), `tests/integration/helpers/testServer.ts` (modify: default `engine: new FakeEngine()`)

**Interfaces:**
- Consumes: `InputMsg`, `Snapshot`, `PlayerSnap`, `GameEvent`, `MatchResult`, `MatchStart`, `MatchStartPlayer`, `DifficultyProfile`, `Stars`, `PLAYER_FLAG`, `TICK_RATE`, `SNAPSHOT_EVERY_TICKS`, `KEYFRAME_EVERY_TICKS`, `COUNTDOWN_SECONDS` from `@kc/shared`; `Clock`, `ManualClock`, `LIMITS` (`loopIntervalMs`, `maxTicksPerWake`, `maxBacklogTicks`); `ServerDeps`, `createUnitTestDeps`, `startTestServer` (Task 3).
- Produces:
```ts
// match/engine.ts — mirrors the core functions of contracts.md §3.12–3.13 one to one
// (structurally the same as core's MatchPlayerInit and MatchPhase; the server does not import core types before Task 20)
export interface MatchPlayerInit { slot: 0 | 1 | 2 | 3; userId: string; chefId: string; displayName: string }
export type EnginePhase = "countdown" | "playing" | "finished";
export interface EngineInfo { phase: EnginePhase; tick: number; startsAtTick: number; endsAtTick: number; profile: DifficultyProfile }
export interface EngineMatch {
  queueInput(slot: number, input: InputMsg): void;
  tick(): GameEvent[];                                   // one 1/60 s tick (the adapter passes TICK_DT)
  snapshot(forSlot: number, full: boolean): Snapshot;    // pure
  commitSnapshot(): void;                                // once per broadcast tick, after every player's snapshot
  result(): MatchResult;
  info(): EngineInfo;
  setPlayerConnected(slot: number, connected: boolean): void;
  removePlayer(slot: number): void;
}
export interface MatchEngine {
  createMatch(opts: { matchId: string; levelId: string; players: readonly MatchPlayerInit[]; seed: number }): EngineMatch;
}
// match/fakeEngine.ts
export const FAKE_PROFILE: DifficultyProfile;   // { orderInterval: 20, maxActiveOrders: 4, recipeWeights: { ramen: 1 }, deadlineMultiplier: 1,
                                                //   starThresholds: [10, 20, 30], plateCount: 0, bowlCount: 2, extraStations: [] }
export class FakeEngine implements MatchEngine {
  constructor(opts?: { playTicks?: number });   // default 600; the countdown is fixed by the contract (G13)
  readonly created: FakeMatch[];
  createMatch(opts: { matchId: string; levelId: string; players: readonly MatchPlayerInit[]; seed: number }): FakeMatch;
}
export class FakeMatch implements EngineMatch {
  readonly calls: { connected: [number, boolean][]; removed: number[]; queued: [number, InputMsg][]; commits: number[] };
  positionOf(slot: number): { x: number; y: number };
  finishNow(): void;                    // the next tick ends the match
}
// match/inputGate.ts
export type InputVerdict = "accepted" | "invalid" | "wrong_phase" | "not_in_match";
export function checkInput(input: InputMsg, phase: EnginePhase, slotActive: boolean):
  { verdict: "accepted"; input: InputMsg } | { verdict: Exclude<InputVerdict, "accepted"> };
// match/MatchRunner.ts
export interface MatchInit { matchId: string; levelId: string; players: readonly MatchPlayerInit[]; seed: number }
export interface MatchSink {
  snapshot(slot: number, snap: Snapshot): void;   // called once per connected, active slot on a broadcast tick
  events(events: GameEvent[], onlySlot: number | null): void;
  playing(): void;
  ended(result: MatchResult): void;
}
export class MatchRunner {
  constructor(deps: { engine: MatchEngine; clock: Clock; sink: MatchSink });
  start(init: MatchInit): void;
  stop(): void;
  get running(): boolean;
  get matchId(): string; get startedAt(): Date; get endedAt(): Date | null;
  phase(): EnginePhase;
  matchStartFor(slot: number): MatchStart;
  keyframeFor(slot: number): Snapshot;
  submitInput(slot: number, input: InputMsg): InputVerdict;
  setConnected(slot: number, connected: boolean): void;
  removePlayer(slot: number): void;
}
// ServerDeps gains: engine: MatchEngine. createUnitTestDeps() and startTestServer() default it to new FakeEngine();
// startTestServer accepts an `engine` override like every other dependency.
```
(The master plan's `MatchRunner: start(room) / stop()` becomes `start(init)`: the runner takes the match roster, not the `Room`, so it does not depend on the room module.)

**Behaviour** (`architecture.md` §4 "MatchRunner", `network-protocol.md` §4):
- `start`: `engine.createMatch`, records `startedAt = new Date(clock.now())`, marks every player slot active and connected, and starts `clock.setInterval(wake, LIMITS.loopIntervalMs)` (4 ms). The runner, not the engine, decides when snapshots and keyframes are built (below).
- `wake` (fixed timestep without float drift): `due = floor((now − t0) × TICK_RATE / 1000) − dropped`; `behind = due − ticksRun`; if `behind > 60` (`maxBacklogTicks`) then `dropped += behind − 60` and `behind = 60`; run `min(behind, 5)` (`maxTicksPerWake`) ticks. A 1 s backlog cap means a long stall makes the match clock fall behind wall time instead of fast-forwarding through it.
- Each tick (`contracts.md` §3.15, last paragraph): `events = match.tick()`. Events with `e === "interactRejected"` go to `sink.events([e], e.slot)`; all others in one `sink.events(list, null)` per tick if non-empty (all-player events first, then the rejections). Then read `info()`:
  - On the first tick where `phase` is `playing`, call `sink.playing()`.
  - `finishing` = `phase === "finished"` on this tick. If `tick % SNAPSHOT_EVERY_TICKS === 0` or `finishing`: for each connected, active slot in slot order, `sink.snapshot(slot, match.snapshot(slot, full))` with `full = tick % KEYFRAME_EVERY_TICKS === 0 || finishing`; then `match.commitSnapshot()` exactly once (also when no slot is connected).
  - If `finishing`: stop the interval, set `endedAt = new Date(clock.now())`, `sink.ended(match.result())`, run no more ticks.
- `matchStartFor(slot)`: `{ matchId, levelId, seed, playerCount, profile, players: [{ userId, slot, chefId, displayName }], serverTime: clock.now(), startsAtTick, keyframe: match.snapshot(slot, true) }` (the shared `MatchStart`; `playerCount` is the roster size narrowed to `2 | 3 | 4`, the roster always having 2–4 players; also used for rejoin, so it reflects the current state). It does not commit.
- `keyframeFor(slot)` = `match.snapshot(slot, true)`, not committed (for `room:resync`).
- `checkInput` (`network-protocol.md` §4 "Server-side input checks"): `!slotActive` → `not_in_match`; `phase !== "playing"` → `wrong_phase` (inputs are accepted only from tick `startsAtTick` on: the runner's phase becomes `playing` when that tick has run); `seq`, `mx` or `my` not finite → `invalid` (msgpack delivers `NaN` and `Infinity` unchanged, verified; the zod schema already refuses them, this is a second guard); otherwise clamp `(mx, my)` to length 1 (scale both by `1/len` when `len > 1`) and accept. The `seq` order check and the input budget are core's (`contracts.md` §5.2): core resets them on disconnect so a rejoining client can resume at `ack + 1`, which a second server-side `seq` record would wrongly refuse.
- `submitInput` runs `checkInput` with the slot's active flag and calls `match.queueInput` only when accepted.
- `setConnected(slot, c)` → `match.setPlayerConnected` (core queues `playerLeft`/`playerBack` for the next tick) and turns the slot's snapshot delivery off or on. `removePlayer(slot)` → `match.removePlayer`, and the slot becomes inactive.
- `stop()` clears the interval; idempotent; no sink calls afterwards.
- `FakeEngine` is interchangeable with the real engine for everything the runner observes (ruling G13: play starts and keyframes are timed exactly as `contracts.md` O-18, §3.15 and §5.10 say). Its numbering is the contract's, with no option to change it:
  - `createMatch` is tick 0, phase `countdown`. `startsAtTick = 1 + COUNTDOWN_SECONDS × TICK_RATE` = 181; `endsAtTick = startsAtTick + playTicks` (781 by default). `info()` reports both.
  - `tick()`: if the phase is `finished`, return `[]` without advancing the tick. Otherwise `tick += 1` (call it `t`), start the event list with the queued events (`playerLeft`/`playerBack`), then: if `t === startsAtTick − 60·n` for n = 3, 2, 1, emit `{ e: "countdown", n }` (ticks 1, 61, 121); if `t === startsAtTick`, the phase becomes `playing`, it emits `countdown 0`, and the player step runs in this same tick (O-18; its queue is empty, because `queueInput` refused everything during the countdown); if `t === endsAtTick`, the phase becomes `finished` and the events are returned with nothing else done; while still in `countdown`, the events are returned with nothing else done.
  - `queueInput` ignores the input unless the phase is `playing`, the slot is present and connected, `seq`, `mx`, `my` are finite and `seq > lastQueuedSeq` (then records it). So an input queued during the countdown is lost, as in core (ruling: clients send inputs only from the first snapshot at or after `startsAtTick`).
  - Each playing tick consumes at most one queued input per present, connected slot, in slot order, moves that chef by `round(mx × 10)`, `round(my × 10)` centi-tiles, and sets that slot's `ack` = its `seq`. An input with `interact: true` produces `{ e: "pickup", slot, itemId: 1 }` for the lowest slot that interacted in that tick and `{ e: "interactRejected", slot, reason: "taken" }` for each other.
  - `setPlayerConnected(slot, c)` does nothing unless the slot is present and its flag changes. On `false` it clears that slot's queue, sets `lastQueuedSeq = ack` and queues `{ e: "playerLeft", slot }`; on `true` it queues `playerBack`. `removePlayer` marks the slot not present, clears its queue and queues `playerLeft` if it was connected. Queued events are returned at the start of the next `tick()`.
  - `snapshot(forSlot, full)`: `tick`, `full`, `ack` (0 for a slot not in the match), `timeLeft` (countdown: `playTicks / 60`; playing: `(endsAtTick − tick) / 60`; finished: 0; rounded to 0.1), `score` (10 × pickups), `combo: 1`, and `players`: the **present** players only, in slot order (ruled, core G12), each with `slot`, `x`, `y`, `facing: 64`, `flags` with `PLAYER_FLAG.connected` set when connected, and, for the receiving slot only, `vx`, `vy`, `dashT`, `dashCd` as 0. No items, stations or orders. It is pure; `commitSnapshot` records the tick in `calls.commits`.
  - `result()` is valid once finished: `matchId`, `levelId`, `playerCount` (roster size), `score` = 10 × pickups, `stars` from `FAKE_PROFILE.starThresholds` `[10, 20, 30]`, `starThresholds`, `ordersCompleted` = pickups, `ordersFailed: 0`, `tipsTotal: 0`, `bestCombo: 1`, and every starting player (also removed ones) in slot order as `{ userId, slot, chefId, stats }` (chef id from the roster, ruling D-1) with zero stats except `ordersDelivered` = their pickups; it parses with `MatchResultSchema`. `info().profile` is `FAKE_PROFILE`.

**Tests:**
- `fakeEngine.test.ts`: countdown events at ticks 1, 61, 121 and `countdown 0` plus phase `playing` at 181; an input queued after tick 180 has run (phase still `countdown`) is ignored, as in core; one queued after tick 181 has run is applied in tick 182 (`ack` set by that tick); `finished` at 781 with no movement in that tick, and further `tick()` calls return `[]` and leave `info().tick` at 781; `playTicks: 60` ends at 241; a queued `mx: 1` moves the chef 10 centi-tiles in one tick; two interacts in one tick → one `pickup` for the lower slot and one `interactRejected` for the other; `setPlayerConnected(1, false)` → `playerLeft` in the next tick's events and a later input with `seq = ack + 1` is accepted after `setPlayerConnected(1, true)`; a second `setPlayerConnected(1, true)` queues nothing; after `removePlayer(1)` slot 1 is missing from every snapshot and still in `result().players`; `snapshot(0, true)` parses with the shared `SnapshotSchema`.
- `inputGate.test.ts`: `mx: NaN` → `invalid`; `seq: Infinity` → `invalid`; `(3, 4)` → `(0.6, 0.8)`; `(0.3, 0.4)` unchanged; phase `countdown` → `wrong_phase`; an inactive slot → `not_in_match`.
- `MatchRunner.test.ts` (ManualClock, FakeEngine, recording sink):
  - Advancing 1000 ms in 4 ms wakes runs exactly 60 ticks; 10 000 ms → 600.
  - A single 100 ms jump runs 5 ticks on that wake; after 20 more ms in 4 ms wakes the total is `floor(120 × 60 / 1000) = 7`.
  - A 10 s stall: the next wake runs 5 ticks; after catching up, the total is (ticks before the stall + 60), and later ticks follow real time again.
  - Snapshots: one per connected slot on every tick divisible by 3; tick 300 and 600 snapshots are `full: true`, tick 3 to 297 are not; `commitSnapshot` is called once per such tick, after that tick's snapshots; a slot set disconnected gets none until reconnected.
  - `interactRejected` reaches only its slot; `pickup` reaches everyone.
  - `sink.playing()` is called exactly once, on tick 181.
  - Tick 781 (finishing, not divisible by 3) still sends a `full: true` snapshot to every connected slot, then `sink.ended(result)` once; `running` is false, `endedAt` equals the clock time, and advancing 1 s more runs no tick.
  - One accepted input moves the fake chef by exactly one tick's worth in the next snapshot, and `ack` equals its `seq`.
  - `submitInput` during countdown → `wrong_phase` and nothing is queued; for a removed slot → `not_in_match`.
  - `setConnected(1, false)` → the next tick's `sink.events` contains `playerLeft` for slot 1.
  - `matchStartFor(1)` has `keyframe.full === true`, `startsAtTick === 181`, `serverTime === clock.now()`, `playerCount` equal to the roster size, and does not add to `calls.commits`.
  - `submitInput` after tick 180 but before tick 181 has run → `wrong_phase`; after tick 181 → `accepted`.
  - `stop()` twice is safe and leaves `pendingTimers()` at 0.

**Done when:** `pnpm exec vitest run --project @kc/server apps/server/src/match apps/server/src/bootstrap.test.ts apps/server/src/app.test.ts` passes, `pnpm exec vitest run --config vitest.integration.config.ts tests/integration/health.test.ts` still passes, and `pnpm --filter @kc/server typecheck`, `pnpm exec tsc --noEmit -p tsconfig.json`, `pnpm exec eslint` and `pnpm exec prettier --check` on the task's files pass.

---

### Task 15: Match coordination and the `match:*` events

**Difficulty:** hard. Ties the room state machine to the runner and the sockets: phase transitions, restart, resync and per-player delivery must stay consistent.
**Milestone:** 3.5 (server half), 3.3 (`room:restart`, `room:resync` keyframe)
**Depends on:** Task 13, Task 14.
**Files:** `apps/server/src/match/MatchCoordinator.ts`, `apps/server/src/match/MatchCoordinator.test.ts`, `apps/server/src/realtime/matchHandlers.ts`, `apps/server/src/realtime/socketServer.ts` (modify: build the coordinator, real launcher, input handler, stop runners on close), `tests/integration/match-flow.test.ts`

**Interfaces:**
- Consumes: `MatchServerEvents`, `MatchResult`, `MatchStart`, `Snapshot`, `InputMsg` from `@kc/shared`; `MatchRunner`, `MatchSink`, `MatchEngine`, `MatchPlayerInit`, `InputVerdict`, `FakeEngine` (Task 14); `Room`, `RoomManager`, `RoomManagerListener` (Tasks 10–11); `MatchLauncher`, `roomChannel`, `clientPayloadSchemas` (Task 13); `ConnectionRegistry`, `SocketGuard`, `Realtime` (Task 12); `RandomSource`, `Clock`, `Logger`; `ServerDeps.engine`.
- Produces:
```ts
type MatchPayload<K extends keyof MatchServerEvents> = Parameters<MatchServerEvents[K]>[0];
export interface MatchOutbound {
  toUser<K extends keyof MatchServerEvents>(userId: string, event: K, payload: MatchPayload<K>): void;
  toRoom<K extends "match:events" | "match:end">(code: string, event: K, payload: MatchPayload<K>): void;
}
export interface MatchEndedInfo { roomCode: string; result: MatchResult; startedAt: Date; endedAt: Date }   // result.players[] carries chefId (D-1)
export class MatchCoordinator implements MatchLauncher, RoomManagerListener {
  constructor(deps: { engine: MatchEngine; clock: Clock; random: RandomSource; rooms: RoomManager; out: MatchOutbound });
  onMatchEnded(listener: (info: MatchEndedInfo) => void): void;
  launch(room: Room): void;
  keyframeFor(userId: string): Snapshot | undefined;
  matchStartFor(userId: string): MatchStart | undefined;
  submitInput(userId: string, input: InputMsg): InputVerdict;
  lastResult(roomCode: string): MatchResult | undefined;
  runnerFor(roomCode: string): MatchRunner | undefined;
  stopAll(): void;
  // RoomManagerListener: roomChanged (no-op), roomClosed (abandon), playerRemoved (no-op here; Task 16)
}
export function registerMatchHandlers(socket: KcSocket, deps: { coordinator: MatchCoordinator; guard: SocketGuard; connections: ConnectionRegistry }): void;
// Realtime (Task 12) gains: matches: MatchCoordinator. The coordinator needs the sockets for its outbound,
// so createRealtime builds it (from deps.engine, deps.clock, deps.random, services.rooms); it is not in Services.
```

**Behaviour** (`network-protocol.md` §3 lifecycle, §4):
- `launch(room)`: roster = the room's players (all connected after `beginMatch`) in slot order as `MatchPlayerInit`; `seed = random.int(2 ** 31 − 1)`; a new `MatchRunner` with a sink bound to this room; `start({ matchId: room.matchId, levelId: room.levelId, players, seed })`; then `toUser(userId, "match:start", runner.matchStartFor(slot))` for every player. A previous runner of that room is stopped first.
- Sink → outbound: `snapshot(slot, s)` → `toUser(userIdOfSlot, "match:snap", s)`; `events(list, null)` → `toRoom(code, "match:events", list)`; `events(list, slot)` → `toUser(userIdOfSlot, "match:events", list)`; `playing()` → `rooms.markPlaying(code)` (which broadcasts `room:state` with phase `playing`); `ended(result)` → `toRoom(code, "match:end", result)`, then `rooms.markResults(code)` (broadcasting `room:state` with `results`), remember `lastResult`, then call every `onMatchEnded` listener with the result and the runner's start and end times.
- `submitInput(userId, input)`: room = `rooms.findByUser`; no room or no runner → `not_in_match`; else `runner.submitInput(slot, input)`.
- `roomClosed(room)` → stop that room's runner without calling `ended` (an abandoned match is not saved, `network-protocol.md` §3 "Too few players mid-match") and forget its `lastResult`.
- `registerMatchHandlers`: `match:input` (no ack): ignored unless `connections.isCurrent(socket)`; `guard.allowInput` false → drop silently; schema failure → `recordInvalid` (disconnect when it returns true); otherwise `coordinator.submitInput(user.userId, payload)`. Verdicts other than `accepted` are dropped silently (late or stale inputs are normal).
- `createRealtime` passes the coordinator as the `MatchLauncher` to `registerRoomHandlers` (replacing `noMatchLauncher`) and registers it as a `RoomManager` listener; `outbound` is implemented with `connections.current(userId)?.emit(...)` and `io.to(roomChannel(code)).emit(...)`.
- `Realtime.close()` calls `matches.stopAll()`, so `close()` leaves no runner interval behind.

**Tests:**
- `MatchCoordinator.test.ts` (ManualClock, FakeEngine, in-memory `RoomManager`, recording outbound): `launch` sends one `match:start` per player with their own slot's keyframe, and every payload parses with the shared `MatchStartSchema`; at tick 181 the room phase becomes `playing`; at tick 781 `match:end` goes to the room, the room phase is `results`, and the `onMatchEnded` listener gets the result (each player with the chef id they started with), `startedAt` and `endedAt`; `roomClosed` during play stops the runner and no `match:end` or listener call happens; `submitInput` from a user in no room → `not_in_match`.
- `match-flow.test.ts` (FakeEngine with `playTicks: 600`, two seeded users A and B in a started room):
  - Both receive `match:start` with `matchId` equal to the room's `matchId`, `playerCount: 2`, their own slots and `keyframe.full === true`.
  - `advanceAsync(3100)` (past tick 181) → both receive `room:state` with phase `playing`.
  - A sends inputs `seq` 1–10 (`keyframe.ack + 1` onward) with `mx: 1`; after `advanceAsync(200)` A's next `match:snap` shows A's chef 100 centi-tiles further right and `ack: 10`; B's snapshots show the same position for slot 0 and no `vx` in A's entry.
  - An input from a third, logged-in user who is not in the room changes nothing; an input sent during the countdown is ignored (`ack` stays 0 after play starts).
  - Simultaneous interactions: A and B send `interact: true` with their next `seq` before the same tick → both receive one `pickup` event for slot 0, and only B receives `interactRejected`.
  - After the play time, both receive `match:end` and `room:state` with phase `results`.
  - `room:restart` by B → `not_host`; by A → ok, both receive a new `match:start` with a different `matchId`.
  - After that match ends, `room:backToLobby` by B → `not_host` (ruling: only the host can go back to the lobby or play again); by A → phase `lobby`, every `ready` false.
  - `room:resync` during play → ack contains `room` and a `keyframe` with `full: true`; in the lobby → no `keyframe`.
  - `server.close()` during a running match leaves `server.clock.pendingTimers()` at 0.

**Done when:** `pnpm exec vitest run --project @kc/server apps/server/src/match` and `pnpm exec vitest run --config vitest.integration.config.ts tests/integration/match-flow.test.ts tests/integration/rooms.test.ts` pass, and `pnpm --filter @kc/server typecheck`, `pnpm exec tsc --noEmit -p tsconfig.json`, `pnpm exec eslint` and `pnpm exec prettier --check` on the task's files pass.

---

### Task 16: Disconnect, slot hold and server-driven rejoin

**Difficulty:** hard. Concurrency-sensitive: socket replacement, reconnect during each phase, and the leave/disconnect distinction must never flicker or lose a slot.
**Milestone:** 3.8 (server half)
**Depends on:** Task 15.
**Files:** `apps/server/src/realtime/presence.ts`, `apps/server/src/realtime/socketServer.ts` (modify), `apps/server/src/realtime/roomHandlers.ts` (modify: `room:leave` in a match), `apps/server/src/match/MatchCoordinator.ts` (modify), `apps/server/src/match/MatchCoordinator.test.ts` (extend), `tests/integration/match-flow.test.ts` (extend; `describe("disconnect and rejoin")`)

**Interfaces:**
- Consumes: `RoomManager.connect`/`disconnect`/`leave`/`findByUser` (Task 11); `MatchCoordinator` (Task 15); `ConnectionRegistry`, `SocketGuard`, `KcSocket` (Task 12); `roomChannel` (Task 13); the `room:none` event (added to `@kc/shared` by Task 12).
- Produces:
```ts
// realtime/presence.ts
export function onSocketConnected(socket: KcSocket, deps: { rooms: RoomManager; matches: MatchCoordinator; replaced: boolean }): void;
export function onSocketDisconnected(socket: KcSocket, deps: { rooms: RoomManager; matches: MatchCoordinator; connections: ConnectionRegistry }): void;
// MatchCoordinator gains:
playerConnected(userId: string, wasConnected: boolean): void;    // runner.setConnected(slot, true) unless wasConnected
playerDisconnected(userId: string): void;                        // runner.setConnected(slot, false)
playerLeft(userId: string, slot: number): void;                  // runner.removePlayer(slot)
```

**Behaviour** (`network-protocol.md` §3 lifecycle, §6):
- On connection, after `connections.register`: `room = rooms.findByUser(userId)`. None → emit `room:none` `{}` to this socket and nothing else (ruling: the client then knows at once that it has no room, for example after its room closed or after it was removed at match start, instead of waiting). Otherwise: remember whether the player was marked connected (true when this socket replaced a live one); `rooms.connect(userId)` (cancels hold timers and broadcasts `room:state`); the socket joins `roomChannel(code)`; then by phase:
  - `countdown` / `playing`: `matches.playerConnected(userId, wasConnected)`: if the player was disconnected, `runner.setConnected(slot, true)`, and core's `playerBack` event reaches everyone with the next tick's `match:events` (the server never emits `playerLeft`/`playerBack` itself, `contracts.md` §3.12); then `toUser("match:start", runner.matchStartFor(slot))` (the current state and tick). The client resumes at `seq = keyframe.ack + 1`, which core accepts because it reset `lastQueuedSeq` on disconnect. After a socket replacement (no disconnect in between) core did not reset, so the first few inputs of the reloaded page, at most the 12 that were still queued, are ignored as stale; reconciliation absorbs it.
  - `results`: send `match:end` with `lastResult(code)` if known (and `match:saved` once Task 18 adds it), so a reloaded page can show the results screen (ruling: rejoin in the results phase resends `match:end` and `match:saved`).
  - `lobby`: nothing beyond `room:state`.
  These events are sent before any later client request is handled, so a client can rely on them arriving first.
- On disconnect: `guard.forget`; if `connections.unregister(socket)` is false (the socket was replaced) do nothing more. Otherwise `rooms.disconnect(userId)`; in `countdown`/`playing` also `matches.playerDisconnected(userId)` → `runner.setConnected(slot, false)`; core's `playerLeft` goes out with the next tick's events. The chef stands still (no inputs arrive; core stops it after 15 ticks) and its held item drops after 3 s inside core.
- `room:leave` during `countdown`/`playing`: `matches.playerLeft(userId, slot)` → `runner.removePlayer(slot)` (core drops the held item at once and queues `playerLeft`), then `rooms.leave`. The player stays in the match result (`database-schema.md` §5 step 2) and cannot rejoin.
- Slot holds and cleanup are RoomManager's (Task 11): lobby 20 s, match until it ends, results until restart/back to lobby, room deleted after 60 s with nobody connected (which abandons a running match unsaved).

**Tests:** (`match-flow.test.ts`, `describe("disconnect and rejoin")`, FakeEngine)
- Mid-match drop: B's client disconnects → A receives `match:events` with `{ e: "playerLeft", slot: 1 }` and `room:state` where B is `connected: false`; the fake match records `setPlayerConnected(1, false)`; A keeps receiving snapshots.
- Rejoin: B connects a new socket with the same cookie and emits nothing → receives `room:state` (B connected) and `match:start` with slot 1, the current tick and `keyframe.full === true`; A receives `playerBack` for slot 1 (exactly once); B's new inputs starting at `keyframe.ack + 1` move B's chef.
- Page reload: B opens a second socket while the first is still open → the old one gets `session:replaced`; the new one gets `room:state` and `match:start`; A receives neither `playerLeft` nor `playerBack`.
- No slot: a user with no room connects → receives `room:none` `{}` (it parses with `roomServerPayloadSchemas["room:none"]`) and no `room:state` or `match:start`; then emits `room:resync` → ack `not_in_room`.
- Removed at match start: in a 3-player lobby C disconnects, A starts at once (all connected players ready) → C is removed from the room; when C connects again it receives `room:none` and no `match:start`.
- Third account: `room:join` with the running room's code → `match_in_progress`.
- Slot held through the match: B stays disconnected for 10 minutes of fake time during a long match (`playTicks` large) → B is still listed; at match end B is in `match:end`'s players; A's `room:restart` then removes B (`room:state` without B) and the restart proceeds only if 2 connected players remain (with A alone → `not_enough_players`, and B is removed when A returns to the lobby).
- Lobby: B disconnects in the lobby and reconnects within 20 s → same slot, receives `room:state`; disconnected for 20 s → removed, A receives `room:state` without B; when the host disconnects for 20 s in the lobby, the other player becomes host.
- Abandon (`playTicks` of 10 minutes): both players disconnect mid-match → after `advanceAsync(60 000)` the room is gone, no `match:end` was sent, the runner is stopped, and a reconnecting player receives only `room:none`.
- Leave mid-match: B emits `room:leave` → A receives `playerLeft`, the fake match records `removePlayer(1)`, and A's later snapshots no longer contain slot 1 (snapshots carry present players only); B reconnecting receives `room:none` and nothing else; the final `match:end` still lists B.
- Results rejoin: after the match ends, B reloads → receives `room:state` with phase `results` and `match:end` with the same result.

**Done when:** `pnpm exec vitest run --project @kc/server apps/server/src/match apps/server/src/realtime` and `pnpm exec vitest run --config vitest.integration.config.ts tests/integration/match-flow.test.ts tests/integration/rooms.test.ts tests/integration/socket-auth.test.ts` pass, and `pnpm --filter @kc/server typecheck`, `pnpm exec tsc --noEmit -p tsconfig.json`, `pnpm exec eslint` and `pnpm exec prettier --check` on the task's files pass.

---

### Task 17: MatchResultService

**Difficulty:** hard. A serializable, idempotent, all-or-nothing transaction across four tables, with personal-best and star-difference logic and retry on serialization failures.
**Milestone:** 7.1
**Depends on:** Task 3; foundation 1.3; the orchestrator's shared protocol update (`MatchResult.players[].chefId`, ruling D-1). Runs after Task 7 only because both edit `services.ts`.
**Files:** `apps/server/src/persistence/matchResultService.ts`, `apps/server/src/persistence/prismaErrors.ts`, `apps/server/src/persistence/prismaErrors.test.ts`, `apps/server/src/services.ts` (modify), `tests/integration/match-results.test.ts` (create; `describe("MatchResultService")`)

**Interfaces:**
- Consumes: `PrismaClient` (from `db/prisma.ts`) and `Prisma` (from `generated/prisma/client`); `MatchResult`, `PlayerMatchStats` from `@kc/shared`; `Logger`, `LIMITS` (`serializableAttempts`); `getTestPrisma`, `resetDatabase` (Task 3).
- Produces:
```ts
// persistence/prismaErrors.ts
export function isUniqueViolation(err: unknown): boolean;        // code P2002
export function isSerializationFailure(err: unknown): boolean;   // code P2034, or "40001" in the error or its cause chain
// persistence/matchResultService.ts
export interface SaveOutcome { status: "saved" | "already_saved"; personalBests: Record<string, boolean> }
export class MatchResultService {
  constructor(deps: { prisma: PrismaClient; logger: Logger });
  save(result: MatchResult, startedAt: Date, endedAt: Date): Promise<SaveOutcome>;
}
// Services gains: results: MatchResultService (built from deps.prisma and deps.logger)
```
(The master plan's signature. `MatchParticipant.chefId` comes from `result.players[].chefId`, which the shared protocol update adds (ruling D-1).)

**Behaviour** (`database-schema.md` §5 "Saving a match result"):
- `save` first parses `result` with the shared `MatchResultSchema` (a malformed result rejects before any write), then checks the limits: `score` above `LIMITS.maxMatchScore` (1,000,000) or any other counter (orders, tips, each player's stats) above `LIMITS.maxMatchCounter` (100,000) is an `InvalidMatchResultError`, never retried.
- One `prisma.$transaction(async tx => …, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10 s, timeout: 15 s })` (`LIMITS.saveTransactionMaxWaitMs`, `saveTransactionTimeoutMs`, so one attempt takes at most 25 s):
  1. `tx.match.create` with `id = result.matchId`, `levelId`, `playerCount`, `startedAt`, `endedAt`, `finalScore = score`, `stars`, `ordersCompleted`, `ordersFailed`, `tipsTotal`, `bestCombo`.
  2. For each entry of `result.players` (every player who started, including those who left or were disconnected): read the old `LevelProgress (userId, levelId)` (missing → best score 0, best stars 0); `personalBest = score > 0 && score > oldBestScore`; `starDiff = max(0, stars − oldBestStars)`.
  3. `tx.matchParticipant.create` with `slot`, `chefId` (from the result entry), the five stats (`ordersDelivered`, `itemsChopped`, `itemsCooked`, `dishesWashed`, `itemsThrown`) and `personalBest`.
  4. `tx.levelProgress.upsert`: create `{ bestScore: score, bestStars: stars, matchesCompleted: 1 }`, or update `matchesCompleted + 1`, `bestScore = max(old, score)`, `bestStars = max(old, stars)`.
  5. `tx.playerProfile.update`: the old counters are read in the transaction and each total is written as `addClamped(old, add)` = `min(2147483647, old + add)` (`matchesPlayed + 1`, `ordersCompleted + result.ordersCompleted`, `ordersFailed + result.ordersFailed`, `totalScore + score`, `totalStars + starDiff`), with `bestScore = max(old, score)`; a total saturates at the int4 maximum instead of failing the save.
- `isUniqueViolation` from the transaction (the `Match` id already exists) → return `{ status: "already_saved", personalBests }` with the flags read from that match's existing `MatchParticipant` rows. Nothing is written.
- `isSerializationFailure` → retry the whole transaction, up to `LIMITS.serializableAttempts` (3) attempts in total; then rethrow.
- Any other error rethrows; Postgres has rolled back everything.
- Returns `{ status: "saved", personalBests: { [userId]: personalBest } }`.

**Tests:**
- `prismaErrors.test.ts`: a `Prisma.PrismaClientKnownRequestError` with code `P2002` → unique; `P2034` → serialization; an `Error` whose `cause` has `code: "40001"` → serialization; a plain `Error` → neither.
- `match-results.test.ts`, `describe("MatchResultService")` (two or three users written directly with Prisma, `MatchResult` literals with UUID match ids):
  - One save writes one `Match`, one `MatchParticipant` per player with the right slot, chef and stats, a `LevelProgress` row per player, and updates each `PlayerProfile` (matches 1, orders, total score, best score, total stars).
  - Saving the same match id again → `already_saved` with the same `personalBests`, and no count or counter changes.
  - Two saves of one result started together (`Promise.all`) → one `saved`, one `already_saved`; exactly one `Match` row and counters incremented once.
  - A failure in the middle (the second player's user id does not exist) → `save` rejects, and there is no `Match`, no `MatchParticipant`, no new `LevelProgress`, and the first player's profile is unchanged.
  - A result that fails `MatchResultSchema` (for example a player entry without `chefId`) is refused before any write: `save` parses its input with `MatchResultSchema` first and rejects.
  - Personal best: scores 100, 80, 150 on the same level → `true`, `false`, `true`; `bestScore` ends at 150. A score of 0 on a first match → `false`.
  - Stars on one level 1, 3, 2 → `totalStars` 1, 3, 3 and `bestStars` 3; a first match on a second level with 2 stars → `totalStars` 5.
  - A player who left mid-match (present in `result.players`) gets a participant row and progress like everyone else.
  - A score above 1,000,000 or a counter above 100,000 is refused as invalid with nothing written; a profile total near the int4 maximum saturates and the save succeeds.
  - `tests/integration/saving-failures.test.ts` (real database, a failing database client): a save that fails and is retried, a lost commit acknowledgement, a player who leaves, a reload during the failures, and giving up after the last attempt.

**Done when:** `pnpm exec vitest run --project @kc/server apps/server/src/persistence` and `pnpm exec vitest run --config vitest.integration.config.ts tests/integration/match-results.test.ts` pass, and `pnpm --filter @kc/server typecheck`, `pnpm exec tsc --noEmit -p tsconfig.json`, `pnpm exec eslint` and `pnpm exec prettier --check` on the task's files pass.

---

### Task 18: Saving on match end with retry and `match:saved`

**Difficulty:** medium. A small retry queue over the tested service, wired to the coordinator and the sockets.
**Milestone:** 7.2 (server half)
**Depends on:** Task 16, Task 17.
**Files:** `apps/server/src/persistence/resultSaver.ts`, `apps/server/src/persistence/resultSaver.test.ts`, `apps/server/src/realtime/socketServer.ts` (modify: build the saver, wire it, stop it on close), `apps/server/src/realtime/presence.ts` (modify: `match:saved` on rejoin), `tests/integration/match-flow.test.ts` (extend; `describe("saving")`)

**Interfaces:**
- Consumes: `MatchResultService`, `SaveOutcome`, `Services.results` (Task 17); `MatchCoordinator.onMatchEnded`, `MatchEndedInfo`, `MatchOutbound` (Task 15); `MatchSaved` from `@kc/shared`; `Clock`, `Logger`, `LIMITS` (`saveRetryDelaysMs`).
- Produces:
```ts
export class ResultSaver {
  constructor(deps: { service: Pick<MatchResultService, "save">; clock: Clock; logger: Logger;
                      notify: (info: MatchEndedInfo, outcome: SaveOutcome) => void });
  enqueue(info: MatchEndedInfo): void;
  outcomeFor(matchId: string): SaveOutcome | undefined;
  pendingCount(): number;
  stop(): void;
}
// Realtime gains: saver: ResultSaver. createRealtime builds it with service = services.results and a notify that uses the
// coordinator's outbound, so it lives beside the coordinator, not in Services. onSocketConnected's deps gain `saver`.
```

**Behaviour** (`database-schema.md` §5, last paragraph):
- `enqueue`: a match id already enqueued or saved is ignored (the in-memory `resultSaved` guard; the database id is the second guard). Otherwise call `save(info.result, info.startedAt, info.endedAt)` at once.
- On failure, retry after 1 s, 2 s, 4 s, 8 s and 16 s (`LIMITS.saveRetryDelaysMs`, 5 retries) using `clock.setTimeout`. After the 5th retry fails, log an error with the match id and give up.
- On success (`saved` or `already_saved`), store the outcome and call `notify` once.
- Wiring: `coordinator.onMatchEnded(info => saver.enqueue(info))`. `notify` sends `match:saved` (`MatchSaved` `{ matchId, personalBests }`) with `out.toUser` to every participant user's current socket (the room may already be gone, so it goes per user, not per channel).
- Rejoin in `results` (Task 16; ruling: rejoin in the results phase resends `match:end` and `match:saved`): after `match:end`, also send `match:saved` when `outcomeFor(lastResult.matchId)` exists.
- If all six attempts fail the result is given up (the known limits in `database-schema.md` §5): `match:saved` is never sent, including to a rejoining player. Each result is saved once. A retry reuses the same result object, and an invalid result (`InvalidMatchResultError`) is never retried. `drain(timeoutMs)` resolves when no save is in flight or waiting, or when the time runs out; `Realtime.drainSaves(timeoutMs)` exposes it; `server.ts` waits at most 5 s for it on shutdown. `stop()` cancels pending retry timers and logs each abandoned save by match id; `Realtime.close()` calls it, so `close()` leaves no retry timer behind.

**Tests:**
- `resultSaver.test.ts` (ManualClock, a fake `save`): succeeds first time → one call, one `notify`; fails twice then succeeds → calls at 0 s, 1 s, 3 s and `notify` after the third; fails 6 times → 6 calls (at 0, 1, 3, 7, 15, 31 s), no `notify`, one error logged, `pendingCount()` 0; the same match enqueued twice → one `save` call; `stop()` during a pending retry → no further call.
- `match-flow.test.ts`, `describe("saving")` (FakeEngine, real database): a 2-player match ends → both clients receive `match:saved` with `matchId` equal to `match:start`'s and a `personalBests` entry per player; the `Match` row has that id, `startedAt` equal to the clock time at launch and `endedAt` equal to the clock time at the last tick; a player who reloads in `results` receives `match:end` then `match:saved`; an abandoned match writes no `Match` row; after a normal match `server.close()` leaves `pendingTimers()` at 0 (that `stop()` cancels a pending retry is covered by `resultSaver.test.ts`).

**Done when:** `pnpm exec vitest run --project @kc/server apps/server/src/persistence apps/server/src/realtime` and `pnpm exec vitest run --config vitest.integration.config.ts tests/integration/match-flow.test.ts` pass, and `pnpm --filter @kc/server typecheck`, `pnpm exec tsc --noEmit -p tsconfig.json`, `pnpm exec eslint` and `pnpm exec prettier --check` on the task's files pass.

---

### Task 19: Match history API and profile progress

**Difficulty:** medium. A cursor-paged query with an ownership rule, plus integration tests of the profile after real saves.
**Milestone:** 7.3
**Depends on:** Task 9, Task 17.
**Files:** `apps/server/src/profile/historyService.ts`, `apps/server/src/profile/cursor.ts`, `apps/server/src/profile/cursor.test.ts`, `apps/server/src/profile/routes.ts` (modify), `apps/server/src/services.ts` (modify), `apps/server/src/app.ts` (modify: pass `history` to the profile router), `tests/integration/persistence.test.ts` (extend; `describe("history and progress")`)

**Interfaces:**
- Consumes: `MatchHistoryQuery`, `MatchHistoryQuerySchema`, `MatchHistoryEntry`, `MatchHistoryResponse`, `MatchHistoryResponseSchema`, `StarsSchema`, `uuidSchema` from `@kc/shared`; `createRequireAuth`, `getSessionUser` (Task 8); `createProfileRouter` (Task 9); `parseOrThrow`, `ApiError` (Task 3); `MatchResultService` (Task 17, for test data); `seedUser` (Task 8).
- Produces:
```ts
// profile/cursor.ts
export function encodeCursor(endedAt: Date, matchId: string): string;          // base64url of "<ISO>|<uuid>"
export function decodeCursor(cursor: string): { endedAt: Date; matchId: string } | null;
// profile/historyService.ts — entries are the shared MatchHistoryEntry (no server-side DTO)
export class HistoryService {
  constructor(deps: { prisma: PrismaClient });
  list(userId: string, query: MatchHistoryQuery): Promise<MatchHistoryResponse>;   // throws ApiError 400 for a bad cursor
}
// Services gains: history: HistoryService. createProfileRouter's deps gain `history`.
```

**Behaviour** (`network-protocol.md` §1, `database-schema.md` §4):
- `GET /api/matches?cursor=&limit=`: auth required; `req.query` (read-only in Express 5) parsed with `MatchHistoryQuerySchema` (strict: unknown keys such as `userId` → `400 validation`; `limit` defaults to `MATCH_HISTORY_DEFAULT_LIMIT` 20, at most `MATCH_HISTORY_MAX_LIMIT` 50); a cursor that does not decode → `400 validation` with `fields.cursor = "invalid"`. → `200 MatchHistoryResponse` `{ matches, nextCursor }`.
- Query: `MatchParticipant` rows where `userId` = the session's user, joined to `Match`, ordered by `Match.endedAt` descending then `matchId` descending, after the cursor (`endedAt < c.endedAt`, or `endedAt = c.endedAt and matchId < c.matchId`), `take: limit + 1`. If `limit + 1` rows came back, drop the last and set `nextCursor` from the last returned match; else `nextCursor: null`.
- Each entry is the shared `MatchHistoryEntry`: `matchId`, `levelId`, `playerCount`, `startedAt` and `endedAt` (ISO strings), `finalScore`, `stars` (narrowed with `StarsSchema`), `ordersCompleted`, `ordersFailed`, `tipsTotal`, `bestCombo`; the requesting user's own `slot`, `chefId`, `personalBest` and `stats` (the five `PlayerMatchStats` columns of their participant row); and `players`: every participant of that match in slot order as `{ userId, displayName, slot, chefId }`, with their current display name. No emails, no other data.
- `GET /api/profile` (Task 9) already returns `levelProgress`; this task adds tests with real saved results.

**Tests:**
- `cursor.test.ts`: round trip; `decodeCursor("garbage")` → null; a cursor with a bad date or a non-uuid id → null.
- `persistence.test.ts`, `describe("history and progress")` (results saved with `MatchResultService` at distinct `endedAt` times):
  - No auth → 401.
  - Every response body parses with `MatchHistoryResponseSchema`; an entry carries the asker's own `slot`, `chefId` and `stats` as saved.
  - A user with 5 matches and `limit=2` → pages of 2, 2, 1, newest first; the third page has `nextCursor: null`; no match appears twice.
  - Two matches with the same `endedAt` both appear exactly once across pages.
  - User B, who played none of A's matches, sees an empty list; a match A and B played together appears in both lists with each user's own `personalBest`.
  - `?userId=<A's id>` from B → 400; `?limit=0` and `?limit=51` → 400; `?cursor=garbage` → 400.
  - `GET /api/profile` after saves shows `matchesPlayed`, `bestScore`, `totalStars`, and per-level `bestScore`/`bestStars`/`matchesCompleted` matching the saved results; a second, better match raises the best score.
  - A deleted account's matches stay in the other participant's history (cascade removes only that user's participant row).

**Done when:** `pnpm exec vitest run --project @kc/server apps/server/src/profile` and `pnpm exec vitest run --config vitest.integration.config.ts tests/integration/persistence.test.ts` pass, and `pnpm --filter @kc/server typecheck`, `pnpm exec tsc --noEmit -p tsconfig.json`, `pnpm exec eslint` and `pnpm exec prettier --check` on the task's files pass.

---

### Task 20: Real game-core engine and content catalog

**Difficulty:** medium. A thin adapter to the core track's functions, the content catalog, a test-only match length, and a hardened entry point; the server logic is already tested.
**Milestone:** 3.5 (integration of the server half), 4.11 (server side of the `test-kitchen` run), 7.2 (stats flow through)
**Depends on:** Task 18, Task 19; core Task 26 (the public surface of `contracts.md` §3.14, including `buildResult`); content Task 7 (accessors, built) and the `test-kitchen` level (content Task 4, built).
**Files:** `apps/server/src/match/gameCoreEngine.ts`, `apps/server/src/match/gameCoreEngine.test.ts`, `apps/server/src/content/catalog.ts` (modify), `apps/server/src/content/catalog.test.ts` (modify), `apps/server/src/config/env.ts` (modify: `PORT`, `KC_TEST_MATCH_SECONDS`), `apps/server/src/config/env.test.ts` (modify), `apps/server/src/server.ts` (modify: real engine and catalog, startup errors), `apps/server/src/entry.test.ts`, `apps/server/src/testing/deps.ts` (modify: config field), `tests/integration/helpers/testServer.ts` (modify: config field), `tests/integration/match-flow.test.ts` (extend; `describe("real engine")`)

**Interfaces:**
- Consumes: `createMatch`, `queueInput`, `tickMatch`, `buildSnapshot`, `commitSnapshot`, `setPlayerConnected`, `removePlayer`, `buildResult`, `TICK_DT`, `type MatchState`, `type MatchPlayerInit as CoreMatchPlayerInit`, `type Slot` from `@kc/game-core` (`contracts.md` §3.12–§3.14); `getLevel`, `listLevels`, `isChefId`, `type LevelDef` from `@kc/game-content`; `MatchEngine`, `EngineMatch`, `EngineInfo`, `MatchPlayerInit`, `FakeEngine` (Task 14); `ContentCatalog`, `createStaticCatalog`, `AppConfig`, `loadConfig`, `parseEnv` (Task 3).
- Produces:
```ts
// match/gameCoreEngine.ts
export class GameCoreEngine implements MatchEngine {
  constructor(opts?: { matchSecondsOverride?: number | null });   // null/absent = the level's own durationSeconds
  createMatch(opts: { matchId: string; levelId: string; players: readonly MatchPlayerInit[]; seed: number }): EngineMatch;
}
// content/catalog.ts (added beside createStaticCatalog, which stays for unit tests)
export function createContentCatalog(nodeEnv: AppConfig["nodeEnv"]): ContentCatalog;   // default level "starter-kitchen"
// config/env.ts: AppConfig gains
//   testMatchSeconds: number | null;   // from KC_TEST_MATCH_SECONDS; always null outside NODE_ENV=test
```

**Behaviour:**
- `GameCoreEngine.createMatch`: `level = getLevel(levelId)`; when `matchSecondsOverride` is a number, `level = { ...level, durationSeconds: matchSecondsOverride }` (a shallow copy; the frozen content is not changed). `state = createMatch({ matchId, level, players: players.map(p => ({ ...p })), seed })`. `tick()` → `tickMatch(state, TICK_DT)`; `snapshot(slot, full)` → `buildSnapshot(state, slot, full)`; `commitSnapshot()` → `commitSnapshot(state)`; `queueInput(slot, input)` → `queueInput(state, slot, input)`; `result()` → `buildResult(state)`; `setPlayerConnected`/`removePlayer` → the core functions, with the slot narrowed to `Slot` after checking that it is one of the roster's slots (any other slot is ignored); `info()` → `{ phase: state.phase, tick: state.tick, startsAtTick: state.startsAtTick, endsAtTick: state.endsAtTick, profile: state.profile }`. If the orchestrator changes a core name, only this file changes. The adapter never decides snapshot timing (the runner does, Task 14), so the fake and the real engine are interchangeable (G13).
- `createContentCatalog(nodeEnv)`: `isChef` = `isChefId`; `isLevel(id)` ⇔ `listLevels({ includeTest: nodeEnv === "test" }).some(l => l.id === id)` (decision O-6: the server passes `includeTest` only in test mode, so `room:setLevel` refuses `test-kitchen` in production); `defaultLevelId` = `"starter-kitchen"`.
- Short matches for tests (decided here; ruling asked for a test-only way that production cannot reach): `loadConfig` reads `KC_TEST_MATCH_SECONDS`. Unset or `""` → `testMatchSeconds: null`. When set: `NODE_ENV` must be `test`, otherwise `loadConfig` throws (`"KC_TEST_MATCH_SECONDS is allowed only when NODE_ENV=test"`); the value must be an integer 5–600, otherwise it throws; it replaces every level's play length. Integration tests do not need the variable: they pass `engine: new GameCoreEngine({ matchSecondsOverride: n })` to `startTestServer`. The variable exists for the browser end-to-end tests, which run the real server process (`NODE_ENV=test KC_TEST_MATCH_SECONDS=10`) and need a results screen without waiting 60 s on `test-kitchen`. `createUnitTestDeps` and `startTestServer` set `testMatchSeconds: null` by default.
- `PORT` (deferred finding on foundation Task 4): an empty `PORT` counts as unset (default 122); otherwise it must be an integer 1–65535 (`0` is refused from the environment; tests that need port 0 pass it to `startServer` directly, as `startTestServer` and `createUnitTestDeps` already do).
- `server.ts` (the entry; deferred finding on foundation Task 4: error and signal handling): it uses `new GameCoreEngine({ matchSecondsOverride: config.testMatchSeconds })` and `createContentCatalog(config.nodeEnv)`. Startup (`loadConfig`, `createPrismaClient`, `startServer`) runs inside `try`; a failure is logged as one JSON line through `createConsoleLogger({ includeStack: false })` with the error's message (never the `DATABASE_URL` value or any secret), any Prisma client already created is disconnected, and the process exits with code 1. The existing `SIGINT`/`SIGTERM` shutdown stays (wait for saves in flight with `drainSaves(5000)`, then close, then `prisma.$disconnect()`, then exit 0); a failure during shutdown is logged and exits 1; a second signal while stopping exits 1 at once. It stays the only file that reads `process.env`.
- Tests keep `FakeEngine` and the static catalog by default; `startTestServer({ engine: new GameCoreEngine(...), catalog: createContentCatalog("test") })` opts in.

**Tests:**
- `catalog.test.ts`: `createContentCatalog("test")` and `createStaticCatalog("test")` agree on every id in `id-registry.md` (6 chefs, 4 levels) and on unknown ids; with `"production"` both refuse `test-kitchen`; `defaultLevelId` is `starter-kitchen` for both.
- `env.test.ts`: `PORT` `""` → 122, `"8080"` → 8080, `"0"`, `"abc"` and `"65536"` throw; `KC_TEST_MATCH_SECONDS` unset → `null`, `"10"` with `NODE_ENV=test` → 10, `"10"` with `NODE_ENV=production` or `development` throws, `"4"`, `"601"` and `"1.5"` throw.
- `entry.test.ts`: runs `src/server.ts` in a child process (`process.execPath` with `--import tsx`) with `PORT=abc` and a valid `DATABASE_URL` → exit code 1, and stderr or stdout holds one JSON line with `level: "error"` that names `PORT` and does not contain the database password. (It opens no port.)
- `gameCoreEngine.test.ts`: a 2-player match on `test-kitchen` starts with phase `countdown`, tick 0, `startsAtTick` 181 and `endsAtTick` 181 + 3600; after 181 `tick()` calls the phase is `playing` and the events included `countdown 3`, `2`, `1` at ticks 1, 61, 121 and `countdown 0` at 181; `snapshot(0, true)` is `full` with 2 players and parses with `SnapshotSchema`, and the entry for slot 1 has no `vx`; a queued input `{ seq: 1, mx: 1, my: 0, prep: false }` gives `ack: 1` and a changed own entry (`x` or `facing`) in the next snapshot; `setPlayerConnected(1, false)` puts `playerLeft` into the next tick's events; `removePlayer(1)` removes slot 1 from later snapshots, and running to the end gives a `result()` that still lists slot 1 and parses with `MatchResultSchema`. With `matchSecondsOverride: 5`, `endsAtTick` is 181 + 300 and the match finishes there.
- The same scripted run of `MatchRunner` over `FakeEngine` and over `GameCoreEngine` (2 players, no inputs) calls `sink.playing()` on tick 181 and sends its first `full: true` snapshot on tick 300 in both cases (G13).
- `match-flow.test.ts`, `describe("real engine")` (`engine: new GameCoreEngine({ matchSecondsOverride: 5 })`, `catalog: createContentCatalog("test")`, `test-kitchen` selected with `room:setLevel`): two players start; both receive `match:start` with a full keyframe and the `test-kitchen` level; after the countdown, 30 inputs (`seq` from `keyframe.ack + 1`, `mx: 1`), sent one at a time with `advanceAsync(17)` between them so core's input budget (`INPUT_CREDITS_MAX` 12, one credit per tick) never drops one, give `ack: 30` and a changed own entry in later snapshots; advancing the clock by `(endsAtTick − tick) / 60` seconds plus 1 s produces `match:end` on both clients and then `match:saved`; the `Match` row exists with the level id and both participants.

**Done when:** `pnpm exec vitest run --project @kc/server` and `pnpm exec vitest run --config vitest.integration.config.ts` (all files) pass, `pnpm check` is green, and a manual check with `pnpm dev` and the web app lets two browsers start a match on `starter-kitchen` (stop the dev servers afterwards).
