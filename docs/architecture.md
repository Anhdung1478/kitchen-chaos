# Kitchen Chaos — Architecture

## 1. Overview

```
                 Browser (one per player)                                  Server (Node)
 ┌──────────────────────────────────────────────┐        ┌──────────────────────────────────────────────┐
 │ apps/web (React + Zustand)                   │  HTTPS │ apps/server (Express)                        │
 │  screens: auth, menu, lobby, HUD, results    │◄──────►│  /api/auth, /api/profile, /api/settings,     │
 │  i18n, settings, audio (WebAudio)            │  REST  │  /api/matches   (session cookie)             │
 │                                              │        │                                              │
 │  net client ── inputs ──────────────────────►│  WSS   │  Socket.IO (cookie-authenticated)            │
 │      ▲        ◄────── snapshots / events ────│◄──────►│   RoomManager ── Room ── MatchRunner         │
 │      │                                       │        │                            │ 60 Hz tick     │
 │  prediction + interpolation (game-core)      │        │                            ▼                │
 │      │                                       │        │                  packages/game-core          │
 │      ▼                                       │        │                  (authoritative simulation)  │
 │  R3F scene ── packages/game-renderer         │        │                            │ match end      │
 │  (procedural Three.js models, FX)            │        │                            ▼                │
 └──────────────────────────────────────────────┘        │  Prisma ── PostgreSQL (accounts, results)    │
                                                         └──────────────────────────────────────────────┘
        packages/game-content (recipes, ingredients, levels) and packages/shared (protocol, schemas)
                                 are used by both sides
```

- **Authoritative server:** clients only send inputs. The server's simulation decides everything that matters.
- **One simulation codebase:** `game-core` runs on the server for the real game. The client reuses only its movement and collision code for prediction. Gameplay rules are never written twice.
- **Persistence is rare:** active rooms and matches live in memory. The database is written on account actions and once per finished match.

## 2. Packages

| Package | Depends on | Responsibility |
|---|---|---|
| `packages/shared` | zod | Network protocol: event names, payload types and zod schemas. API DTOs, validation rules (username, password, display name), constants (tick rates, room limits). |
| `packages/game-content` | shared | Typed **data only**: ingredients, transitions, cookware, stations, recipes, levels (ASCII + legend), chapters (the campaign order) and the rule for which stages are open, difficulty profiles, chef presets. Validated by zod schemas at load. |
| `packages/game-core` | shared, game-content | Pure TypeScript, deterministic simulation with no DOM, three, React or Node APIs. Modules listed in §3. |
| `packages/game-renderer` | three, game-content | `ModelRegistry` plus procedural model generators, shared materials and geometry cache, particle FX, animation rigs. No gameplay rules. |
| `apps/server` | shared, game-core, game-content, Prisma | HTTP API, auth, sessions, Socket.IO, rooms, match runner, persistence. |
| `apps/web` | shared, game-core, game-content, game-renderer, React, R3F, Zustand | UI, input, network client, prediction, interpolation, scene, audio, i18n. |

Import rules (ESLint `no-restricted-imports`):
- `game-core` and `game-content` must not import `three`, `react`, `@react-three/*`, `socket.io*`, `express`, `@prisma/*` or Node built-ins.
- `game-renderer` must not import `game-core`. It renders a view model, not the simulation.
- `apps/web` must not import server code, and the reverse.

Workspace packages export TypeScript source (`"exports": { ".": "./src/index.ts" }`). Vite (web), `tsx` (server, in development and in the production image) and Vitest all compile it directly, so there is no per-package build step.

## 3. game-core modules

Each lives in its own folder under `packages/game-core/src/` with a small public API. The exact names, signatures and rules are in `docs/plans/contracts.md` §3–§5, which wins where this summary is shorter:

