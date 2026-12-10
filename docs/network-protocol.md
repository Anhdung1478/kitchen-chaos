# Kitchen Chaos — Network Protocol

Two channels, both on the same origin:

- **REST over HTTPS** (`/api/*`) for accounts, profile, settings and history.
- **Socket.IO over WSS** (`/socket.io`) for rooms and the live match.

All types below live in `packages/shared` together with a zod schema for each payload. Both sides import the same definitions.

---

## 1. REST API

Every route takes and returns JSON. The session travels in the `kc_session` cookie (`HttpOnly`, `SameSite=Lax`, `Secure` in production). State-changing requests must come from an allowed `Origin`.

Errors use one shape: `{ "error": { "code": string, "message": string, "fields"?: { [field]: code } } }`.

| Method and path | Auth | Body | Success | Errors |
|---|---|---|---|---|
| `POST /api/auth/register` | no | `{ username, email, password }` | `201 { user }` + cookie | `400 validation`, `409 username_taken` / `email_taken`, `429` |
| `POST /api/auth/login` | no | `{ identifier, password }` (username or email) | `200 { user }` + cookie | `401 invalid_credentials`, `429 too_many_attempts` |
| `POST /api/auth/logout` | yes | — | `204`, cookie cleared | — |
| `GET /api/auth/me` | yes | — | `200 { user }` | `401` |
| `GET /api/profile` | yes | — | `200 { profile, levelProgress[] }` | `401` |
| `PATCH /api/profile` | yes | `{ displayName?, chefId? }` | `200 { profile }` | `400`, `401` |
| `GET /api/settings` | yes | — | `200 { settings }` | `401` |
| `PUT /api/settings` | yes | `{ audio, graphics, keyBindings, language }` | `200 { settings }` | `400`, `401` |
| `GET /api/matches?cursor=&limit=` | yes | — | `200 { matches[], nextCursor }` | `401` |
| `GET /api/content/levels` | yes | — | `200 { levels[] }` (id, name key, menu, profiles) | `401` |
| `GET /api/health` | no | — | `200 { ok: true }` | — |

`user` is `{ id, username, displayName, chefId }`. It never contains the email of another player or any hash.

Validation rules (shared with the forms):
- **username:** 3–20 characters, `A–Z a–z 0–9 _`. Unique without regard to case.
- **email:** valid format, at most 254 characters, stored lowercased.
- **password:** 8–128 characters, must differ from the username, not on the common-password list.
- **displayName:** 2–24 characters after trimming, no control characters.

A login failure never says whether the username exists.

---

## 2. Socket.IO connection

- **Transport:** WebSocket only (`transports: ["websocket"]`), with the msgpack parser.
- **Handshake:** the browser sends the session cookie automatically. The server middleware checks the `Origin`, reads `kc_session`, and looks up the session. With no valid session the connection is refused with error `unauthorized`.
- **One live socket per user:** when the same account connects again, the older socket gets `session:replaced` and is disconnected.
- **Session checks:** each socket's session is re-checked every 60 s. If it has expired or been logged out, the socket gets `session:expired` and is disconnected.
- **Acks:** lobby requests use Socket.IO acknowledgements: `(payload, ack: (res: Ok<T> | Err) => void)`. `Err` is `{ ok: false, code }`.
- **Rate limits:** 60 `match:input` messages/s and 10 lobby requests/s per socket. Extra messages are dropped.

### Error codes
`unauthorized`, `invalid_payload`, `rate_limited`, `room_not_found`, `room_full`, `match_in_progress`, `already_in_room`, `not_in_room`, `not_host`, `not_enough_players`, `players_not_ready`, `invalid_level`, `invalid_chef`, `wrong_phase`.

---

## 3. Rooms and lobby

### Client → server

| Event | Payload | Ack | Rules |
|---|---|---|---|
| `room:create` | `{}` | `{ ok, room: RoomState }` | Caller becomes host in slot 0. Must not be in a room already. |
| `room:join` | `{ code }` | `{ ok, room }` | Room exists, is in `lobby` phase, and has fewer than 4 players. If the caller owns a disconnected slot in that room, this is a **reconnect** and is allowed in any phase. |
| `room:leave` | `{}` | `{ ok }` | Frees the slot. In a match, the chef is removed and anything it held drops to the floor. |
| `room:setReady` | `{ ready }` | `{ ok }` | Lobby only. |
| `room:setChef` | `{ chefId }` | `{ ok }` | Lobby only. Also saved to the profile. |
| `room:setLevel` | `{ levelId }` | `{ ok }` | Host only, lobby only. Clears everyone's ready flag. |
| `room:start` | `{}` | `{ ok }` | Host only. Needs at least 2 connected players, and every connected player ready. |
| `room:restart` | `{}` | `{ ok }` | Host only, results phase. Starts a new match with the same players and level. |
| `room:backToLobby` | `{}` | `{ ok }` | Host only, results phase. |
| `room:resync` | `{}` | `{ ok, room, keyframe? }` | Asks for the full state again (after a gap or a tab wake-up). |

