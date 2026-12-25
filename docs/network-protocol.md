# Kitchen Chaos — Network Protocol

Two channels, both on the same origin:

- **REST over HTTPS** (`/api/*`) for accounts, profile, settings and history.
- **Socket.IO over WSS** (`/socket.io`) for rooms and the live match.

All types below live in `packages/shared` together with exactly one zod schema for each payload (named `<Type>Schema`). Both sides import the same definitions. The exact exported names are listed in `docs/plans/contracts.md` §1, which wins where this document is shorter.

---

## 1. REST API

Every route takes and returns JSON. The session travels in the `kc_session` cookie (`HttpOnly`, `SameSite=Lax`, `Secure` in production). State-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) must be same-origin: the `Origin` header must be present and match the request's own host (or an optional `EXTRA_ORIGINS` list); otherwise the answer is `403 forbidden_origin`. Because the check compares against the host the request arrived on, it needs no configuration behind a tunnel or reverse proxy.

At most 16 requests of one connection may wait for their answers at once (`LIMITS.httpUnansweredRequests`; the web app's files count too). A request that was just answered still counts for a moment. Beyond that the server closes the connection. Browsers and proxies send the next request on a connection after the answer to the one before; how many follow one another is not limited.

Errors use one shape: `{ "error": { "code": string, "message": string, "fields"?: { [field]: code } } }`. The codes:

| Code | Status | When |
|---|---|---|
| `validation` | 400 | A body or query fails its schema, or the JSON is malformed. `fields` maps each failing field to a field code. |
| `username_taken`, `email_taken` | 409 | Registration collides. |
| `invalid_credentials` | 401 | Login failed (one generic message). |
| `too_many_attempts` | 429 | A login, registration or password-reset limit is reached. The response has a `Retry-After` header in seconds. |
| `invalid_reset_code` | 400 | The password-reset code or token is wrong, expired, used, replaced or was never issued (one answer for all). |
| `email_not_found` | 404 | A reset code was asked for and no account has the address. |
| `mail_unavailable` | 503 | A reset code was asked for and the server has no mail sender configured. |
| `mail_busy` | 503 | A reset code was asked for and too many mails are waiting, or the server has reached its mails for the day. |
| `unauthorized` | 401 | The route needs a session and there is no valid one. |
| `forbidden_origin` | 403 | A state-changing request with a missing or foreign `Origin`. |
| `payload_too_large` | 413 | The JSON body is over 16 kB. |
| `not_found` | 404 | Any unknown `/api` path. |
| `internal_error` | 500 | Anything unexpected; no details. |

Field codes in `fields`: `required`, `invalid`, `too_short`, `too_long`, `invalid_chars`, `invalid_format`, `same_as_username`, `too_common`, and `username_taken` / `email_taken` on registration. A problem with the whole body is keyed `_form`.

| Method and path | Auth | Body | Success | Errors |
|---|---|---|---|---|
| `POST /api/auth/register` | no | `{ username, email, password }` | `201 { user }` + cookie | `400 validation`, `409 username_taken` / `email_taken`, `429 too_many_attempts` |
| `POST /api/auth/login` | no | `{ identifier, password }` (username or email) | `200 { user }` + cookie | `401 invalid_credentials`, `429 too_many_attempts` |
| `POST /api/auth/logout` | no (answers 204 with or without a session) | — | `204`, cookie cleared | — |
| `POST /api/auth/password-reset/request` | no | `{ email, language: "en" \| "vi" }` | `202 {}`: the mail is queued | `400 validation`, `404 email_not_found`, `429 too_many_attempts`, `503 mail_unavailable` / `mail_busy` |
| `POST /api/auth/password-reset/verify` | no | `{ email, code }` | `200 { resetToken }`, no cookie | `400 invalid_reset_code`, `400 validation`, `429 too_many_attempts` |
| `POST /api/auth/password-reset/confirm` | no | `{ resetToken, newPassword }` | `204`, no cookie | `400 invalid_reset_code`, `400 validation`, `429 too_many_attempts` |
| `GET /api/auth/me` | yes | — | `200 { user }` | `401` |
| `GET /api/profile` | yes | — | `200 { profile, levelProgress[], openStages[] }` | `401` |
| `PATCH /api/profile` | yes | `{ displayName?, chefId? }` | `200 { profile }` | `400`, `401` |
| `GET /api/settings` | yes | — | `200 { settings }` | `401` |
| `PUT /api/settings` | yes | `{ audio, graphics, keyBindings, language }` (replaces all) | `200 { settings }` | `400`, `401` |
| `GET /api/matches?cursor=&limit=` | yes | — | `200 { matches[], nextCursor }` | `401` |
| `GET /api/health` | no | — | `200 { ok: true }` | — |

`levelProgress` holds the player's best stars per level (`{ levelId, bestScore, bestStars, matchesCompleted }`); a level without an entry has not been played. `openStages` lists the campaign stages the player may host, as level ids in campaign order (see "Stages" in §3).

`user` is `{ id, username, displayName, chefId }`. It never contains the email of another player or any hash.

A successful `PATCH /api/profile` also gives the player's live socket the new chef and display name, so the next room the player creates or joins uses them without a reconnect. A player already in a room keeps what the room shows (`room:setChef` changes the chef inside a room). A socket whose handshake resolved before the `PATCH` committed keeps the old values until it reconnects.

`settings` is `{ audio: { master, music, sfx }, graphics: { quality: "low" | "medium" | "high" }, keyBindings, language: "en" | "vi" }`, volumes 0–1. `keyBindings` maps a key action (`moveUp`, `moveDown`, `moveLeft`, `moveRight`, `interact`, `prepare`, `dash`, `throw`, `settings`) to an array of one or two `KeyboardEvent.code` values, for example `{ "moveUp": ["KeyI", "ArrowUp"] }`. It is sparse: a missing action uses its default keys.

`profile` is `{ userId, username, displayName, chefId, matchesPlayed, ordersCompleted, ordersFailed, totalScore, bestScore, totalStars }`; each `levelProgress` entry is `{ levelId, bestScore, bestStars, matchesCompleted }`. Each `matches` entry is `{ matchId, levelId, playerCount, startedAt, endedAt, finalScore, stars, ordersCompleted, ordersFailed, tipsTotal, bestCombo, slot, chefId, personalBest, stats, players: { userId, displayName, slot, chefId }[] }` (times in ISO 8601; `slot`, `chefId`, `personalBest` and `stats` are the asking player's own). `limit` is 1–50 (default 20); `nextCursor` is `null` on the last page.

Validation rules (shared with the forms):
- **username:** 3–20 characters, `A–Z a–z 0–9 _`. Unique without regard to case.
- **email:** valid format, at most 254 characters, stored lowercased.
- **password:** 8–128 characters, must differ from the username, not on the common-password list.
- **displayName:** trimmed and put in Unicode NFC, then 2–24 characters, no control characters, and at least one visible character (joiners inside a name are kept).
- **code:** exactly six digits, spaces around them ignored.
- **Control characters** (NUL and tab included) are refused in every text field, a new password included: `400 validation` with `invalid_chars`, or the field's own code. Spaces around a trimmed field are cut first. The one exception is the password at login, which is only compared (`401` when it is wrong), so an account made earlier with such a password still opens. The socket requests refuse them with `invalid_payload`.

A login failure never says whether the username exists.

**Registration limits** per client address: 5 new accounts an hour, and 30 attempts an hour. An attempt is any request that passes the validation, a refused one (`409`) included. The answer beyond either limit is `429 too_many_attempts`.

### Password reset

1. `request` checks the limits, looks the address up and answers. After the answer the server stores a new code and mails it in `language`. A mail that fails then is only logged; the player asks again. The code is valid for 10 minutes. A new request replaces the code, and also a token from an earlier one.
2. `verify` exchanges the right code for a `resetToken`: 256 random bits, valid for 10 minutes from then. The code is spent at once; of several requests with it, one gets a token. Codes typed afterwards do not harm the token.
3. `confirm` changes the password. It accepts only the token, which works once. It ends every session of the account: the old cookies get `401`, and the account's live socket gets `session:expired` and is disconnected. It also clears the account's login lock. It does not log the player in.

- **Tries:** five wrong codes end a code; the sixth try fails even with the right one.
- **Limits:** requests 3 per email in 15 minutes and 10 per email in 24 hours, and 10 per client address in an hour; `verify` and `confirm` each 20 per client address in 15 minutes, counted apart. The email limits count the address as typed (trimmed and lowercased), with or without an account.
- **Under load:** at most 2 requests are worked on at once and 50 wait, and the server sends at most 200 reset mails in 24 hours. Beyond that the answer is `503 mail_busy` and nothing is stored, so an earlier code stays valid. Such a request counts for the client address, but not for the email.
- **`request` tells whether an address has an account,** by the owner's decision, as registration does with `409 email_taken`. Its limits come before the look-up and count unknown addresses too, so that addresses cannot be probed in bulk.
- **`verify` gives one answer** whether or not a code is open, and without one it does the same password check as for a wrong code.
- **The token is a secret:** keep it in memory only, never in a URL, in storage or in a log. The server stores its SHA-256.
- **Password equal to the username:** `400 validation` with `fields.newPassword` = `same_as_username`, and the token stays usable. The client cannot check that rule because it does not know the username.

Levels, recipes and chefs are not served by the API. Both sides import the same `game-content` package, so the client already has them.

---

## 2. Socket.IO connection

- **Transport:** WebSocket only (`transports: ["websocket"]`), with the msgpack parser.
- **Messages from a client** are read by the server's own strict msgpack reader (`apps/server/src/realtime/packetParser.ts`), because they are read before the login is checked. It takes only what the client's packets are made of: nil, booleans, numbers, text, lists, maps with text keys and the encoder's `undefined`, nested at most 8 deep. Every length is checked against the bytes that are there, and nothing may follow the packet. A message that fails, a packet sent as text, or a message over 16 kB closes its connection. A new payload that needs another type (binary data, dates) must be added to that reader first.
- **Handshake:** the browser sends the session cookie automatically. The server middleware applies the same-origin check (a missing or foreign `Origin` is refused with `forbidden_origin`), reads `kc_session`, and looks up the session. With no valid session the connection is refused with error `unauthorized`.
- **One live socket per user:** when the same account connects again, the older socket gets `session:replaced` and is disconnected.
- **Session checks:** each socket's session is re-checked every 60 s. If it has expired or been logged out, the socket gets `session:expired` and is disconnected.
- **Heartbeat:** Socket.IO `pingInterval` 5000 ms and `pingTimeout` 5000 ms, so a link that drops without closing is noticed in about 10 s at most. A client that stalls for longer is treated as disconnected and comes back through the slot hold.
- **Acks:** lobby requests use Socket.IO acknowledgements: `(payload, ack: (res: Ok<T> | Err) => void)`. `Err` is `{ ok: false, code }`.
- **Rate limits:** 90 `match:input` messages/s (the normal rate is 60) and 10 lobby requests/s per socket. Extra messages are dropped. A socket that sends more than 20 invalid payloads within 10 s is disconnected.
- **Too many messages** (`LIMITS.socketFlood`): each connection may send 3,000 messages at once, refilled at 300 a second, before and after its login. Dropped messages and heartbeats count too, and a message costs one more for every full 256 bytes. A game client sends about 60 a second (at most 10 lobby requests more) of about 90 bytes, and a link silent for 10 s is given up, so the most that can arrive at once after a lag is about 700; a tab that slept sends at most 15 inputs when it wakes. Beyond the budget the server disconnects the socket (`io server disconnect`), reads nothing more and cuts the connection a second later. The web client then tries once more after 1 s, and stops if it is disconnected again within 10 s. A message may come in at most 16 WebSocket frames (`LIMITS.socketMaxFragments`; a browser sends a game message in one); one in more closes its connection.
- **Empty payloads:** requests with no data send `{}`.
- **Rejoining is automatic:** when a socket connects and its user already owns a slot in a room, the server attaches the socket to that slot and sends the current state without being asked (see §6). When the user owns no slot, the server sends `room:none {}` instead.

### Error codes
`unauthorized`, `invalid_payload`, `rate_limited`, `room_not_found`, `room_full`, `match_in_progress`, `already_in_room`, `not_in_room`, `not_host`, `not_enough_players`, `players_not_ready`, `invalid_level`, `level_locked`, `invalid_chef`, `wrong_phase`, `too_many_rooms` (`room:create` while the server already holds `LIMITS.maxRooms` rooms).

---

## 3. Rooms and lobby

### Client → server

| Event | Payload | Ack | Rules |
|---|---|---|---|
| `room:create` | `{}` | `{ ok, room: RoomState }` | Caller becomes host in slot 0. Must not be in a room already. The room starts on the caller's first stage not yet won, also when every stage is open to them. |
| `room:join` | `{ code }` | `{ ok, room }` | Room exists, is in `lobby` phase, and has fewer than 4 players. The caller must not be in a room already. If another member already wears the joiner's saved chef, the joiner gets the first chef in content order (`CHEFS`) that no member wears, for that room only: the saved profile is unchanged, and when every chef is taken the joiner keeps their own. The rule runs only on join, so members who leave do not change the others' looks. |
| `room:leave` | `{}` | `{ ok }` | Frees the slot. In a match, the chef is removed and anything it held goes to the nearest free counter. |
| `room:setReady` | `{ ready }` | `{ ok }` | Lobby only. |
| `room:setChef` | `{ chefId }` | `{ ok }` | Lobby only. Also saved to the profile. An explicit pick is always honoured, duplicates included. |
| `room:setLevel` | `{ levelId }` | `{ ok }` | Host only, lobby only. The level must be in `listLevels({ includeTest })`, where `includeTest` is true only when the server runs in test mode (`test-kitchen`); otherwise `invalid_level`. A campaign stage the host has not opened gets `level_locked`. Clears everyone's ready flag. |
| `room:start` | `{}` | `{ ok }` | Host only. When 2 or more players are connected, every one of them must be ready, else `players_not_ready`. A host who is the only player holding a slot can start at once and needs no ready flag. While other players are disconnected but still hold their slots, a host who is the only one connected gets `not_enough_players`: a guest who is reloading is not thrown out. Otherwise players who are disconnected at that moment are removed from the room and are not in the match. The stage is checked again (`level_locked`). |
| `room:restart` | `{}` | `{ ok }` | Host only ("Play again"), results phase. The same player rule as `room:start`, without the ready flags: at least 2 connected players, or a host who is the only player holding a slot, else `not_enough_players`. In this phase a held slot becomes free only through `room:backToLobby` (or when its player leaves). Starts a new match on the room's level with the connected players; `level_locked` as for `room:start`. |
| `room:backToLobby` | `{}` | `{ ok }` | Host only ("Back to lobby"), results phase. Everyone's ready flag is cleared. Non-hosts on the results screen see "Waiting for host" and can leave with `room:leave`. |
| `room:resync` | `{}` | `{ ok, room, keyframe? }` | Asks for the full state again (after a gap or a tab wake-up). |

### Server → client

| Event | Payload | When |
|---|---|---|
| `room:state` | `RoomState` | After every lobby change. Always the full room state, since it is tiny. |
| `room:levelChanged` | `{ levelId }` | The host changed and had not opened the chosen stage: the room now has the new host's furthest open one. Sent to everybody, after the `room:state` with the change. |
| `room:closed` | `{ reason }` | The room was cleaned up. The only reason a connected client can receive is `idle`. |
| `room:none` | `{}` | Right after a socket connects, when its user owns no slot in any room (§6). It may also be sent to a connected player when the server closes a room it could not recover after a failed match. |
| `session:replaced` / `session:expired` | `{}` | See §2. |

```ts
type RoomPhase = "lobby" | "countdown" | "playing" | "results";

interface RoomState {
  code: string;            // 6 characters from ABCDEFGHJKLMNPQRSTUVWXYZ23456789
  phase: RoomPhase;
  hostUserId: string;
  levelId: string;
  openStages: string[];    // the stages the host may choose, in campaign order
  players: RoomPlayer[];   // 1–4, ordered by slot
  matchId: string | null;
}

interface RoomPlayer {
  userId: string;
  slot: 0 | 1 | 2 | 3;
  displayName: string;
  chefId: string;
  ready: boolean;
  connected: boolean;
}
```

### Stages
- **A stage is won with at least 1 star.** Open stages run from the first stage up to the first one the player has not won (`openStages` in `@kc/game-content`). The test kitchen belongs to no chapter: it is never listed and never locked.
- **The host's progress counts.** It is read when a player enters a room and takes each saved match, also one that is saved while the player is entering. A read that fails, or takes over 2 s, lets the player in with only the first stage open and is tried again 2, 5 and 15 s apart; a success sends `room:state`. The server refuses a locked stage with `level_locked` when it is chosen and again at `room:start` and `room:restart`.
- **Everybody gets history and stars,** also on a stage that is not open to them. A match that could not be saved opens nothing.
- **A new host** who has not opened the chosen stage gets their furthest open one: at once in the lobby and on the results screen, and at the end of the match when the host left during it. Ready flags are cleared and everybody gets `room:levelChanged`.
- **All stages open:** the server setting `UNLOCK_ALL_STAGES=true` for everybody, or an account's flag set with `pnpm -s account:all-stages <e-mail> on|off` (`-s` keeps pnpm from echoing the address). Stars and history stay as played. The flag takes effect when the player next enters a room or loads the profile.

### Lifecycle rules
- **Codes:** 6 random characters from an alphabet with no look-alikes (no `0/O`, `1/I`). Generated with `crypto.randomInt`, and retried on collision. Codes aren't case-sensitive when typed.
- **Joining a running match** is refused with `match_in_progress`. Only a player who already owns a slot can come back, and that happens through the automatic rejoin, not `room:join`.
- **Disconnect in the lobby:** the slot is held for 20 s, then freed.
- **Disconnect in a match:** the slot is held until the match ends. The chef stands still, and anything it held goes to the nearest free counter after 3 s so the team isn't blocked. Only the same account can take the slot back.
- **After a match:** players who are still disconnected when the host restarts or returns to the lobby are removed from the room.
- **Host migration:** if the host leaves, or stays disconnected for 20 s in the lobby or results phase, the connected player with the lowest slot becomes host. During a match the host has no special powers, so nothing changes until the match ends.
- **Too few players mid-match:** the match continues with whoever is left. If nobody is connected for 60 s, the match is abandoned and not saved.
- **Cleanup:** a room with no connected players is deleted after 60 s. A lobby with no activity for 30 min is closed with `room:closed { reason: "idle" }`.
- A user can be in only one room at a time.

---

## 4. Match

### Timing
| | Value |
|---|---|
| Simulation tick | 60 Hz (16.7 ms), fixed timestep, on the server **and** in the client's prediction |
| Snapshots | 20 Hz (every 3rd tick) |
| Keyframe (full state) | On match start, rejoin and `room:resync`, plus every 5 s as a self-healing safety net |
| Client input rate | Exactly one `match:input` per client tick (60 Hz) |
| Remote interpolation delay | 100 ms |
| Countdown before play | 3 s |

### Server → client

| Event | Payload | Notes |
|---|---|---|
| `match:start` | `MatchStart` | Sent when the countdown begins. Has everything needed to build the scene. |
| `match:snap` | `Snapshot` | 20 Hz, reliable and in order, one per player (the `ack` differs per player). Snapshots are **never** sent as volatile: they carry deltas, and a dropped delta would leave items stale. After a network stall the client receives the backlog at once, applies every one, and interpolates from the newest. |
| `match:events` | `GameEvent[]` | Reliable, in order. One-off happenings for sound, effects and UI. `interactRejected` goes only to the player who tried. |
| `match:end` | `MatchResult` | The match is over. The room moves to `results`. Resent to a player who rejoins during the results phase. A match that fails on the server sends no `match:end`: the room goes through `results` back to the lobby and nothing is saved, so a client must cope with a results phase that has no result. A player who left the match receives nothing more from it. |
| `match:saved` | `{ matchId, personalBests: { [userId]: boolean }, openedStages: string[] }` | The result has been written to the database. `openedStages` lists what this match opened for the player who receives it (nobody is told what opened for the others), often nothing (also empty when a retry finds the match already saved). A change of the host's open stages arrives before it as `room:state`. Sent to every player in the result, whether or not they are still in the room; clients match it to their result by `matchId`. Resent (after `match:end`) to a player who rejoins during the results phase, once the result is saved. |

```ts
interface MatchStart {
  matchId: string;
  levelId: string;
  seed: number;
  playerCount: 1 | 2 | 3 | 4;
  profile: DifficultyProfile;     // the locked-in profile for this match
  players: { userId: string; slot: number; chefId: string; displayName: string }[];
  serverTime: number;             // ms; sent, but the client ignores it
  startsAtTick: number;           // tick when play begins (after the countdown)
  keyframe: Snapshot;             // full initial state
}

interface Snapshot {
  tick: number;
  full: boolean;                  // true = keyframe: replace everything
  ack: number;                    // last input seq processed for THIS client
  timeLeft: number;               // seconds, rounded to 0.1
  score: number;
  combo: number;
  players: PlayerSnap[];          // every present player, in slot order (a player who left is absent)
  items?: ItemSnap[];             // changed or new items (all items if full)
  removedItems?: number[];
  stations?: StationSnap[];       // changed stations (all if full)
  orders?: OrderSnap[];           // present when the order list changed (or full)
  env?: EnvSnap[];                // dynamic level mechanics, when changed
}

// Positions are sent in 1/100 tile: as integers to keep payloads small, but unrounded for the receiving
// player's own chef.
interface PlayerSnap {
  slot: number;
  x: number; y: number;           // centi-tiles (own entry: unrounded)
  facing: number;                 // 0–255 = 0–360°
  flags: number;                  // bit field, see PLAYER_FLAG
  // Only present in the receiving player's own entry (needed to replay prediction, see §5):
  vx?: number; vy?: number;       // velocity, centi-tiles/s, unrounded
  dashT?: number; dashCd?: number; // dash time left and cooldown left, in ticks
}                                 // what a chef carries is the item whose loc is { t: "held", slot }

interface ItemSnap {
  id: number;
  def: string;                    // ingredient or equipment id, e.g. "pork", "pot", "plate"
  state?: "raw" | "chopped" | "cooked" | "burnt";
  method?: "boil" | "fry" | "grill" | "steam";
  progress?: number;              // 0–100, current step
  burn?: number;                  // 0–100 toward burnt (0 when not at risk)
  stack?: { plates: number; bowls: number };   // only for the carried or placed dirty stack
  loc: ItemLoc;
}

type ItemLoc =
  | { t: "held"; slot: number }
  | { t: "station"; id: number }
  | { t: "in"; item: number; index: number }      // inside a container, cookware or filled bread
  | { t: "floor"; x: number; y: number }
  | { t: "fly"; x: number; y: number; dx: number; dy: number };

interface StationSnap {
  id: number;
  onFire?: boolean;
  progress?: number;              // 0–100: washing progress at a sink, or extinguishing progress on a burning station
                                  // (a burning floor tile has its own, in EnvSnap.fires)
  plates?: number;                // clean count on a plate stack or dish rack; dirty count on a sink or dirty return
  bowls?: number;                 // same, for bowls
}
// The last dish of a stack that has food on it is an item like any other: an ItemSnap with loc { t: "station", id } of
// that stack, whose own count is then 0. A dish rack never has an item.

interface OrderSnap {
  id: number;
  recipeId: string;
  timeLeft: number;               // seconds
  duration: number;               // seconds, for the bar
}

type GameEvent =
  | { e: "orderNew"; id: number; recipeId: string }
  | { e: "orderServed"; id: number; slot: number; base: number; tip: number; combo: number; total: number }
  | { e: "orderExpired"; id: number; penalty: number }
  | { e: "dishRejected"; slot: number }
  | { e: "chopDone" | "cookDone"; itemId: number }
  | { e: "washDone"; stationId: number }        // the sink that finished a dish (washing works on counts)
  | { e: "burnWarning" | "burnt"; itemId: number }
  | { e: "fireStart" | "fireOut"; stationId: number }
  | { e: "pickup" | "place" | "throw" | "catch" | "trash"; slot: number; itemId: number }
  | { e: "interactRejected"; slot: number; reason: string }   // a RejectReason (contracts.md §3.9)
  | { e: "countdown"; n: 3 | 2 | 1 | 0 }                      // 0 = "GO", sent at startsAtTick
  | { e: "playerLeft" | "playerBack"; slot: number }
  | { e: "knockedOut"; slot: number; x: number; y: number }    // a car hit; where, in centi-tiles
  | { e: "chefBack"; slot: number }                            // back at the spawn
  | { e: "rumble" }                                            // an eruption is 3 s away
  | { e: "emberLanded"; x: number; y: number }                 // the tile it set on fire
  | { e: "floorFireOut"; x: number; y: number; sprayed: boolean };  // the tile; false: it burnt out

interface MatchResult {
  matchId: string;
  levelId: string;
  playerCount: number;
  score: number;
  stars: 0 | 1 | 2 | 3;
  starThresholds: [number, number, number];
  ordersCompleted: number;
  ordersFailed: number;
  tipsTotal: number;
  bestCombo: number;
  players: { userId: string; slot: number; chefId: string; displayName: string; stats: PlayerMatchStats }[];   // everyone who started, also those who left
}

/** Locked-in difficulty for one player count (game-design.md §8). */
interface DifficultyProfile {
  orderInterval: number;                      // seconds between scheduled orders
  maxActiveOrders: number;                    // integer ≥ 1
  recipeWeights: Record<string, number>;      // recipeId → weight ≥ 0; keys are exactly the level's menu
  deadlineMultiplier: number;                 // scales each recipe's deadline
  starThresholds: [number, number, number];   // strictly ascending integer scores for 1, 2 and 3 stars
  plateCount: number;                         // clean plates at start
  bowlCount: number;                          // clean bowls at start
  extraStations: TileOverride[];              // the complete list for this player count
}
interface TileOverride { x: number; y: number; symbol: string }   // replaces the map symbol at (x, y)

/** One environment mechanic's state, sent when it changed. */
interface EnvSnap {
  id: string;     // "gangplank", "walkers", "cars", "turning-planks" or "eruption"
  phase: number;  // gangplank: 0 = extended, 1 = retracted. eruption: 0 = calm, 1 = rumble,
                  // 2 = embers falling. walkers, cars, turning-planks: always 0
  since: number;  // tick at which this phase began (walkers, cars, turning-planks: the start of play)
  embers?: [number, number, number][];  // eruption: [x, y, tick at which it lands], in landing order
  fires?: [number, number, number][];   // eruption: [x, y, extinguishing progress 0–100], row by row
}                                       // at most 40 entries each; left out when empty

/** Per-player statistics; the names match the MatchParticipant columns. */
interface PlayerMatchStats {
  ordersDelivered: number;
  itemsChopped: number;
  itemsCooked: number;
  dishesWashed: number;
  itemsThrown: number;
}

/** Bits of PlayerSnap.flags. */
const PLAYER_FLAG = {
  moving: 1 << 0,     // |velocity| ≥ 0.1 tiles/s
  dashing: 1 << 1,
  chopping: 1 << 2,   // chopped this tick
  washing: 1 << 3,    // washed this tick
  spraying: 1 << 4,   // Space held while holding the extinguisher
  connected: 1 << 5,
  out: 1 << 6,        // knocked out: not on the field; x and y are the chef's spawn
};
```

Units the types above leave open: `ItemLoc { t: "floor" }` is the tile centre in centi-tiles; `ItemLoc { t: "fly" }` `dx`, `dy` are centi-tiles per second; `ItemLoc { t: "in" }` `index` is the position in the parent's contents. Walkers, cars and turning planks are not sent at all: both sides compute them from the level data and the ticks since `since`. Every `ItemSnap` and `StationSnap` in a delta is the entity's complete current state (a missing optional field means 0 / none / false), not a patch. Field-by-field derivation: `docs/plans/contracts.md` §4.

### Client → server

| Event | Payload | Notes |
|---|---|---|
| `match:input` | `InputMsg` | No ack. Invalid messages are dropped. |

```ts
interface InputMsg {
  seq: number;        // the client's tick number: increases by exactly 1 per message
  mx: number;         // move vector x, −1…1 (server clamps the length to 1)
  my: number;
  dash?: true;        // dash pressed during this tick
  interact?: true;    // E pressed during this tick
  throw?: true;       // Q pressed during this tick
  prep: boolean;      // Space held during this tick
}
```

**One input is one tick of movement.** The client runs its own fixed 60 Hz step and sends exactly one `InputMsg` per step. The server applies each input for exactly one 1/60 s tick, in order. This is what makes prediction accurate: the client and the server run the same `stepMovement` with the same input and the same `dt`, so they reach the same position, apart from the 1/100-tile rounding of the snapshot the client replays from (well inside the 0.05-tile threshold of §5).

The client never sends positions, item ids or targets. The server works out the target from the chef's own position and facing.

### How the server consumes inputs
- Each player has an input queue. Every server tick takes **one** input from it and applies it.
- **Queue empty** (the input is late): the chef waits. It doesn't move in this tick, its speed and dash stay as they are, and `ack` doesn't advance; only its work goes on (`prep` as in the last input). When the late input arrives it is applied like any other, with its presses, so the chef ends exactly where the client predicted it and nothing is corrected. The other players see the chef pause and catch up. The tick it waited also leaves one input more in the queue afterwards, which covers the next one that is late.
- **Nothing received for 250 ms** (15 ticks): the chef slows down to rest and stops working, so it never carries on when a tab is hidden or a connection stalls. The client also sends one zero input when the window loses focus; if no more follow (a hidden tab), the chef pauses for these 15 ticks and then finishes its dash or slows down.
- **Queue backed up** (inputs arrived in a burst): the server takes up to 2 inputs per tick until it has caught up. If more than 12 are waiting, the oldest are dropped.
- **Input budget:** a player earns one input credit per server tick and can bank at most 12. Every movement step costs one, also the steps of a chef slowing down with nobody steering. An input with no credit left is dropped. So over any stretch of time a chef makes at most one step per tick plus 12, whatever its client does: holding inputs back and sending them together gives no extra movement over sending them on time.
- **Known limit:** work (Space) goes on while an input is late, and the credits fill up meanwhile. A modified client that sends one Space input, works in silence for 14 ticks and then sends its steps in a bunch saves a few ticks each time. Charging credits for work would leave honest late players behind for good.
- **Why 12:** the 12 steps (200 ms, 0.84 tile of walking) are the allowance for jitter. Inputs up to 11 ticks (183 ms) late are all applied, and it is no more than the queue holds. After a longer gap the inputs beyond it are dropped with their presses, and the client corrects its chef.

### Server-side input checks
- `seq` must be a non-negative safe integer and higher than the last one accepted since the player's last `match:start`. Every `match:start` starts the numbering again at its keyframe's `ack + 1`: inputs still waiting from the old connection are dropped, while the input budget stays as it is. `seq` may not run ahead of the time since that `match:start` either (one per tick, with one second of slack after the first input), so a number left over from an old connection cannot block the new ones. Old, repeated or invalid values are ignored with no state change. Catch-up: when at least `INPUT_CATCHUP_THRESHOLD` inputs wait at the start of a tick, up to `INPUT_MAX_PER_TICK` are taken; otherwise one. When a player disconnects the server also zeroes the remembered move and prep, so a disconnected chef stands still.
- Numbers must be finite. The move vector is clamped to length 1.
- Inputs are accepted only in the `playing` phase and only from the socket that owns the slot. The client starts sending on the first snapshot whose `tick` is at or after `startsAtTick`; its first `seq` is the keyframe's `ack + 1`.
- An interaction that doesn't pass the range, facing or state rules produces `interactRejected` and changes nothing.

---

## 5. Prediction, reconciliation, interpolation

1. **Local chef.** The client keeps a time accumulator. For every 1/60 s that has passed, it samples the keys, builds an `InputMsg`, applies `stepMovement` from `game-core` to its own predicted chef, stores `{ seq, input, resultingState }` in a buffer, and sends the message. Between steps, the renderer blends the last two predicted states, so movement is smooth on any monitor refresh rate.
2. **Reconciliation.** On every snapshot, the client takes the server's state for its own slot (position, velocity, dash timers), drops buffered inputs with `seq ≤ ack`, and replays the rest on top with the same fixed step. If the result is within 0.05 tiles of the current prediction, nothing visible happens. Otherwise the error is blended out over 100 ms, or snapped if it is more than 1.5 tiles (after a gangplank push, for example). 0.05 tiles is the only threshold.
3. **Other chefs and flying items.** These are drawn 100 ms in the past, interpolated between the two snapshots around that time, using each snapshot's `tick` as its timestamp. If snapshots stop, positions are held (no extrapolation), and after 500 ms the connection badge turns yellow. A thrown item stays in the thrower's hands until the drawn time reaches its first snapshot in the air, and after its last one it flies on to where it landed (a counter, a chef's hands) at the speed of the throw, at most 0.2 s. A throw that began and ended between two snapshots is drawn from its `throw` event: it leaves the hands and is in the air for at least 0.1 s. A throw that nothing took is drawn hopping from where its flight ended to the counter it went to, in 0.25 to 0.5 s. Events about it (`catch`, `place`, a `pickup` right after) are heard and seen when it gets there; after a hidden tab comes back, those more than a second old are left out.
4. **Everything else** (items, stations, orders, score) is applied when it arrives. `match:events` trigger the sounds and effects (at once, except those about a thrown item, see 3).
5. **Clock.** The client estimates the server-tick clock from snapshot arrival times (each snapshot's `tick` against when it arrived), not from a server timestamp (`MatchStart.serverTime` exists but is not used for the clock), and uses it for the timer and interpolation. There is no ping message.

For reconciliation to work, a snapshot's `PlayerSnap` for the receiving player's **own** slot also carries the movement state that doesn't show in a position: `vx`, `vy` (velocity, centi-tiles/s), `dashT` (dash time left, ticks) and `dashCd` (dash cooldown left, ticks). Other players' entries leave these out. The position and the velocity of the own entry are not rounded: at a tile corner a hundredth of a tile decides which way round a dash goes, and a replay from a rounded place could end up to 3 tiles away.

Chef-to-chef pushing is not predicted. The server resolves it, and reconciliation absorbs the small difference. Dynamic tiles (the gangplank, turning planks, floor that embers are about to hit) are predicted from the snapshot's `env` state (`predictEnvStep` before each step), and so is the push of walkers (`predictAfterMove` after each step; the server pushes after each input too, so both push equally often).

Moving things are not interpolated between snapshots as other chefs are. The client computes walkers, cars and planks for the moment at which its own predicted chef is drawn, so a walker who pushes it touches it on the screen. That time is smoothed and kept from 1 tick behind that moment to 4 ticks ahead of it; a larger lead is set back in one step. Nothing moves after the match has ended.

**What prediction does not cover** (the measurements behind these numbers are of Milestone 12; "each way" is the one-way delay):

- **The knock-out by a car is not predicted.** Until the server says so, a car seems to pass through the player's own chef.
- **Beside walkers on an uneven connection** (messages late by 0 to 2 ticks): a chef who is pushed, walks against walkers or goes into a walker's back is corrected by at most 0.12 tiles; one who dashes back and forth against them by up to 0.45 (above 0.2 in under 0.1% of snapshots at 100 ms each way and under 2% at 250 ms). With rare long stalls (2% of messages 6 ticks late) at 250 ms: up to 1.3 tiles walking and 2.2 dashing; above 1.5 the correction is one visible jump.
- **A floor fire going out under a chef who presses against it** gives exactly one correction, forward: 0.07–0.10, 0.23–0.37, 0.65–0.79 and 1.91–2.05 tiles at 0, 50, 100 and 250 ms each way. It needs no jitter. The end of a fire is not extrapolated.
- **A dash beside a road** can glance off a station's corner onto the road, and a walker's push on a dashing chef can do the same a step later.
- **After a stall** the client sends 15 queued inputs at once and the server takes at most 12: a correction of about 0.21 tiles.
- **Moving things on a badly stalling connection** (2% of messages 12 ticks late): the drawn time is set back in 0.9% of frames, and a car visibly hops back by more than half a tile.

---

## 6. Reconnection

The server decides where a returning player belongs. The client keeps no room code of its own, so this works the same after a network drop, a page reload, or logging in on another device.

1. The socket drops. Socket.IO reconnects automatically with backoff. The game shows a "Reconnecting…" overlay over whatever screen a player in a room is on, and inputs are paused.
2. The new socket is authenticated by the same cookie.
3. On connection, the server looks up whether this user owns a slot in a room. If so, it attaches the new socket to that slot, marks the player connected, and broadcasts `room:state` and, after a real disconnect, a `playerBack` event. When the new socket replaces a live one (a page reload or a second tab), the others see neither `playerLeft` nor `playerBack`.
4. The returning client receives `room:state`. If the room is in `countdown` or `playing`, it also receives `match:start` built from the **current** state (a keyframe) and the current tick, on every reconnect including a takeover. It rebuilds the scene and resumes; its input `seq` restarts from the `ack` in that keyframe. Between a disconnect and the next `match:start` the client sends no inputs, and nothing it emitted before the disconnect (an input or a lobby request) is sent after it.
5. If the room is in the `results` phase, the server also resends `match:end` and, once the result is saved, `match:saved`.
6. The client's screen follows the room phase it was sent: lobby, game or results.

A user with no slot anywhere gets `room:none {}` on connection and stays on the main menu. A player whose slot was freed, or whose room was cleaned up, while they were away is in that situation. The message does not say which, so the menu tells them that they lost connection and are no longer in the room.

To leave for good instead of rejoining, the client sends `room:leave`.

---

## 7. Size and bandwidth estimate

With msgpack, a regular snapshot is about 150–400 bytes (4 players plus a few changed items) and a keyframe about 2–4 kB. At 20 Hz that is roughly 4–8 kB/s per player down. Inputs are about 20 bytes each at 60 Hz, so roughly 1.5 kB/s up with framing. Both are comfortable on any home connection.