| Module | Purpose |
|---|---|
| `level/` | Parses level data into a `LevelRuntime`: tile grid, station instances, spawns, extra stations for the player count, dynamic tiles. |
| `physics/` | Circle-vs-tile collision, chef-vs-chef soft push, `stepMovement(body, input, world, dt)`. This exact function (with `toMoveInput` for the input) is shared with client prediction. |
| `items/` | Item entities and their single location (`held`, `onStation`, `inContainer`, `flying`, `onFloor`), creation and destruction, id allocation. |
| `interaction/` | Targeting (facing tile), the E and Space rules table, validation of range, facing and state. |
| `processing/` | Chopping, washing, the heat tick for cookware and grills, burn timers, fire spread and extinguishing. |
| `recipes/` | Multiset matching: `isValidPartial(contents, container, menu)`, `matchOrder(dish, openOrders)`. |
| `orders/` | Order spawning with a seeded RNG, deadlines, expiry. |
| `scoring/` | Base, tip, combo, penalties, star rating. |
| `difficulty/` | Picks the profile for a player count. |
| `environment/` | Level mechanics (the gangplank, walkers, cars, turning planks, eruptions) as plug-ins: `EnvMechanic { id, init(def, level, startsAtTick), tick(env, state, events), isWalkableAt(env, x, y, atTick), toSnap(env), fromSnap(snap, level), afterMove?(env, level, atTick, before, body) }`, registered in `ENV_MECHANICS`. The client applies the latest `EnvSnap`s to its prediction (`predictEnvStep` before each step, `predictAfterMove` after it). |
| `match/` | `MatchState`, `createMatch({ matchId, level, players, seed })`, `queueInput(state, slot, input)`, `tickMatch(state, dt)` → `GameEvent[]`, `setPlayerConnected`, `removePlayer`, `buildResult`, and phases (`countdown`, `playing`, `finished`). |
| `snapshot/` | Builds the network view of the state, tracks dirty entities, produces deltas and keyframes. |
| `rng/` | Seeded PRNG (mulberry32), so a match is reproducible in tests. |

The simulation is driven by `tickMatch(state, dt)`, one call per 1/60 s tick; the server queues each received input with `queueInput` between ticks. Inputs for a tick are applied in a fixed order: players in slot order, then each player's queued inputs in sequence order. All item and station changes happen inside that single-threaded step, so two players grabbing the same item in the same tick resolve the same way every time. The first in slot order wins and the second gets an `interactRejected` event. Items cannot be duplicated, because every item has exactly one location and a move is a single "take from A, put in B" operation that either fully succeeds or does nothing.

## 4. Server

```
apps/server/src/
  config/        env parsing (zod) into AppConfig, server-only limits (LIMITS)
  db/            Prisma client factory
  time/, util/   injected Clock, RandomSource and Logger
  http/          API errors and the error middleware
  content/       the level and chef catalog the server validates against
  auth/          password hashing (Argon2id), session service, password reset, auth routes, rate limiter, middleware
  mail/          the Mailer interface, its SMTP and development senders, the text of the reset mail
  profile/       profile, settings and match history routes
  realtime/      Socket.IO setup, handshake auth, event routing, payload validation
  rooms/         RoomManager, Room (lobby state machine), stage locking, codes, cleanup
  match/         MatchRunner (fixed-timestep loop around game-core), snapshot broadcaster
  persistence/   MatchResultService (transactional, idempotent), ProgressService (a player's stars and all-stages flag)
  cli/           local commands: all stages open for one account
  app.ts (createApp(deps, services)), bootstrap.ts, deps.ts, services.ts, server.ts (entry)
```