### Server → client

| Event | Payload | When |
|---|---|---|
| `room:state` | `RoomState` | After every lobby change. Always the full room state, since it is tiny. |
| `room:closed` | `{ reason }` | The room was cleaned up. |
| `session:replaced` / `session:expired` | `{}` | See §2. |

```ts
type RoomPhase = "lobby" | "countdown" | "playing" | "results";

interface RoomState {
  code: string;            // 6 characters from ABCDEFGHJKLMNPQRSTUVWXYZ23456789
  phase: RoomPhase;
  hostUserId: string;
  levelId: string;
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

### Lifecycle rules
- **Codes:** 6 random characters from an alphabet with no look-alikes (no `0/O`, `1/I`). Generated with `crypto.randomInt`, and retried on collision. Codes aren't case-sensitive when typed.
- **Joining a running match** is refused with `match_in_progress`, unless it is a reconnect.
- **Disconnect in the lobby:** the slot is held for 20 s, then freed.
- **Disconnect in a match:** the slot is held until the match ends. The chef stands still, and anything it held drops to the floor after 3 s so the team isn't blocked. Only the same account can take the slot back.
- **Host migration:** if the host leaves, or stays disconnected for 20 s in the lobby or results phase, the connected player with the lowest slot becomes host. During a match the host has no special powers, so nothing changes until the match ends.
- **Too few players mid-match:** the match continues with whoever is left. If nobody is connected for 60 s, the match is abandoned and not saved.
- **Cleanup:** a room with no connected players is deleted after 60 s. A lobby with no activity for 30 min is closed with `room:closed { reason: "idle" }`.
- A user can be in only one room at a time.

---

## 4. Match

### Timing
| | Value |
|---|---|
| Simulation tick | 30 Hz (33.3 ms), fixed timestep |
| Snapshots | 20 Hz |
| Keyframe (full state) | Every 2 s, and on join, reconnect and `room:resync` |
| Client input rate | Up to 30 Hz while keys are held; changes are sent at once |
| Remote interpolation delay | 100 ms |
| Countdown before play | 3 s |

### Server → client

| Event | Payload | Notes |
|---|---|---|
| `match:start` | `MatchStart` | Sent when the countdown begins. Has everything needed to build the scene. |
| `match:snap` | `Snapshot` | 20 Hz. Volatile: if the socket is backed up, old snapshots are dropped, not queued. |
| `match:events` | `GameEvent[]` | Reliable, in order. One-off happenings for sound, effects and UI. |
| `match:end` | `MatchResult` | The match is over. The room moves to `results`. |
| `match:saved` | `{ matchId, personalBests: { [userId]: boolean } }` | The result has been written to the database. |

```ts
interface MatchStart {
  matchId: string;
  levelId: string;
  seed: number;
  playerCount: 2 | 3 | 4;
  profile: DifficultyProfile;     // the locked-in profile for this match
  players: { userId: string; slot: number; chefId: string; displayName: string }[];
  serverTime: number;             // ms, for clock offset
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
  players: PlayerSnap[];          // always all players
  items?: ItemSnap[];             // changed or new items (all items if full)
  removedItems?: number[];
  stations?: StationSnap[];       // changed stations (all if full)
  orders?: OrderSnap[];           // present when the order list changed (or full)
  env?: EnvSnap[];                // dynamic level mechanics, when changed
}

// Positions are sent as integers in 1/100 tile to keep payloads small.
interface PlayerSnap {
  slot: number;
  x: number; y: number;           // centi-tiles
  facing: number;                 // 0–255 = 0–360°
  flags: number;                  // bit field: moving, dashing, chopping, washing, spraying, connected
  held: number | null;            // item id
}

interface ItemSnap {
  id: number;
  def: string;                    // ingredient or equipment id, e.g. "pork", "pot", "plate"
  state?: "raw" | "chopped" | "cooked" | "burnt";
  method?: "boil" | "fry" | "grill" | "steam";
  progress?: number;              // 0–100, current step
  burn?: number;                  // 0–100 toward burnt (0 when not at risk)
  dirty?: boolean;                // plates and bowls
  count?: number;                 // stacked plates
  loc: ItemLoc;
}

