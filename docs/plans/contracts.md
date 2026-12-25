# Cross-package contracts

Reference for every track. It is not a task list. Binding: every exported name, signature, field name, unit, and the rules in §5. How a function works inside is up to the track that owns it, unless a rule here says otherwise.

This file wins over the five spec documents in `docs/` (orchestrator ruling); the reconciliation pass brought them into line with it. Its open-point decisions (§8, O-1 to O-22) and the simulation-plan gap decisions (§8, G1 to G14) are accepted. Where code is already built (`packages/shared/src/**`, `packages/game-content/src/**`), this file describes it as built; §1.7 lists the few changes the built code still needs to match this file. The renderer's and the audio engine's public APIs are owned by their plans (§6).

Conventions used below:
- Code blocks are labelled with the file they belong to. Function declarations are **signatures only**. Implementations belong to the owning track.
- Every id is the exact string from `id-registry.md`.
- Data is in seconds. The simulation counts **ticks** (1/60 s). The conversion is always `ticks(s) = Math.round(s * 60)`.
- "Tile" means grid coordinates, `x` to the right and `y` down, as in the ASCII maps (§5.3).
- A tag `(Gn)` next to a rule marks a gap the simulation plan found and settled (`track-core.md`, "Contract gaps"); every one, G1 to G14, is accepted by orchestrator ruling and is binding here (list in §8). `(O-n)` marks an open point decided in §8.

---

## 1. `@kc/shared`

Built (foundation Task 6, server Tasks 1 and 3). Files: `packages/shared/src/constants.ts`, `validation.ts`, `protocol/rest.ts`, `protocol/room.ts`, `protocol/match.ts`, all re-exported by `index.ts`, which also defines `ClientToServerEvents` (= `RoomClientEvents & MatchClientEvents`) and `ServerToClientEvents` (= `RoomServerEvents & MatchServerEvents`) for Socket.IO's generics. Import everything from `"@kc/shared"`, never from a file path.

**One schema per payload.** Every wire type has exactly one zod schema, named `<TypeName>Schema` in PascalCase, in the protocol file that defines the type (`RegisterRequestSchema`, `SettingsDtoSchema`, `RoomJoinPayloadSchema`, `InputMsgSchema`, …). No other file defines a second schema for the same payload. `validation.ts` holds only field rules (§1.3). The per-event lookup tables `roomClientPayloadSchemas`, `roomServerPayloadSchemas`, `matchServerPayloadSchemas` and `matchClientPayloadSchemas` map each event name to its payload schema.

`network-protocol.md` §4 is used as written, with these additions. `@kc/shared` cannot import `@kc/game-content`, because content depends on shared. That is why `DifficultyProfile` lives in shared and content re-exports it.

### 1.1 Match additions (`protocol/match.ts`)

`MatchStart` and `MatchResult` reference `DifficultyProfile`, `EnvSnap` and `PlayerMatchStats`; they are defined here (O-1). One `GameEvent` member is changed (O-2), and Milestone 12 added five.

```ts
// packages/shared/src/protocol/match.ts — ADDITIONS (all other types as network-protocol.md §4)

/** Locked-in difficulty for one player count (game-design §8). Plain JSON. */
export interface DifficultyProfile {
  orderInterval: number;                      // seconds between scheduled orders
  maxActiveOrders: number;                    // integer ≥ 1
  recipeWeights: Record<string, number>;      // recipeId → weight ≥ 0; keys are exactly the level's menu
  deadlineMultiplier: number;                 // scales RecipeDef.deadlineSeconds
  starThresholds: [number, number, number];   // strictly ascending INTEGER scores for 1, 2 and 3 stars (content also requires the first > 0; the real levels' values come from the balance model, docs/balance.md, an estimate to be retuned by playtest)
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

/** One environment mechanic's state (Snapshot.env), sent when it changed. */
export interface EnvSnap {
  id: string;     // mechanic id, e.g. "gangplank"
  phase: number;  // mechanic-specific. gangplank: 0 = extended, 1 = retracted.
                  // eruption: 0 = calm, 1 = rumble, 2 = embers falling. walkers, cars, turning-planks: always 0
  since: number;  // tick at which this phase began (walkers, cars, turning-planks: the start of play)
  embers?: [number, number, number][];  // eruption only: [x, y, tick at which it lands], in landing order
  fires?: [number, number, number][];   // eruption only: [x, y, extinguishing progress 0-100], row by row
}  // each list: at most 40 entries of non-negative integers; left out when empty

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
  out: 1 << 6,        // knocked out: not on the field; x and y are the chef's spawn
} as const;

// CHANGED member of the GameEvent union (Open point O-2). Washing works on counts, so there is no item id:
//   was: | { e: "chopDone" | "cookDone" | "washDone"; itemId: number }
//   now: | { e: "chopDone" | "cookDone"; itemId: number }
//        | { e: "washDone"; stationId: number }      // the sink

// ADDED members of the GameEvent union (Milestone 12):
//   | { e: "knockedOut"; slot: number; x: number; y: number }          // where the car hit, centi-tiles
//   | { e: "chefBack"; slot: number }
//   | { e: "rumble" }
//   | { e: "emberLanded"; x: number; y: number }                       // the tile
//   | { e: "floorFireOut"; x: number; y: number; sprayed: boolean }    // the tile; false: it burnt out

// CHANGED: MatchResult.players[] carries the chef each player used (§1.7, decision D-1):
//   players: { userId: string; slot: number; chefId: string; displayName: string; stats: PlayerMatchStats }[];
```