- **Sessions:** `crypto.randomBytes(32)` is sent to the client as a base64url cookie `kc_session` (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` in production). The database stores only `sha256(token)`. Sessions expire 14 days after last use, and the expiry is refreshed at most once per hour. Logout deletes the row. A periodic job deletes expired sessions.
- **Passwords:** Argon2id via `@node-rs/argon2` (memory 19 MiB, 2 iterations, parallelism 1, the OWASP minimum). Rules: 8–128 characters, not equal to the username, and not on a small list of very common passwords. To avoid revealing whether an account exists through timing, a failed lookup still runs a dummy verify.
- **Password reset:** a six-digit code by mail, stored as an Argon2id hash, valid for 10 minutes, five tries (`network-protocol.md` §1, `database-schema.md` §5). The right code is exchanged once for a random token, stored as a hash, and only the token changes the password. The request says whether an email has an account (the owner's decision); its limits come before that look-up. The code is made and mailed after the answer, in the background (2 at once, at most 50 waiting, so logins keep their hashing threads); failures are logged, and mails on their way get up to 5 s at shutdown. A reset deletes every session and disconnects the account's live socket. Logs never contain an address, a code or a token, except for the development sender, which prints both and refuses to run in production.
- **Abuse protection:**
  - `helmet` sets security headers.
  - The JSON body limit is 16 kB.
  - Login is limited to 5 failures per 15 min for each account and 20 per 15 min for each IP. Registration is limited to 5 new accounts and 30 attempts per hour per IP; only an account that was made counts as one of the 5. The password-reset limits are in `network-protocol.md` §1.
  - Same-origin check on state-changing HTTP requests and on the Socket.IO handshake: the `Origin` header must be present and match the host the request arrived on (taken from `X-Forwarded-Host` when `TRUST_PROXY` is set; `TRUST_PROXY` is a hop count, not a boolean, so a client can't choose its own IP), or be listed in the optional `EXTRA_ORIGINS`. A state-changing request or a handshake without `Origin` is refused with `forbidden_origin`. This needs no configuration when the public address changes, which matters for quick tunnels: their address is new every time.
  - Socket.IO allows 90 input events/s per socket (the normal rate is 60) and drops extras. Lobby actions are limited to 10/s.
  - One connection cannot hold up the matches: its WebSocket messages, their fragments, and the HTTP requests it sends without waiting for the answers are bounded (`network-protocol.md` §1 and §2). Beyond that it is closed.
  - An input budget in the simulation (one credit per tick, at most 12 saved; every movement step costs one) stops a modified client from moving faster than real time. Over any stretch a chef makes at most one step per tick plus 12 (200 ms, the allowance for late inputs). A chef whose input is late waits for it (`network-protocol.md` §4).
- **Validation:** every HTTP body and every socket payload goes through its zod schema from `shared`. Bad payloads are dropped (socket requests ack `invalid_payload`), and a socket that sends 20 invalid payloads within 10 s is disconnected.
- **MatchRunner:** a fixed-timestep loop. A `setInterval` of about 4 ms drives an accumulator that runs `tickMatch(state, 1/60)` as many times as real time requires, with at most 5 catch-up ticks per wake-up so a stall can't cause a spiral. A snapshot goes out every 3rd tick (20 Hz). A match never blocks other rooms, because each tick is microseconds of CPU.
- **Room lifecycle:** `lobby → countdown → playing → results → (restart → countdown | back to lobby)`. A room holds 1 to 4 players. A host who is the only player holding a slot can start, or play again, without the ready flag; while a disconnected player still holds a slot, a lone host has to wait. Details are in `network-protocol.md`.

## 5. Web client

```
apps/web/src/
  app/           router, layout, providers
  screens/       Login, Register, ForgotPassword, MainMenu, Lobby, Game, Results, Profile, History, HowToPlay, Settings
  ui/            game-style components (Panel, Button, Slot, OrderCard, ...), theme
  state/         Zustand stores: session, room, match view, settings
  net/           api client (fetch with credentials), socket client, protocol handlers
  game/          input (keyboard, bindings), prediction, reconciliation, interpolation buffers
  scene/         R3F components: KitchenScene, Chef, StationView, ItemView, Effects, Camera
  audio/         WebAudio engine, SFX synths, music sequencer (public API: docs/plans/track-audio.md)
  i18n/          en.ts, vi.ts (vi typed as `typeof en`), useT()
```

- **Separate fast and slow state:** React state (Zustand) holds what the UI shows: orders, score, timer, lobby. Positions are updated every frame through refs inside `useFrame` and never go through React renders.
- **Session:** the session store's states are `checking`, `authenticated`, `anonymous` (only after a `401`) and `unreachable` (the server could not be reached, or answered `5xx`, while checking the session). `unreachable` shows a "can't reach the server" screen with Retry, never the login form.
- **Prediction:** the client runs its own fixed 60 Hz step, the same rate as the server, starting on the first snapshot whose tick is at or after `startsAtTick`. Each step produces one input (sequence number, move vector, actions), applies `stepMovement` to the local chef right away, and keeps it in a ring buffer. The server applies that input for exactly one tick, so both sides compute the same result. When a snapshot arrives with its `ack`, the client resets to the server's state and replays the inputs that haven't been acknowledged. Within 0.05 tiles of the current prediction nothing visible changes; a larger mismatch is blended out over 100 ms, and one over 1.5 tiles snaps. Rendering blends between the last two predicted steps, so it is smooth at any refresh rate. The server-tick clock is estimated from snapshot arrival times.
- **Interpolation:** remote chefs and flying items are drawn about 100 ms in the past, between the two snapshots on either side of that moment. Walkers, cars and turning planks are not sent: the client computes them from the level data and the tick, for the moment at which its own chef is drawn.
- **Interactions:** E, Space and Q are sent at once. The client plays a small local "attempt" animation, but the result is shown only when the server's state or events arrive. With friends' pings of 30–100 ms this feels instant enough and is never wrong.

## 6. Rendering

- The renderer's public API is defined in `docs/plans/track-renderer.md` ("Public API"). `createRendererKit()` gives a kit whose `registry.create(key, variant?)` returns an `Object3D` (or a `Promise<Object3D>` for an async factory; `createSync` after `preload`). Keys look like `chef:tomato`, `station:stove`, `cookware:pot`, `ingredient:pork:chopped`, `container:plate`. Each entry has a factory `(ctx) => Object3D | Promise<Object3D>`, registered with `registry.register(key, factory)`, so a later GLTF loader can register under the same keys without callers changing.
- Generators are built from rounded parts (`RoundedBoxGeometry`, `CapsuleGeometry`, lathe and tube shapes) with per-vertex colour on a handful of shared materials. Faces, decals and glyphs are geometry; the only texture is the one the water shader computes. Geometries and materials are cached and shared. Static kitchen parts are merged per level, and repeated objects (floor tiles, counters) use instancing. Food is painted with a small toolkit (`paint.ts`): lofted and revolved forms coloured per vertex, crisp marks lifted just above them, and one light baked into each model. The ingredients and the pieces that dishes use are in `ingredients/` (`painted.ts` and the `paint/` folders; the red onion and the shrimp keep their older models), their colours in `style/`, and `dishes/serve.ts` merges the pieces of a dish into one food mesh and records which triangles show which component.
- The web client turns snapshots into a view model (model keys, positions, rotations, progress, flags) and drives the renderer's objects with it. The renderer never sees gameplay rules and never imports `game-core`.
- The 2D pictures of dishes, ingredients and chefs in the UI are not drawn in the browser. `pnpm pictures:build` draws them from the same models into two WebP sheets that ship with the web app and load when it starts, one blurred kitchen per chapter for the backdrop of the menus, which loads when a menu shows it, and one sharp kitchen per chapter for the lobby, which loads with the first lobby; a unit test fails when a model changed and the files were not drawn again.

## 7. Key decisions

| Decision | Why |
|---|---|
| Authoritative server and an input-only protocol | Required by the spec. Cheating and desyncs are impossible by construction. |
| Shared deterministic `game-core` | One implementation of the rules, testable headless in milliseconds. Prediction uses the same movement code. |
| 60 Hz simulation on server and client, 20 Hz snapshots | The client predicts with the same fixed step as the server, and a snapshot carries the player's own chef unrounded, so prediction matches the server and movement feels immediate. Snapshots every 3rd tick keep bandwidth low. The simulation is tiny, so 60 Hz costs almost nothing. |
| Reliable, ordered snapshots | Snapshots carry deltas, so none may be skipped. A keyframe every 5 s self-heals anything unexpected. |
| Server-driven rejoin | The server knows which room a user belongs to, so reload, network drop and device switch all recover the same way, with no client-side room memory. |
| Same-origin check, not a fixed origin list | Works unchanged behind a quick tunnel or any reverse proxy. |
| msgpack parser for Socket.IO | 30–50% smaller payloads than JSON, and the same API. |
| Session cookie, not JWT | Easy to revoke (logout, expiry), HTTP-only, and works for the Socket.IO handshake automatically. |
| `@node-rs/argon2` | Argon2id with prebuilt binaries for Windows and Linux, with no native build toolchain needed. |
| Mail through SMTP, only for password reset | `nodemailer` and any SMTP account (a free Gmail account is enough for a group of friends), so there is no mail service to subscribe to. Without an account the game runs and only "Forgot password?" is off. Addresses are not verified at registration: an account with an invented address cannot be recovered. |
| A code instead of a link in the mail | The server needs no public address of its own, which a quick tunnel changes on every start, and the mail contains no link that a phishing mail could imitate. |
| ASCII level grids | Easy to read and diff in code review, and quick to author and validate. |
| Data-driven recipes with multiset matching | New dishes are data only. |
| Procedural audio | No asset licensing, tiny download. |
| Rooms in memory | Required by the spec for the first release. One server process is enough for groups of friends. |

## 8. Scaling limits (first release)

A single Node process holds every room. It handles many concurrent 4-player rooms, but rooms are lost on restart, and the game can't scale across several server instances. To scale later, use the Socket.IO Redis adapter and keep each room on one instance ("sticky" routing). This is documented as a future step.