type ItemLoc =
  | { t: "held"; slot: number }
  | { t: "station"; id: number }
  | { t: "in"; item: number; index: number }      // inside a container or cookware
  | { t: "floor"; x: number; y: number }
  | { t: "fly"; x: number; y: number; dx: number; dy: number };

interface StationSnap {
  id: number;
  onFire?: boolean;
  progress?: number;              // washing progress at a sink, 0–100
  count?: number;                 // plates in a stack / dirty return
}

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
  | { e: "chopDone" | "cookDone" | "washDone"; itemId: number }
  | { e: "burnWarning" | "burnt"; itemId: number }
  | { e: "fireStart" | "fireOut"; stationId: number }
  | { e: "pickup" | "place" | "throw" | "catch" | "trash"; slot: number; itemId: number }
  | { e: "interactRejected"; slot: number; reason: string }
  | { e: "countdown"; n: 3 | 2 | 1 | 0 }
  | { e: "playerLeft" | "playerBack"; slot: number };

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
  players: { userId: string; slot: number; stats: PlayerMatchStats }[];
}
```

### Client → server

| Event | Payload | Notes |
|---|---|---|
| `match:input` | `InputMsg` | No ack. Invalid or late messages are dropped. |

```ts
interface InputMsg {
  seq: number;        // increases by 1 for every message from this client
  mx: number;         // move vector x, −1…1 (server clamps the length to 1)
  my: number;
  dash?: true;        // dash pressed during this input
  interact?: true;    // E pressed
  throw?: true;       // Q pressed
  prep: boolean;      // Space currently held
}
```

The server keeps, per player, the latest move vector and `prep` state and applies them every tick until the next message. Press-type actions (`dash`, `interact`, `throw`) are queued and used once. The client never sends positions, item ids or targets: the server works out the target from the chef's own position and facing.

### Server-side input checks
- `seq` must increase. Old or repeated values are ignored.
- Numbers must be finite. The move vector is clamped to length 1.
- Inputs are accepted only in the `playing` phase and only from the socket that owns the slot.
- At most 4 queued press actions per player per tick; extras are dropped.
- An interaction that doesn't pass the range, facing or state rules produces `interactRejected` and changes nothing.

---

## 5. Prediction, reconciliation, interpolation

1. **Local chef.** Each frame the client samples the keys, builds an `InputMsg`, applies `stepMovement` from `game-core` to its own predicted chef at once, stores `{ seq, input, dt }` in a buffer, and sends the message.
2. **Reconciliation.** On every snapshot, the client takes the server's position for its own slot, drops buffered inputs with `seq ≤ ack`, and replays the rest on top. If the result is within 0.05 tiles of the current prediction, nothing visible happens. Otherwise the error is blended out over 100 ms, or snapped if it is more than 1.5 tiles (after a gangplank push, for example).
3. **Other chefs and flying items.** These are drawn 100 ms in the past, interpolated between the two snapshots around that time. If snapshots stop, positions are held (no extrapolation), and after 500 ms the connection badge turns yellow.
4. **Everything else** (items, stations, orders, score) is applied when it arrives. `match:events` trigger the sounds and effects.
5. **Clock.** The client estimates the server-clock offset from `serverTime` and ping measurements, and uses it for the timer and interpolation.

Chef-to-chef pushing is not predicted. The server resolves it, and reconciliation absorbs the small difference.

---

## 6. Reconnection

1. The socket drops. Socket.IO reconnects automatically with backoff. The game shows a "Reconnecting…" overlay, and inputs are paused.
2. The new socket is authenticated by the same cookie.
3. The client sends `room:join { code }` with the code it remembers (also kept in `sessionStorage`, so a page reload works).
4. The server finds the user's disconnected slot in that room, attaches the new socket, marks the player connected, and broadcasts `room:state` and a `playerBack` event.
5. The ack carries the room state. If a match is running, the server follows with `match:start` built from the **current** state (a keyframe), and the client rebuilds the scene and resumes.

A player who reloads during the results phase lands on the results screen again. A player whose room no longer exists gets `room_not_found` and returns to the main menu with a message.

---

## 7. Size and bandwidth estimate

With msgpack, a regular snapshot is about 150–400 bytes (4 players plus a few changed items) and a keyframe about 2–4 kB. At 20 Hz that is roughly 4–8 kB/s per player down and about 1 kB/s up, which is comfortable on any home connection.