Other names in `protocol/match.ts` (as built): the value types `IngredientState` and `INGREDIENT_STATES` (the same strings as content's `ItemState`), `CookingMethod` and `COOKING_METHODS` (= content's `CookMethod`), `Stars` (`0 | 1 | 2 | 3`) with `StarsSchema`; `MatchStartPlayer` (`{ userId, slot, chefId, displayName }`); `MatchSaved` (`{ matchId, personalBests: Record<userId, boolean>, openedStages: string[] }` (`openedStages` is the receiver's own), the `match:saved` payload); `GameEventListSchema` (the `match:events` payload); the event maps `MatchServerEvents` (`match:start`, `match:snap`, `match:events`, `match:end`, `match:saved`) and `MatchClientEvents` (`match:input`, no ack). Schemas: `TileOverrideSchema`, `DifficultyProfileSchema`, `PlayerSnapSchema`, `ItemLocSchema`, `ItemSnapSchema`, `StationSnapSchema`, `OrderSnapSchema`, `EnvSnapSchema`, `SnapshotSchema`, `MatchStartPlayerSchema`, `MatchStartSchema`, `GameEventSchema`, `PlayerMatchStatsSchema`, `MatchResultSchema`, `MatchSavedSchema`, `InputMsgSchema`.

### 1.2 Constants (`constants.ts`)

```ts
// packages/shared/src/constants.ts (as built)
export const TICK_RATE = 60;                 // simulation ticks per second, server and client
export const SNAPSHOT_EVERY_TICKS = 3;       // 20 Hz
export const SNAPSHOT_RATE = 20;             // TICK_RATE / SNAPSHOT_EVERY_TICKS
export const KEYFRAME_EVERY_TICKS = 300;     // 5 s
export const INTERPOLATION_DELAY_MS = 100;   // remote chefs and flying items are drawn this far in the past
export const COUNTDOWN_SECONDS = 3;
export const INPUT_QUEUE_MAX = 12;           // inputs waiting per player; the oldest are dropped beyond this
export const INPUT_CREDITS_MAX = 12;         // input budget bank
export const INPUT_MAX_PER_TICK = 2;
export const INPUT_CATCHUP_THRESHOLD = 3;    // a 2nd input is taken in a tick when at least this many were waiting
export const INPUT_STALE_TICKS = 15;         // 250 ms without any input → move and prep become zero
export const POSITION_SCALE = 100;           // positions travel in centi-tiles
export const FACING_STEPS = 256;             // facing travels as 0–255
export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 4;
export const PLAYER_COUNTS = [1, 2, 3, 4] as const;   // the one list and type of player counts
export type PlayerCount = (typeof PLAYER_COUNTS)[number];
export const ROOM_CODE_LENGTH = 6;
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const MAX_INPUTS_PER_SECOND = 90;     // per socket; extras are dropped
export const MAX_LOBBY_REQUESTS_PER_SECOND = 10;
export const LOBBY_SLOT_HOLD_SECONDS = 20;
export const HOST_MIGRATION_SECONDS = 20;
export const EMPTY_ROOM_DELETE_SECONDS = 60;
export const IDLE_LOBBY_CLOSE_SECONDS = 1800;
export const ABANDONED_MATCH_SECONDS = 60;
export const DISCONNECTED_DROP_ITEM_SECONDS = 3;
export const SESSION_COOKIE_NAME = "kc_session";
export const SESSION_RECHECK_SECONDS = 60;
```

Server-only numbers (rate-limit windows, body size, retry delays) live in `apps/server/src/config/limits.ts` (`LIMITS`), not here.

### 1.3 REST payloads (`protocol/rest.ts`) and field rules (`validation.ts`)

`protocol/rest.ts` is the only home of the REST schemas (ruling). Each schema is strict where it parses client input (`z.strictObject`: unknown keys are a `validation` error).

| Route | Request type / schema | Success type / schema |
|---|---|---|
| `POST /api/auth/register` | `RegisterRequest` `{ username, email, password }` / `RegisterRequestSchema` (runs `checkPassword` against the username; the issue path is `password`) | `201` `UserResponse` `{ user: UserDto }` |
| `POST /api/auth/login` | `LoginRequest` `{ identifier, password }` / `LoginRequestSchema` (each 1–`LOGIN_FIELD_MAX` = 254 characters; no format rules, so a login never reveals them) | `200` `UserResponse` |
| `POST /api/auth/logout` | — | `204` |
| `POST /api/auth/password-reset/request` | `PasswordResetRequest` `{ email, language }` / `PasswordResetRequestSchema` | `202` `PasswordResetRequestResponse` `{}` / `PasswordResetRequestResponseSchema` |
| `POST /api/auth/password-reset/verify` | `PasswordResetVerifyRequest` `{ email, code }` / `PasswordResetVerifyRequestSchema` | `200` `PasswordResetVerifyResponse` `{ resetToken }` / `PasswordResetVerifyResponseSchema` |
| `POST /api/auth/password-reset/confirm` | `PasswordResetConfirmRequest` `{ resetToken, newPassword }` / `PasswordResetConfirmRequestSchema` (runs `checkPassword` with an empty username; the server adds `same_as_username` on `newPassword` for a live token) | `204` |
| `GET /api/auth/me` | — | `200` `UserResponse` |
| `GET /api/profile` | — | `200` `ProfileResponse` `{ profile: ProfileDto, levelProgress: LevelProgressDto[], openStages: string[] }` |
| `PATCH /api/profile` | `UpdateProfileRequest` `{ displayName?, chefId? }` (at least one) / `UpdateProfileRequestSchema` | `200` `UpdateProfileResponse` `{ profile: ProfileDto }` |
| `GET /api/settings` | — | `200` `SettingsResponse` `{ settings: SettingsDto }` |
| `PUT /api/settings` | `UpdateSettingsRequest` (= `SettingsDto`, replaces everything) / `UpdateSettingsRequestSchema` (= `SettingsDtoSchema`) | `200` `SettingsResponse` |
| `GET /api/matches?cursor=&limit=` | `MatchHistoryQuery` `{ cursor?, limit }` / `MatchHistoryQuerySchema` (`limit` coerced from text, 1–`MATCH_HISTORY_MAX_LIMIT` = 50, default `MATCH_HISTORY_DEFAULT_LIMIT` = 20; `cursor` 1–200 characters) | `200` `MatchHistoryResponse` `{ matches: MatchHistoryEntry[], nextCursor: string \| null }` |
| `GET /api/health` | — | `200` `HealthResponse` `{ ok: true }` |

```ts
// packages/shared/src/protocol/rest.ts (shapes as built; each has a <Name>Schema)
interface UserDto { id: string; username: string; displayName: string; chefId: string }
interface ProfileDto { userId: string; username: string; displayName: string; chefId: string;
  matchesPlayed: number; ordersCompleted: number; ordersFailed: number; totalScore: number; bestScore: number; totalStars: number }
interface LevelProgressDto { levelId: string; bestScore: number; bestStars: Stars; matchesCompleted: number }
interface MatchHistoryEntry {
  matchId: string; levelId: string; playerCount: number;
  startedAt: string; endedAt: string;                 // ISO 8601
  finalScore: number; stars: Stars; ordersCompleted: number; ordersFailed: number; tipsTotal: number; bestCombo: number;
  slot: number; chefId: string; personalBest: boolean; stats: PlayerMatchStats;   // the asking player's own
  players: { userId: string; displayName: string; slot: number; chefId: string }[]; // everyone who started, by slot
}

export const KEY_ACTIONS = ["moveUp", "moveDown", "moveLeft", "moveRight", "interact", "prepare", "dash", "throw", "settings"] as const;
export type KeyAction = (typeof KEY_ACTIONS)[number];
export const LANGUAGES = ["en", "vi"] as const;                 // type Language
export const GRAPHICS_QUALITIES = ["low", "medium", "high"] as const;   // type GraphicsQuality
interface SettingsDto {
  audio: { master: number; music: number; sfx: number };      // each 0–1
  graphics: { quality: GraphicsQuality };
  /** 1 or 2 KeyboardEvent.code values per action (each /^[A-Za-z0-9]{1,32}$/). Sparse: a missing action uses its default keys. */
  keyBindings: Partial<Record<KeyAction, string[]>>;
  language: Language;
}
export const DEFAULT_SETTINGS: SettingsDto;   // { audio: { master: 0.8, music: 0.6, sfx: 0.9 }, graphics: { quality: "medium" }, keyBindings: {}, language: "en" }
```

- **Key bindings** (ruling): the action ids are exactly `KEY_ACTIONS`; the web client's binding list is `KEY_ACTIONS` itself, not a copy with other names. Default keys (`game-design.md` §2), primary / secondary: `moveUp` `KeyW`/`ArrowUp`, `moveDown` `KeyS`/`ArrowDown`, `moveLeft` `KeyA`/`ArrowLeft`, `moveRight` `KeyD`/`ArrowRight`, `interact` `KeyE`, `prepare` `Space`, `dash` `ShiftLeft`/`ShiftRight`, `throw` `KeyQ`, `settings` `Escape`. Only actions that differ from the defaults are stored.
- **Errors.** One body shape, `ApiError` `{ error: { code, message, fields? } }` (`ApiErrorSchema`). `code` is one of `API_ERROR_CODES`:

| Code | Status | When |
|---|---|---|
| `validation` | 400 | A body or query fails its schema, or the JSON is malformed. `fields` maps each failing field to a field code. |
| `username_taken`, `email_taken` | 409 | Registration collides (also put in `fields` under `username` / `email`). |
| `invalid_credentials` | 401 | Login failed. One generic message. |
| `too_many_attempts` | 429 | Login, registration or password-reset rate limit. The response carries `Retry-After` in whole seconds. |
| `invalid_reset_code` | 400 | A password-reset code or token that is wrong, expired, used, replaced or was never issued: one answer for all. |
| `email_not_found` | 404 | A password-reset request for an address without an account. |
| `mail_unavailable` | 503 | A password-reset request while no mail sender is configured. |
| `mail_busy` | 503 | A password-reset request while the mail queue is full or the daily mail limit is reached. |
| `unauthorized` | 401 | No valid session on a route that needs one. |
| `forbidden_origin` | 403 | A state-changing request (`POST`, `PUT`, `PATCH`, `DELETE`) whose `Origin` is missing or not same-origin (ruling: a missing `Origin` is refused). |
| `payload_too_large` | 413 | The JSON body is over 16 kB. |
| `not_found` | 404 | Any unmatched `/api` path. |
| `internal_error` | 500 | Anything unexpected. Never carries details. |

- **Field codes** (`fields` values): `FIELD_ERROR_CODES` = `required`, `invalid`, `too_short`, `too_long`, `invalid_chars`, `invalid_format`, `same_as_username`, `too_common`, plus `username_taken` and `email_taken` on registration. `issuesToFieldErrors(issues)` keys each issue by its first path segment, or `_form` for a whole-body issue (an empty `PATCH /api/profile` body), and maps any message that is not a field code to `invalid`. The i18n keys are `fieldError.<code>` for each of these codes, including `fieldError.invalid`; there is no other field code (no `control_chars`: a control character in a display name is `invalid_chars`). An error keyed `_form` is shown as a message for the whole form.
- **Field rules** (`validation.ts`, as built): `checkUsername`, `checkEmail`, `checkPassword(password, username)`, `checkDisplayName`, `checkResetCode` (exactly `RESET_CODE_LENGTH` 6 digits, trimmed: `required` or `invalid_format`) each return `FieldErrorCode | null`; `normalizeEmail` (trim + lowercase), `normalizeDisplayName` (NFC + trim); the field schemas `usernameSchema`, `emailSchema`, `displayNameSchema` (a name being chosen), `savedDisplayNameSchema` (a name the server sends: names with nothing visible were allowed once), `resetCodeSchema`, `chefIdSchema` (lowercase kebab id, ≤ `CHEF_ID_MAX_LENGTH` 32), `levelIdSchema` (≤ `LEVEL_ID_MAX_LENGTH` 48), `roomCodeSchema` (trims and uppercases, then 6 characters of `ROOM_CODE_ALPHABET`), `uuidSchema`; the limits `USERNAME_MIN_LENGTH` 3, `USERNAME_MAX_LENGTH` 20, `EMAIL_MAX_LENGTH` 254, `PASSWORD_MIN_LENGTH` 8, `PASSWORD_MAX_LENGTH` 128, `DISPLAY_NAME_MIN_LENGTH` 2, `DISPLAY_NAME_MAX_LENGTH` 24, `LOGIN_FIELD_MAX` 254; `COMMON_PASSWORDS`. Lengths count code points. Forms import these limits; they never restate the numbers.
- **Client handling** (web): a `401` on any call except login, register and me expires the session; a network failure or a `5xx` while checking the session puts the session store in the `unreachable` state (a "can't reach the server" screen with Retry), never the login form; the API client exposes `retryAfterSeconds` from `Retry-After`.

### 1.4 Rooms (`protocol/room.ts`)

As built, plus `room:none` (§1.7): `ROOM_PHASES` / `RoomPhase`, `RoomPlayer`, `RoomState` (with schemas); the payloads `EmptyPayload` (`{}`), `RoomJoinPayload` `{ code }`, `RoomSetReadyPayload` `{ ready }`, `RoomSetChefPayload` `{ chefId }`, `RoomSetLevelPayload` `{ levelId }`, `RoomClosed` `{ reason }`, `RoomLevelChanged` `{ levelId }` (`room:levelChanged`; `RoomState` also carries `openStages: string[]`, the host's) (each with its `…Schema`); acks `Ok<T>`, `Err` `{ ok: false, code: SocketErrorCode }`, `AckResponse<T>`, `Ack<T>`, built with `ackResponseSchema(shape)` (`RoomAckSchema` for create and join, `RoomResyncAckSchema` for resync, `OkAckSchema` for the rest); `RoomResult` `{ room }`, `RoomResyncResult` `{ room, keyframe? }`; `SOCKET_ERROR_CODES` / `SocketErrorCode` (`network-protocol.md` §2; `unauthorized`, `invalid_payload`, `rate_limited`, `room_not_found`, `room_full`, `match_in_progress`, `already_in_room`, `not_in_room`, `not_host`, `not_enough_players`, `players_not_ready`, `invalid_level`, `level_locked`, `invalid_chef`, `wrong_phase`, `too_many_rooms`; `too_many_rooms` is `room:create` refused at `LIMITS.maxRooms`); the event maps `RoomClientEvents` and `RoomServerEvents`.

- Requests with no data send `{}` (never `undefined`): `EmptyPayloadSchema` is `z.object({})`.
- `room:closed` reasons: `idle` (the only one a connected client can receive).
- **`room:none {}`** (server → client, ruling): sent once right after a socket connects when the user owns no slot in any room. A client that was in a room (or waiting for a rejoin) and gets `room:none` as the first word of a new connection shows "You lost connection and are no longer in the room." on the main menu (on a connection already in the room: "Your room has closed"); there is no timer-based guess.
- **Results phase:** "Back to lobby" (`room:backToLobby`) and "Play again" (`room:restart`) are host-only. Non-hosts see "Waiting for host" and a "Leave room" button (`room:leave`).

### 1.5 Client timing rules (web and server agree on these)

- **Inputs start at play.** After `match:start`, the client starts its 60 Hz input step on the first snapshot whose `tick ≥ startsAtTick` (ruling). Before that it sends nothing (the server ignores inputs outside `playing`). The first `seq` is `keyframe.ack + 1`; after a rejoin, `seq` restarts at the rejoin keyframe's `ack + 1`.
- **Clock.** The client estimates the server-tick clock from snapshot arrival times (each snapshot's `tick` against its local receive time); it is not seeded from a server timestamp. `MatchStart` still carries a `serverTime` field, but the client does not use it for the clock. There is no ping event (ruling).
- **Reconciliation.** ONE threshold: if the replayed own state is within **0.05 tiles** of the current prediction, nothing visible changes; otherwise the error is blended out over 100 ms, or snapped when it is over 1.5 tiles. No other tolerance exists (ruling).
- **Rejoin during the results phase:** the server sends `room:state`, then resends `match:end` (the `MatchResult`), then `match:saved` if the result has been saved (ruling).
- **Snapshots carry present players only** (G12): `Snapshot.players` has one entry per player who is still in the match, in slot order; a player who left with `room:leave` is absent. A disconnected player is still present (its `connected` flag is clear), and so is a knocked-out one (its `out` flag is set).

### 1.6 Wire field meanings

What some fixed wire fields mean, where `network-protocol.md` leaves it open:
- `ItemLoc { t: "floor" }`: `x`, `y` are the **centre of the tile** in centi-tiles (`tx * 100 + 50`).
- `ItemLoc { t: "fly" }`: `dx`, `dy` are the velocity in centi-tiles per second (`Math.round(dir * 800)`).
- `ItemLoc { t: "in" }`: `index` is the position in the container's or cookware's content list (0-based, in the order things were added).
- `StationSnap.progress`: washing progress on a sink, **and** extinguishing progress on a burning station (O-3).
- `EnvSnap.fires[i][2]`: the extinguishing progress of a burning floor tile, the same scale. An ember whose landing tick has passed blocks its tile in the client's prediction before the snapshot that lists it as a fire.
- `knockedOut.x`, `.y`: centi-tiles, rounded. `emberLanded`, `floorFireOut`: tile coordinates.
- `ItemSnap.def` is one of: an ingredient id, `pot`, `pan`, `steamer`, `plate`, `bowl`, `extinguisher`, `dirty-stack`.
- `GameEvent { e: "interactRejected" }.reason` is a `RejectReason` (§3.9).
- `GameEvent { e: "countdown" }.n`: 3, 2, 1, then `0` = "GO" ("COOK!"), sent at `startsAtTick`.
- `Snapshot.players`: present players only (§1.5).

### 1.7 Changes the built `@kc/shared` code still needs

The contract is binding; these changes are owned by the server track (which owns `packages/shared/src/**` after the foundation) and must land before the code that uses them. Items 1 and 2 are done (built in `packages/shared/src/protocol/`):
1. **`room:none`** (done): in `protocol/room.ts`, add `"room:none": (payload: EmptyPayload) => void` to `RoomServerEvents` and `"room:none": EmptyPayloadSchema` to `roomServerPayloadSchemas`, with a round-trip test.
2. **`MatchResult.players[].chefId`** (done): in `protocol/match.ts`, the player entry becomes `{ userId: string; slot: number; chefId: string; stats: PlayerMatchStats }`, and `MatchResultSchema` adds `chefId: chefIdSchema`; `protocol/fixtures.ts` and the tests follow.
3. Comments only: `Snapshot.players` is documented as "present players, in slot order" (not "always all players"), and `StationSnap.progress` as "washing progress at a sink, or extinguishing progress on a burning station".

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
  | "counter" | "crate" | "board" | "stove" | "grill" | "sink" | "dish-rack"
  | "plate-stack" | "bowl-stack" | "dirty-return" | "serving-window" | "trash";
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
  /** Holds at most one item on top: counter, crate, board, stove, grill. plate-stack and bowl-stack: only their last dish, with food on it. */
  holdsItem: boolean;
  /** Can catch fire: counter, board, stove, grill. */
  flammable: boolean;
}

/** How one map character becomes a tile and, possibly, a station (§2.2). */
export type MapSymbolDef =
  | { kind: "tile"; tile: TileType }                      // '#', '.', '~', '=', ':', 'H', '+'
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

export type RecipeFamily = "banh-mi" | "rice" | "pho" | "rolls" | "ramen" | "curry";

export interface RecipeDef {
  id: RecipeId;
  family: RecipeFamily;         // all recipes of a family share its container
  nameKey: string;              // "recipe.<id>"
  icon: string;                 // model key of the finished dish: "dish:<id>"
  container: ContainerKind;
  components: RecipeComponent[];  // 2 to 4; a multiset: the order carries no meaning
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
export type WalkerLook = "shopper" | "porter" | "tourist";
export interface WalkerRoute {
  path: { x: number; y: number }[];  // tiles where it starts, turns and ends (at least 2); each leg straight
  speed: number;                     // tiles/s, > 0 and ≤ 3
  everySeconds: number;              // a new walker starts this often
  offsetSeconds: number;             // the first one, this long after play begins (≥ 0)
  looks: WalkerLook[];               // walker n looks like looks[n % looks.length]
}
export interface WalkersDef { id: "walkers"; routes: WalkerRoute[] }
export interface CarLane {
  axis: "x" | "y";                   // the direction the lane runs in
  at: number;                        // its row (axis x) or column (axis y)
  direction: 1 | -1;                 // 1 = towards larger x or y
  everySeconds: number;
  offsetSeconds: number;             // ≥ MIN_CAR_OFFSET_SECONDS = 5 (the warning plus 3 s)
  vehicle: VehicleId;
}
export interface CarsDef { id: "cars"; lanes: CarLane[] }
export type Direction = "N" | "E" | "S" | "W";   // N = y − 1
export interface TurningPlank {
  pivot: { x: number; y: number };   // a plank tile next to a basket floor tile
  length: 2 | 3;                     // tiles, the pivot included
  directions: Direction[];           // 2 to 4; neighbours, and last to first, differ by a quarter turn
}
export interface TurningPlanksDef { id: "turning-planks"; restSeconds: number; planks: TurningPlank[] }
export interface EruptionDef {
  id: "eruption";
  firstSeconds: number;              // ≥ 15
  everySeconds: number;              // ≥ 36: longer than a floor fire and the fall of the embers
  embers: [number, number, number, number];   // per eruption for 1, 2, 3, 4 players; 1 to 10 each
}
export type EnvMechanicDef = GangplankDef | WalkersDef | CarsDef | TurningPlanksDef | EruptionDef;

// ---- themes and chapters -------------------------------------------------
/** A chapter's look. ThemeIdSchema. */
export type ThemeId = "starter-kitchen" | "night-market" | "floating-restaurant"
  | "busy-street" | "sky-balloons" | "volcano-rim";
/** A level's look: a chapter theme, or the plain grey of the test-only kitchen. LevelThemeSchema. */
export type LevelTheme = ThemeId | "test-kitchen";

export interface ChapterDef {
  id: ThemeId;                              // also the chapter's theme
  nameKey: string;                          // "chapter.<id>"
  stages: readonly LevelId[];               // in playing order
}

// ---- levels --------------------------------------------------------------
export interface LevelDef {
  id: LevelId;
  nameKey: string;                          // "level.<id>"
  theme: LevelTheme;                        // kitchen look, light, decoration, menu colours; never taken from the id
  /** ASCII rows, top to bottom. All rows have the same length. Symbols are listed in §2.2. */
  grid: string[];
  /** Crate legend: lowercase letter → ingredient. Every lowercase letter in grid or extraStations is a key here. */
  crates: Record<string, IngredientId>;
  menu: RecipeId[];
  durationSeconds: number;                  // campaign: 180, 210, 240, 270, 300 or 330; test kitchen: 60
  profiles: Record<`${PlayerCount}`, DifficultyProfile>;   // "1" to "4", all required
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
  dropReach: number;                // 0.75: no longer used; nothing is put down on the floor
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
  // walkers, cars, turning planks and eruptions (§5.11 to §5.14)
  walkerRadius: number;             // 0.3 tiles
  walkerPushMax: number;            // 0.12 tiles, per walker and push
  carSpeed: number;                 // 7 tiles/s
  carWarnSeconds: number;           // 2
  carHitMargin: number;             // 0.2 tiles, added around a vehicle's box
  knockoutSeconds: number;          // 2
  plankTurnSeconds: number;         // 0.8
  rumbleSeconds: number;            // 3
  emberFallSeconds: number;         // 1.5
  emberStaggerSeconds: number;      // 0.4, between two embers of one eruption
  floorFireSeconds: number;         // 30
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
| `:` | road | — | — (walkable; needs `cars`) |
| `H` | gate | — | — (solid; where a route or lane ends; needs `walkers` or `cars`) |
| `+` | plank | — | — (a dynamic tile of the `turning-planks` mechanic) |
| `1`–`4` | floor | — | spawn `spawnIndex` 0–3 |
| `C` | floor | `counter` | — |
| `X` | floor | `counter` | one `extinguisher` item on it, `home` = this station |
| `B` | floor | `board` | — |
| `U` / `F` / `M` | floor | `stove` | one `pot` / `pan` / `steamer` on it, `home` = this station |
| `S` | floor | `stove` | — |
| `G` | floor | `grill` | — |
| `K` | floor | `sink` | — |
| `R` | floor | `dish-rack` | — (beside a sink) |
| `P` | floor | `plate-stack` | clean plates (see `createMatch`) |
| `W` | floor | `bowl-stack` | clean bowls |
| `D` | floor | `dirty-return` | — |
| `O` | floor | `serving-window` | — |
| `T` | floor | `trash` | — |
| `a`–`z` | floor | `crate`, `crateIngredient = crates[letter]` | — |

The parsing order inside `loadLevel` is binding, because station ids depend on it:
1. Copy `grid`. For each `TileOverride` in `profiles[String(playerCount)].extraStations`, in list order, replace the character at `(x, y)`. The target must be in bounds and be exactly a plain counter `C`. The replacement must be a station symbol or a crate letter from `crates`. No tile may be overridden twice at one player count. `loadLevel` throws on a target that is not `C`, an out-of-bounds target, a bad replacement, or a second override of the same tile. So the number of stations, and every station id, is the same at every player count.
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
export function envModelKey(theme: LevelTheme): string;                             // "env:night-market"
/** Every key the content can ask for, without the optional method-specific keys. Used by the renderer's completeness test. */
export function requiredModelKeys(): string[];
```

`requiredModelKeys()` returns 135 keys as built: 6 chefs; for each of the 18 ingredients `raw`, `chopped` (if it has a chop transition), `cooked` (if it has a cook transition) and **`burnt` for every ingredient** (ruling: fire burns anything on a burning station, so every ingredient has a burnt look); 3 cookware; `container:<id>` and `container:<id>:dirty` for plate and bowl; `item:extinguisher`, `item:dirty-stack`; 37 dishes; 12 stations; 7 tiles; 7 envs (one per theme that a level uses, `env:test-kitchen` included). The method-specific keys (`ingredient:<id>:cooked:<method>`, `ingredient:<id>:burnt:<method>`) are optional looks; a caller tries the keys in order and uses the first one the renderer registry has. The renderer's own key list (`ALL_MODEL_KEYS`, 206 keys, `track-renderer.md` Task 1) is these 135 plus the two optional looks it draws, `ingredient:egg:cooked:fry` and `ingredient:egg:cooked:boil`, plus 30 of its own for bread with fillings, `filled-bread:<cooked|burnt>:<ingredient ids in alphabetical order, joined by +>`: every part of the fillings of a bánh mì (15 sets), grilled and burnt; 30 for the same sandwiches on a plate, `plated-bread:…`; and 10 for things that move or signal: `walker:<shopper|porter|tourist>`, `vehicle:<van|scooter>`, `hazard:<ember|shadow|floor-fire>`, `prop:<car-sign|turning-plank>`. Its audit task (renderer Task 21) checks that it contains every `requiredModelKeys()` entry.

### 2.5 Public API

```ts
// packages/game-content/src/index.ts (as built; accessors live in ./accessors)
export * from "./schema";
export { MAP_SYMBOLS, STATION_TYPES } from "./stations";
export { TUNING } from "./tuning";
export { VEHICLES } from "./vehicles";                     // van {length 1.9, width 0.9}, scooter {1.3, 0.7}
export { CHEFS, SLOT_COLORS } from "./chefs";
export { CHAPTERS } from "./chapters";                     // readonly ChapterDef[], in playing order
export { listStages, stageNumber, openStages, furthestOpenStage, isStageOpen, stageAfter,
  type BestStars } from "./campaign";
export { getLevel, hasLevel, listLevels, getRecipe, listRecipes, getIngredient, listIngredients,
  getCookware, getContainer, getChef, isChefId, itemKindOf, findTransition } from "./accessors";
export * from "./modelKeys";
import type { LevelDef, RecipeDef, IngredientDef, CookwareDef, ContainerDef, ChefDef, SlotColorDef,
  CookwareId, ContainerKind, ItemKind, ItemState, ProcessVia, Transition } from "./schema";

// Signatures of the names re-exported above:
export function getLevel(id: string): LevelDef;            // throws Error("unknown level: <id>"); also returns test-kitchen
export function hasLevel(id: string): boolean;
/** Levels for the map picker, in campaign order, test levels last. test-kitchen only with { includeTest: true } (O-6). */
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

// The campaign (campaign.ts): pure functions, shared by server and web. A stage is won with 1 star.
/** A player's best stars per level id. A level that is not in it has none; other ids are ignored. */
export type BestStars = Readonly<Record<LevelId, number>>;
export function listStages(chapters?: readonly ChapterDef[]): LevelId[];
/** "2-3" (chapter, place; both from 1); null for a level outside the campaign. */
export function stageNumber(levelId: LevelId, chapters?: readonly ChapterDef[]): string | null;
/** From 1-1 up to and including the first stage not won; every stage with `allOpen`. */
export function openStages(bestStars: BestStars, allOpen: boolean, chapters?: readonly ChapterDef[]): LevelId[];
/** The last entry of openStages (with `allOpen`: the last stage of the campaign). */
export function furthestOpenStage(bestStars: BestStars, allOpen: boolean, chapters?: readonly ChapterDef[]): LevelId;
/** Open for this player. A test level is never locked; an unknown id is never open. */
export function isStageOpen(levelId: LevelId, bestStars: BestStars, allOpen: boolean): boolean;
/** Null after the last stage and for a level outside the campaign. */
export function stageAfter(levelId: LevelId, chapters?: readonly ChapterDef[]): LevelId | null;
```

Also exported through `export * from "./schema"` (as built): the zod schemas `ItemStateSchema`, `CookMethodSchema`, `ProcessViaSchema`, `CookwareIdSchema`, `ContainerKindSchema`, `StationTypeSchema`, `TileTypeSchema`, `TransitionSchema`, `IngredientDefSchema`, `CookwareDefSchema`, `ContainerDefSchema`, `StationTypeDefSchema`, `MapSymbolDefSchema`, `RecipeComponentSchema`, `RecipeFamilySchema`, `RecipeDefSchema`, `ChefDefSchema`, `SlotColorDefSchema`, `GangplankDefSchema`, `WalkerRouteSchema`, `WalkersDefSchema`, `CarLaneSchema`, `CarsDefSchema`, `TurningPlankSchema`, `TurningPlanksDefSchema`, `EruptionDefSchema`, `EnvMechanicDefSchema`, `TileOverrideSchema`, `DifficultyProfileSchema`, `LevelDefSchema`, `TuningSchema`; the helpers `parseEntry(schema, value, label)` and `parseList(schema, values, kind)`, which throw an `Error` naming the bad entry; and the compile-time check type `SchemaTypeChecks`. Content's `TileOverrideSchema` and `DifficultyProfileSchema` are stricter than the shared ones of the same name (strict objects, first star threshold > 0) and are for content data only; a module that needs both packages imports these names from one package explicitly, never `import *` from both. `selectProfile` lives in game-core (§3.5), not in content. Every accessor that "throws on an unknown id" throws `Error("unknown <what>: <id>")`.

### 2.6 Data invariants (content tests must check them)
- Each grid is rectangular and its border is `#`, `~` or a gate `H`. Every character is in `MAP_SYMBOLS` or is a lowercase letter defined in `crates`.
- Spawns `1`–`4` each appear exactly once, on tiles that end up as floor. Every walkable tile can be reached from some spawn, also when every `=` is treated as water.
- **Station reachability** (ruling): at every player count, with that count's overrides applied, every station that is not a plain counter (symbol `C`) is orthogonally adjacent to a walkable tile reachable from the spawn of a present player (spawns `1`…`n` for `n` players, gangplank treated as water; for one player, who has nobody to pass to, it is treated as floor). A plain counter `C` may be unreachable (the decorative corner counters of the real grids, kept as drawn in `game-design.md` §9) only if it holds nothing at match start and is not the target of a tile override.
- A level with an `=` has the `gangplank` mechanic, and a level with the mechanic has at least one `=`. In the same way a `:` needs `cars`, a `+` needs `turning-planks`, and an `H` needs `walkers` or `cars` (`loadLevel` throws otherwise).
- **Streets, balloons and volcano** (checked by `test-support/levelChecks.ts`):
  - `:` is exactly where a lane runs, and each lane runs from gate to gate over road only. `H` is exactly at the ends of routes and lanes, on the border. A route starts and ends at a gate, runs over floor or road and enters no tile twice.
  - A spawn is never on a road, a walker's route or a plank tile. Every station except a plain counter can be used from a floor tile (not road, not plank).
  - Over the whole match two walkers are never closer than 0.7 tiles (centres), and a walker is never closer than 0.5 tiles to a car's box.
  - `+` tiles are exactly the tiles of all joining directions. Every plank joins at least once and never waits longer than 20 s between two joins; its pivot is beside a basket floor tile; it points and sweeps over sky only; no tile belongs to two planks. With all joining directions as floor the baskets are one area, and without them 2 or 3 separate ones.
  - An eruption level has no road, gangplank or plank; a fire on any one tile an ember may hit leaves the floor in one piece; and there are at least 4 such tiles for each ember of the largest eruption.
- **Decks** (a level with a gangplank, ruling): the decks are the connected walkable areas with every `=` treated as water; a deck is manned at `n` players when a present player's spawn is on it. Items move between manned decks only in these ways: a counter-type station with walkable tiles of two manned decks on either side passes any item; a throw along one row or column, over at most `TUNING.throwRange` tiles that are all water or gangplank, passes ingredients only; cookware and containers (plates, bowls, dirty stacks) cross only on such counters. The dirty return and a sink must be reachable by the chefs of one deck, or the deck that has the dirty return must be linked to a deck with a sink by such a counter, so dirty plates can come back to be washed. A single player walks over the gangplank, so for one player it counts as floor and both sides are one deck.
- `recipeWeights` keys are exactly `menu`. `starThresholds` are integers, the first > 0, strictly ascending (the wire schema accepts only integers, and content must never pass what the wire rejects). `plateCount > 0` if a menu recipe uses a plate, and `bowlCount > 0` if one uses a bowl; each is 0 otherwise.
- `extraStations` follow §2.2 step 1: every override target is a plain counter `C` (ruling) and no tile is overridden twice for one player count, so the number of stations, and therefore every station id, is the same at every player count. The lists of 1 and 2 players are empty in the real levels, and the 3-player list is a prefix of the 4-player list.
- Every level ships its final menu from the start (ruling): the menus of Milestone 10 are those of game-design §9. A milestone that needs fewer dishes restricts them in its own tests, not in content.
- After overrides, at every player count, the level has: a `plate-stack` if any menu recipe uses a plate, and a `bowl-stack` if any uses a bowl; and at least one `sink`, `dirty-return`, `serving-window` and `trash`. Every sink has exactly one `dish-rack` on its four sides, and every rack exactly one sink; `LevelDefSchema` refuses a map without that. A chef can stand beside the rack, and the chefs who wash can bring a dish from it to a serving window.
- **Completability:** for each menu recipe and component, the level has a crate of that ingredient and a sequence of transitions from `raw` to the required state. Each step must have its station: a `board` for chop; for a cook method, a `grill` (grill) or a stove that starts with cookware of that method (`U`/`F`/`M`). Also, the set of `cooked` components that use the same cookware type fits that cookware's capacity × the number of such stoves.
- **Chapters:** every level that is not `testOnly` is listed in exactly one chapter, once, and no test level is listed. A stage's `theme` is its chapter's id. Chapter ids are unique.
- A recipe has 2 to 4 components. No two recipes have the same container and component multiset, and all recipes of a family share its container.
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
items/        ← level, recipes
processing/   ← items, level, recipes
scoring/      ← nothing
orders/       ← recipes, scoring, items, processing (scheduleDirtyReturn), rng
interaction/  ← items, processing, recipes, orders (tryServe), physics (facingVector)
environment/  ← physics, items, level
match/        ← all of the above
snapshot/     ← match, items, environment
```
Type-only imports between modules are allowed in any direction. Runtime calls follow the arrows.

Each module's `types.ts` and its barrel (`index.ts`) files were created complete by the skeleton task (track-core Task 1); later tasks only fill in the stub implementation files.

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
  itemId: number | null;               // the one item on top (holdsItem types); on a stack its last dish with food, while clean is 0. Index maintained only by items/
  clean: number;                       // plate-stack / bowl-stack: clean containers
  rackPlates: number;                  // dish-rack: clean plates
  rackBowls: number;                   // dish-rack: clean bowls
  dirtyPlates: number;                 // sink, dirty-return
  dirtyBowls: number;                  // sink, dirty-return
  workTicks: number;                   // sink: washing work toward the next dish
  fire: FireState | null;              // null = not burning
}

export interface InitialEquipment { stationId: number; def: CookwareId | "extinguisher" }

export interface LevelRuntime {
  def: LevelDef;
  playerCount: PlayerCount;
  width: number;
  height: number;
  tiles: TileType[];                   // row-major y * width + x. Station and spawn tiles are "floor"
  stationIdAt: number[];               // row-major; 0 = no station
  stations: StationInstance[];         // stations[id - 1]
  spawns: TilePos[];                   // length 4; spawns[i] = tile of symbol String(i + 1)
  dynamicTiles: { pos: TilePos; mechanic: EnvMechanicId }[];   // gangplank and plank tiles, row-major order
  planks: PlankRuntime[];              // in the order of the turning-planks def; empty without one
  initialEquipment: InitialEquipment[];                         // station id order
  world: CollisionWorld;               // solid map with dynamic tiles in their starting state
}

/** joins[i] belongs to def.directions[i]: the tiles from the pivot outwards when the plank joins two
 *  baskets there (all of them `+`, and the next tile a floor without a station), else null. */
export interface PlankRuntime { def: TurningPlank; joins: (TilePos[] | null)[] }

/** Pure. Applies the profile's extraStations for playerCount, then parses as in §2.2. Throws on an invalid grid. */
/** In the collision world at the start: walls, water, gates and stations are solid, a plank tile unless it
 *  joins in its plank's first direction, a gangplank tile unless it starts extended. */
export function loadLevel(def: LevelDef, playerCount: PlayerCount): LevelRuntime;
export function stationAt(level: LevelRuntime, x: number, y: number): StationInstance | null;
/** Walkable now: floor/spawn, or a dynamic tile that is currently walkable. Reads level.world. Out of bounds is false. */
export function isWalkableTile(level: LevelRuntime, x: number, y: number): boolean;
/** Tiles a chef walks from `from` to stand beside a station, over tiles where `open` holds; Infinity without a way. One look through the kitchen per call. */
export function walkFrom(level: LevelRuntime, from: TilePos, open: (x: number, y: number) => boolean): (station: TilePos) => number;
/** Floor without a station: not a road, the gangplank or a plank. */
export function isFirmFloor(level: LevelRuntime, x: number, y: number): boolean;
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

/** InputMsg → MoveInput. A non-finite value becomes 0, and a vector longer than 1 is scaled to length 1; the vector is first divided by its larger absolute component, so tiny vectors normalise correctly. The server and the client use this same function. */
export function toMoveInput(msg: Pick<InputMsg, "mx" | "my" | "dash">): MoveInput;

/**
 * One tick of movement for one chef.
 * READS: body (all fields), input, world.width/height/solid, TUNING. Nothing else: no other chefs, items or match state.
 * WRITES: body.x, y, vx, vy, facing, dashTicks, dashCooldownTicks. Nothing else.
 * dt must be TICK_DT (throws otherwise).
 * Steps, in order:
 *  1. Dash start: if input.dash && dashTicks === 0 && dashCooldownTicks === 0, then dashTicks = 9 and
 *     dashCooldownTicks = 36. With m = max(|mx|, |my|) > 0 the direction is (mx/m, my/m) normalised; with m = 0 it is
 *     facingVector(facing).
 *     v = dir × dashSpeed.
 *  2. Facing: if (mx, my) is non-zero, facing = quantizeFacing(mx, my).
 *  3. Velocity: if dashTicks > 0, v = v/|v| × dashSpeed and dashTicks −= 1; when |v| ≤ 1e-9 tiles/s (a wall
 *     stalled the dash) it is facingVector(facing) × dashSpeed instead (G9). Otherwise v moves toward
 *     (mx, my) × walkSpeed by at most acceleration × dt (vector step; snaps to the target when closer than that).
 *  4. If dashCooldownTicks > 0, it goes down by 1.
 *  5. x += vx·dt, y += vy·dt, then resolveTileCollision.
 *  Dash end: on the tick whose step brings dashTicks to 0, after that tick's integration and collision, a speed above
 *     walkSpeed is scaled to (v/|v|) × walkSpeed; ordinary acceleration and deceleration apply from the next tick.
 *     With the shipped tuning a dash from rest with no input travels 110.2/60 ≈ 1.84 tiles over 15 moving ticks
 *     (9 dash ticks, then 6 ticks of deceleration from walking speed).
 * Throws unless dashSpeed × dt < chefRadius < 0.5 (the no-tunnelling premise).
 * Uses only + − × ÷ and Math.sqrt on the hot path. Trig appears only in quantizeFacing.
 */
export function stepMovement(body: ChefBody, input: MoveInput, world: CollisionWorld, dt: number): void;

/** Pushes the circle (radius TUNING.chefRadius) out of every solid tile and removes the velocity component pointing into the contact.
 *  Each pass collects the solid tiles under the circle's bounding box, sorted by squared distance from the centre at the start of
 *  the pass (ties in row-major scan order); each is pushed out against the current position and the velocity component into the
 *  contact is removed. At most 4 passes; a pass that changes none of x, y, vx, vy ends the loop.
 *  Centre inside a solid tile (squared distance to the tile ≤ 1e-12): leave across the nearest edge whose neighbouring tile is
 *  free, to a distance of the chef radius beyond it, ties in the order −x, +x, −y, +y. If no edge is open, use the nearest edge
 *  overall; later passes continue from there. A body with NaN coordinates or far outside the map is not repaired. Anything that
 *  makes a tile solid under a chef must relocate the chef itself. */
export function resolveTileCollision(body: ChefBody, world: CollisionWorld): void;
/** Server only (not predicted). Soft separation of overlapping chefs in array order, then resolveTileCollision for each.
 *  Two chefs with identical centres are separated along (1, 0), pushing the higher array index toward +x (G10).
 *  Each chef's total displacement from one call's pair phase is limited to chefRadius / 2 by scaling the displacement vector,
 *  before tile collision (a safety bound, not a tuning value: four coincident chefs would otherwise move the lowest slot by
 *  about 0.405, above the radius). Velocities are not changed by the push itself; tile collision afterwards may remove the
 *  velocity component into a wall. */
export function resolveChefPushes(bodies: ChefBody[], world: CollisionWorld): void;
/** Math.round(atan2(my, mx) × 128 / π), wrapped into 0–255. */
export function quantizeFacing(mx: number, my: number): number;
/** Unit vector for a facing byte, from a 256-entry table built once. The first octant (steps 0 to 32) is embedded as numeric
 *  literals for cos and sin of k·2π/256, each within 1e-15 of the true value; step 0 is (1, 0); step 32 uses 0.7071067811865476
 *  for both coordinates. Step j = 33…63 is (sin, cos) of step 64 − j. Step k = 64q + j maps (c, s) to (c, s), (−s, c), (−c, −s),
 *  (s, −c) for q = 0…3. Negation is `0 − v`, so the table holds no −0. No trigonometric function runs at load. */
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
export function selectProfile(def: LevelDef, playerCount: PlayerCount): DifficultyProfile;
```

### 3.6 `items/`

```ts
// packages/game-core/src/items/index.ts
import type { ItemKind, ItemState, CookMethod, ProcessVia } from "@kc/game-content";
import type { MatchState, PlayerState, Slot } from "../match";
import type { TilePos } from "../level";
import type { GameEvent } from "@kc/shared";

export interface DirtyCounts { plates: number; bowls: number }

/** Exactly one location per item. */
export type ItemLocation =
  | { kind: "held"; slot: Slot }
  | { kind: "onStation"; stationId: number }
  | { kind: "inContainer"; containerId: number }          // index = position in the parent's contents
  | { kind: "onFloor"; tx: number; ty: number }           // kept in the format; nothing in play puts an item there (§5.7)
  | {
      kind: "flying";
      x: number; y: number;                               // tiles (float)
      dirX: number; dirY: number;                         // unit vector = facingVector(thrower facing)
      travelled: number;                                  // tiles so far (≤ throwRange)
      thrower: Slot;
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
  contents: number[];                // cookware, containers and grilled bread (its fillings, §5.1): child item ids in insertion order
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
 * Moving an ingredient off a grill, by any route, sets its burnTicks = 0 (G5).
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
/** Is the tile under this point road? The one test of the cars' hit and the walkers' push. */
export function isOnRoad(level: LevelRuntime, point: { x: number; y: number }): boolean;
/** How far a station is, in whatever counts first; Infinity for one that is out of the question. */
export type Way = (s: StationInstance) => number;
/**
 * The counter (type "counter" only) with the shortest way (default: all equal), of those isFree accepts,
 * that have a floor or road tile without a station on one of their four sides and are not in
 * level.initialEquipment, but for `home`, the item's own; then the one whose centre is nearest to (x, y),
 * then the lower id.
 */
export function nearestCounter(level: LevelRuntime, x: number, y: number, isFree: (s: StationInstance) => boolean, options?: { home?: number | null; way?: Way }): StationInstance | null;
/** Puts an item onto the nearest counter that is empty and not burning, lastHandler = slot, and emits place {slot, itemId} (G6). Tries each of `ways` in order, then the straight distance. With none, loseToWater. */
export function putOnNearestCounter(state: MatchState, itemId: number, from: { x: number; y: number }, slot: Slot, events: GameEvent[], ways?: Iterable<Way>): void;
/** The same for what the slot holds, measured from its chef. */
export function putDownForChef(state: MatchState, slot: Slot, events: GameEvent[]): void;
/** Test helper: a line for every item on the floor. Always empty in play (§5.7). */
export function itemsOnFloor(state: MatchState): string[];
/** The player in a slot, present or not; null if the slot never was in the match. Lets modules below match/ find players (G11). */
export function playerOf(state: MatchState, slot: Slot): PlayerState | null;
/**
 * An item falls into water. An ingredient is destroyed. A container, cookware, the extinguisher or a dirty
 * stack is destroyed together with any contents, and a PendingRespawn is scheduled at its home
 * (equipmentRespawnSeconds later).
 */
export function loseToWater(state: MatchState, itemId: number): void;
/** Test helper: every invariant from §5.1 and §5.8, plus "no ingredient away from a grill has burnTicks > 0" (G5). Returns the violations as text; an empty list means OK. */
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

/** The most fillings one bread takes: 3. */
export const MAX_FILLINGS: number;
/** The one ingredient that can hold others. */
export function isBread(item: { kind: string; def: string }): boolean;
/** Grilled bread: takes fillings (§5.4 row 10). Burnt bread keeps those it has. */
export function takesFillings(item: { kind: string; def: string; state: ItemState | null }): boolean;
/** Chopped or cooked: the store puts nothing else into bread. */
export function isReadyFilling(item: { state?: ItemState | null | undefined }): boolean;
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
/** One tick of washing at a sink. When a dish finishes: plates first, then bowls; it goes onto the dish rack beside the sink; emits washDone. */
export function workWash(state: MatchState, slot: Slot, stationId: number, events: GameEvent[]): boolean;
/** One tick of spraying a burning station. At extinguishSeconds the fire goes out (fireOut). */
export function workSpray(state: MatchState, slot: Slot, stationId: number, events: GameEvent[]): boolean;

/** Cooking progress, burn timers, warnings, burning and ignition for every stove and grill (station id order). */
export function tickHeat(state: MatchState, events: GameEvent[]): void;
/**
 * Burning stations: burn their ingredients, advance spread timers, spread with the rng. Iterates the stations that are
 * burning when it starts (G7): a station a spread ignites during the loop neither spreads nor counts this tick; one that
 * tickHeat ignited earlier in the same tick is included (its spread timer is 1 after that tick).
 */
export function tickFire(state: MatchState, events: GameEvent[]): void;
/** No-op on a station that is already burning or is not flammable (G7). */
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
  stations: readonly { id: number; x: number; y: number }[];     // tiles; every station (stations are never removed, G14)
  floorItems: readonly { id: number; tx: number; ty: number }[];
}

/**
 * Candidate point = tile centre. Keeps candidates with distance ≤ range and an angle between facingVector(body.facing)
 * and the direction to them of at most targetHalfAngleDeg. Picks the smallest angle, then the smallest distance,
 * then a station before a floor item, then the lowest id.
 */
export function findTarget(body: ChefBody, c: TargetCandidates, range?: number /* default TUNING.targetRange */): Target | null;
export type FireTarget = { kind: "station"; id: number } | { kind: "tile"; x: number; y: number };   // not in the public index
/** Same geometry with range = extinguisherRange, over burning stations and burning floor tiles. The smallest
 *  angle, then the smallest distance; on a tie a station before a tile, then the lower id, or tiles row by row. */
export function findFireTarget(body: ChefBody, burning: readonly { id: number; x: number; y: number }[],
  burningTiles: readonly TilePos[]): FireTarget | null;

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
  /** plate-stack/bowl-stack: clean count. dish-rack: clean plates + bowls. sink/dirty-return: dirtyPlates + dirtyBowls. Otherwise 0. */
  count: number;
  /** plate-stack, bowl-stack, dish-rack: the kind of clean dish E takes here, null when there is none. Otherwise null. */
  gives: ContainerKind | null;
  crateIngredient: IngredientId | null;
}
export interface InteractView {
  held: ItemView | null;
  target: { kind: "station"; station: StationView } | { kind: "floorItem"; item: ItemView } | null;
  menu: RecipeDef[];
  justTook: boolean;                 // the held item was taken less than SECOND_PRESS_TICKS ago (§5.4)
}

export type RejectReason =
  | "no_target"          // nothing in front
  | "nothing_to_take"    // empty hands and nothing here to take (empty stack, rack or return, bare counter)
  | "occupied"           // the target holds an item that does not combine with the held one
  | "not_accepted"       // this station never takes this item (a plate on a stove, a pot in the sink, ...)
  | "on_fire"
  | "cannot_process"     // no transition for this ingredient in its state here
  | "full"               // cookware at capacity, or bread with 3 fillings
  | "burnt"              // burnt food can't be added or poured
  | "not_cooked"         // cookware contents are not all cooked
  | "not_in_recipe"      // the result would not be a valid partial
  | "nothing_to_serve"   // nothing, or an empty container, at the serving window
  | "nothing_to_trash"   // empty container or cookware, or a dirty stack at the trash
  | "not_throwable";     // Q without a single uncontained ingredient (bread with fillings is not single)

export type InteractRule =
  | { kind: "takeFromCrate" }        // new raw ingredient into hands
  | { kind: "pickUp" }               // the target item into hands
  | { kind: "takeClean"; dish: ContainerKind }   // one clean container from a stack or a dish rack
  | { kind: "takeDirty" }            // the whole dirty stack from the dirty return (merged into a held dirty stack)
  | { kind: "loadSink" }             // held dirty stack into the sink
  // held item onto the empty target station (counter, crate top, board, grill, stove), or an empty plate or bowl back
  // on its stack or onto a dish rack
  | { kind: "putDown" }
  | { kind: "sendBack" }             // the extinguisher into the trash, from where it goes back to its home
  | { kind: "addToCookware" }        // held ingredient into the target cookware
  | { kind: "addToContainer" }       // held ingredient (bread with its fillings) onto the target plate/bowl, or onto the last dish of a stack
  | { kind: "scoopIngredient" }      // target ingredient (bread with its fillings) onto the held plate/bowl (O-11)
  | { kind: "addToBread" }           // held ingredient, or held cookware's contents, into the target bread
  | { kind: "fillBread" }            // target ingredient, or target cookware's contents, into the held bread
  | { kind: "pourIntoContainer" }    // held cookware's contents onto the target plate/bowl, or onto the last dish of a stack
  | { kind: "pourFromCookware" }     // target cookware's contents onto the held plate/bowl
  | { kind: "serve" }
  | { kind: "trash" }
  | { kind: "reject"; reason: RejectReason };

export type PrepKind = "chop" | "wash" | "spray";

export const SECOND_PRESS_TICKS = TICK_RATE / 2;
/** The precedence table of §5.4. Pure: reads only the view and content. */
export function selectInteractRule(view: InteractView): InteractRule;
/**
 * Space: "spray" if holding the extinguisher AND fireTargetId !== null (G2: the prompt shows "Space: Spray" only when
 * facing a fire); "chop"/"wash" with empty hands at a board/sink that has work; else null.
 * resolvePrep still sets activity.spraying whenever Space is held with the extinguisher (§5.4).
 */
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
  orders: readonly { recipeId: string }[];   // the open orders, oldest first: which dish a rack gives
  fires?: readonly TilePos[];                // burning floor tiles, from EnvSnap.fires. Left out: none burns, so a
                                             // client on an eruption level must pass them or it offers no spray there
  justTook: boolean;                         // as InteractView.justTook; not in the snapshot, the client notes when the held item changed
}
export interface Prompt {
  target: Target | null;                     // for the highlight outline
  interact: InteractRule;                    // label key "prompt.<kind>" (§9). Hidden when it is a reject
  prep: PrepKind | null;                     // label key "prompt.<prepKind>"
  subject: string | null;                    // def shown in the label, e.g. "pork" for "E: Take Pork"
}
export function promptFor(input: SnapViewInput): Prompt;
/**
 * Display only: the first recipe in `menu` order whose exact dish (isExactDish) the container holds, else null.
 * `container` must be a plate or bowl snap; its contents are the snaps with loc { t: "in", item: container.id }, sorted by index,
 * converted with the same snap → ItemView rules as promptFor, then componentOf. Any non-ingredient content, an empty container
 * or any other def gives null. The web client uses it to choose a `dish:<recipeId>` model; the matching rules stay in game-core.
 */
export function finishedDishOf(container: ItemSnap, items: ReadonlyMap<number, ItemSnap>, menu: readonly RecipeDef[]): RecipeDef | null;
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

// environment/types.ts. Every runtime has: id, def, phase (as EnvSnap.phase), sinceTick (as EnvSnap.since)
// and tiles (the tiles whose walkability the mechanic sets: its dynamic tiles; for an eruption every floor
// tile without a station; none for walkers and cars).
export type EnvRuntime =
  | GangplankRuntime | WalkersRuntime | CarsRuntime
  | TurningPlanksRuntime    // + planks: readonly PlankRuntime[]
  | EruptionRuntime;        // + embers: { x, y, landTick }[] in landing order,
                            //   fires: { x, y, sinceTick, spreadTicks, sprayTicks }[] sorted by y, then x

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
  /** After a chef moved in tick atTick: may move this one body (walkers only). Pure apart from the body. */
  afterMove?(env: EnvRuntime, level: LevelRuntime, atTick: number, before: { x: number; y: number }, body: ChefBody): void;
}

export const ENV_MECHANICS: Readonly<Record<EnvMechanicId, EnvMechanic>>;
export function initEnvironment(level: LevelRuntime, startsAtTick: number): EnvRuntime[];  // level.def.environment order
export function tickEnvironment(state: MatchState, events: GameEvent[]): void;
export function envSnaps(state: MatchState): EnvSnap[];
/** Client prediction: sets every dynamic tile of `world` to its walkability at atTick, from the latest EnvSnaps (§5.9). */
export function applyEnvSnaps(world: CollisionWorld, level: LevelRuntime, snaps: readonly EnvSnap[], atTick: number): void;
/**
 * Client prediction, before stepping the input processed at atTick: the same per-snap work as applyEnvSnaps(level.world, ...),
 * and the tiles that are walkable at atTick − 1 and solid at atTick (the flip tick) get settleChefsOffTiles(level, thoseTiles, [body]).
 * Exact for atTick > snap.since. Throws on an unknown mechanic id or a bad snap.
 */
export function predictEnvStep(level: LevelRuntime, snaps: readonly EnvSnap[], atTick: number, body: ChefBody): void;
/** Server, tick step 5: after each input of a chef, and once in a tick without one. `before` is where the chef
 *  stood before that input. Calls each mechanic's afterMove in state.env order. */
export function afterMoveStep(level: LevelRuntime, envs: readonly EnvRuntime[], atTick: number,
  before: { x: number; y: number }, body: ChefBody): void;                        // not in the public index
/** The client's half: the same from the latest EnvSnaps, after stepping the input processed at atTick. */
export function predictAfterMove(level: LevelRuntime, snaps: readonly EnvSnap[], atTick: number,
  before: { x: number; y: number }, body: ChefBody): void;
/** What moves, as a function of the ticks since play began. The simulation and the client's drawing both use these. */
export function walkersAt(level: LevelRuntime, def: WalkersDef, ticksSinceStart: number): WalkerAt[];
  // WalkerAt { route, n, x, y, hx, hy, look, walked }
export function carsAt(level: LevelRuntime, def: CarsDef, ticksSinceStart: number): CarAt[];
  // CarAt { lane, n, x, y, direction, vehicle }
export function carWarnings(level: LevelRuntime, def: CarsDef, ticksSinceStart: number): boolean[];  // one per lane
export function planksAt(level: LevelRuntime, def: TurningPlanksDef, ticksSinceStart: number): PlankAt[];
  // PlankAt { index, from, to, turned (0 at rest, up to 1 through a turn), joined, warning }
export function hitByCars(state: MatchState, events: GameEvent[]): void;          // tick step 6b; not in the public index
// environment/settle.ts: steps 2–3 of §5.9, shared by the server's mechanic tick and predictEnvStep.
export function settleChefsOffTiles(level: LevelRuntime, tiles: readonly TilePos[], bodies: readonly ChefBody[]): void;
```

```ts
// packages/game-core/src/environment/gangplank.ts
import type { EnvMechanic } from "./index";
/** phase 0 = extended for extendedSeconds, phase 1 = retracted for retractedSeconds, repeating; the clock starts at startsAtTick. */
export const gangplank: EnvMechanic;
// walkers.ts, cars.ts, turningPlanks.ts, eruption.ts: walkers, cars, turningPlanks, eruption (§5.11 to §5.14).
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
  lastPrep: boolean;            // prep of the last applied input; it goes on while the queue is empty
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
  tookAtTick: number | null;    // tick of the last E that picked up an item or took a clean container
  connected: boolean;
  present: boolean;             // false after removePlayer: no body, no collision, not in snapshots
  disconnectedAtTick: number | null;
  outUntilTick: number | null;  // knocked out by a car: the tick the chef comes back; null = on the field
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
  playerCount: PlayerCount;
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
 * Throws if players.length is not 1–4 or slots repeat.
 */
export function createMatch(opts: { matchId: string; level: LevelDef; players: MatchPlayerInit[]; seed: number }): MatchState;
/** Accepts or drops one input (§5.2). Never throws on bad input; ignores it. */
export function queueInput(state: MatchState, slot: number, input: InputMsg): void;
/** Simulates exactly one tick (§3.15). dt must be TICK_DT. Returns the events of that tick. No-op returning [] once finished. */
export function tickMatch(state: MatchState, dt: number): GameEvent[];
/** Socket attached or lost. On false: queue cleared, lastQueuedSeq = ackSeq, lastPrep = false (a disconnected chef comes to rest and stops working), playerLeft. On true: playerBack; for a player still connected (a new socket took over a live one) the input is reset the same way, with no event. */
export function setPlayerConnected(state: MatchState, slot: Slot, connected: boolean): void;
/** room:leave mid-match: the held item goes to the nearest free counter now (putDownForChef; its place event goes to pendingEvents), present = false, playerLeft if it was connected. */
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
export { findTarget, findFireTarget, selectInteractRule, SECOND_PRESS_TICKS, selectPrepKind, promptFor, throwAimFor, finishedDishOf,
  type Target, type TargetCandidates, type ItemView, type StationView, type InteractView, type InteractRule,
  type RejectReason, type PrepKind, type SnapViewInput, type Prompt, type ThrowAimInput, type FlightEnd } from "./interaction";
export { type Order } from "./orders";
export { tipFor, starsFor, type ScoreState } from "./scoring";
export { applyEnvSnaps, predictEnvStep, predictAfterMove, settleChefsOffTiles, walkersAt, carsAt, carWarnings, planksAt,
  ENV_MECHANICS, type EnvMechanic, type EnvRuntime, type WalkerAt, type CarAt, type PlankAt } from "./environment";
export { createMatch, queueInput, tickMatch, setPlayerConnected, removePlayer, buildResult, getPlayer,
  type MatchState, type MatchPhase, type MatchPlayerInit, type PlayerState, type Slot, type InputQueueState } from "./match";
export { buildSnapshot, commitSnapshot } from "./snapshot";
```

The public surface is exactly these 49 runtime names plus the listed types; nothing else is exported from the package index.

Who uses what from outside the package:
- **server:** `createMatch`, `queueInput`, `tickMatch`, `buildSnapshot`, `commitSnapshot`, `setPlayerConnected`, `removePlayer`, `buildResult`, `getPlayer`, `selectProfile`, `TICK_DT`, `MatchState` (read-only: `phase`, `tick`, `startsAtTick`, `profile`, `players`).
- **web:** `loadLevel`, `stepMovement`, `toMoveInput`, `bodyFromSnap`, `applyEnvSnaps`, `predictEnvStep`, `predictAfterMove`, `walkersAt`, `carsAt`, `carWarnings`, `planksAt`, `TICK_DT`, `promptFor`, `findTarget`, `finishedDishOf` (to choose a `dish:` model), `facingVector`.

### 3.15 Order of operations in one tick (`tickMatch`)

1. If `phase === "finished"`, return `[]`. Check `dt === TICK_DT`. `tick += 1`, so `t = tick`. Take `pendingEvents` as the start of this tick's events.
2. **Phase:** if `t === startsAtTick − 60·n` for n = 3, 2, 1, emit `countdown n`. If `t === startsAtTick`: phase becomes `playing`, emit `countdown 0`, `spawnOrder`, and `nextOrderTick = t + ticks(secondOrderDelaySeconds)`. If `t === endsAtTick`: phase becomes `finished`, return the events. Nothing else runs. If still in `countdown`, return the events.
3. **Budget:** for each present player, `credits = min(INPUT_CREDITS_MAX, credits + 1)` and `ticksSinceReceived += 1`.
4. **Environment:** `tickEnvironment` (mechanics in level order). Then, **4b**, each present chef with `outUntilTick === t` comes back: `outUntilTick = null`, emit `chefBack`.
5. **Players**, in slot order, present players only. A knocked-out chef only has its inputs taken (below). Otherwise: reset `activity`. A connected player takes 0, 1 or 2 inputs (§5.2), a disconnected one none. For each input in seq order:
   `stepMovement(body, toMoveInput(input), level.world, dt)`. Then, if `interact`, `resolveInteract`. Then, if `throw`, `resolveThrow`. Then `afterMoveStep` (the walkers' push, from where the chef stood before this input). Then `ackSeq = input.seq`.
   Without an input there is no step, except the braking of a chef nobody steers (§5.2), `ackSeq` stays, and `afterMoveStep` runs once. After that player's inputs: `resolvePrep(state, slot, lastPrep)` (`false` for a chef nobody steers), exactly once, before the next player's inputs run.
   A **knocked-out** chef: a connected one's inputs are taken as usual (same number, same credits) and only acknowledged, so it does not come back to a queue of old ones; no movement, no work, `lastPrep = false`.
6. **Chef push:** `resolveChefPushes` over the bodies of present players who are not knocked out, in slot order. Then, **6b**, `hitByCars`.
7. **Flights:** `stepFlights` (item id order).
8. **Heat:** `tickHeat`.
9. **Fire:** `tickFire`.
10. **Returns and respawns:** `tickReturnsAndRespawns`.
11. **Disconnect put-downs:** for each present, disconnected player with `t − disconnectedAtTick ≥ ticks(disconnectDropSeconds)` who holds something, `putDownForChef`.
12. **Orders:** `tickOrders`: expire, then spawn.
13. Return the events.

The server's `MatchRunner` calls `tickMatch`. Then, when `tick % SNAPSHOT_EVERY_TICKS === 0` or the match just finished, it calls `buildSnapshot(state, slot, full)` for each connected player, with `full` when `tick % KEYFRAME_EVERY_TICKS === 0` or the match just finished, and then `commitSnapshot(state)`. It sends `match:end` with `buildResult` once `phase === "finished"`. Any stand-in engine the server uses in tests (its `FakeEngine`) follows the same numbering exactly (G13): play starts at `startsAtTick` = 181, keyframes when `tick % KEYFRAME_EVERY_TICKS === 0` or the match just finished.

---

## 4. Runtime state → wire types

### 4.1 Field by field

| Wire field | Derived from |
|---|---|
| `Snapshot.tick` | `state.tick` |
| `Snapshot.ack` | `players[forSlot].input.ackSeq` (0 for a slot that isn't in the match) |
| `Snapshot.timeLeft` | countdown: `(endsAtTick − startsAtTick) / 60`; playing: `(endsAtTick − tick) / 60`; finished: 0. Then `round1` |
| `Snapshot.score`, `combo` | `scoring.score`, `scoring.combo` |
| `PlayerSnap` | one per **present** player, in slot order (G12) |
| `.x`, `.y` | (a knocked-out chef's body stands at its spawn) `Math.round(body.x * 100)`, `Math.round(body.y * 100)`; when `slot === forSlot` `body.x * 100`, `body.y * 100`, unrounded |
| `.facing` | `body.facing` (already 0–255) |
| `.flags` | `PLAYER_FLAG` bits: moving if `hypot(vx, vy) ≥ 0.1`; dashing if `dashTicks > 0`; chopping/washing/spraying from `activity`; connected; out if `outUntilTick !== null` |
| `.vx`, `.vy`, `.dashT`, `.dashCd` | only when `slot === forSlot`: `v * 100` (unrounded), `dashTicks`, `dashCooldownTicks` |
| `ItemSnap.id`, `def` | `item.id`, `item.def` |
| `.state`, `.method` | ingredients: `state`; `method` when non-null. Omitted for other kinds |
| `.progress` | ingredient with `progressTicks > 0`: `Math.floor(100 · progressTicks / ticks(transition.seconds))`, where the transition is `findTransition(def, state, progressVia)`, clamped to 0–100. Otherwise omitted |
| `.burn` | vessel with `burnTicks > 0`: `min(100, Math.floor(100 · burnTicks / ticks(burnSeconds)))`. Otherwise omitted |
| `.stack` | dirty-stack: `item.dirty` |
| `.loc` | `held` → `{t:"held", slot}`; `onStation` → `{t:"station", id}`; `inContainer` → `{t:"in", item: containerId, index: parent.contents.indexOf(id)}`; `onFloor` → `{t:"floor", x: tx*100+50, y: ty*100+50}`; `flying` → `{t:"fly", x: round(x*100), y: round(y*100), dx: round(dirX*800), dy: round(dirY*800)}` |
| `StationSnap.onFire` | `fire !== null` (omitted when false) |
| `.progress` | sink with `workTicks > 0`: `floor(100 · workTicks / ticks(washSeconds))`. Burning station with `sprayTicks > 0`: `floor(100 · sprayTicks / ticks(extinguishSeconds))` |
| `.plates`, `.bowls` | plate-stack: `plates = clean`; bowl-stack: `bowls = clean`; dish-rack: `rackPlates`, `rackBowls`; sink and dirty-return: `dirtyPlates`, `dirtyBowls` |
| `OrderSnap` | `{ id, recipeId, timeLeft: round1((expiresAtTick − tick)/60), duration: round1(durationTicks/60) }`, oldest first |
| `env` | `envSnaps(state)`: per mechanic its `toSnap`: `{ id, phase, since: sinceTick }`, and for an eruption `embers` and `fires` (§1.1) |

`round1(s) = Math.round(s * 10) / 10`. Optional fields are **omitted** when their value is 0, `false` or `null`. A missing field always means "0 / none". Each `ItemSnap` and `StationSnap` is always complete, never a partial patch. A client replaces the whole stored entry, so a field that is gone has been cleared.

There is no progress field on cookware. The client draws a stove's ring from the cookware's contents: the smallest `progress` among the contents still cooking, and the cookware's `burn` for the warning/burn ring. A board or grill ring comes from the ingredient on it.

### 4.2 Keyframes and deltas

- **Full** (`full: true`): `items` = every item; `stations` = every station; `orders` = every open order (possibly `[]`); `env` = all (`[]` if none); no `removedItems`.
- **Delta**: an entity is **dirty** when its serialised wire form differs from the one in `SnapshotCache` (or it isn't in the cache). Sent: `items` = dirty items, `removedItems` = ids destroyed since the last commit, `stations` = dirty stations, `orders` = the full list when the list of open order ids differs from the cache (even when the list is now empty: `[]`, so the client drops the last order), `env` = the full list when any EnvSnap differs. Otherwise empty optional arrays are omitted. Flying items are dirty on every snapshot, because they move.
- `commitSnapshot` stores the current wire form of everything and clears `removedItems`. Deltas are relative to the **last commit**, which is shared by every player, so all players get the same delta apart from `ack` and their own `PlayerSnap` fields.
- A keyframe built outside the broadcast rhythm (rejoin, `room:resync`) is not committed, and the server makes that slot's next broadcast snapshot full: deltas are relative to the last commit, so a change made and reverted between the commit and the keyframe would otherwise leave that client stale until the next scheduled keyframe. A `removedItems` id the client doesn't know is ignored.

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
- **Bread with fillings:** the only ingredient that can be a parent. A bread's `contents` are at most 3 ingredients, each once, which have no contents themselves; it is `cooked` and its fillings `chopped` or `cooked`, or it is `burnt` with every filling burnt; and while it has any, it is held, on a station or on the floor, never `inContainer` or `flying`. So contents never nest: a plate, bowl or cookware holds ingredients without contents. On the wire the fillings are `{t:"in", item: breadId, index}`, as in any container.

### 5.2 Inputs (consumed by `queueInput` and step 5)
- `queueInput` ignores the input unless: `phase === "playing"`, which is true only once tick `startsAtTick` (181) has run, so the first input any player gets applied is applied in tick 182; the slot is present and connected; `seq` is a non-negative safe integer and `seq > lastQueuedSeq` (otherwise the message is ignored with no state change); `seq`, `mx` and `my` are finite. If `credits < 1`, the input is dropped. Otherwise `credits −= 1`, `lastQueuedSeq = seq`, `ticksSinceReceived = 0`, and the input is appended. If the queue then holds more than `INPUT_QUEUE_MAX`, the oldest are dropped.
- Per tick: with an empty queue, the chef waits: no step, its body stays as it is, and only its work (`lastPrep`) goes on. The late input is applied when it arrives, so a step in its place would be one too many. Once `ticksSinceReceived ≥ INPUT_STALE_TICKS`, and while disconnected, nobody steers the chef: the work stops, and every tick until it is at rest (`v = 0`, no dash or cooldown ticks left) it takes one step without a move, which costs one credit. Otherwise one input is taken. When at least `INPUT_CATCHUP_THRESHOLD` inputs wait at the start of the tick, up to `INPUT_MAX_PER_TICK` are taken; otherwise one. Each input updates `lastPrep`.
- **Pace:** every step costs a credit, and credits plus waiting inputs never exceed `INPUT_CREDITS_MAX`, so over any stretch of N ticks a chef takes at most N + `INPUT_CREDITS_MAX` steps.
- The client's first `seq` after `match:start` is `keyframe.ack + 1`. The client starts sending on the first snapshot whose `tick ≥ startsAtTick` (§1.5), not by a clock estimate.

### 5.3 Coordinates, facing, rounding
- Tile `(tx, ty)` covers `[tx, tx+1) × [ty, ty+1)`, and its centre is `(tx + 0.5, ty + 0.5)`. The tile of a point is `(Math.floor(x), Math.floor(y))`. 3D: grid `(x, y)` → world `(x, 0, y)`, y up.
- Facing byte `f` → angle `θ = f · 2π / 256`, measured from +x toward +y. On the map: 0 = right, 64 = down (toward the camera), 128 = left, 192 = up. Direction = `facingVector(f)`. Renderer models face world +z at rotation 0, so `object.rotation.y = π/2 − θ`.
- Rounding: positions and velocities `Math.round(v × 100)`, but the receiving player's own chef is sent unrounded; progress and burn `Math.floor`; times `round1`; data seconds → ticks `Math.round(s × 60)`. Chefs keep full-precision floats on the server, so a replay from a snapshot ends where the server's chef is (O-17, §1.5). An ack that falls inside overwritten input history makes the predictor wait (`CorrectionKind` "waiting"), and the runtime drops a stale snapshot carrying an ack it has already seen (the snapshot tick must increase). 0.05 is the only tolerance; no document uses another.

### 5.4 Interaction precedence (`selectInteractRule`)
Let H = held item, T = target (`findTarget`), S = T's station, I = the item on S or the targeted floor item. "Container" = plate or bowl. The first matching row wins.

**H empty**
1. S burning: if I exists, `pickUp`; else `reject on_fire`.
2. S is a crate: if I exists, `pickUp`; else `takeFromCrate` (O-7).
3. I exists → `pickUp`.
4. S is a plate/bowl stack or a dish rack: `takeClean` if it has a dish to give, else `reject nothing_to_take`. A rack with both kinds gives one of them (`rackGives`): walk the open orders from the oldest; for each, cross off one dish of its kind that is about (clean on a stack, or an item, with contents or without; not those on a rack); give the kind of the first order left without a dish. If none is left: the kind of the oldest order; without an order a plate.
5. S is a dirty-return: `takeDirty` if count > 0, else `reject nothing_to_take`.
6. T null → `reject no_target`. Otherwise → `reject nothing_to_take`.

**H held**
7. S burning: S an empty stove and H cookware without contents → `putDown`; else `reject on_fire`.
8. H is a dirty stack: S sink → `loadSink`; S dirty-return with count > 0 → `takeDirty` (merge, O-9); otherwise continue with the following rows.
9. S is a plate stack and H a plate without contents, or S a bowl stack and H a bowl without contents and I null → `putDown` (H is destroyed, the clean count of S goes up by 1). S a dish rack and H a plate or bowl without contents → `putDown`, always (H is destroyed, `rackPlates` or `rackBowls` of S goes up by 1). S a stack with a clean count of exactly 1 and I null, H an ingredient or cookware with contents → `addToContainer` or `pourIntoContainer` with the checks of row 10, as if that dish lay there without contents: the dish becomes an item on S with the food in it, and the count goes to 0. With any other count the stack takes no food (row 14). S holds items, is no stack and is empty:
   - counter or crate → `putDown`;
   - board → `putDown` if H is an ingredient and `canChop`, else `cannot_process` (non-ingredient: `not_accepted`);
   - grill → `putDown` if H is an ingredient and `canGrill`, else as above;
   - stove → `putDown` if H is cookware, else `not_accepted`.
10. I exists (the first line that fits; "grilled bread" is an ingredient `bread` that is `cooked`, with or without fillings):
    - I grilled bread and S no grill, H an ingredient that is not bread, or cookware with contents → `addToBread`, if H is not burnt, or for cookware every content is `cooked` (`burnt`, `not_cooked`: as for a plate below); then at most 3 fillings with what is added (`full`); then each filling once and `isValidPartial(bread + its fillings + added)` on a plate (`not_in_recipe`);
    - H grilled bread, I an ingredient that is not bread, or cookware with contents → `fillBread`, same checks (I may lie on any station that holds items, a grill included, or on the floor);
    - H ingredient, I cookware → `addToCookware` unless `cookwareRejects`;
    - H ingredient, I container → `addToContainer` if H is not burnt (`burnt`) and `isValidPartial(I.contents + H)` (`not_in_recipe`); bread counts with its fillings, `I.contents + H + H.contents`, and moves with them, all or nothing;
    - H cookware with contents, I container → `pourIntoContainer` if every content is `cooked` (`burnt` if any is burnt, else `not_cooked`) and `isValidPartial(I.contents + H.contents)`;
    - H container, I cookware with contents → `pourFromCookware`, same checks with `H.contents + I.contents`;
    - H container, I ingredient → `scoopIngredient`, same checks as `addToContainer` (O-11);
    - otherwise → `reject occupied` (two breads, raw or burnt bread and an ingredient, bread lying on a grill and an ingredient).
11. S serving-window: H is a container with contents → `serve`; else `reject nothing_to_serve`.
12. S trash: H ingredient → `trash` (destroyed, bread with its fillings); H container or cookware with contents → `trash` (contents destroyed, H kept, cookware `burnTicks = 0`); H the extinguisher → `sendBack` (as if it fell into water: it respawns at its home, §5.8); else `reject nothing_to_trash`.
13. T null: `reject no_target` (the item stays in the hands).
14. Otherwise → `reject not_accepted`. A dish rack takes nothing but the empty plate or bowl of row 9.

**A second press:** within 0.5 s (30 ticks) after a chef's `pickUp` or `takeClean` (`tookAtTick`), `justTook` holds and that chef's `putDown` on a stack or a dish rack (`not_accepted`) or on a burning stove (`on_fire`) is refused, so an accidental double press keeps the item. The snapshot does not carry `tookAtTick`: the client counts from the first snapshot in which its chef holds another item, so its prompt offers the key once it will work, as a rule a few ticks after the server first allows it. An item held when the client joins counts as taken long ago.

Applying a rule is one atomic step (`moveItem`, `createItem`, `destroyItem`). Bread that goes onto a plate is emptied onto it first: its fillings and then the bread itself become direct contents of the plate. Rows 9 and 11 need nothing for filled bread: it has no transition on a board, in cookware or on a grill (`cannot_process`), and the serving window wants a container (`nothing_to_serve`). A `serve` whose dish matches no order produces `dishRejected`, not `interactRejected`. Two players in one tick: each player's rule is selected from the state **after** the earlier slots' actions. So the second player trying to take the same item sees an empty target and gets `interactRejected` (`nothing_to_take`).

**Space (`resolvePrep`)**, at most once per player per tick:
- Holding the extinguisher → `spraying` is set while prep is held, and `workSpray` (a station) or `workSprayTile` (a burning floor tile) runs on `findFireTarget`, if there is one. `selectPrepKind` only asks whether there is a fire in the aim; `promptFor` passes 0 for a tile.
- Empty hands and T a non-burning board whose ingredient `canChop` → `workChop`.
- Empty hands and T a sink with dirty dishes → `workWash`.

Each station, and each burning floor tile, gets work from at most one player per tick: the first in slot order. Later players don't get the activity flag. No extra state field records this: `resolvePrep` recomputes the prep station of each earlier slot whose matching activity flag is set this tick (G4). Progress stays when work stops: on the item for chopping, on the station for washing and spraying. Space never produces `interactRejected`. **Q:** only a held ingredient (not in a container) without contents can be thrown. Anything else → `interactRejected not_throwable`.

**Events per rule.**
- `pickup {slot, itemId}`: pickUp, takeFromCrate, takeClean, takeDirty. The item is the one now held.
- `place {slot, itemId}`: putDown and sendBack (the moved item); addToCookware, addToContainer, scoopIngredient (the moved ingredient); addToBread, fillBread (the moved ingredient, or the bread when cookware was emptied into it); both pours (the receiving item); loadSink (the dirty stack).
- `trash {slot, itemId}`: the destroyed ingredient, or the item that was emptied.
- `throw {slot, itemId}`.
- `lastHandler = slot` for every item a rule moves.

### 5.5 Cooking, burning, fire
- **Heat:** a stove that is not burning heats the cookware on it. A grill that is not burning heats the ingredient on it. Each tick, every heated ingredient that is not yet cooked gets `progressTicks += 1` toward `findTransition(def, state, via)`. For cookware, `via` is its method; for a grill, `grill`. When the transition completes: `state = "cooked"`, `method = via`, `progressTicks = 0`, emit `cookDone`, and `stats[lastHandler].itemsCooked += 1` if `lastHandler` is not null.
- **Chop** completes: `state = "chopped"`, emit `chopDone`, and `stats[slot].itemsChopped += 1`.
- **Burn timer:** `burnTicks` lives on the vessel: the cookware, or the ingredient directly on a grill. It goes up by 1 on every tick in which the vessel is heated and all its ingredients (at least one) are `cooked` or `burnt`. In each tick a vessel's burn step runs **before** its cooking step (G3), so the tick that completes cooking is not burn tick 1: `burnWarning` comes exactly `ticks(burnWarnSeconds)` after the `cookDone` tick, `burnt` 480 ticks after it and ignition 840 ticks after it (the ignition test is `>=`, so a vessel already past 840 ignites the next stove that heats it; warning 240 and burnt 480 stay exact).
  - At `burnTicks === ticks(burnWarnSeconds)` (240): emit `burnWarning`.
  - At `ticks(burnSeconds)` (480): every ingredient in it becomes `burnt`; emit `burnt`.
  - At `burnTicks >= ticks(burnSeconds + igniteSeconds)` (840): `igniteStation`. A station that is already burning is skipped, so this cannot repeat `fireStart`. A burnt vessel carried off a burning stove therefore ignites the next stove on its first heated tick.
  - Adding an ingredient that is not cooked sets `burnTicks = 0`. So does emptying the vessel (pour, trash) or the grill ingredient leaving the grill, by any route (`moveItem` applies it, G5).
  - Off heat, `burnTicks` is kept but doesn't advance (O-13).
  - Extinguishing a station sets the `burnTicks` of the vessel on it to 480 if it was higher, so it re-ignites 6 s later if it is still there.
- **Pouring** needs every ingredient in the cookware to be `cooked`. Burnt contents can only be trashed.
- **Ignition:** `fire = { spreadTicks: 0, sprayTicks: 0 }`, emit `fireStart`, then `burnEverythingOn` (every ingredient on the station, also inside cookware, a container or bread; the `burnTicks` of cookware with contents, or of the ingredient on a grill, goes up to 480 if it was lower, so burnt food neither warns nor emits `burnt` later). While a station is burning, `tickFire` calls `burnEverythingOn` every tick. A burning station heats nothing.
- **Spread:** each burning station, in id order, does `spreadTicks += 1`. At `ticks(fireSpreadSeconds)` (600) it resets to 0. The candidates are its 4 orthogonal neighbours, in id order, that are `flammable` (counter, board, stove, grill) and not burning. With n ≥ 1 candidates, it ignites `candidates[rng.int(n)]`. A station ignited by a spread this tick doesn't spread this tick, so it spreads 600 ticks after it was lit; a station lit by heat (`tickHeat`, earlier in the same tick) is counted in the tick it was lit, so it spreads 599 ticks after its ignition tick. The sink is not `flammable` and never burns.
- **Extinguish:** `workSpray` adds `sprayTicks += 1` on the target. At `ticks(extinguishSeconds)` (90): `fire = null`, emit `fireOut`.
- **Burning floor tiles** (only an eruption lights the floor, §5.14): after the stations, `tickFire` counts each burning tile's spread in the same way, row by row. A tile lights flammable neighbour stations only, never another floor tile. `workSprayTile` adds `sprayTicks += 1`; at 90 the fire ends: the tile is walkable again, emit `floorFireOut {sprayed: true}`. A tile that nobody sprays out ends `ticks(floorFireSeconds)` (1800) after it began, `sprayed: false`. A tile lit at tick L therefore spreads at L + 599, L + 1199 and L + 1799 (one tick before it ends at L + 1800), each time only if a flammable neighbour station is not burning.
- **Wash:** sink `workTicks += 1`. At 150: one plate is washed if `dirtyPlates > 0`, otherwise one bowl. `workTicks = 0`. `rackPlates` or `rackBowls` goes up at the dish rack beside the sink. Emit `washDone {stationId}` and `stats[slot].dishesWashed += 1`.

### 5.6 Orders and scoring
- **Durations:** `durationTicks = ticks(recipe.deadlineSeconds × profile.deadlineMultiplier)`.
- **Spawning** (`tickOrders`, after expiry):
  - If there are no open orders, spawn now. `nextOrderTick` is unchanged.
  - Otherwise, if `t ≥ nextOrderTick`: spawn when `orders.length < maxActiveOrders`, and in any case set `nextOrderTick += ticks(orderInterval)`. A slot that is skipped because the list is full is not made up later (O-15).
  - The first order spawns at `startsAtTick` (step 2).
- **Draw:** the weight of recipe r is `recipeWeights[r]`. If r is `lastRecipeId` and at least two menu recipes have a positive weight, it is multiplied by `repeatRecipeWeightFactor`. Then `x = rng.next() × Σw`, and the pick is the first recipe in menu order whose running total is `> x`. Set `lastRecipeId`. Emit `orderNew`.
- **RNG use:** the rng is used exactly once per spawned order, once per fire spread with ≥ 1 candidate, and once for each ember an eruption throws (§5.14). Nowhere else.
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
- **Launch:** `loc = flying { x, y: chef centre, dir: facingVector(facing), travelled: 0, thrower }`. Emit `throw`, and `stats.itemsThrown += 1`.
- **Each tick:** step `d = min(throwSpeed/60, throwRange − travelled)`, advance by `dir × d`, `travelled += d`. Then check, in this order:
  1. **Catch:** among the present, connected chefs other than the thrower with empty hands, a chef catches the item if some point of the segment the item covered this tick (from its position at the start of the tick to its position after the step) is within `catchRadius` of the chef, within `targetHalfAngleDeg` of the chef's facing, and still approaching the chef (`dir · (point − chef) < 0`). If several can, the one reached earliest along the segment catches; ties go to the lower slot. The item → `held`, emit `catch {slot: catcher}`. Chefs who can't catch don't stop the item. Why a segment: a point test once per tick could step over a catch window narrower than one tick of flight (0.122 tile at a 0.37-tile lateral offset, against 8/60 = 0.133 tile per tick). The cone is tested as the intersection of two half-planes, which equals the angle test only while `targetHalfAngleDeg` < 90 (the tuning value is 60).
  2. The current tile has a **station**: if `canReceiveThrown`, the item goes onto it (into its cookware if it has one), emit `place {slot: thrower}`. Otherwise it is a miss (step 5).
  3. The current tile is a **wall**, a **gate** or out of bounds → a miss (step 5).
  4. `travelled ≥ throwRange` → a miss (step 5), over floor and water alike.
  5. **Miss:** `putOnNearestCounter` from the point the flight ended at, with `slot: thrower` and these ways (G8): first the walk over `isFirmFloor` tiles from the last such tile the flight passed (else the thrower's tile), then the walk over what is walkable now from the last such tile (else the thrower's). So it stays on its side of water, sky, roads and planks while a counter there is free. With no free counter anywhere, `loseToWater`.
- **No item is ever on the floor** (ruling): E, a throw, a knock-out, a disconnect and a leave are the ways an item could have come there, and none does. `onFloor` stays in the types and the snapshot, and the fuzz runs check `itemsOnFloor` after every tick on every stage.
- **Before the throw:** `throwAimFor` runs steps 1 to 4 from the predicted chef over the client's snapshot, with everybody else standing still. The client shows the throw key over the chef it names, or over the station if that is a board, a grill, cookware or a counter across something that is not floor, and out of E's reach (`throwTakerFor`).
- **Drawing a miss:** the client draws the item hopping in an arc from where the flight ended to the counter, and holds the `place` event back until it is there.
  - Open note, not a rule: a flying item can clip diagonally between two diagonally touching walls or stations (only the tile holding its centre is tested). Recorded, not fixed; the 10 plain corner counters without a walkable side on the real levels are accepted for this reason.

### 5.8 Plates, equipment and respawn
- **Plate count invariant (also for bowls):** at every tick, these add up to `profile.plateCount`:
  - clean counts on plate stacks;
  - `rackPlates` on dish racks;
  - plate items;
  - pending returns of plates;
  - `dirtyPlates` on dirty returns and sinks;
  - `dirty.plates` of dirty-stack items;
  - pending respawns of plates;
  - `dirty.plates` of pending respawns of dirty stacks (a dirty stack lost in water carries its counts, G1).
- **The last dish of a stack:** an item on a stack station is a container of that stack's kind with contents, and the clean count of the stack is 0. No throw and no chef who leaves puts anything on a stack or a dish rack.
- **takeDirty** creates a dirty-stack item (`home` = that dirty-return) with all of its counts, and zeroes the counts. Merging into a held stack adds the counts to it instead. **loadSink** adds the counts to the sink and destroys the item.
- **Respawn** (`PendingRespawn`, due `atTick = t + ticks(equipmentRespawnSeconds)`):
  - A plate or bowl adds 1 to `clean` on its home stack. Its home is the lowest-id stack of its kind when it came from a dish rack. While the last dish of the home stack stands there with food, it waits.
  - A dirty stack adds its counts to its home dirty-return.
  - Cookware and the extinguisher become a **new item** (new id) on their home station. If that station holds an item, the respawn waits and is retried every tick; if it is burning, cookware also waits, but the extinguisher respawns onto its burning home when that home holds no item (O-16).
  - Food in it is lost.

### 5.9 Gangplank and dynamic tiles
The tiles of turning planks and of burning floor follow the same rules for settling chefs (§5.13, §5.14).
- The cycle starts at `startsAtTick`, in phase 0 (extended) when `startsExtended`. During the countdown the tile is in its starting phase.
- In `tick` (step 4), when `t − sinceTick ≥ ticks(duration of the current phase)`, toggle the phase and set `sinceTick = t`.
- **On retract:**
  1. Set every gangplank tile solid.
  2. Each present chef whose **centre** is on one of those tiles is moved to the centre of the walkable tile that is not dynamic whose centre is nearest to the chef's own position (Euclidean distance; ties go to lower y, then lower x; other chefs are not considered), with `v = 0`. A chef nearly across a retracting plank lands on the deck they were heading for.
  3. Every chef then gets `resolveTileCollision`.
  4. Every `onFloor` item on those tiles gets `loseToWater`.
- **On extend:** the tiles become walkable.
- **Client prediction:** before stepping the input that is the k-th after `ack` (k ≥ 1), call `predictEnvStep(level, latestEnvSnaps, snapshot.tick + k, body)` (it does what `applyEnvSnaps` does and, on the flip tick only, also settles the body). The server applies that input at about that tick, with the environment already updated for the tick (env runs before inputs). A mismatch is absorbed by reconciliation.

### 5.10 Match phases and players

| Phase | Ticks | What happens |
|---|---|---|
| `countdown` | 1 … 180 | `countdown 3/2/1` at ticks 1/61/121. Inputs ignored (`queueInput` drops them). Chefs at spawns. Gangplank in its starting phase. Snapshots are still sent. |
| `playing` | 181 (`startsAtTick`) … `endsAtTick − 1` | `countdown 0` and the first order at 181. Full simulation. `queueInput` accepts inputs from the end of tick 181, so tick 181 itself runs with empty queues (zero inputs) and the first real input is applied in tick 182. |
| `finished` | `endsAtTick` | No simulation. `tickMatch` returns `[]` from then on. The server sends a final full snapshot, then `match:end` with `buildResult`. |

- **Spawns:** players sorted by slot get `spawnIndex` 0, 1, 2, 3 in that order (O-12).
- **Disconnect:** the chef gets zero inputs and its held item goes to the nearest free counter after 3 s (§3.15 step 11; this emits `place`). On reconnect, the client resumes with `seq = ack + 1`. A player who is disconnected when a match is created (`room:start` or `room:restart`) is not in that match: the server removes them from the room at the start (ruling).
- **Leave:** the item goes to the nearest free counter immediately. The chef disappears from snapshots, collisions and targeting.
- **Result:** `MatchResult` is `{ matchId, levelId, playerCount, score, stars, starThresholds: profile.starThresholds, ordersCompleted, ordersFailed, tipsTotal, bestCombo, players: every PlayerState (also removed) as { userId, slot, chefId, displayName, stats } }` (`chefId`: decision D-1, §1.7).

### 5.11 Walkers
- Walker n of a route starts at tick `ticks(offsetSeconds + n · everySeconds)` after play begins, walks the path from tile centre to tile centre at `speed` and is gone at its end. Its look is `looks[n % looks.length]`. Walkers are not stored: `walkersAt` computes them.
- **Push** (`afterMove`, per walker within `chefRadius + walkerRadius` = 0.65 of the chef): beside or behind the walker the chef is moved straight away from it; ahead of it, to the side of its heading, the nearer side first, the other when the first is not walkable or would lead from the pavement onto the road; with neither, the walker squeezes past. A goal on the road is never applied to a chef on the pavement. The chef moves at most `walkerPushMax` (0.12), then tile collision runs.
- **Nobody walks through a walker:** if after that the chef is still within 0.65, nearer than before its input, and its own movement and earlier pushes had already brought it nearer, it goes back to where it stood with `v = 0`.
- Walkers move chefs only: not items, not flights.

### 5.12 Cars and knock-out
- Car n of a lane starts at `ticks(offsetSeconds + n · everySeconds)` after play begins and drives at `carSpeed` from 2 tiles outside one end to 2 tiles outside the other. `carWarnings` is true for a lane while its next car starts within `carWarnSeconds`.
- **Hit** (step 6b): a present chef who is not out is knocked out when its centre is on a `road` tile **and** strictly inside a car's box (`VEHICLES`) grown by `carHitMargin` on every side. Beside the road a chef is safe, although the grown box of a van reaches 0.15 tiles past the edge of its lane (a scooter's 0.05).
- **Knock-out:** emit `knockedOut` with the place; the chef keeps what they hold; the body goes to its spawn, facing 64, at rest, dash and cooldown 0; no activity; `outUntilTick = t + ticks(knockoutSeconds)`. While out the chef is not on the field: no inputs applied, no collision, no target for throws, not moved by planks or embers.
- The knock-out is not predicted by the client.

### 5.13 Turning planks
- One clock for all planks of a level, from the start of play: rest `ticks(restSeconds)`, then a turn of `ticks(plankTurnSeconds)` (48), and so on. After k whole steps a plank points to `directions[k mod n]`.
- A plank tile is walkable only while the planks rest and its plank points there and joins (`PlankRuntime.joins`).
- In step 4 the tiles that are walkable at t − 1 and solid at t are set solid: their chefs are settled as on a retracting gangplank (§5.9), and floor items on them are lost to the water. `predictEnvStep` acts on the same tick.

### 5.14 Eruption and floor fire
- Eruption j starts at `S = startsAtTick + ticks(firstSeconds + j · everySeconds)`. `ticks(rumbleSeconds)` before it, phase becomes 1 and `rumble` is emitted. An eruption with less than 10 s left after S (`S + 600 > endsAtTick`) is left out altogether.
- At S (phase 2) `embers[playerCount − 1]` tiles are drawn, one `rng.int` each and without putting back, from the floor tiles without a station that are no spawn, not one of the four tiles beside the counter that starts with the extinguisher, and not burning. Ember i lands at `S + i · ticks(emberStaggerSeconds) + ticks(emberFallSeconds)`. When none is left in the air, phase 0.
- **Landing:** all tiles of the tick turn solid and burn; then chefs standing on them are settled (§5.9); then a loose ingredient lying there is destroyed (with its fillings), and food in anything else burns while the vessel stays. Emit `emberLanded` per tile. A burning tile is solid until it goes out (§5.5).

---

## 6. Renderer and audio public APIs (consumed by `@kc/web`)

**Renderer.** The public API of `@kc/game-renderer` is owned by `track-renderer.md`, section "## Public API": every exported name, signature and type there is binding, and this file does not restate it. The names other documents rely on: `createRendererKit()` returns a `RendererKit` whose `registry` (`ModelRegistry`) has `register(key, factory, options?)`, `has(key)`, `resolve(key)` (first registered key of `fallbackKeys(key)`, or `null`), `create(key, variant?)` (`Object3D | Promise<Object3D>`), `createSync(key, variant?)` and `preload(keys, variant?)`; models are made with `registry.create`, never a `get`. Also `modelKeyForItem`, `ALL_MODEL_KEYS`, `createChef` / `ChefRig`, `createFxSystem` / `FxSystem` (`burst`, `loop`), `createTextFx`, `createOverlayLayer`, `createTargetHighlight`, `buildLevel` / `LevelLayout`, `fitGameCamera`, `QUALITY_PRESETS`, `RENDER_SETTINGS`, `createLightingRig`, `createIconStage`. The renderer imports `three` and (in one test) `@kc/game-content`, never `@kc/game-core`; the web track builds the `LevelLayout` from game-core's `LevelRuntime`.

Two renderer exports share a name with content exports but differ in type: the renderer's `STATION_TYPES` and `SLOT_COLORS` are id arrays, content's are a `Record<StationType, StationTypeDef>` and `SlotColorDef[]`. A web module that needs both imports one of them under an alias.

Model conventions (shared with game-core's coordinates, §5.3): 1 unit = 1 tile; grid `(x, y)` → world `(x, 0, y)`, so a tile centre is `(x + 0.5, 0, y + 0.5)`; models face `+z` at rotation 0 and sit on `y = 0`. The web converts a facing byte to a yaw with `yawFromGridDirection(facingVector(f).x, facingVector(f).y)`.

The web picks a model key for each `ItemSnap` like this:
- Bread with fillings → the renderer's `filledBreadKey(state, fillings)`, one model with exactly these fillings; the fillings themselves are hidden, as the contents of a dish are. A plate with bread and fillings that are no dish of the menu (unfinished, another kitchen's dish, burnt) → `platedBreadKey(state, fillings)`, the same sandwich on a plate; bread alone on a plate, or fillings without bread, stay loose. The prompt names bread with fillings "Filled Baguette" / "Bánh mì kẹp" (`item.filledBread`).
- Any other ingredient → the first key of `ingredientModelKeys(def, state, method)` that the registry has (the renderer's `modelKeyForItem` gives the same answer).
- Cookware → `cookwareModelKey`.
- A container → `containerModelKey(def, false)`. If its contents form an exact dish of some menu recipe (game-core `finishedDishOf(container, items, menu)` returns that recipe), `dishModelKey(recipeId)` is drawn on it instead of the individual ingredients. The renderer holds no recipe rules.
- The extinguisher or a dirty stack → `equipmentModelKey`.
- Dirty plates and bowls on the dirty return or in the sink are drawn with the renderer's `setStackCounts`.
- What moves has no `ItemSnap`: the web computes walkers, cars, warnings and planks with the functions of §3.11 from the latest `EnvSnap`s, takes embers and fires from the eruption's `EnvSnap`, and hands them to the renderer's `LevelView` (`track-renderer.md`).

**Audio.** The public API of the audio engine (`apps/web/src/audio/index.ts`: `createAudioEngine`, `AudioEngine`, `mapEvent`, `attachVisibilityHandling`, `mountSoundBoard`, `OneShotName`, `LoopName`, `Volumes`, …) is owned by `track-audio.md`, section "## Public API", and is binding in the same way. Sounds with no `GameEvent` (footsteps, dash, chop hits, cooking and fire loops, the 30-second tempo change, the results fanfare) are triggered by the web track from snapshots and input, as that section describes. Saved volumes from `GET /api/settings` go to `setVolumes`.

---

## 7. Walk-throughs (checked against the types)

- **Curry rice, two pots** (Floating Restaurant).
  1. Pot A on stove 1: `addToCookware` raw rice (boil transition from raw exists, contents 0 < 4).
  2. Chop chicken and potato on boards (`workChop` → `chopped`), and add them with a raw curry block to pot B (3/4). Each ingredient keeps its own `progressTicks`. The curry block finishes at 360 ticks, chicken and potato at 540. Pot B's `burnTicks` only starts after the last `cookDone`, and adding anything uncooked would reset it.
  3. A plate taken with `takeClean` goes on a counter. The player picks up pot B (`pickUp` from the stove) and uses E on the plate: `pourIntoContainer`. All contents are cooked, and the plate holds a valid partial of `curry-rice`. The plate's `contents` gets 3 ids, and pot B's `burnTicks` = 0.
  4. Pot A is poured in the same way: the plate's 4 components now form an exact dish → renderer `dish:curry-rice`.
- **Serve → dirty → wash.**
  1. `serve`: `tryServe` → `matchOrder` → the oldest match. Score is added, the plate and its contents are destroyed (`removedItems`), and a `PendingReturn{plate, t+420}` is created.
  2. At t+420 the dirty-return gets `dirtyPlates += 1` (StationSnap `plates`).
  3. `takeDirty` → a dirty-stack item `{plates:1, bowls:0}` is held. `loadSink` → the sink's `dirtyPlates = 1`.
  4. Space for 150 ticks: `rackPlates` of the dish rack beside the sink goes up by 1, and `washDone {stationId: sink}` is emitted. The invariant in §5.8 holds at every step.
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
  1. In step 4 of the tick where 600 ticks of phase 0 have passed: `setTileSolid(=)`. The chef with its centre on `=` is moved to the deck tile nearest to the chef's own position with `v = 0`. Floor items on `=` get `loseToWater` (a dropped plate → `PendingRespawn` → `clean += 1` 180 ticks later).
  2. The `EnvSnap` changes `{phase: 1, since: t}` and is sent in the next delta. The client's `applyEnvSnaps` blocks the tile, and its reconciliation snaps the chef.
- **Two players take the same item.**
  1. Both press E at a counter holding a plate in the same tick.
  2. Slot 0 runs first: `pickUp`.
  3. Slot 1's view now shows the counter empty → `reject nothing_to_take` → `interactRejected` (only to slot 1).
  4. One `moveItem` happened, and the invariant holds.

---

## 8. Open points and decisions (all accepted by the orchestrator)

- **O-1** `DifficultyProfile`, `TileOverride`, `EnvSnap`, `PlayerMatchStats` and the `PLAYER_FLAG` bit order are used by the protocol but defined nowhere. **Decision:** defined in `@kc/shared` as in §1. Content re-exports `DifficultyProfile`.
- **O-2** `GameEvent washDone { itemId }`: washing works on counts, so there is no item. **Decision:** split it into `{ e: "washDone"; stationId }` (§1). If rejected, the fallback is to send the sink's station id in `itemId`. That fallback is worse, because it mixes id spaces.
- **O-3** The wire has no field for extinguishing progress. **Decision:** `StationSnap.progress` on a burning station = spray progress.
- **O-4** `ItemLoc` units for `floor` and `fly.dx/dy` were unstated. **Decision:** tile centre in centi-tiles; velocity in centi-tiles/s.
- **O-5** Shared constants for the input queue (12/12/2/15) and tick rates are in prose only. **Decision:** constants in `@kc/shared/constants.ts` (§1). Added: "a 2nd input when ≥ 3 are waiting" (the spec only says "until caught up").
- **O-6** `listLevels()` "excludes test-kitchen unless NODE_ENV === test", but game-content may not read `process`. **Decision:** `listLevels({ includeTest })`. The server passes `true` in test mode and validates `room:setLevel` the same way.
- **O-7** Rules table: "nothing | crate → raw ingredient" comes before "pick up an item", yet a crate "holds one item on top". **Decision:** an item on a crate is picked up first.
- **O-8** "Within 1.1 units and 60°". **Decision:** 60° is the largest angle on each side of facing (a 120° cone). Distance is to the tile centre. With no target, E does nothing for a full hand.
- **O-9** Holding a dirty stack at a dirty return that has dishes isn't in the table. **Decision:** merge into the held stack.
- **O-10** Chopping and washing with something in hands isn't specified. **Decision:** they need empty hands. Only one worker per station per tick.
- **O-11** The table has no "holding a plate, target an ingredient on a counter or board". Players expect it. **Decision:** added as `scoopIngredient`, with the same checks as `addToContainer`. An empty plate or bowl can also be put back: on its own stack or on a dish rack (row 9).
- **O-12** Spawn by slot breaks with sparse slots (players in slots 0 and 2 would both start on the Floating Restaurant's left deck). **Decision:** spawn by the player's index in slot order.
- **O-13** Burn timings are global (game-design §3), so `IngredientDef` has no burn fields. **Decision:** the burn timer pauses off heat and is kept, and extinguishing clamps it to 480 ticks. Fire also burns ingredients **inside** cookware or containers on a burning station.
- **O-14** Combo: whether the multiplier applies before or after the increment is unstated. **Decision:** an in-order serve uses the current combo and then raises it. An out-of-order serve resets to ×1 and uses ×1. `tipsTotal` = Σ tip × multiplier. `bestCombo` = the highest multiplier applied.
- **O-15** Order spawning when the list is full. **Decision:** that slot is skipped and the timer keeps its rhythm. An empty list spawns immediately without moving the timer. Expiry happens after inputs, so a serve on the expiry tick still counts (tip 4).
- **O-16** Equipment respawn when its home station is occupied or burning. **Decision:** it waits and is retried every tick, except that the extinguisher respawns onto its home even while that home is burning if the home holds no item (otherwise a fire on the flammable home would leave the kitchen with no way to put any fire out). An occupied home waits for everyone. A respawned item gets a new id. Washed dishes go onto the dish rack beside the sink, plates first.
- **O-17** "Prediction is exact" (architecture §5) is not quite true: `Math.atan2` may differ across JS engines, and two catch-up inputs in one server tick share one environment state. **Decision:** accept it. Facing is stored quantised so it restores exactly, and the 0.05-tile reconciliation tolerance absorbs the rest. The own chef's position and velocity were first rounded to 1/100 on the wire; a dash almost head-on into a tile corner then replayed up to 3 tiles away, so they are now sent unrounded. An ack that falls inside overwritten input history makes the predictor wait (`CorrectionKind` "waiting"); stale same-ack snapshots are dropped by the runtime (the snapshot tick must increase).
- **O-18** Countdown numbering. **Decision:** `createMatch` is tick 0, `countdown 3` comes at tick 1, and `startsAtTick = 181`. The phase changes at the start of that tick. `queueInput` accepts inputs only once the phase is `playing`, so the first input is applied in tick 182 (tick 181 runs with empty queues).
- **O-19** Thrown items: the spec doesn't say what a chef who can't catch does, or what landing over water and walls means. **Decision:** as in §5.7. Non-catching chefs don't stop the item, and an item that nothing takes goes to a free counter on the side where its flight ended, over water too. Otherwise thrown items land only on the targets the spec lists (counter, board, grill, cookware), never directly on a plate.
- **O-20** "Stations needed" for a recipe: cookware isn't a station type. **Decision:** `RecipeDef` has both `stations` and `cookware`.
- **O-21** The disconnect drop place isn't specified. **Decision:** the free counter nearest to the chef, else water rules.
- **O-22** The client prompt ("E: Take Pork") would otherwise mean writing the rules twice. **Decision:** core exports `promptFor` over snapshot data, using the same `selectInteractRule` as the server.

**Gaps found by the simulation plan** (`track-core.md`, "Contract gaps and the decisions taken here"). All accepted by orchestrator ruling: G1–G12 as the simulation plan resolves them, G13 with the contract winning, G14 as a clarification. Each is written into the section named, tagged `(Gn)` where the rule is stated:
- **G1** (§5.8) dirty stacks waiting to respawn count toward plate and bowl conservation.
- **G2** (§3.9) `selectPrepKind` returns `"spray"` only with a fire target; `activity.spraying` is still set whenever Space is held with the extinguisher.
- **G3** (§5.5) a vessel's burn step runs before its cooking step in each tick.
- **G4** (§5.4) one worker per station per tick, recomputed without a new state field.
- **G5** (§3.6, §5.5) `moveItem` resets `burnTicks` of an ingredient leaving a grill by any route; an invariant checks it.
- **G6** (§3.6, §5.7) a disconnect or leave put-down emits `place`, and so does a missed throw reaching its counter.
- **G7** (§3.8) `tickFire` iterates the stations burning when it starts; `igniteStation` on a burning or non-flammable station is a no-op.
- **G8** (§5.7) the counter for a miss is chosen from where the flight ended, not from the thrower: by the walk from the last floor passed, then by the straight distance from the end.
- **G9** (§3.4) a dash whose speed a wall reduced to |v| ≤ 1e-9 tiles/s continues along `facingVector(facing)`.
- **G10** (§3.4) two chefs on the same centre separate along (1, 0), lower array index to higher.
- **G11** (§3.6) `items/` exports `playerOf(state, slot)` (package-internal, not in the public index).
- **G12** (§1.5, §4.1) snapshots carry present players only.
- **G13** (§3.15) the contract's tick numbering and keyframe rule bind the server's stand-in engine too.
- **G14** (§3.9) every station is a targeting candidate (stations are never removed).

**Decisions taken in the reconciliation pass** (the orchestrator may overrule):
- **D-1** `MatchResult.players[]` gains `chefId` (§1.1, §1.7), so the results screen and `MatchResultService.save(result, startedAt, endedAt)` need no second source for the chef each player used. The ledger preferred this over an extra argument to `save`.
- **D-2** After the foundation, the server track owns `packages/shared/src/**` (it already changed `protocol/rest.ts` and `API_ERROR_CODES`), so the `@kc/shared` changes in §1.7 have one owner.

**Spec text that was wrong or inconsistent, now corrected in the spec documents:**
- architecture §3's `tick(state, inputs, dt)`, its env plug-in shape `{ id, tick(world, dt), isWalkable(tile) }`, "`interaction_rejected`" and §6's `ModelRegistry.get` → `tickMatch(state, dt)` + `queueInput`, the `EnvMechanic` shape of §3.11, `interactRejected`, `registry.create`.
- network-protocol §4 referenced `DifficultyProfile`, `EnvSnap` and `PlayerMatchStats` without defining them, `washDone` could not carry an item id, and `Snapshot.players` said "always all players" (O-1, O-2, G12).
- implementation-plan `listLevels` relied on `NODE_ENV` inside game-content (O-6).
- game-design §5 table order contradicted crates holding an item (O-7). §9 "Spawns put players on both decks: 1 and 3 on the left, 2 and 4 on the right" only works if spawns follow player order rather than room slot (O-12).

---

## 9. New ids (for the registry)

- i18n: `ingredient.soup-bones.cooked` (Broth), `ingredient.curry-block.cooked` (Curry sauce); `cookware.<id>`, `container.<id>`, `item.extinguisher`, `item.dirty-stack`.
- i18n prompts: `prompt.<InteractRule kind>` (`prompt.takeFromCrate`, `prompt.pickUp`, …; `fillBread` uses `prompt.addToBread`) and `prompt.chop`, `prompt.wash`, `prompt.spray`, `prompt.throw`.
- Reject reasons (`RejectReason`, §3.9) as `GameEvent interactRejected.reason` values; i18n `reject.<reason>` if the web shows them.
- Hat and face styles (§2.1 `HatStyle`, `FaceStyle`).
- FX kinds, chef activities and gestures: internal to the renderer (`track-renderer.md` "Public API").
- API error codes (§1.3) as i18n `error.<code>`: `validation`, `username_taken`, `email_taken`, `invalid_credentials`, `too_many_attempts`, `invalid_reset_code`, `email_not_found`, `mail_unavailable`, `mail_busy`, `unauthorized`, `forbidden_origin`, `payload_too_large`, `not_found`, `internal_error`; socket error codes (`SOCKET_ERROR_CODES`) likewise. Field codes (§1.3) as `fieldError.<code>`.
- Socket event `room:none` (§1.4). `room:closed` reason `idle`.
- Key action ids: `KEY_ACTIONS` (§1.3), i18n `bindings.<action>`.
- Files: `packages/game-content/src/tuning.ts`, `packages/game-content/src/modelKeys.ts`, `packages/game-core/src/environment/gangplank.ts`.
- Milestone 12: the ids of chapters 4 to 6, their themes, the mechanics `walkers`, `cars`, `turning-planks` and `eruption` and their events are listed in `id-registry.md`.
