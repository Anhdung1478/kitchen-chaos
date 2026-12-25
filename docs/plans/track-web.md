# Web Client Plan

**Goal:** Build the browser client of Kitchen Chaos (game-style UI in English and Vietnamese, auth and menus, lobby, exact client-side prediction with reconciliation and interpolation, the 3D kitchen scene with HUD, results, settings, profile and history) on top of the foundation's app shell.
**Owns:** `apps/web/**` except `apps/web/src/audio/**`.
**Spec:** `game-design.md` §2 (controls, targeting prompts), §3 (states and burn warning, for indicators), §7 (order cards, scoring display), §10 (chefs, slot colours), §11 (camera, look, quality), §13 (screens); `architecture.md` §5 (web client layout, fast/slow state, prediction, interpolation), §6 (rendering, model keys); `network-protocol.md` §1 (REST), §2–§4 (socket events, input rules), §5 (prediction, reconciliation, interpolation), §6 (reconnection); `database-schema.md` §2 (`PlayerSettings` shape); `implementation-plan.md` tasks 2.6, 2.7, 3.6, 3.7, client half of 3.8, 4.9, 4.10, UI part of 5.9, 6.4, 6.6, 6.7, 6.8, 7.4.

## Dependencies to install

All of these are already installed (commit 80bf54e, "Add the dependencies for all work tracks"). No task installs anything, edits a `package.json` or touches the lockfile. The tables below record what is available and why. TypeScript is 6.0.3.

`@kc/web` — `dependencies`:

| Package | Version | Why |
|---|---|---|
| `react`, `react-dom` | 19.3.1 | UI. `@react-three/fiber` 9.8.2 requires `>=19 <19.4`, so 19.3.1 fits. |
| `three` | 0.187.0 | 3D. `postprocessing` 6.39.6 requires `>=0.168 <0.188`, so 0.187.0 fits. |
| `@react-three/fiber` | 9.8.2 | React renderer for three. |
| `@react-three/postprocessing` | 3.2.2 | `EffectComposer` and the `N8AO` pass for High quality. It depends on `n8ao` ^2.0.0 (resolves to 2.1.1, maintained, updated 2026-12-05); do not add `n8ao` directly. |
| `postprocessing` | 6.39.6 | Peer of `@react-three/postprocessing`. |
| `zustand` | 5.1.0 | UI state stores. |
| `react-router` | 8.5.4 | Routing, declarative mode (`BrowserRouter`, `Routes`, `Route`, `Navigate`, `Outlet`, `useNavigate`, `MemoryRouter` for tests), all imported from `"react-router"`. |
| `socket.io-client` | 4.8.4 | Realtime connection. |
| `socket.io-msgpack-parser` | 3.0.2 | Same parser as the server (passed as the `parser` option). |
| `@fontsource-variable/baloo-2` | 5.3.1 | Display font, OFL-1.1, bundled by Vite (self-hosted). Has a `vietnamese` subset. |
| `@fontsource-variable/nunito` | 5.3.1 | Body font, OFL-1.1, bundled by Vite. Has a `vietnamese` subset. |
| `@kc/shared`, `@kc/game-content`, `@kc/game-core`, `@kc/game-renderer` | `workspace:*` | Workspace packages. |

`@kc/web` — `devDependencies`:

| Package | Version | Why |
|---|---|---|
| `@types/react` | 19.3.3 | |
| `@types/react-dom` | 19.3.0 | |
| `@types/three` | 0.187.0 | |
| `vitest` | 5.1.2 | |
| `jsdom` | 31.1.0 | Test DOM for components. |
| `@testing-library/react` | 16.3.3 | Peers: React 19, `@testing-library/dom` ^10. |
| `@testing-library/dom` | 10.4.2 | |
| `@testing-library/user-event` | 14.6.15 | |
| `@testing-library/jest-dom` | 8.0.0 | Peer `vitest >=5 <6`; import `@testing-library/jest-dom/vitest`. |

Not used, on purpose: `@react-three/drei` 10.7.9 (its `Text` fetches a font from a CDN by default, and everything else we need is a few lines of our own code); `@react-three/test-renderer` 9.1.1 (it hung in a headless experiment; scene logic is tested through pure functions on plain `three` objects instead). `vite` 8.4.2 and `@vitejs/plugin-react` 6.3.1 are installed.

**Commands** (used by every "Done when"): tests `pnpm exec vitest run --project @kc/web <paths under apps/web>` from the repository root (for example `pnpm exec vitest run --project @kc/web apps/web/src/ui`); types `pnpm --filter @kc/web typecheck`; lint `pnpm lint`. End-to-end runs start the web app in test mode, `pnpm --filter @kc/web exec vite --mode test`, so that `window.__kcDebug` exists. The game server listens on port 122.

## Needs from other tracks

Every name below was checked against the real code or the owning plan at reconciliation time.

| From | Plan and task | Exact names |
|---|---|---|
| Foundation | `m1-foundation.md` (built) | `apps/web/index.html`, `apps/web/src/main.tsx` rendering `<App />` from `apps/web/src/app/App.tsx`, `apps/web/vite.config.ts` (dev proxy for `/api` and `/socket.io` with `ws: true`; the Vitest `test` block), `apps/web/tsconfig.json` (strict, `noUncheckedIndexedAccess`). Placeholders that Task 7 deletes: `src/state/appStore.ts`, `src/state/appStore.test.ts`, `src/net/health.ts`, `src/net/health.test.ts`, `src/scene/HelloScene.tsx`. |
| Shared (built) | `packages/shared/src/protocol/{rest,room,match}.ts`, `constants.ts`, `validation.ts` | REST: `UserDto` (`id`, `username`, `displayName`, `chefId`), `UserResponse`, `RegisterRequest`, `LoginRequest`, `ProfileDto`, `LevelProgressDto`, `ProfileResponse`, `UpdateProfileRequest`, `UpdateProfileResponse`, `SettingsDto`, `SettingsResponse`, `DEFAULT_SETTINGS`, `KEY_ACTIONS`/`KeyAction`, `LANGUAGES`/`Language`, `GRAPHICS_QUALITIES`/`GraphicsQuality`, `MatchHistoryQuery`, `MatchHistoryEntry`, `MatchHistoryResponse`, `ApiError`, `API_ERROR_CODES`. Room: `RoomState`, `RoomPlayer`, `RoomPhase`, `ROOM_PHASES`, `SocketErrorCode`, `SOCKET_ERROR_CODES`, `AckResponse<T>`, `Ack<T>`, `RoomResult`, `RoomResyncResult` (`keyframe?: Snapshot`), `RoomClosed`, `EmptyPayload` (clients emit `{}`). Match: `MatchStart`, `MatchStartPlayer`, `Snapshot`, `PlayerSnap`, `ItemSnap`, `ItemLoc`, `StationSnap`, `OrderSnap`, `EnvSnap`, `GameEvent`, `MatchResult`, `MatchSaved`, `PlayerMatchStats`, `InputMsg`, `IngredientState`, `CookingMethod`, `PLAYER_FLAG`, `DifficultyProfile`, `Stars`. Event maps `ServerToClientEvents`, `ClientToServerEvents`. Constants `TICK_RATE`, `SNAPSHOT_EVERY_TICKS`, `INTERPOLATION_DELAY_MS`, `POSITION_SCALE`, `FACING_STEPS`, `MIN_PLAYERS`, `MAX_PLAYERS`, `ROOM_CODE_LENGTH`, `ROOM_CODE_ALPHABET`. Validators `checkUsername`, `checkEmail`, `checkPassword(password, username)`, `checkDisplayName`, `FIELD_ERROR_CODES`, the `*_MIN_LENGTH`/`*_MAX_LENGTH` limits. |
| Shared / server | ruling "`room:none`" (built) | `RoomServerEvents` gains `"room:none": (payload: EmptyPayload) => void`, sent on connect to a user who holds no room slot. Needed by Task 12. |
| Server | `track-server.md` 8, 9 (auth, profile, settings routes), 13 (room events), 15 (match events), 16 (disconnect and server-driven rejoin, including resending `match:end` and `match:saved` during results), 18 (`match:saved`), 19 (match history), 20 (real engine) | REST routes and socket events exactly as the shared types above. Needed only for manual and end-to-end runs; unit tests use fakes. |
| Content (built) | `packages/game-content/src/index.ts` | `CHEFS`, `getChef`, `getLevel(id)`, `hasLevel`, `listLevels({ includeTest })`, `getRecipe`, `listRecipes`, `getIngredient`, `itemKindOf(def)`, `findTransition`, `TUNING`; model-key functions `ingredientModelKeys(id, state, method)` (most specific first), `cookwareModelKey`, `containerModelKey(id, dirty)`, `equipmentModelKey`, `dishModelKey`, `stationModelKey`, `tileModelKey`, `envModelKey`; types `LevelDef` (`id`, `grid`, `crates`, `menu`, `durationSeconds`, `profiles`, `environment`, `testOnly`), `RecipeDef` (`id`, `container`, `components: { ingredient, state, method? }[]`, `difficulty`, …), `ItemState`, `CookMethod`, `StationType`, `TileType`, `GangplankDef`. `listLevels` reads no `process`; test mode passes `{ includeTest: true }`. |
| Simulation | `track-core.md` (public index `packages/game-core/src/index.ts`, contracts §3.14) | Task 10 (index exists): `loadLevel(def, playerCount): LevelRuntime`, `stationAt`, `isWalkableTile`, `TICK_DT`, `toMoveInput`, `stepMovement(body, input, world, TICK_DT)`, `bodyFromSnap`, `facingVector`, `selectProfile`, types `ChefBody` (`x`, `y`, `vx`, `vy`, `facing` byte 0–255, `dashTicks`, `dashCooldownTicks`), `MoveInput`, `CollisionWorld`, `LevelRuntime`, `StationInstance`. Task 24: `applyEnvSnaps(world, level, snaps, atTick)`. Task 25: `promptFor(input: SnapViewInput): Prompt`, `findTarget`, `componentOf`, `isExactDish`, types `Prompt`, `Target`, `InteractRule`, `PrepKind`, `SnapViewInput`, `Component`, `Dish`. Prompts, targeting and the finished-dish check are never written again in the client. |
| Renderer | `track-renderer.md` "## Public API" (built so far: Tasks 1–2 — keys, palette, `DIMENSIONS`, materials, geometry) | Task 3: `createRendererKit({ quality })` (`kit.registry.create/resolve/has`, `kit.update(dt, camera)`, `kit.setQuality`, `kit.dispose`; blockouts registered for every key). Task 4: `fitGameCamera(camera, bounds, viewport, { margin, hudTop, hudBottom })`, `QUALITY_PRESETS`, `RENDER_SETTINGS`, `createLightingRig(kit, levelId)`, `createIconStage(kit)`. Task 7: `createChef(kit, chefId, { slot })` → `ChefRig` (`root`, `carryAnchor`, `setFacing(yaw)`, `play(gesture)`, `attach(item)`, `update(dt, ChefDriveInput)`), `yawFromGridDirection`. Tasks 11–13: `setCookwareLiquid`, `liquidFor`, `setStackCounts`, `setHeatActive`, `arrangeContents`. Task 14: `buildLevel(kit, LevelLayout)` → `LevelView` (`bounds`, `station(id)`, `stationProxy(id)`, `itemAnchor(id)`, `ringAnchor(id)`, `setGangplank(extension, warning)`). Task 18: `createFxSystem(kit)` (`burst`, `loop`), `fxColorFor`. Task 20: `createTargetHighlight(kit)` (`setTarget`, `setSlot`). Not used, because the web track owns all 2D UI: `createOverlayLayer` (progress rings and "!" are the DOM `ProgressRing`) and `createTextFx` (score pops and the countdown are DOM). |
| Audio | `track-audio.md` "Public API" (Task 1 built: `createAudioEngine` and the types) | `createAudioEngine()`, `AudioEngine` (`unlock()`, `play(name, options)`, `startLoop(name, key, options)`, `stopLoop(key)`, `stopAllLoops()`, `setVolumes({ master, music, sfx })`, `startMusic()`, `stopMusic()`, `setMusicTempo("normal" \| "final")`, `playEvent(event, { localSlot })`), `OneShotName`, `LoopName`, `attachVisibilityHandling` and `mapEvent` (Task 7), `mountSoundBoard` (Task 8). Imported only by `apps/web/src/game/audioBridge.ts` and the dev sound-board screen. |
| E2E owner | master plan 2.8, 3.9, 4.11, 5.10, 7.5 (`tests/e2e/**`, not owned by this track) | Starts the web app with `pnpm --filter @kc/web exec vite --mode test` so `window.__kcDebug` exists, uses the `data-testid` list in "Test hooks", and follows "Rules for end-to-end scripts" there. |

### Assumptions checked at reconciliation

1. **App shell.** As listed in the first row above. Task 7 replaces `App.tsx` and deletes the named placeholders.
2. **Router:** `react-router` 8.5.4 in declarative mode, chosen by this plan.
3. **Coordinates (confirmed, contracts §5.3).** Tile `(tx, ty)` covers `[tx, tx+1) × [ty, ty+1)`, centre `(tx+0.5, ty+0.5)`; `PlayerSnap.x/100` and floor-item `loc.x/100` use the same frame (a floor item's `loc` is its tile centre). Grid `(x, y)` → world `(x, 0, y)`. **Facing is a byte** 0–255 everywhere in game-core and on the wire (`ChefBody.facing`, `PlayerSnap.facing`); angle `θ = f · 2π / 256` from +x towards +y (0 = right, 64 = down). Renderer models face +z at rotation 0, so `rotation.y = π/2 − θ`, which equals `yawFromGridDirection(facingVector(f).x, facingVector(f).y)`. `PlayerSnap.flags` bits are `PLAYER_FLAG` from `@kc/shared`.
4. **Movement input (confirmed, contracts §3.4).** The client sends the raw key vector (`mx`, `my` in {−1, 0, 1}); client prediction and the server both call `toMoveInput` on the same message, so diagonals agree bit-for-bit.
5. **ChefBody (confirmed).** Dash timers are integer ticks (`dashTicks`, `dashCooldownTicks`) and `bodyFromSnap` restores them exactly; the client uses `ChefBody` itself, with no web body type.
6. **Delta semantics (confirmed, contracts §4.1–§4.3).** Every `ItemSnap` and `StationSnap` is the entity's complete state (an absent optional field means none / 0 / false). `orders` and `env`, when present, are whole lists. A keyframe clears the item table first. A `removedItems` id the client does not know is ignored. `Snapshot.players` carries **present** players only (a player removed from the match is absent).
7. **Renderer API:** the real "Public API" of `track-renderer.md`, listed in the table above. Surface heights come from the renderer (`LevelView.itemAnchor`, `DIMENSIONS`), not from web constants.
8. **Audio API:** the real "Public API" of `track-audio.md`, listed in the table above.
9. **Key bindings (confirmed, ruling).** `SettingsDto.keyBindings` is `Partial<Record<KeyAction, string[]>>` with one or two `KeyboardEvent.code` values per action, stored sparse; the action list is the shared `KEY_ACTIONS`: `moveUp`, `moveDown`, `moveLeft`, `moveRight`, `interact`, `prepare`, `dash`, `throw`, `settings`.
10. **Field error codes** are the shared `FIELD_ERROR_CODES`: `required`, `invalid`, `too_short`, `too_long`, `invalid_chars`, `invalid_format`, `same_as_username`, `too_common`. REST `409` maps `username_taken` to the username field and `email_taken` to the email field.
11. **DTO shapes** are the shared types in the table above (`MatchHistoryEntry`, not a "match summary"; `MatchSaved { matchId, personalBests }`; `MatchResult.players[]` is `{ userId, slot, stats }`, so names and chefs come from the room).
12. **Test level in the browser.** In test mode the client calls `listLevels({ includeTest: true })`.
13. **Prompts and targeting** come from game-core's `promptFor` (contracts §3.9, O-22), which runs the server's own rules table on snapshot data.

### New ids

These i18n key patterns exist in the catalogues or are added by the task named: `equipment.<id>`, `stateAdj.<state>`, `ingredientAs.<id>.<state>` and `ingredientAs.<id>.<state>-<method>`, `levelBlurb.<levelId>`, `bindings.<KeyAction>` (Task 8 renames `bindings.openSettings` to `bindings.settings`), `fieldError.<FieldErrorCode>`, `error.<code>` for every socket and REST code plus `network`, `timeout`, `unknown`, `offline`; `prompt.<InteractRule kind>` plus `prompt.chop`, `prompt.wash`, `prompt.spray` and `prompt.empty` (Task 18). Quality ids: `low`, `medium`, `high`. `recipeSubtitle.*` is removed by Task 21 (dish names follow the ruling, no subtitles).

## Global Constraints

- Change only `apps/web/**`, never `apps/web/src/audio/**`. Never run `pnpm add` / `pnpm install`, never edit any `package.json`, the lockfile or root configuration.
- TypeScript `strict` with `noUncheckedIndexedAccess`, no `any`, named exports only (config files excepted). ES modules.
- **Fast and slow state are separate.** Zustand stores hold only what the UI shows and change at most a few times per second (score, combo, whole timer seconds, orders list, room, phase, connection status). Per-frame values (positions, facing, interpolated poses, progress-ring fill, order-bar width) are written to `three` objects or DOM nodes through refs inside one `useFrame` pass or the frame bus. They never go through React state, props or Zustand.
- **Pure modules stay pure.** Everything in `apps/web/src/game/` except `runtime.ts`, `matchController.ts`, `audioBridge.ts` and `debugHook.ts` imports no React, no `socket.io-client`, no `three`, no `@kc/game-renderer`, no DOM globals (the input sampler and `fullscreen.ts` take their targets as parameters). They are unit-tested with plain Vitest.
- **Import boundaries.** `apps/web/src/net/protocol.ts` is the only file that imports protocol **types and schemas** from `@kc/shared` (it re-exports them; each task that needs a new wire name adds it there). Constants and field validators (`TICK_RATE`, `MIN_PLAYERS`, `checkUsername`, the length limits, …) may be imported from `@kc/shared` directly. `@kc/game-renderer` is imported only under `apps/web/src/scene/`. `../audio` is imported only by `game/audioBridge.ts` and `screens/dev/SoundBoardScreen.tsx` (Task 28). Movement code from `@kc/game-core` only in `game/coreAdapter.ts`; other game-core helpers (`promptFor`, `isExactDish`, `componentOf`, `loadLevel`, `selectProfile`) may be imported where they are used.
- **Rules are never written twice.** Targeting, the E/Space prompt rules and the finished-dish check come from game-core (`promptFor`, `findTarget`, `isExactDish`, `componentOf`); movement from `stepMovement`/`toMoveInput`; dynamic tiles from `applyEnvSnaps`.
- Prediction uses exactly one fixed `TICK_DT` step per input message, the same `toMoveInput` + `stepMovement` as the server, and replays from the server's own-slot state on every snapshot. One correction threshold: 0.05 tiles.
- All visible text goes through `useT()` / `t()`; no literal UI strings in components except the brand name "Kitchen Chaos", numbers, and key symbols. Every key exists in both `en.ts` and `vi.ts` (enforced by types and the parity test). Dish names are `recipe.<id>`, which follow the owner's ruling (English UI: Phở beef, Bánh mì egg, Carrot fried rice, Special ramen, Fresh spring rolls, Curry rice; Vietnamese UI: Phở bò, Bánh mì trứng, Cơm chiên cà rốt, Mì ramen đặc biệt, Gỏi cuốn, Cơm cà ri). No subtitles.
- Styling uses CSS Modules (`<Component>.module.css`) and the `--kc-*` tokens from the "UI design system" section by name. No raw hex colours outside `ui/tokens.css` and `ui/theme.ts`. Class names are joined with `cx` from `ui/cx.ts`.
- No runtime requests to third-party hosts (fonts, icons and models are bundled or generated).
- Every interactive element carries its `data-testid` from the "Test hooks" list.
- Disabled controls use `aria-disabled="true"` and ignore activation (Task 4 as built), not the native `disabled` attribute. Tests assert `toHaveAttribute("aria-disabled", "true")`, never `toBeDisabled()`. `TextField` inputs are the exception: they use native `disabled`.
- Zustand v5: a selector that builds a new object or array must be wrapped in `useShallow` (from `zustand/react/shallow`), or it re-renders forever.
- Canvas: `<Canvas shadows="percentage">` with `gl` from the renderer's `RENDER_SETTINGS` (tone mapping, exposure, colour space). Never `shadows` / `shadows="soft"`: three r187 removed `PCFSoftShadowMap` and logs a warning every frame it is requested. The camera is framed with the renderer's `fitGameCamera`. One `RendererKit` per canvas; `kit.update(dt, camera)` once per frame; `kit.dispose()` on unmount. N8AO is mounted only at High quality.
- Tests: Vitest with `jsdom`, Testing Library for components, colocated `<name>.test.ts(x)`. WebGL does not exist in tests, so scene code puts its logic in plain functions that take `three` objects (which work without WebGL; a real `createRendererKit()` with its blockout models also works headless) and the R3F components stay thin. Test output must be clean: no warnings, no `act` warnings.
- Each task ends with one commit of only its own files, committed with `git commit ... -- <paths>`; Commit messages carry no trailer. Never push.
- Each task is done only when its own tests, `pnpm --filter @kc/web typecheck` and `pnpm lint` pass.

## Task order and parallelism

Status at reconciliation: Tasks 1, 2, 3, 4 and 6 are built (3 and 4 were in review or a fix round). "Other tracks" names the task of another track that must be complete first.

| Task | Depends on (web) | Other tracks | Can start |
|---|---|---|---|
| 5 | 3, 4 | — | now (once the reviews of 3 and 4 close) |
| 7 | 3, 5, 6 | — (server 8 for the manual check) | after 5 |
| 8 | 6 | — | now |
| 10 | — | — | now |
| 11 | 6 | — | now |
| 9 | 8, 11 | core 10 | waits for core Task 10 |
| 12 | 6, 7, 11 | `room:none` in `@kc/shared` (cross-track need); server 13, 16 for manual runs | after 7 and the shared change |
| 13 | 8, 9, 10, 11, 12 | core 10; audio 1 (built), audio 7 | after 9, 12 and audio Task 7 |
| 14 | 5, 7, 12 | core 10 | after 12 |
| 15 | 5, 13 | renderer 3, 4 | after 13 and renderer Task 4 |
| 16 | 11, 15 | core 25 | after 15 and core Task 25 |
| 17 | 15, 16 | renderer 7, 13, 14, 18 | after renderer Tasks 14 and 18 |
| 18 | 15, 16 | core 25; renderer 20 | after core Task 25 and renderer Task 20 |
| 19 | 5, 13, 15 | — | after 15 |
| 20 | 5, 12, 13 | server 16, 18 for manual runs | after 13 |
| 21 | 14, 17, 19 | renderer 4, 13 | after 17 |
| 22 | 6, 17 | renderer 4 | after 17 |
| 23 | 5, 6, 7, 8, 13, 19 | — | after 19 |
| 24 | 7, 8, 21 | — | after 21 |
| 25 | 6, 7, 14, 21 | server 19 for manual runs | after 21 |
| 26 | all | — | last |
| 27 | 9, 13 | core 24 | waits for core Task 24 |
| 28 | 7, 13 | audio 8 | after audio Task 8 |

Difficulty: hard = 8, 9, 10, 11, 12, 13, 15, 17, 18; medium = 2, 4, 5, 6, 7, 14, 16, 19, 20, 21, 22, 23, 24, 25, 26, 27; easy = 1, 3, 28.

## UI design system

The site must feel like a game's menu, not a dashboard: warm cream "paper" panels with chunky outlines and a solid drop edge, food-coloured buttons that squash when pressed and bounce back, a round display font, and small food icons everywhere. Every later task uses these tokens **by name**. They live in `apps/web/src/ui/tokens.css` as CSS custom properties on `:root`, and the few that 3D or canvas code needs are mirrored in `apps/web/src/ui/theme.ts` (a test keeps the two equal).

### Colour tokens

The values are the design refresh's (Direction A, `docs/design-review.md` §8). Contrast ratios were computed with the WCAG formula. Body text needs at least 4.5:1, large text (≥ 24 px, or ≥ 18.66 px bold; every button label is) at least 3:1.

| Token | Hex | Use | Contrast |
|---|---|---|---|
| `--kc-cream-50` | `#FFF6E5` | App background ("rice paper") | — |
| `--kc-cream-100` | `#F7E8CE` | Panel face | — |
| `--kc-cream-200` | `#EDD6B3` | Sunken wells, inactive tabs, input fill | — |
| `--kc-cream-300` | `#D9BA8C` | Panel borders, panel drop edge, dividers | — |
| `--kc-ink-800` | `#2E1F16` | Primary text, outlines of buttons, cards and key caps | 14.78 on cream-50, 13.14 on cream-100, 11.23 on cream-200 |
| `--kc-ink-600` | `#664A37` | Secondary text, hints, captions | 6.69 on cream-100, 5.72 on cream-200 |
| `--kc-white` | `#FFFFFF` | Text on dark buttons | — |
| `--kc-tomato-400` | `#EC6450` | Decoration, logo, glows (never behind text) | — |
| `--kc-tomato-500` | `#DC4B39` | Primary button hover face | white 4.11 (large text) |
| `--kc-tomato-600` | `#C93B2B` | Primary button face | white 5.07 |
| `--kc-tomato-800` | `#8A2318` | Primary button drop edge | — |
| `--kc-basil-600` | `#2C7A42` | Secondary button face, success | white 5.29 |
| `--kc-basil-500` | `#358C4E` | Secondary hover face | white 4.19 (large text) |
| `--kc-basil-800` | `#1B522A` | Secondary drop edge; success text on cream | — |
| `--kc-basil-200` | `#CDE6BE` | Success tint behind ink text | ink 11.83 |
| `--kc-yolk-400` | `#F4B92A` | Accent button face, warning, personal-best badge | ink 8.93 |
| `--kc-yolk-700` | `#BD8300` | Accent drop edge | — |
| `--kc-yolk-200` | `#FCE6A8` | Warning tint behind ink text | ink 12.86 |
| `--kc-blueberry-600` | `#2D5FC4` | Focus ring, links, info | 5.52 on cream-50; white 5.92 |
| `--kc-chili-700` | `#B3261E` | Error text, danger button face | 6.09 on cream-50; white 6.54 |
| `--kc-chili-900` | `#7A1812` | Danger drop edge | — |
| `--kc-chili-200` | `#FBD3CC` | Error tint behind ink text | ink 11.55 |
| `--kc-slot-coral` | `#FF7A66` | Slot 0 colour (ring, name tag, slot stripe) | ink 6.22 |
| `--kc-slot-sky` | `#4DB2F0` | Slot 1 | ink 6.76 |
| `--kc-slot-lime` | `#9ED24A` | Slot 2 | ink 8.89 |
| `--kc-slot-sun` | `#FFC933` | Slot 3 | ink 10.31 |
| `--kc-timer-ok` | `#5DB85C` | Order bar while more than ⅔ of the time is left (tip 12) | — |
| `--kc-timer-warn` | `#F4B92A` | Order bar between ⅔ and ⅓ (tip 8) | — |
| `--kc-timer-danger` | `#E0402F` | Order bar at ⅓ or less (tip 4) | — |
| `--kc-disabled-bg` | `#D9CBB6` | Disabled button face | — |
| `--kc-disabled-ink` | `#5C4838` | Disabled button text | 5.40 on disabled-bg |
| `--kc-disabled-edge` | `#BBA88E` | Disabled button drop edge | — |
| `--kc-scrim` | `rgba(46, 31, 22, 0.55)` | Behind modals | — |
| `--kc-scrim-hud` | `rgba(46, 31, 22, 0.34)` | Behind the in-match overlay, so the game stays visible | — |
| `--kc-backdrop-tile` | `rgba(247, 232, 206, 0.52)` | The page checker's darker tile (cream-100) | — |
| `--kc-backdrop-edge` | `rgba(138, 92, 54, 0.14)` | The warm vignette at the page's edges | — |

Chef colours (fallback portraits, chef picker swatches), in `theme.ts` as `CHEF_COLORS` and in CSS as `--kc-chef-<id>`: tomato `#E2483B`, basil `#4FA34A`, blueberry `#4C6FD8`, mango `#F4B728`, taro `#9A6BC9`, peach `#F59A62`.

Map colours (blockout scene and the lobby mini-map), in `theme.ts` as `MAP_COLORS` and in CSS as `--kc-map-<type>`: floor `#F3E6CC`, wall `#8B5E3C`, water `#4FA9D6`, gangplank `#B07B48`, counter `#C99A63`, crate `#A8743F`, board `#E8C690`, stove `#5B5F66`, grill `#3D3A3A`, sink `#7FB8D8`, plate-stack `#F4F1EA`, bowl-stack `#EFE6D6`, dirty-return `#9C8E7A`, serving-window `#E2483B`, trash `#6B7A5A`. The lobby mini-map overrides some of them per level (`LEVEL_MAP_THEMES` in `theme.ts`).

Page background: `--kc-cream-50` with a CSS-only kitchen-tile pattern: a 48 px checker of `--kc-cream-50` and `--kc-backdrop-tile` (two `linear-gradient`s) under a radial vignette in `--kc-backdrop-edge`, no image files.

### Type

Fonts (both OFL-1.1, bundled from npm by Vite, Vietnamese subsets included, no third-party requests):

- `--kc-font-display: "Baloo 2 Variable", "Nunito Variable", system-ui, "Segoe UI", sans-serif` — titles, buttons, numbers, badges.
- `--kc-font-body: "Nunito Variable", system-ui, "Segoe UI", Roboto, sans-serif` — everything else.

| Token | Size / line height | Weight | Font | Use |
|---|---|---|---|---|
| `--kc-text-countdown` | 160 px / 1 | 800 | display | 3-2-1-COOK! |
| `--kc-text-hero` | 72 px / 1.05 | 800 | display | Logo, results score |
| `--kc-text-display` | 48 px / 1.1 | 800 | display | Screen titles |
| `--kc-text-h1` | 34 px / 1.15 | 800 | display | Panel titles, HUD timer |
| `--kc-text-h2` | 26 px / 1.2 | 700 | display | Section titles, HUD score |
| `--kc-text-h3` | 20 px / 1.25 | 700 | display | Button labels (md, lg), card titles |
| `--kc-text-body-lg` | 18 px / 1.45 | 600 | body | Lead text, menu descriptions |
| `--kc-text-body` | 16 px / 1.5 | 600 | body | Default |
| `--kc-text-small` | 14 px / 1.4 | 700 | body | Hints, captions, field errors |
| `--kc-text-micro` | 12 px / 1.3 | 800 | body | Badges; uppercase in English only, letter-spacing 0.06em |

Rules: no display text with line height below 1.05 except the countdown (Vietnamese stacks marks such as "Ể", "Ỗ"); numbers in the HUD use `font-variant-numeric: tabular-nums` and a fixed `min-width` so they don't jitter; `text-transform: uppercase` is applied only when `html[lang="en"]` (Vietnamese capitals with marks get crowded). When the viewport is 800 px tall or less, `--kc-text-display` becomes 40 px and `--kc-text-hero` 60 px.

### Spacing, radius, borders, layers

- Spacing: `--kc-space-1` 4 px, `--kc-space-2` 8, `--kc-space-3` 12, `--kc-space-4` 16, `--kc-space-5` 24, `--kc-space-6` 32, `--kc-space-7` 48, `--kc-space-8` 64.
- Radius: `--kc-radius-sm` 10 px (badges, key caps), `--kc-radius-md` 16 (buttons, inputs, cards), `--kc-radius-lg` 24 (panels), `--kc-radius-xl` 32 (modals, hero panels), `--kc-radius-pill` 999 px.
- Borders: `--kc-outline: 3px solid var(--kc-ink-800)` (buttons, key caps, order cards, player slots); `--kc-panel-border: 3px solid var(--kc-cream-300)` (panels); `--kc-card-border: 2px solid var(--kc-cream-300)` (quiet cards, the HUD panel).
- Widths: `--kc-w-narrow` 440 px (auth), `--kc-w-medium` 760 px (settings, how-to), `--kc-w-wide` 1180 px (lobby, profile).
- HUD safe area (used by the camera fit): `--kc-hud-top` 152 px, `--kc-hud-bottom` 24 px, `--kc-hud-side` 24 px (the normal layout; the match HUD takes its live numbers from `ui/hudLayout.ts`, see Task 19, and the small layout is 94 / 12 / 12). **(As built, Milestone 4:** the original fixed 148 px band was replaced by one layout module, `apps/web/src/ui/hudLayout.ts`.) *History: the UI rework replaced this; order cards now show raw ingredients with step signs, and the HUD scales continuously with the window (`apps/web/src/ui/hudLayout.ts`).*
- Layers: `--kc-z-scene` 0, `--kc-z-world-labels` 5, `--kc-z-hud` 10, `--kc-z-overlay` 50, `--kc-z-modal` 60, `--kc-z-toast` 70.

### Shadows

- `--kc-shadow-edge-sm: 0 3px 0 var(--kc-cream-300)` and `--kc-shadow-edge-md: 0 6px 0 var(--kc-ink-800)` — the solid "3D" drop edge (**as built, Milestone 6:** the colours are fixed in the token, because a root token cannot see a `--kc-edge` that a component sets; Button and IconButton still set `--kc-edge` locally for their own shadows; `cssVars.test.ts` fails on a dangling custom property).
- `--kc-shadow-panel: 0 7px 0 var(--kc-cream-300), 0 18px 34px rgba(46, 31, 22, 0.16)`; `--kc-shadow-card: 0 3px 0 var(--kc-cream-300), 0 6px 14px rgba(46, 31, 22, 0.08)`; `--kc-shadow-sheen: inset 0 2px 0 rgba(255, 255, 255, 0.55)` — the light top edge of a cream panel.
- `--kc-shadow-float: 0 10px 24px rgba(46, 31, 22, 0.24)` — toasts, HUD clusters over the scene; `--kc-shadow-prompt: 0 2px 8px rgba(46, 31, 22, 0.14)` — the action prompt.
- `--kc-shadow-inset: inset 0 2px 4px rgba(46, 31, 22, 0.09)` — sunken wells, inputs, slider tracks.
- `--kc-ring-focus: 0 0 0 3px var(--kc-cream-50), 0 0 0 6px var(--kc-blueberry-600)` — every `:focus-visible`.

### Motion

- Durations: `--kc-dur-instant` 80 ms, `--kc-dur-fast` 140 ms, `--kc-dur-base` 220 ms, `--kc-dur-slow` 360 ms, `--kc-dur-pop` 480 ms.
- Easings: `--kc-ease-out: cubic-bezier(0.22, 1, 0.36, 1)`, `--kc-ease-in: cubic-bezier(0.5, 0, 0.75, 0)`, `--kc-ease-bounce: cubic-bezier(0.34, 1.56, 0.64, 1)`.
- Keyframes in `global.css`: `kc-pop` (scale 0.6 → 1.08 → 0.97 → 1, opacity 0 → 1, `--kc-dur-pop`), `kc-wiggle` (rotate −3° → 3° → 0, 300 ms), `kc-flash-red` (background to `--kc-chili-200` and back, 400 ms), `kc-pulse` (scale 1 → 1.06 → 1, 900 ms infinite), `kc-rise-fade` (translateY 0 → −40 px, opacity 1 → 0, 900 ms; score pops).
- **Button press bounce:** hover lifts `translateY(-2px)`, edge `6px → 8px`, over `--kc-dur-fast` `--kc-ease-out`. Press (`:active` or `data-pressed`) sinks `translateY(4px) scale(0.98)`, edge `→ 2px`, over `--kc-dur-instant` `--kc-ease-in`. Release returns to rest over `--kc-dur-slow` with `--kc-ease-bounce`, which overshoots, so the button visibly springs back.
- Screen transitions: the incoming screen fades in and rises 12 px over `--kc-dur-base` `--kc-ease-out`. Modals scale from 0.9 with `--kc-ease-bounce` over `--kc-dur-slow`.
- `prefers-reduced-motion: reduce`: all transforms and keyframes are off, durations become 1 ms, and only opacity changes remain (the countdown still shows each number). **(As built, Milestone 4:** the global rule in `ui/global.css` stops animations and transitions only; there is no blanket `transform: none`, because static transforms such as centring and the world-anchored labels are layout. Components whose transform moves on hover or press switch it off in their own rule.)

### Components

All live in `apps/web/src/ui/`, one `.tsx` plus one `.module.css` each. Every component forwards `data-testid` and `className`.

| Component | Variants | States and behaviour |
|---|---|---|
| `Panel` | `cream` (default: `--kc-cream-100`, `--kc-panel-border`, `--kc-radius-lg`, `--kc-shadow-panel`), `well` (`--kc-cream-200`, `--kc-shadow-inset`, no edge), `hud` (`--kc-cream-100` at 92% opacity, `--kc-shadow-float`, `--kc-radius-md`); optional `title` shown as a ribbon (a `--kc-tomato-600` pill with white `--kc-text-h3`, overlapping the top border); `padding` `sm`/`md`/`lg` = `--kc-space-3`/`--kc-space-5`/`--kc-space-6` | Static. |
| `Button` | `primary` (tomato-600 face, white text, edge tomato-800), `secondary` (basil-600, white, basil-800), `accent` (yolk-400, ink text, yolk-700), `ghost` (cream-100, ink text, edge cream-300), `danger` (chili-700, white, chili-900); sizes `sm` 36 px / `--kc-text-small`, `md` 48 px / `--kc-text-h3`, `lg` 64 px / `--kc-text-h2`; optional leading icon; `block` makes it full width | rest, hover, pressed (the bounce above), `:focus-visible` (`--kc-ring-focus`), disabled (opacity 0.5, `saturate(0.4)`, no movement, `aria-disabled`), loading (label kept for width, a 3-dot bouncing loader over it, `aria-busy="true"`, clicks ignored). Calls `uiClick()` from the audio bridge on press. |
| `IconButton` | `ghost` (default) and `primary`; sizes `md` 44 px, `lg` 56 px; round | Same states as `Button`; `label` is required and becomes `aria-label` and `title`. |
| `TextField` | `text`, `password` (with a reveal `IconButton`), `code` (6 characters, `--kc-font-display` `--kc-text-h2`, letter-spacing 0.3em, upper-cases input and drops characters outside `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`) | Label above (`--kc-text-small`), 48 px input (`--kc-cream-200` fill, 3px `--kc-cream-300` border, `--kc-radius-md`); focus: border `--kc-blueberry-600` + `--kc-ring-focus`; error: border `--kc-chili-700`, message below in `--kc-chili-700` with an icon, `aria-invalid`, `aria-describedby`; hint text in `--kc-ink-600`; disabled. |
| `Toggle` | — | 56×32 pill; off: `--kc-cream-300` track; on: `--kc-basil-600` track; the knob slides with `--kc-ease-bounce`; `role="switch"`, `aria-checked`, Space/Enter toggle; focus ring; disabled. |
| `Slider` | — | 0–100 in steps of 5; 12 px track with `--kc-shadow-inset`, `--kc-tomato-600` fill, 28 px knob with `--kc-outline` and `--kc-shadow-edge-sm`; value shown as `NN%` to the right; arrow keys ±5, PageUp/PageDown ±20, Home/End; `role="slider"` with `aria-valuenow`; dragging; focus ring; disabled. |
| `Tabs` | — | Row of pill tabs in a `well`; the active tab is raised (`--kc-cream-50`, `--kc-shadow-edge-sm`); `role="tablist"`/`tab`/`tabpanel`, Left/Right/Home/End move and activate. |
| `Toast` (+ `ToastHost`, `useToasts`) | `info` (blueberry stripe), `success` (basil), `warning` (yolk), `error` (chili) | Top centre (during a countdown or match, below the HUD band: `hudLayoutFor(viewport).band` + 8 px), at most 3 stacked; enters with `kc-pop`; auto-dismiss after 4 s (errors 6 s); close button; `role="status"` (errors `role="alert"`). |
| `Modal` | `dialog` (scrim `--kc-scrim`, centred `Panel` with `--kc-radius-xl`) and `hudOverlay` (scrim `--kc-scrim-hud`, panel aligned centre, the scene stays visible behind) | Opens with the bounce; focus moves to the first focusable element and is trapped; Escape closes unless `closeOnEscape={false}` (used while a key is being captured); focus returns to the opener; `aria-modal`, `aria-labelledby`. |
| `PlayerSlot` | `lobby` (tall card) and `compact` (results row) | empty (dashed `--kc-cream-300` border, "waiting" text, a slowly bobbing chef silhouette), filled (slot colour stripe on top, `ChefPortrait`, display name), you (thicker `--kc-outline` and a "You" badge), ready (a green check stamp that pops in), not ready, host (crown icon), disconnected (greyed with `grayscale(1)`, wifi-off icon). Exposes `data-state`, `data-ready`, `data-host`, `data-connected`, `data-you`. |
| `OrderCard` | `hud` (152×136 px) | Small dish picture (34 px) and dish name (up to two lines; the longest English and Vietnamese names fit), then the ingredients, which are what tells variants apart: cells from `componentRow(n)` in `ui/hudLayout.ts` (32 px with a 3 px gap for up to 4, 26 px with 2 px for 5), and under each cell, never over it, its badges: knife for chopped, flame for cooked, plus a method mini-icon (pot = boil, pan = fry, grill bars = grill, steamer = steam); then a 10 px timer bar whose fill and colour (`--kc-timer-ok`/`-warn`/`-danger`) are written per frame through a ref. The accessible name is the dish and its ingredients ("Egg rice: Cooked Rice, Fried Egg"). Five cards fit at 1280×720 and at 640×360. In the small layout each ingredient shows one bigger badge (24 px): the method, or the knife. The visible dish and ingredient names are hidden from screen readers, which get the card's label and then the badges. States: new (drops in with `kc-pop`), urgent (≤ ⅓ left: `kc-pulse` on the bar), served (basil flash, then rises and fades), expired (`kc-flash-red` + `kc-wiggle`, then shrinks). *History: the UI rework replaced this; order cards now show raw ingredients with step signs, and the HUD scales continuously with the window (`apps/web/src/ui/hudLayout.ts`).* |
| `StarRating` | sizes `sm` 18 px, `md` 32 px, `lg` 64 px | 3 stars, filled `--kc-yolk-400` with ink outline, empty `--kc-cream-300`; optional `reveal` animates each star in with `kc-pop` 300 ms apart; `aria-label` "N of 3 stars"; optional threshold caption under each star. |
| `KeyCap` | `default`, `small` (in prompts and hints: 24 px tall) | Keyboard-cap look: `--kc-cream-50` face, `--kc-outline`, `--kc-shadow-edge-sm` in `--kc-cream-300`, `--kc-font-display`; states: capturing (dashed outline, "…", `kc-pulse`), conflict (`--kc-chili-700` outline), empty ("—"); as a button it has the hover and press bounce. |
| `ProgressRing` | `progress` (`--kc-basil-600` arc), `burn` (`--kc-chili-700` arc), `warning` (burn arc plus a "!" in the centre, flashing at 2 Hz), `done` (full ring with a check, fades after 0.6 s); sizes 32 and 44 px | SVG with a cream disc behind it; the fill is set through `setRingValue(el, 0..1)` (writes `stroke-dashoffset`), so per-frame updates do not re-render. |
| `Badge` | `neutral`, `success`, `warning`, `danger`, `slot` (background = a slot colour), `personalBest` (`--kc-yolk-400` with a star and a shine sweep) | `--kc-text-micro`, pill, `--kc-radius-pill`. |

Also in `ui/`: `icons.tsx` (inline SVG icons drawn for this project, 24×24 viewBox, `currentColor`: knife, flame, pot, pan, grill, steamer, plate, bowl, star, crown, copy, gear, check, cross, wifi, wifi-off, back, door (leave), trophy, clock, sound, image, keyboard, globe, fullscreen), `ChefPortrait` (the picture of the chef's model once loaded, otherwise a circle in the chef's colour with a hat silhouette), `ScreenFrame` (screen layout: back button, title, content), `LanguageSwitch` (EN | VI pill).

### Screen layouts (game-design §13)

**Target: PC browsers only (owner decision, 2026-12-17).** No phone, tablet or touch layout is planned or tested; small desktop windows, down to 640×360, remain supported as a PC case. Macs and the Safari browser are not supported and not tested for now (nobody in the owner's group plays on a Mac); the game is built and tested in Chromium only (the real-browser passes and the end-to-end suite run in Chromium), and Firefox and Edge were not tested. Support is deferred: it is to be added later, if it is needed (when someone in the group plays on a Mac).

All screens are centred on the tiled background and work at 1280×720 without scrolling, except History, which scrolls inside its panel.

- **Login / Register:** the "Kitchen Chaos" logo (`--kc-text-hero`, tomato-600 with an ink `--kc-shadow-edge-md`-style text shadow) above a `--kc-w-narrow` `Panel` with a ribbon title. Fields stacked, errors inline under each field, a form-level error above the submit button, the `lg` primary submit, and a link line to the other form. `LanguageSwitch` top-right.
- **Main menu:** logo top-left, greeting ("Hi, Lan!") with the player's `ChefPortrait` top-right next to `LanguageSwitch`. Centre: a "Play" `Panel` with a big `Create room` primary button and a `Join room` row (code `TextField` + secondary `Join`). Below it, four `ghost` `lg` buttons in a 2×2 grid: Profile, Match history, How to play, Settings. `Log out` is a small ghost button bottom-right. The "Your room has closed" notice is a `warning` toast.
- **Lobby:** a header row with the room code chip (big code, copy `IconButton`) and `Leave room` ghost on the right. Then four `PlayerSlot`s in one row (`--kc-w-wide`). Below, two columns: left, "Choose your chef" (a 3×2 grid of chef cards) and the big ready toggle button; right, the map picker (3 level cards with a mini-map, name and blurb; read-only for non-hosts, whose "The host picks the kitchen" note sits in the gap above the panel and takes no row; the mini-maps are smaller, and in a short window the menu rows have no gap and the frame padding is 4 px, so host and guest pages both fit 1280×720 without scrolling and the difficulty panel for the current player count. Footer: `Start cooking!` (primary `lg`, host only) with a hint line when it is disabled; non-hosts see "Waiting for the host to start…".
  - Milestone 11: the kitchen list is the stage picker (`screens/lobby/LevelPicker.tsx`). Each chapter is a tab ("1. Starter Kitchen", the player's stars out of 3 per stage, or a lock when none of its stages is open); below it that chapter's stages, up to seven in one row: number, name, the player's own best stars and the mini-map. A locked stage shows a lock and what opens it ("Win 1-2 first") in place of the map; arrow keys reach it, neither mouse nor keyboard picks it, and its name says "Locked". The chosen stage's chapter is in front, also after somebody else's choice; everybody may look through the chapters, only the host picks. Stars are always the player's own (`GET /api/profile`; left out until they are known), locks follow `RoomState.openStages`; in a group a line under the stage cards says so. Levels outside the chapters (the test kitchen in test mode, an id this client does not know) are in the tab "Other kitchens". At 1280×720, "With N chefs" shares the line of the stage's name and the menu rows are 28 px, so four chefs and seven stages fit without a page scrollbar.
  - Milestone 11: on `room:levelChanged` everybody gets an `info` toast (`lobby.levelMoved`), wherever they are.
  - Milestone 10: the star targets sit under the kitchen's numbers, and the other column is the menu (4 to 6 dishes), each row with the dish picture, name, its ingredient pictures (22 px) and difficulty; a screen reader reads the name, the ingredient names (visually hidden text) and the difficulty. The ingredient and difficulty columns have fixed widths. No page scrollbar at 1280×720 for 2 and 4 chefs.
- **Game (HUD):** the canvas fills the window. Top-left to top-centre: the order queue (cards side by side, newest on the right, up to 5 fit at 1280 px). Top-right cluster in a `hud` `Panel`: the timer (`--kc-text-h1`, turns `--kc-chili-700` and pulses in the last 30 s), score (`--kc-text-h2`) with a combo chip (`×2` etc., `accent` badge that pops when it rises), the connection badge, and the settings gear. In the world: name tags in the slot colour above each chef, the target outline, the action prompt (key caps + text) above the target, progress rings above stations, stack counts on plate and bowl stacks, speech bubbles ("Nobody ordered that!"), and "+points" pops. Bottom-left for the first 20 s: a controls strip of `KeyCap`s with labels. The countdown fills the centre. The Reconnecting overlay is a `dialog` `Modal` without a close button.
- **Results:** a centred `Panel` (`--kc-radius-xl`) with the level ribbon; a headline that depends on the stars; the team score counting up from 0 over 800 ms (`--kc-text-hero`); `StarRating lg` with each threshold under its star; a 2×2 stat grid (orders served, missed, tips, best combo); the personal-best badge; the saving status line; a row of compact `PlayerSlot`s with each player's served / chopped / cooked / washed counts (**as built, Milestone 5:** a team table with a Cooked column, two equal columns from 900 px wide and stacked below, scrolling inside its card, with a sticky action bar; the name column takes the remaining width, a long name wraps onto a second line before it is cut, and the four stat columns are as narrow as their headings; while rows are hidden below, a fade over the bottom edge of the table says so, set from the real sizes by `scrollCue.ts` and gone when every row shows). Footer: `Play again` (primary) and `Back to lobby` (ghost) for the host; others see "Waiting for the host…" and a `Leave room` ghost.
  - Milestone 11: the stage's number and name, then "Stage won!" (1 star or more) or "Not yet: 1 star needs X points", with the line for the stars under it; a match of one player has wording for one chef ("Great cooking!", "Your score"). `match:saved` adds what opened for this player. After a win the host has `Next stage` beside `Play again`: it goes back to the lobby and chooses the next stage there, so everybody sees the menu and gets ready. It is off until `RoomState.openStages` holds that stage, and gone when the server would refuse it. While the result cannot be saved, the saving line says that nothing opens. After the last stage a closing line stands in its place. When a new host moved the room to another stage, `Play again` reads "Play stage 1-1".
- **Profile:** two columns in `--kc-w-wide`. Left card: big `ChefPortrait`, `@username`, the display-name field with Save, and the chef picker. Right: three stat tiles (matches played, best score, total stars), a "Kitchens" list (one row per level: name, best score, `StarRating sm`, matches played), and "Recent matches" (5 rows) with "See all".
  - Milestone 11: total stars are shown out of 3 per stage; the list is "Stages", grouped by chapter with the chapter's stars, and its heading line says how far the player is ("Stage 2-3 · 7 of 45 stars"). The main menu shows the same line under the greeting. Both count what was won: an account with every stage open is no exception (`campaign/progress.ts`).
- **Match history:** a `Panel` with a table (date, stage number and name (the name alone outside the campaign, the id when it is unknown), chefs as small portraits, score, stars, served / missed, a personal-best badge), scrolling inside the panel, and `Load more` at the bottom; an empty state with a cheerful line.
- **Settings:** `ScreenFrame` with a `--kc-w-medium` `Panel` and `Tabs`: Sound (three sliders), Graphics (three quality choice cards with a one-line description each, plus a Fullscreen toggle), Controls (a bindings table: action, primary `KeyCap`, alternative `KeyCap`, "Reset to defaults"), Language (two big choice cards: English / Tiếng Việt). The save status sits bottom-right. The in-match overlay shows the same panel in a `hudOverlay` `Modal` with the note "The match keeps going while this is open!" and a `Leave match` danger button.
- **How to play:** `ScreenFrame` with a `--kc-w-medium` scrolling `Panel`: the goal, the controls (`KeyCap`s showing the player's own bindings), the five-step cooking loop as numbered cards with icons, kitchen tips, and the recipes grouped under the six families (`family.<id>` heading with the container line; a row of buttons jumps to a family and focuses its heading), each dish a card with icon, `recipe.<id>` name, ingredient icons with badges under them and, only when a kitchen has it, the kitchens where it appears.

## i18n

**The built catalogues `apps/web/src/i18n/en.ts` and `apps/web/src/i18n/vi.ts` are authoritative for all UI text.** The "Text" tables below are the historical input they were generated from and are not re-transcribed; where a table and a catalogue differ (dish names per the owner's ruling, `fieldError.invalid` and `fieldError.invalid_chars_other`, the added `error.forbidden_origin` / `payload_too_large` / `not_found` / `internal_error`, Vietnamese wording "đầu bếp", "Đầu bếp …" chef names and "trận"), the catalogue wins. A later task that needs a new key, or renames one, adds it directly to **both** catalogues in that task (the parity test in `catalogue.test.ts` enforces both languages). `TextField` takes `revealLabels: { show, hide }` from the catalogue's `auth.showPassword` / `auth.hidePassword`.

### Structure

- `apps/web/src/i18n/en.ts` exports `en`, a nested object literal of strings. `apps/web/src/i18n/vi.ts` exports `vi: Messages`, where `Messages` is `en`'s shape with every leaf typed as `string`; a missing or extra key in `vi` is a type error.
- A key is the dotted path to a leaf: `common.save`, `recipe.banh-mi`, `ingredientAs.egg.cooked-fry`. `MessageKey` is the union of all leaf paths.
- Parameters use `{name}` and are replaced literally; numbers are formatted with `Intl.NumberFormat(lang)` before replacing.
- Plurals: a key with children `one` and `other` is a plural group, used through `t.plural(base, count, params)`. Vietnamese has no plural forms, so both its leaves hold the same text.
- Item labels: raw ingredients use `ingredient.<id>`; other states first try `ingredientAs.<id>.<state>-<method>`, then `ingredientAs.<id>.<state>`, then the template `item.withState` with `{state}` = `stateAdj.<state>` and `{name}` = `ingredient.<id>`. Equipment uses `equipment.<id>`.
- Dish names are `recipe.<id>` per the owner's ruling: the English and Vietnamese names of the 37 dishes are listed in [id-registry.md](id-registry.md). No subtitle is shown anywhere; Task 21 deletes the unused `recipeSubtitle.*` keys.
- Tone: friendly party game. Vietnamese uses "bạn" for the player, full diacritics, short sentences, and casual particles ("nhé", "nha", "thôi", "rồi") where an English line is playful. Use the modern accent placement ("hủy", "họa").

### Text

Both columns are binding. Keys are relative to the namespace in each heading.

#### `common`

| Key | en | vi |
|---|---|---|
| `appName` | Kitchen Chaos | Kitchen Chaos |
| `ok` | OK | OK |
| `cancel` | Cancel | Hủy |
| `back` | Back | Quay lại |
| `close` | Close | Đóng |
| `save` | Save | Lưu |
| `saving` | Saving… | Đang lưu… |
| `saved` | Saved! | Đã lưu! |
| `saveFailed` | Couldn't save. | Lưu không được. |
| `retry` | Try again | Thử lại |
| `loading` | Loading… | Đang tải… |
| `copy` | Copy | Sao chép |
| `copied` | Copied! | Đã chép! |
| `you` | You | Bạn |
| `on` | On | Bật |
| `off` | Off | Tắt |
| `players.one` | {count} chef | {count} đầu bếp |
| `players.other` | {count} chefs | {count} đầu bếp |
| `seconds` | {n} s | {n} giây |
| `languageName.en` | English | English |
| `languageName.vi` | Tiếng Việt | Tiếng Việt |
| `a11y.closeDialog` | Close dialog | Đóng hộp thoại |
| `a11y.stars` | {n} of 3 stars | {n} trên 3 sao |
| `a11y.progress` | {n}% done | Xong {n}% |
| `a11y.chefPortrait` | {chef} portrait | Ảnh {chef} |

#### `auth`

| Key | en | vi |
|---|---|---|
| `login.title` | Welcome back, chef! | Chào mừng bếp trưởng quay lại! |
| `login.subtitle` | Log in to start cooking with your friends. | Đăng nhập để vào bếp cùng hội bạn nào. |
| `login.identifier` | Username or email | Tên đăng nhập hoặc email |
| `login.password` | Password | Mật khẩu |
| `login.submit` | Log in | Đăng nhập |
| `login.noAccount` | New here? | Lần đầu tới đây? |
| `login.toRegister` | Create an account | Tạo tài khoản |
| `register.title` | Join the kitchen! | Vào bếp thôi! |
| `register.subtitle` | Make an account to keep your scores and stars. | Tạo tài khoản để lưu điểm và sao của bạn. |
| `register.username` | Username | Tên đăng nhập |
| `register.usernameHint` | 3–20 letters, numbers or _ | 3–20 ký tự: chữ, số hoặc _ |
| `register.email` | Email | Email |
| `register.emailHint` | Only used to log in. We never send mail. | Chỉ dùng để đăng nhập, tụi mình không gửi thư đâu. |
| `register.password` | Password | Mật khẩu |
| `register.passwordHint` | At least 8 characters | Ít nhất 8 ký tự |
| `register.submit` | Create account | Tạo tài khoản |
| `register.haveAccount` | Already have an account? | Có tài khoản rồi? |
| `register.toLogin` | Log in | Đăng nhập |
| `showPassword` | Show password | Hiện mật khẩu |
| `hidePassword` | Hide password | Ẩn mật khẩu |
| `sessionExpired` | Your session ended. Please log in again. | Phiên đăng nhập đã hết hạn, đăng nhập lại nhé. |
| `sessionReplaced` | You opened the game in another tab or on another device. | Bạn vừa mở game ở tab khác hoặc thiết bị khác. |
| `loggedOut` | See you next shift! | Hẹn gặp lại ca sau nhé! |

#### `fieldError`

| Key | en | vi |
|---|---|---|
| `required` | Required | Không được để trống |
| `too_short` | At least {min} characters | Ít nhất {min} ký tự |
| `too_long` | At most {max} characters | Tối đa {max} ký tự |
| `invalid_chars` | Letters, numbers and _ only | Chỉ dùng chữ cái, số và dấu _ |
| `invalid_format` | That doesn't look like an email | Email này có vẻ chưa đúng |
| `same_as_username` | Your password can't be your username | Mật khẩu không được trùng tên đăng nhập |
| `too_common` | That password is too common | Mật khẩu này phổ biến quá, chọn cái khác nhé |
| `control_chars` | Contains characters that aren't allowed | Có ký tự không hợp lệ |

`{min}`/`{max}`: username 3/20, password 8/128, display name 2/24, email max 254.

#### `error`

| Key | en | vi |
|---|---|---|
| `unauthorized` | Please log in again. | Bạn cần đăng nhập lại nhé. |
| `invalid_payload` | Something went wrong. Try again. | Có lỗi gì đó rồi, thử lại nhé. |
| `rate_limited` | Whoa, slow down a little! | Từ từ thôi, chậm lại chút nào! |
| `room_not_found` | There's no room with that code. | Không tìm thấy phòng có mã này. |
| `room_full` | That room is full (4 chefs max). | Phòng đã đủ 4 đầu bếp rồi. |
| `match_in_progress` | That room is already cooking. Wait for the next round! | Phòng này đang nấu dở rồi, đợi ván sau nhé! |
| `already_in_room` | You're already in a room. | Bạn đang ở trong một phòng rồi. |
| `not_in_room` | You're not in a room. | Bạn chưa vào phòng nào. |
| `not_host` | Only the host can do that. | Chỉ chủ phòng mới làm được việc này. |
| `not_enough_players` | You need at least 2 chefs. | Cần ít nhất 2 đầu bếp. |
| `players_not_ready` | Not everyone is ready yet. | Vẫn còn người chưa sẵn sàng. |
| `invalid_level` | That kitchen isn't available. | Căn bếp này không có sẵn. |
| `invalid_chef` | That chef isn't available. | Đầu bếp này không có sẵn. |
| `wrong_phase` | You can't do that right now. | Giờ chưa làm vậy được đâu. |
| `validation` | Please check the highlighted fields. | Kiểm tra lại các ô được đánh dấu nhé. |
| `username_taken` | That username is taken. | Tên đăng nhập này có người dùng rồi. |
| `email_taken` | That email is already registered. | Email này đã được đăng ký rồi. |
| `invalid_credentials` | Wrong username, email or password. | Sai tên đăng nhập, email hoặc mật khẩu. |
| `too_many_attempts` | Too many tries. Wait a few minutes and try again. | Thử sai nhiều quá rồi. Đợi vài phút rồi thử lại nhé. |
| `network` | Can't reach the kitchen. Check your connection. | Không kết nối được tới bếp. Kiểm tra mạng nhé. |
| `timeout` | The kitchen didn't answer. Try again. | Bếp không phản hồi, thử lại nhé. |
| `unknown` | Oops, something went wrong. Try again. | Ối, có lỗi rồi. Thử lại nhé. |

#### `menu`

| Key | en | vi |
|---|---|---|
| `greeting` | Hi, {name}! | Chào {name}! |
| `tagline` | Grab your friends, the orders are piling up! | Rủ hội bạn vào bếp, đơn đang dồn tới kìa! |
| `play` | Play | Chơi |
| `createRoom` | Create room | Tạo phòng |
| `createRoomHint` | Get a code to share with friends | Nhận mã để rủ bạn bè vào |
| `joinRoom` | Join a room | Vào phòng |
| `joinCodeLabel` | Room code | Mã phòng |
| `joinCodePlaceholder` | ABC234 | ABC234 |
| `join` | Join | Vào |
| `profile` | Profile | Hồ sơ |
| `history` | Match history | Lịch sử trận |
| `howToPlay` | How to play | Cách chơi |
| `settings` | Settings | Cài đặt |
| `logout` | Log out | Đăng xuất |
| `roomClosed` | Your room has closed. | Phòng của bạn đã đóng rồi. |
| `roomClosedIdle` | Your room closed after a long break. | Phòng đã đóng vì nghỉ lâu quá. |
| `roomLost` | You lost connection and are no longer in the room. | Bạn bị mất kết nối nên không còn ở trong phòng nữa. |

#### `lobby`

| Key | en | vi |
|---|---|---|
| `title` | Lobby | Phòng chờ |
| `roomCode` | Room code | Mã phòng |
| `copyCode` | Copy code | Chép mã |
| `codeCopied` | Code copied! Send it to your friends. | Đã chép mã! Gửi cho hội bạn đi. |
| `shareHint` | Share this code so friends can join. | Gửi mã này để bạn bè vào phòng. |
| `emptySlot` | Waiting for a chef… | Đang chờ đầu bếp… |
| `host` | Host | Chủ phòng |
| `ready` | Ready | Sẵn sàng |
| `notReady` | Not ready | Chưa sẵn sàng |
| `disconnected` | Disconnected | Mất kết nối |
| `setReady` | I'm ready! | Sẵn sàng rồi! |
| `setNotReady` | Wait, not yet | Khoan, chưa xong |
| `chooseChef` | Choose your chef | Chọn đầu bếp |
| `map` | Kitchen | Căn bếp |
| `hostPicksMap` | The host picks the kitchen. | Chủ phòng sẽ chọn căn bếp. |
| `start` | Start cooking! | Bắt đầu nấu! |
| `startNeedPlayers` | You need at least 2 chefs to start. | Cần ít nhất 2 đầu bếp mới bắt đầu được. |
| `startNeedReady` | Waiting for everyone to be ready. | Đang chờ mọi người sẵn sàng. |
| `waitingForHost` | Waiting for the host to start… | Đang chờ chủ phòng bắt đầu… |
| `leave` | Leave room | Rời phòng |

#### `difficulty`

| Key | en | vi |
|---|---|---|
| `title` | Kitchen rush | Độ bận của bếp |
| `forPlayers` | With {count} chefs | Khi có {count} đầu bếp |
| `orderEvery` | New order every {s} s | Cứ {s} giây có đơn mới |
| `maxOrders` | Up to {n} orders at once | Tối đa {n} đơn cùng lúc |
| `orderTime` | Order time ×{x} | Thời gian mỗi đơn ×{x} |
| `stars` | Star targets | Mốc điểm sao |
| `plates` | Plates: {n} | Đĩa: {n} |
| `bowls` | Bowls: {n} | Tô: {n} |
| `menu` | On the menu | Thực đơn |
| `duration` | Match length: {time} | Thời gian trận: {time} |
| `extraStations` | Extra stations for bigger teams | Thêm trạm khi đông người |
| `recipeDifficulty.1` | Easy | Dễ |
| `recipeDifficulty.2` | Medium | Vừa |
| `recipeDifficulty.3` | Hard | Khó |

#### `hud`

| Key | en | vi |
|---|---|---|
| `score` | Score | Điểm |
| `combo` | Combo ×{n} | Combo ×{n} |
| `time` | Time | Thời gian |
| `orders` | Orders | Đơn gọi món |
| `noOrders` | Orders are on the way… | Đơn sắp tới rồi… |
| `connection.good` | Online | Ổn định |
| `connection.lagging` | Laggy | Mạng chập chờn |
| `connection.lost` | Offline | Mất kết nối |
| `getReady` | Get ready! | Chuẩn bị! |
| `go` | COOK! | NẤU! |
| `dishRejected` | Nobody ordered that! | Có ai gọi món này đâu! |
| `needsPlate` | Needs a plate! | Cần có đĩa! |
| `orderMissed` | Order missed! | Lỡ mất đơn rồi! |
| `penalty` | −{n} | −{n} |
| `points` | +{n} | +{n} |
| `tip` | Tip +{n} | Boa +{n} |
| `comboUp` | Combo ×{n}! | Combo ×{n}! |
| `comboLost` | Combo lost | Mất combo rồi |
| `fire` | Fire! | Cháy rồi! |
| `lastSeconds` | 30 seconds left! | Còn 30 giây! |
| `timeUp` | Time's up! | Hết giờ! |
| `playerLeft` | {name} disconnected | {name} bị mất kết nối |
| `playerQuit` | {name} left the match | {name} đã rời trận |
| `playerBack` | {name} is back! | {name} đã quay lại! |
| `openSettings` | Settings | Cài đặt |
| `controls.move` | Move | Di chuyển |
| `controls.interact` | Grab / drop | Lấy / đặt |
| `controls.prepare` | Chop / wash (hold) | Thái / rửa (giữ) |
| `controls.dash` | Dash | Lướt |
| `controls.throw` | Throw | Ném |
| `nameTagYou` | {name} (you) | {name} (bạn) |
| `stackCount` | ×{n} | ×{n} |

#### `prompt`

| Key | en | vi |
|---|---|---|
| `take` | Take {item} | Lấy {item} |
| `pickUp` | Pick up {item} | Cầm {item} |
| `putDown` | Put down | Đặt xuống |
| `drop` | Drop | Thả xuống đất |
| `takePlate` | Take a plate | Lấy đĩa |
| `takeBowl` | Take a bowl | Lấy tô |
| `takeDirty` | Grab the dirty dishes | Ôm chồng chén bẩn |
| `loadSink` | Put in the sink | Bỏ vào bồn rửa |
| `putOnStove` | Put on the stove | Bắc lên bếp |
| `putOnGrill` | Put on the grill | Đặt lên vỉ nướng |
| `putOnBoard` | Put on the board | Đặt lên thớt |
| `addTo` | Add to {target} | Cho vào {target} |
| `pourInto` | Pour into {target} | Đổ vào {target} |
| `scoopFrom` | Scoop from {target} | Múc từ {target} |
| `serve` | Serve! | Trả món! |
| `trash` | Throw away | Vứt đi |
| `empty` | Empty it | Đổ bỏ |
| `chop` | Chop | Thái |
| `wash` | Wash | Rửa |
| `spray` | Spray | Xịt |

#### `game`

| Key | en | vi |
|---|---|---|
| `reconnecting.title` | Reconnecting… | Đang kết nối lại… |
| `reconnecting.body` | Hang tight, your chef is waiting for you. | Chờ chút nhé, đầu bếp của bạn vẫn đứng đợi. |
| `reconnecting.slow` | Still trying. Check your internet connection. | Vẫn đang thử… Kiểm tra mạng giúp mình nhé. |
| `leaveMatch` | Leave match | Rời trận |
| `leaveConfirmTitle` | Leave the match? | Rời trận đấu? |
| `leaveConfirmBody` | Your team keeps cooking without you, and you can't come back to this match. | Cả đội sẽ nấu tiếp mà không có bạn, và bạn không quay lại trận này được nữa. |
| `stay` | Stay | Ở lại |

#### `results`

| Key | en | vi |
|---|---|---|
| `title` | Time's up! | Hết giờ! |
| `headline.0` | Kitchen nightmare! | Bếp loạn cào cào! |
| `headline.1` | Not bad, chefs! | Cũng được đấy chứ! |
| `headline.2` | Great teamwork! | Phối hợp ngon lành! |
| `headline.3` | Master chefs! | Đỉnh của chóp! |
| `teamScore` | Team score | Điểm cả đội |
| `starThreshold` | {score} pts | {score} điểm |
| `noStars` | No stars this time. You'll get them next round! | Ván này chưa có sao, ván sau quyết lấy nhé! |
| `completed` | Orders served | Đơn đã trả |
| `failed` | Orders missed | Đơn bị lỡ |
| `tips` | Tips | Tiền boa |
| `bestCombo` | Best combo | Combo cao nhất |
| `bestComboHint` (**as built, Milestone 6**; the title of the Best combo figure and its `aria-describedby`; the HUD keeps "Combo ×N", the multiplier of the next serve) | Highest multiplier a served dish earned | Hệ số cao nhất mà một món đã phục vụ nhận được |
| `personalBest` | New personal best! | Kỷ lục mới của bạn! |
| `saving` | Saving your result… | Đang lưu kết quả… |
| `saved` | Result saved | Đã lưu kết quả |
| `savingSlow` | Not saved yet. Still trying… | Chưa lưu được, vẫn đang thử tiếp… |
| `team` | The team | Cả đội |
| `stat.delivered` | Served | Đã trả |
| `stat.chopped` | Chopped | Đã thái |
| `stat.cooked` (**as built, Milestone 5**) | Cooked | Đã nấu |
| `stat.washed` | Washed | Đã rửa |
| `playAgain` | Play again | Chơi lại |
| `backToLobby` | Back to lobby | Về phòng chờ |
| `waitingForHost` | Waiting for the host… | Đang chờ chủ phòng… |
| `leaveRoom` | Leave room | Rời phòng |

#### `profile`

| Key | en | vi |
|---|---|---|
| `title` | Profile | Hồ sơ |
| `username` | Username | Tên đăng nhập |
| `displayName` | Display name | Tên hiển thị |
| `displayNameHint` | 2–24 characters, shown to other players | 2–24 ký tự, người chơi khác sẽ thấy |
| `chef` | Favourite chef | Đầu bếp ruột |
| `totalMatches` | Matches played | Số trận đã chơi |
| `bestScore` | Best score | Điểm cao nhất |
| `totalStars` | Total stars | Tổng số sao |
| `levels` | Kitchens | Các căn bếp |
| `levelBest` | Best: {score} | Cao nhất: {score} |
| `levelMatches.one` | {count} match | {count} trận |
| `levelMatches.other` | {count} matches | {count} trận |
| `notPlayed` | Not played yet | Chưa chơi lần nào |
| `recent` | Recent matches | Trận gần đây |
| `seeAll` | See all | Xem tất cả |
| `noMatches` | No matches yet. Go cook something! | Chưa có trận nào. Vào bếp thôi! |
| `updated` | Profile updated! | Đã cập nhật hồ sơ! |

#### `history`

| Key | en | vi |
|---|---|---|
| `title` | Match history | Lịch sử trận |
| `date` | Date | Ngày |
| `level` | Kitchen | Căn bếp |
| `players` | Chefs | Đầu bếp |
| `score` | Score | Điểm |
| `stars` | Stars | Sao |
| `orders` | Served / missed | Trả / lỡ |
| `loadMore` | Load more | Xem thêm |
| `empty` | No matches yet. Your history will show up here. | Chưa có trận nào. Lịch sử sẽ hiện ở đây. |
| `pb` | New best | Kỷ lục mới |
| `pbHint` | Set a new personal best when played | Lập kỷ lục mới khi chơi trận này |

#### `settings`

| Key | en | vi |
|---|---|---|
| `title` | Settings | Cài đặt |
| `tab.audio` | Sound | Âm thanh |
| `tab.graphics` | Graphics | Đồ họa |
| `tab.controls` | Controls | Điều khiển |
| `tab.language` | Language | Ngôn ngữ |
| `master` | Master volume | Âm lượng tổng |
| `music` | Music | Nhạc nền |
| `sfx` | Sound effects | Hiệu ứng âm thanh |
| `qualityLabel` | Graphics quality | Chất lượng đồ họa |
| `quality.low` | Low | Thấp |
| `quality.lowDesc` | No shadows. Best for older laptops. | Không có bóng đổ. Hợp với máy yếu. |
| `quality.medium` | Medium | Vừa |
| `quality.mediumDesc` | Soft shadows. A good balance. | Có bóng đổ mềm. Cân bằng nhất. |
| `quality.high` | High | Cao |
| `quality.highDesc` | Shadows and ambient occlusion. Looks the best. | Bóng đổ và hiệu ứng che sáng. Đẹp nhất. |
| `fullscreen` | Fullscreen | Toàn màn hình |
| `language` | Language | Ngôn ngữ |
| `bindings.title` | Key bindings | Phím điều khiển |
| `bindings.action` | Action | Hành động |
| `bindings.primary` | Key | Phím chính |
| `bindings.secondary` | Alternative | Phím phụ |
| `bindings.press` | Press a key… | Bấm một phím… |
| `bindings.pressHint` | Press Esc to cancel | Bấm Esc để hủy |
| `bindings.conflict` | {key} is already used for "{action}". | Phím {key} đang dùng cho "{action}" rồi. |
| `bindings.swap` | Swap them | Đổi chỗ cho nhau |
| `bindings.reserved` | {key} can't be used. | Không dùng được phím {key}. |
| `bindings.clear` | Remove | Bỏ phím |
| `bindings.refused` (**as built, Milestone 6**) | Those two keys can't be swapped. | Không đổi chỗ được hai phím này. |
| `bindings.slotPrimary` | {action}, main key: {key}. Press to change. | {action}, phím chính: {key}. Bấm để đổi. |
| `bindings.slotSecondary` | {action}, alternative key: {key}. Press to change. | {action}, phím phụ: {key}. Bấm để đổi. |
| `bindings.slotEmpty` | {action}, alternative key: not set. Press to set one. | {action}, phím phụ: chưa đặt. Bấm để đặt phím. |
| `bindings.clearFor` | Remove the alternative key for {action} | Bỏ phím phụ của {action} |
| `bindings.reset` | Reset to defaults | Về mặc định |
| `qualityNote` (**as built, Milestone 6**) | Edge smoothing changes from the next match; everything else applies at once. | Làm mượt viền chỉ đổi từ trận sau; các phần khác áp dụng ngay. |
| `saveStatus.saving` | Saving… | Đang lưu… |
| `saveStatus.saved` | All changes saved | Đã lưu hết thay đổi |
| `saveStatus.error` | Couldn't save your settings. | Không lưu được cài đặt. |
| `overlayNote` | The match keeps going while this is open! | Trận vẫn đang chạy đó nha! |


#### `bindings` and `keys`

| Key | en | vi |
|---|---|---|
| `bindings.moveUp` | Move up | Đi lên |
| `bindings.moveDown` | Move down | Đi xuống |
| `bindings.moveLeft` | Move left | Sang trái |
| `bindings.moveRight` | Move right | Sang phải |
| `bindings.interact` | Interact | Tương tác |
| `bindings.prepare` | Prepare (hold) | Sơ chế (giữ) |
| `bindings.dash` | Dash | Lướt |
| `bindings.throw` | Throw | Ném |
| `bindings.openSettings` | Settings | Cài đặt |
| `keys.space` | Space | Phím cách |

#### `howto`

`{prepare}`, `{throw}` and `{dash}` are replaced by the player's current key labels.

| Key | en | vi |
|---|---|---|
| `title` | How to play | Cách chơi |
| `goal.title` | The goal | Mục tiêu |
| `goal.body` | Cook and serve the dishes on the order cards before their timers run out. Everyone shares one kitchen and one score, so talk to each other! | Nấu và trả các món trên thẻ đơn trước khi hết giờ. Cả đội dùng chung một căn bếp và một bảng điểm, nên nhớ nói chuyện với nhau nhiều vào! |
| `controls.title` | Controls | Điều khiển |
| `controls.note` | You can change any key in Settings. | Bạn có thể đổi phím bất kỳ trong Cài đặt. |
| `loop.title` | The cooking loop | Vòng nấu nướng |
| `loop.prep.title` | Prep | Sơ chế |
| `loop.prep.body` | Take ingredients from the crates and chop them on a board (hold {prepare}). | Lấy nguyên liệu ở thùng rồi thái trên thớt (giữ {prepare}). |
| `loop.cook.title` | Cook | Nấu |
| `loop.cook.body` | Put food in a pot, pan or steamer on a stove, or on the grill. It keeps cooking while you do other things. | Cho đồ vào nồi, chảo hoặc xửng trên bếp, hay đặt lên vỉ nướng. Đồ vẫn tự chín trong lúc bạn làm việc khác. |
| `loop.plate.title` | Plate | Bày món |
| `loop.plate.body` | Put every part of the dish on a clean plate or bowl. | Cho đủ mọi thành phần của món vào đĩa hoặc tô sạch. |
| `loop.serve.title` | Serve | Trả món |
| `loop.serve.body` | Bring the finished dish to the serving window. | Mang món đã xong tới ô trả món. |
| `loop.wash.title` | Wash | Rửa chén |
| `loop.wash.body` | Dirty dishes come back. Carry them to the sink and hold {prepare} to wash. | Chén bẩn sẽ quay về. Ôm chúng tới bồn rửa rồi giữ {prepare} để rửa. |
| `tips.title` | Kitchen tips | Mẹo trong bếp |
| `tips.burn` | Cooked food starts to burn if you leave it on the heat. Watch for the red ring and the "!" sign. | Đồ chín rồi mà để trên lửa sẽ bị cháy. Để ý vòng đỏ và dấu "!" nhé. |
| `tips.fire` | Burnt pans can catch fire. Grab the extinguisher and hold {prepare} while facing the flames. | Chảo cháy khét có thể bén lửa. Cầm bình chữa cháy, quay về phía lửa rồi giữ {prepare}. |
| `tips.combo` | Serve the oldest order first to grow your combo and earn bigger tips. | Trả đơn cũ nhất trước để tăng combo và nhận thêm tiền boa. |
| `tips.throw` (**as built, Milestone 6**) | Press {throw} to toss a single ingredient straight ahead. A teammate who is facing it with empty hands catches it; otherwise it lands on a counter, board, grill or in cookware, or drops to the floor. | Bấm {throw} để ném một nguyên liệu thẳng về phía trước. Đồng đội quay mặt về phía đó và đang tay không sẽ bắt được; nếu không, nó rơi lên quầy, thớt, vỉ nướng, vào nồi, chảo hoặc xuống sàn. |
| `tips.dash` | Press {dash} to dash past traffic. | Bấm {dash} để lướt qua chỗ đông người. |
| `tips.plank` (**as built, Milestone 6**) | On the Floating Restaurant the gangplank pulls in every so often and comes back later. A chef on it is pushed to the nearer deck, but food left on it is lost in the water. Pass ingredients across the middle counters instead. | Ở Nhà Hàng Nổi, cầu ván cứ một lúc lại thu về rồi mở ra. Đầu bếp đứng trên đó sẽ bị đẩy về bên gần nhất, còn đồ ăn để lại trên cầu sẽ rơi xuống nước. Hãy chuyền nguyên liệu qua các quầy ở giữa. |
| `tips.stars` | Score enough points for 1, 2 or 3 stars. | Ghi đủ điểm để nhận 1, 2 hoặc 3 sao. |
| `recipes.title` | Recipes | Công thức |
| `recipes.jump` | Jump to a family | Đi tới nhóm món |
| `recipes.plate` | Served on a plate | Bày trên đĩa |
| `recipes.bowl` | Served in a bowl | Bày trong tô |
| `recipes.levels` | Found in: {levels} | Có ở: {levels} |

#### Game data names

| Key | en | vi |
|---|---|---|
| `ingredient.bread` | Baguette | Ổ bánh mì |
| `ingredient.pork` | Pork | Thịt heo |
| `ingredient.cucumber` | Cucumber | Dưa leo |
| `ingredient.carrot` | Carrot | Cà rốt |
| `ingredient.onion` | Onion | Hành tây |
| `ingredient.rice` | Rice | Gạo |
| `ingredient.egg` | Egg | Trứng |
| `ingredient.soup-bones` | Soup Bones | Xương hầm |
| `ingredient.rice-noodles` | Rice Noodles | Bún gạo |
| `ingredient.beef` | Beef | Thịt bò |
| `ingredient.herbs` | Herbs | Rau thơm |
| `ingredient.rice-paper` | Rice Paper | Bánh tráng |
| `ingredient.shrimp` | Shrimp | Tôm |
| `ingredient.lettuce` | Lettuce | Xà lách |
| `ingredient.wheat-noodles` | Wheat Noodles | Mì sợi |
| `ingredient.chicken` | Chicken | Thịt gà |
| `ingredient.potato` | Potato | Khoai tây |
| `ingredient.curry-block` | Curry Block | Viên cà ri |
| `ingredientAs.rice.cooked` | Cooked Rice | Cơm |
| `ingredientAs.egg.cooked-fry` | Fried Egg | Trứng chiên |
| `ingredientAs.egg.cooked-boil` | Boiled Egg | Trứng luộc |
| `ingredientAs.soup-bones.cooked` | Broth | Nước dùng |
| `ingredientAs.curry-block.cooked` | Curry Sauce | Sốt cà ri |
| `item.withState` | {state} {name} | {name} {state} |
| `state.raw` | Raw | Sống |
| `state.chopped` | Chopped | Đã thái |
| `state.cooked` | Cooked | Đã chín |
| `state.burnt` | Burnt | Bị cháy |
| `stateAdj.raw` | Raw | sống |
| `stateAdj.chopped` | Chopped | thái |
| `stateAdj.cooked` | Cooked | chín |
| `stateAdj.burnt` | Burnt | cháy |
| `method.boil` | Boil | Luộc |
| `method.fry` | Fry | Chiên |
| `method.grill` | Grill | Nướng |
| `method.steam` | Steam | Hấp |
| `equipment.pot` | Pot | Nồi |
| `equipment.pan` | Pan | Chảo |
| `equipment.steamer` | Steamer | Xửng hấp |
| `equipment.plate` | Plate | Đĩa |
| `equipment.bowl` | Bowl | Tô |
| `equipment.extinguisher` | Extinguisher | Bình chữa cháy |
| `equipment.dirty-stack` | Dirty Dishes | Chồng chén bẩn |
| `station.counter` | Counter | Quầy |
| `station.crate` | Crate | Thùng đồ |
| `station.board` | Chopping Board | Thớt |
| `station.stove` | Stove | Bếp lò |
| `station.grill` | Grill | Vỉ nướng |
| `station.sink` | Sink | Bồn rửa |
| `station.plate-stack` | Plate Stack | Chồng đĩa |
| `station.bowl-stack` | Bowl Stack | Chồng tô |
| `station.dirty-return` | Dirty Dish Return | Chỗ trả chén bẩn |
| `station.serving-window` | Serving Window | Ô trả món |
| `station.trash` | Trash | Thùng rác |
| `family.banh-mi` | Bánh mì | Bánh mì |
| `family.rice` | Rice | Cơm |
| `family.pho` | Phở | Phở |
| `family.rolls` | Rolls | Cuốn |
| `family.ramen` | Ramen | Mì |
| `family.curry` | Curry | Cà ri |
| `recipe.banh-mi` | Bánh mì special | Bánh mì đặc biệt |
| `recipe.fried-rice` | Special fried rice | Cơm chiên thập cẩm |
| `recipe.pho-bo` | Phở beef special | Phở bò đặc biệt |
| `recipe.spring-rolls` | Fresh spring rolls | Gỏi cuốn |
| `recipe.ramen` | Special ramen | Mì ramen đặc biệt |
| `recipe.curry-rice` | Chicken & potato curry | Cà ri gà khoai tây |
| `level.starter-kitchen` | Starter Kitchen | Bếp Tập Sự |
| `level.night-market` | Night Market | Chợ Đêm |
| `level.floating-restaurant` | Floating Restaurant | Nhà Hàng Nổi |
| `level.test-kitchen` | Test Kitchen | Bếp Thử |
| `levelBlurb.starter-kitchen` | A roomy kitchen to learn the basics. | Căn bếp rộng rãi để làm quen. |
| `levelBlurb.night-market` | Tight stalls, narrow aisles, lots of bumping. | Sạp nhỏ, lối đi hẹp, va nhau liên tục. |
| `levelBlurb.floating-restaurant` | Two decks on the water. Throw, pass or run the gangplank! | Hai boong trên mặt nước. Ném, chuyền hay chạy qua cầu ván! |
| `levelBlurb.test-kitchen` | A tiny kitchen for automated tests. | Căn bếp tí hon để chạy thử tự động. |
| `chef.tomato` | Chef Tomato | Bếp Cà Chua |
| `chef.basil` | Chef Basil | Bếp Húng Quế |
| `chef.blueberry` | Chef Blueberry | Bếp Việt Quất |
| `chef.mango` | Chef Mango | Bếp Xoài |
| `chef.taro` | Chef Taro | Bếp Khoai Môn |
| `chef.peach` | Chef Peach | Bếp Đào |

## Test hooks

### `data-testid` list

Dynamic parts are in angle brackets. Elements with state also expose the `data-*` attributes listed.

- **Global:** `app-loading`, `app-unreachable` (`data-reason` = `network`/`server`), `app-retry`, `toast` (`data-variant`), `nav-back`, `language-switch-en`, `language-switch-vi`.
- **Login:** `login-identifier`, `login-password`, `login-password-reveal`, `login-submit`, `login-error`, `login-identifier-error`, `login-password-error`, `login-to-forgot`, `login-to-register`.
- **Register:** `register-username`, `register-email`, `register-password`, `register-password-reveal`, `register-submit`, `register-error`, `register-username-error`, `register-email-error`, `register-password-error`, `register-to-login`.
- **Forgot password** (`/forgot-password`): `forgot-status`, `forgot-email`, `forgot-email-error`, `forgot-submit`, `forgot-error`, `forgot-to-login`; step 2: `reset-email`, `reset-username` (hidden, for password managers), `reset-announce`, `reset-code`, `reset-code-error`, `reset-verify`; `reset-resend` (until the code is accepted), `reset-error`, `reset-change-email`; once the code is accepted: `reset-password`, `reset-password-reveal`, `reset-password-error`, `reset-submit`.
- **Main menu:** `menu-greeting`, `menu-progress` (`data-stage` = the first stage not won, or `done`; `data-stars`, `data-total`; absent until the progress is known), `menu-create-room`, `menu-join-code`, `menu-join-submit`, `menu-join-error`, `menu-profile`, `menu-history`, `menu-how-to-play`, `menu-settings`, `menu-logout`.
- **Lobby:** `lobby-code`, `lobby-copy-code`, `lobby-slot-<0..3>` (`data-state` = `empty`/`filled`, `data-ready`, `data-host`, `data-connected`, `data-you`, `data-user-id`), `lobby-ready-toggle` (`data-ready`), `lobby-chef-<chefId>` (`aria-pressed`), `lobby-chapter-<chapterId>` and `lobby-chapter-others` (tabs: only the open chapter's stages are in the page), `lobby-level-<levelId>` (`aria-selected`; `aria-disabled` for non-hosts and locked stages; `data-locked` when locked), `lobby-stars-<levelId>` (`data-stars`), `lobby-lock-<levelId>`, `lobby-difficulty` (`data-player-count`), `lobby-start`, `lobby-start-hint`, `lobby-leave`, `lobby-error`.
- **Game:** `game-canvas`, `hud-orders`, `hud-order-<orderId>` (`data-recipe`), `hud-score` (`data-score`), `hud-combo` (`data-combo`), `hud-timer` (`data-seconds`), `hud-connection` (`data-status` = `good`/`lagging`/`lost`), `hud-countdown` (`data-n`), `hud-prompt` (`data-e` = the `InteractRule` kind of game-core's `Prompt`, e.g. `takeFromCrate`, empty when it is a reject; `data-space` = the `PrepKind` or empty), `hud-settings`, `bubble-<slot>`, `reconnecting-overlay`.
- **Settings (screen and overlay):** `settings-overlay`, `settings-close`, `settings-tab-<audio|graphics|controls|language>`, `settings-volume-<master|music|sfx>`, `settings-quality-<low|medium|high>` (`aria-pressed`), `settings-fullscreen`, `settings-bind-<action>-<0|1>` (`data-code`), `settings-bind-conflict`, `settings-bind-swap`, `settings-bind-cancel`, `settings-bind-clear`, `settings-bind-reset`, `settings-language-<en|vi>`, `settings-save-status` (`data-status` = `idle`/`saving`/`saved`/`error`), `settings-leave-match`, `settings-leave-confirm`.
- **Results:** `results-stage`, `results-headline` (`data-won`), `results-opened` (empty when nothing opened), `results-next-stage`, `results-last-stage`, `results-score` (`data-score`), `results-stars` (`data-stars`), `results-completed`, `results-failed`, `results-tips`, `results-best-combo`, `results-personal-best`, `results-saving` (`data-status` = `saving`/`saved`/`delayed`), `results-player-<slot>`, `results-missed`, `results-play-again`, `results-back-to-lobby`, `results-waiting-host`, `results-leave`.
- **Profile:** `profile-username`, `profile-display-name`, `profile-display-name-save`, `profile-display-name-error`, `profile-chef-<chefId>` (`aria-pressed`), `profile-total-matches`, `profile-best-score`, `profile-total-stars`, `profile-progress` (as `menu-progress`), `profile-chapter-<chapterId>`, `profile-level-<levelId>` (`data-best-score`, `data-stars`, `data-matches`), `profile-recent-<matchId>`, `profile-see-all`.
- **History:** `history-row-<matchId>` (`data-score`, `data-stars`, `data-level`), `history-load-more`, `history-empty`.
- **How to play:** `howto-section-<goal|controls|loop|tips|recipes>`, `howto-recipe-<recipeId>`.

### `window.__kcDebug`

Installed only when `import.meta.env.MODE === "test"` or `import.meta.env.VITE_KC_DEBUG === "1"`. Read-only: every getter returns a fresh deep-frozen copy (built with `structuredClone`), so changing the result can't change the game.

```ts
interface KcDebug {
  readonly version: 1;
  route(): string;                                     // current pathname
  session(): { userId: string; username: string; displayName: string } | null;
  connection(): "idle" | "connecting" | "connected" | "reconnecting" | "offline";
  room(): RoomState | null;
  match(): null | {
    matchId: string; levelId: string; mySlot: number;
    phase: "countdown" | "playing" | "ended";
    tick: number;                                      // last applied snapshot tick
    timeLeft: number; score: number; combo: number;
    orders: { id: number; recipeId: string; timeLeft: number }[];
    players: { slot: number; x: number; y: number; facing: number; heldItemId: number | null; connected: boolean }[]; // present players, server-confirmed, tiles, facing byte 0–255
    me: { x: number; y: number; facing: number; seq: number; ack: number; pending: number }; // predicted ChefBody
    items: { id: number; def: string; state: string | null; method: string | null; progress: number; loc: ItemLoc }[]; // loc as on the wire (centi-tiles)
    stations: { id: number; type: string; x: number; y: number; onFire: boolean; plates: number; bowls: number }[];
    target: Target | null;                             // game-core Target: { kind: "station"; stationId } | { kind: "floorItem"; itemId }
    prompt: { e: InteractRule["kind"] | null; space: PrepKind | null }; // e is null when the rule is a reject
    env: { gangplank: "extended" | "retracted" | null };    // Milestone 6: the plank as drawn (predicted tick); null on levels without one
  };
  result(): MatchResult | null;
  saved(): { matchId: string; personalBest: boolean } | null; // personalBest = MatchSaved.personalBests[my user id]
  events(sinceIndex?: number): { index: number; event: GameEvent }[];  // last 200
  stats(): { snapshots: number; corrections: { smoothed: number; snapped: number }; inputsSent: number };
  graphics(): {                                        // Milestone 6 (the level smoke test reads it)
    quality: "low" | "medium" | "high";
    canvas: ActiveGraphics | null;                     // what the live canvas was made with (null without one)
    scene: { blockout: boolean };                      // a placeholder model is in the scene right now (items and level; chefs are never counted)
    render: { warmedUp: boolean; reducedMotion: boolean; programs: number; failed: number }; // ShaderWarmup finished with no failed link; the scene holds still; shader programs compiled so far; programs whose link failed
  };
}
```

**As built (Milestone 4):** the shape above is what `apps/web/src/game/debugHook.ts` exposes. `match().target` and `.prompt` are filled from the target store (`state/target.ts`, written each frame by Task 18's `TargetDriver`); a reject gives `prompt.e: null`. Every getter returns a deep-frozen `structuredClone`.

### Rules for end-to-end scripts

- Start the web app with `pnpm --filter @kc/web exec vite --mode test` (the debug hook and `test-kitchen` in the stage picker, under `lobby-chapter-others`, exist only then). A spec picks a stage with `pickLevel` (`tests/e2e/support/rooms.ts`), which opens its chapter first; the e2e server runs with `UNLOCK_ALL_STAGES=true`.
- Wait on state read through `window.__kcDebug` (route, room phase, `match().phase`, item states, `saved()`), never on blind timing.
- In `test-kitchen`, never run the single-chef script while idle chefs stand on their spawns (pushing can knock the scripted chef off line). Either use the cooperative split, where each chef works the station next to its own spawn (chef 1: bones and noodles; chef 2: chicken; chef 3: bowls and sink; chef 4: eggs and the serving window), or first walk the idle chefs to parking tiles and wait until `__kcDebug.match().players` shows them there.

## Tasks

### Task 1: Design tokens, fonts, global styles and the web test setup
**Status:** done (9e35478, fix 0daa392)
**As built:** `vite.config.ts` imports `defineConfig` from `"vitest/config"`; the `test` block also has `css: { include: [/tokens\.css/], modules: { classNameStrategy: "non-scoped" } }` (needed for `?raw` CSS). `theme.ts` exports exactly the names below (the foundation's `theme` / `themeToCssVariables` are gone). `HUD_SAFE_AREA` and `MOTION_MS` are `as const` objects with a drift test against `tokens.css`.

**Difficulty:** easy — the values are all fixed in "UI design system"; this is transcription plus a small contrast helper.
**Milestone:** 2.7, 6.8
**Depends on:** foundation 1.5.
**Files:**
- `apps/web/src/ui/tokens.css` (create)
- `apps/web/src/ui/global.css` (create)
- `apps/web/src/ui/fonts.ts` (create)
- `apps/web/src/ui/theme.ts` (create)
- `apps/web/src/ui/contrast.ts` (create)
- `apps/web/src/ui/contrast.test.ts` (create)
- `apps/web/src/ui/theme.test.ts` (create)
- `apps/web/src/test/setup.ts` (create)
- `apps/web/src/main.tsx` (modify: import `./ui/fonts`, `./ui/tokens.css`, `./ui/global.css` before rendering)
- `apps/web/vite.config.ts` (modify: the `test` block)

**Interfaces:**
- Consumes: `@fontsource-variable/baloo-2/wght.css`, `@fontsource-variable/nunito/wght.css`.
- Produces:
```ts
// ui/theme.ts
export type SlotColorName = "coral" | "sky" | "lime" | "sun";
export const SLOT_COLOR_NAMES: readonly SlotColorName[];          // index = slot
export const SLOT_COLORS: Readonly<Record<SlotColorName, string>>; // hex
export const CHEF_COLORS: Readonly<Record<string, string>>;        // chef id -> hex
export const MAP_COLORS: Readonly<Record<string, string>>;         // tile and station type -> hex
export const MOTION_MS: Readonly<{ instant: 80; fast: 140; base: 220; slow: 360; pop: 480 }>;
export const HUD_SAFE_AREA: Readonly<{ top: 152; bottom: 24; side: 24 }>;  // the normal layout of ui/hudLayout.ts (as built, Milestone 4; was 148)  // History: the UI rework replaced this; order cards now show raw ingredients with step signs, and the HUD scales continuously with the window (apps/web/src/ui/hudLayout.ts).
export function slotColor(slot: number): string;                   // slot 0..3 -> hex; throws on others
// ui/contrast.ts
export function relativeLuminance(hex: string): number;
export function contrastRatio(a: string, b: string): number;
```

**Behaviour:**
- `tokens.css` defines every token in "UI design system" (colours, chef and map colours, fonts, type scale as `--kc-text-<name>-size`, `-line`, `-weight` triples, spacing, radius, borders, widths, HUD safe area, layers, shadows, motion), plus the `@media (max-height: 800px)` overrides.
- `global.css`: a small reset (box-sizing, margin 0), `html, body, #root { height: 100% }`, body font `--kc-font-body` at `--kc-text-body`, colour `--kc-ink-800`, the tiled background, `:focus-visible { box-shadow: var(--kc-ring-focus); outline: none }`, the five keyframes, the reduced-motion rule, `.kc-visually-hidden`, `html[lang="en"] .kc-upper { text-transform: uppercase }`.
- `vite.config.ts` test block: `environment: "jsdom"`, `setupFiles: ["./src/test/setup.ts"]`, `css: { modules: { classNameStrategy: "non-scoped" } }`, `restoreMocks: true`. `setup.ts` imports `@testing-library/jest-dom/vitest`, runs `cleanup()` after each test, and stubs `window.matchMedia` (jsdom lacks it) to return `matches: false`.

**Tests:**
- `contrastRatio` of ink-800 on cream-50 is 14.78 and of white on tomato-600 is 5.07 (as built, design refresh: the test reads the tokens).
- Every text pair claimed in the colour table (ink-800 on cream-50/100/200, ink-600 on cream-100/200, white on tomato-600/basil-600/blueberry-600/chili-700, ink on each slot colour and on yolk-400, chili-700 and blueberry-600 on cream-50) is ≥ 4.5; white on tomato-500 and basil-500 is ≥ 3.
- `theme.test.ts` reads `tokens.css` with `import css from "./tokens.css?raw"` and checks each `SLOT_COLORS`, `CHEF_COLORS` and `MAP_COLORS` value equals the matching `--kc-*` value; `slotColor(2)` is `#9ED24A`; `slotColor(4)` throws.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/ui` passes; `pnpm dev` shows the foundation page in Baloo 2 / Nunito with no requests to any host other than the dev server (check the Network tab).

### Task 2: i18n runtime
**Status:** done (fdddf1b)
**As built:** `types.ts` also exports `PluralBase` (paths whose children are `one`/`other`) and `T.plural(base: PluralBase, …)`; `{count}` is filled automatically. `language.ts` exports `useLanguage` (state `{ lang, setLang }`) and `initialLang()`; it sets `<html lang>` at creation. The language store is the single source of truth for the language: the settings store mirrors it (Task 6).

**Difficulty:** medium — recursive key types, the language store and the item-label rules need care.
**Milestone:** 2.6
**Depends on:** foundation 1.5.
**Files:**
- `apps/web/src/i18n/en.ts` (create; holds `common` and `item.withState` for now, Task 3 fills the rest)
- `apps/web/src/i18n/vi.ts` (create, same keys)
- `apps/web/src/i18n/types.ts` (create)
- `apps/web/src/i18n/translate.ts` (create)
- `apps/web/src/i18n/translate.test.ts` (create)
- `apps/web/src/i18n/language.ts` (create)
- `apps/web/src/i18n/language.test.ts` (create)
- `apps/web/src/i18n/useT.ts` (create)
- `apps/web/src/i18n/useT.test.tsx` (create)
- `apps/web/src/i18n/labels.ts` (create)
- `apps/web/src/i18n/labels.test.ts` (create)

**Interfaces:**
- Produces:
```ts
// types.ts
export type Lang = "en" | "vi";
export type DeepStrings<T> = { [K in keyof T]: T[K] extends string ? string : DeepStrings<T[K]> };
export type Leaves<T, P extends string = ""> = /* union of dotted leaf paths */;
export type Messages = DeepStrings<typeof en>;
export type MessageKey = Leaves<typeof en>;
export type Params = Readonly<Record<string, string | number>>;
export interface T {
  (key: MessageKey, params?: Params): string;
  has(key: string): key is MessageKey;
  plural(base: PluralBase, count: number, params?: Params): string; // PluralBase = keys whose children are one/other
  lang: Lang;
}
// translate.ts
export const CATALOGUES: Readonly<Record<Lang, Messages>>;
export function createT(lang: Lang): T;
export function createTFrom(messages: Messages, lang: Lang): T;   // for tests with fixture catalogues
export function formatNumber(n: number, lang: Lang): string;
export function formatDate(iso: string, lang: Lang): string;    // e.g. "10 Dec 2026, 21:30" / "10 thg 12, 2026 21:30" via Intl
export function formatDuration(seconds: number): string;       // "4:30"
// language.ts (Zustand)
export const useLanguage: UseBoundStore<StoreApi<{ lang: Lang; setLang(l: Lang): void }>>;
export function initialLang(): Lang;          // localStorage "kc.lang", else "en"
// useT.ts
export function useT(): T;                    // re-renders only when the language changes
// labels.ts
export function itemLabel(t: T, def: string, state?: "raw" | "chopped" | "cooked" | "burnt" | null, method?: "boil" | "fry" | "grill" | "steam" | null): string;
export function errorMessage(t: T, code: string): string;      // error.<code> or error.unknown
export function fieldErrorMessage(t: T, code: string, field: "username" | "email" | "password" | "displayName"): string;
```

**Behaviour:**
- `createT` replaces every `{name}` with the param (numbers through `formatNumber`); an unknown placeholder stays as typed; caches one `T` per language.
- `setLang` saves `kc.lang` to `localStorage` and sets `document.documentElement.lang`.
- `itemLabel` follows the item-label rule in "i18n → Structure"; for an equipment id it returns `equipment.<id>`; for an unknown id it returns the id unchanged.
- `fieldErrorMessage` fills `{min}`/`{max}` from the table under `fieldError`.

**Tests:**
- `createT("en")("common.players.other", ...)` via `plural("common.players", 3)` → "3 chefs"; `plural(…, 1)` → "1 chef"; in `vi` both → "… đầu bếp".
- Param replacement: a key with `{n}` and `{ n: 1200 }` in `en` gives "1,200"; in `vi` "1.200".
- `setLang("vi")` updates `useLanguage`, `localStorage["kc.lang"]` and `<html lang>`; `initialLang()` reads it back.
- `useT()` in a component re-renders with Vietnamese text after `setLang("vi")`.
- `itemLabel` (after Task 3's text exists these use real strings; here use a fixture catalogue injected through a test-only `createTFrom(messages, lang)`): raw pork → "Pork"; chopped pork in en → "Chopped Pork", in vi → "Thịt heo thái"; egg cooked fry → "Fried Egg"; soup-bones cooked boil → "Broth" (falls back from the method key to the state key); `pot` → "Pot".
- `errorMessage(t, "no_such_code")` → the `error.unknown` text.
- A type-level test (`// @ts-expect-error`) shows `t("common.nope")` does not compile.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/i18n` passes and `pnpm --filter @kc/web typecheck` is clean.

### Task 3: Message catalogues in English and Vietnamese
**Status:** done (0817123; review fixes in progress)
**As built:** the catalogues are authoritative (see the note at the top of "i18n"). `labels.ts` uses typed literal keys and takes the field limits from `@kc/shared` (`USERNAME_MIN_LENGTH`, …). Review fixes add `error.forbidden_origin`, `error.payload_too_large`, `error.not_found`, `error.internal_error` and `fieldError.invalid`, and rename `fieldError.control_chars` to `fieldError.invalid_chars_other`.

**Difficulty:** easy — every string is given in the "i18n → Text" tables; the work is transcription and the checks.
**Milestone:** 2.6, 6.7, 6.8
**Depends on:** Task 2; `@kc/game-content` ids (`CHEFS`, `listLevels`, `getRecipe`, ingredient ids from the registry).
**Files:**
- `apps/web/src/i18n/en.ts` (modify: all namespaces)
- `apps/web/src/i18n/vi.ts` (modify: all namespaces)
- `apps/web/src/i18n/catalogue.test.ts` (create)

**Interfaces:**
- Consumes: `createT`, `itemLabel` from Task 2; `CHEFS`, `getLevel`, `getRecipe` from `@kc/game-content`.
- Produces: the full `en` and `vi` objects with every key in the tables, exactly as written.

**Behaviour:**
- Transcribe every table in "i18n → Text" into nested objects (`hud.connection.good` → `hud: { connection: { good } }`). Ids with hyphens are quoted keys.
- No other text is invented. A later task that needs a new string adds it to both files in that task.

**Tests:**
- Every leaf in `en` and `vi` is a non-empty string.
- The `{placeholder}` set of every key is identical in `en` and `vi`.
- `recipe.<id>` is identical in `en` and `vi` for all six recipes.
- Every id in `id-registry.md` has a key: 18 `ingredient.*`, 6 `recipe.*`, 6 `recipeSubtitle.*`, 4 `level.*` and `levelBlurb.*`, 6 `chef.*` (also checked against `CHEFS`), 11 `station.*`, 4 `state.*` and `stateAdj.*`, 4 `method.*`, 7 `equipment.*`, and the 14 socket error codes plus the 8 extra `error.*` codes.
- Every `vi` string under `howto`, `results`, `hud`, `lobby` contains at least one character outside ASCII (catches untranslated copies), except keys whose `en` and `vi` are equal by design (`hud.penalty`, `hud.points`, `hud.combo`, `hud.comboUp`, `hud.tip`, `hud.stackCount`).
- `itemLabel` with the real catalogue: chopped carrot vi → "Cà rốt thái"; rice cooked vi → "Cơm".

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/i18n` passes.

### Task 4: UI components I — Panel, Button, IconButton, TextField, Toggle, Slider, Tabs, Badge, KeyCap, icons
**Status:** done (1cace77; fix round 1 in progress)
**As built:** every component takes `className?: string` and `"data-testid"?: string` props. `ui/cx.ts` exports `cx(...parts)` (class joiner). `Button`, `IconButton`, `Toggle` and `KeyCap` signal disabled with `aria-disabled="true"` and ignore clicks and keys (no native `disabled`); `Button` with `loading` behaves the same and sets `aria-busy="true"`. `IconButton` has an optional `pressed?: boolean` (`aria-pressed`). Fix round 1 adds: `TextField` `revealLabels?: { show: string; hide: string }` (the reveal button exists only when given; its name is the show/hide text), `Slider` `formatValue?: (v: number) => string` (readout and `aria-valuetext`; default plain number, so callers pass `` v => `${v}%` ``), icons `eye` and `eyeOff`, and a focusable tab panel. `ui/index.ts` re-exports `Badge`, `Button`, `ButtonVariant`, `Icon`, `IconName`, `IconButton`, `KeyCap`, `Panel`, `Slider`, `Tabs`, `TextField`, `Toggle`, `setUiSoundHandler`, `uiClick`.

**Difficulty:** medium — several components with keyboard and ARIA behaviour, all specified in "UI design system → Components".
**Milestone:** 2.7, 6.8
**Depends on:** Tasks 1, 2.
**Files:** for each of `Panel`, `Button`, `IconButton`, `TextField`, `Toggle`, `Slider`, `Tabs`, `Badge`, `KeyCap`: `apps/web/src/ui/<Name>.tsx`, `apps/web/src/ui/<Name>.module.css`, `apps/web/src/ui/<Name>.test.tsx` (create); `apps/web/src/ui/icons.tsx` (create); `apps/web/src/ui/uiSound.ts` (create); `apps/web/src/ui/index.ts` (create, re-exports).

**Interfaces:**
- Produces (all props also accept `className` and `"data-testid"`):
```ts
export function Panel(p: { variant?: "cream" | "well" | "hud"; title?: string; padding?: "sm" | "md" | "lg"; children: ReactNode }): JSX.Element;
export type ButtonVariant = "primary" | "secondary" | "accent" | "ghost" | "danger";
export function Button(p: { variant?: ButtonVariant; size?: "sm" | "md" | "lg"; icon?: IconName; block?: boolean; loading?: boolean; disabled?: boolean; type?: "button" | "submit"; onClick?: () => void; children: ReactNode }): JSX.Element;
export function IconButton(p: { icon: IconName; label: string; variant?: "ghost" | "primary"; size?: "md" | "lg"; disabled?: boolean; onClick?: () => void }): JSX.Element;
export function TextField(p: { label: string; value: string; onChange(v: string): void; kind?: "text" | "password" | "code"; hint?: string; error?: string | null; autoComplete?: string; disabled?: boolean; maxLength?: number; inputTestId?: string; errorTestId?: string; revealTestId?: string; onEnter?: () => void }): JSX.Element;
export function Toggle(p: { checked: boolean; onChange(v: boolean): void; label: string; disabled?: boolean }): JSX.Element;
export function Slider(p: { value: number; onChange(v: number): void; label: string; min?: number; max?: number; step?: number; disabled?: boolean }): JSX.Element; // 0..100 default
export function Tabs<K extends string>(p: { tabs: readonly { key: K; label: string; testId?: string }[]; active: K; onChange(k: K): void; children: ReactNode }): JSX.Element;
export function Badge(p: { variant?: "neutral" | "success" | "warning" | "danger" | "slot" | "personalBest"; slot?: number; children: ReactNode }): JSX.Element;
export function KeyCap(p: { label: string; size?: "default" | "small"; state?: "normal" | "capturing" | "conflict" | "empty"; onClick?: () => void }): JSX.Element;
export type IconName = "knife" | "flame" | "pot" | "pan" | "grill" | "steamer" | "plate" | "bowl" | "star" | "crown" | "copy" | "gear" | "check" | "cross" | "wifi" | "wifiOff" | "back" | "door" | "trophy" | "clock" | "sound" | "image" | "keyboard" | "globe" | "fullscreen";
export function Icon(p: { name: IconName; size?: number; title?: string }): JSX.Element;
// uiSound.ts — indirection so ui/ never imports audio directly
export function setUiSoundHandler(fn: (() => void) | null): void;
export function uiClick(): void;
```

**Behaviour:** as in the Components table. `Button` with `loading` or `disabled` ignores clicks. `TextField kind="code"` normalises input to the room alphabet, upper case, at most 6 characters. `Slider` keyboard steps are ±5, PageUp/PageDown ±20, Home/End to min/max. `Tabs` uses roving `tabIndex`. Icons are simple original shapes drawn with `path`/`circle`/`rect`.

**Tests:**
- `Button` calls `onClick` once per click; not when `disabled` or `loading`; `loading` sets `aria-busy="true"`; calls `uiClick` (spy via `setUiSoundHandler`).
- `TextField` with `error` sets `aria-invalid="true"` and `aria-describedby` pointing at the error text; `kind="code"` turns "ab1o0i2c9z" into "AB2C9Z"; Enter calls `onEnter`; reveal toggles `type` between `password` and `text`.
- `Toggle` toggles on click and Space and reports `aria-checked`.
- `Slider` ArrowRight from 50 → 55, PageDown from 50 → 30, End → 100; clamps at 0 and 100.
- `Tabs` ArrowRight on the last tab wraps to the first and calls `onChange`.
- `KeyCap state="capturing"` renders "…"; `state="empty"` renders "—".
- `Badge variant="slot" slot={1}` has the inline `--kc-badge-bg` of `--kc-slot-sky`.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/ui` passes.

### Task 5: UI components II — Toast, Modal, StarRating, ProgressRing, PlayerSlot, OrderCard, ChefPortrait, ScreenFrame, LanguageSwitch

**Difficulty:** medium — focus trap, toast queue, and the per-frame ref APIs of OrderCard and ProgressRing.
**Milestone:** 2.7, 4.9, 6.8
**Depends on:** Tasks 3, 4.
**Files:** for each of `Toast` (incl. `ToastHost`), `Modal`, `StarRating`, `ProgressRing`, `PlayerSlot`, `OrderCard`, `ChefPortrait`, `ScreenFrame`, `LanguageSwitch`: `apps/web/src/ui/<Name>.tsx`, `.module.css`, `.test.tsx` (create); `apps/web/src/state/toasts.ts` (create); `apps/web/src/ui/index.ts` (modify).

**Interfaces:**
- Consumes: `useT`, `useLanguage` (Task 2); Task 4 components; `slotColor`, `CHEF_COLORS` (Task 1).
- Produces:
```ts
// state/toasts.ts
export interface ToastItem { id: number; variant: "info" | "success" | "warning" | "error"; text: string; about?: string } // about: only the newest toast about one thing is kept
export const useToasts: UseBoundStore<StoreApi<{ items: ToastItem[]; push(v: ToastItem["variant"], text: string, about?: string): number; dismiss(id: number): void }>>;
// ui
export function ToastHost(): JSX.Element;
export function Modal(p: { open: boolean; onClose(): void; title: string; variant?: "dialog" | "hudOverlay"; closeOnEscape?: boolean; showClose?: boolean; testId?: string; children: ReactNode }): JSX.Element | null;
export function StarRating(p: { stars: 0 | 1 | 2 | 3; size?: "sm" | "md" | "lg"; reveal?: boolean; captions?: readonly [string, string, string] }): JSX.Element;
export function ProgressRing(p: { variant: "progress" | "burn" | "warning" | "done"; size?: 32 | 44; initial?: number; ringRef?: Ref<SVGSVGElement> }): JSX.Element;
export function setRingValue(el: SVGSVGElement, value01: number): void;
export function PlayerSlot(p: { slot: 0 | 1 | 2 | 3; player: { displayName: string; chefId: string; ready: boolean; connected: boolean; userId: string } | null; isHost: boolean; isYou: boolean; variant?: "lobby" | "compact"; extra?: ReactNode; testId?: string }): JSX.Element;
export interface OrderCardData { id: number; recipeId: string; title: string; icon: ReactNode; components: readonly { key: string; icon: ReactNode; state: "raw" | "chopped" | "cooked"; method: "boil" | "fry" | "grill" | "steam" | null }[] }  // History: the UI rework replaced this; order cards now show raw ingredients with step signs, and the HUD scales continuously with the window (apps/web/src/ui/hudLayout.ts).
export function OrderCard(p: { order: OrderCardData; status?: "active" | "served" | "expired"; barRef?: Ref<HTMLDivElement>; testId?: string }): JSX.Element;
export function setOrderBar(el: HTMLDivElement, fractionLeft: number): void; // width + colour class (> 2/3 ok, > 1/3 warn, else danger + urgent)
export function ChefPortrait(p: { chefId: string; size?: number }): JSX.Element; // the chef's picture from the shipped sheet, a drawn head for an unknown id
export function ScreenFrame(p: { title: string; onBack?: () => void; width?: "narrow" | "medium" | "wide"; children: ReactNode }): JSX.Element;
export function LanguageSwitch(): JSX.Element;
```

**Behaviour:** as in the Components table. `Modal` renders through a portal to `document.body`, traps Tab/Shift+Tab, restores focus on close, and with `closeOnEscape={false}` ignores Escape. Toasts auto-dismiss after 4 s (errors 6 s), at most 3 visible (the oldest is dropped). `setOrderBar` and `setRingValue` write styles/attributes directly and are safe to call 60 times a second.

**Tests:**
- `Modal` open: focus is inside; Tab from the last element goes to the first; Escape calls `onClose`; with `closeOnEscape={false}` Escape does nothing; on close focus returns to the opener.
- Pushing 4 toasts shows 3; after 4 s (fake timers) an info toast is gone; an error toast is still there at 5 s.
- `StarRating stars={2}` has `aria-label` "2 of 3 stars" and 2 filled stars.
- `setRingValue(el, 0.25)` sets `stroke-dashoffset` to 75% of the circumference.
- `setOrderBar(el, 0.7)` → class `ok`; `0.5` → `warn`; `0.2` → `danger` and `urgent`; width is `70%` etc.
- `PlayerSlot` with `player=null` has `data-state="empty"`; with a disconnected host player it has `data-host="true"`, `data-connected="false"` and shows the crown.
- `LanguageSwitch` click on "VI" sets the language to `vi`.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/ui apps/web/src/state/toasts` passes.

### Task 6: REST API client, session store and settings store
**Status:** done (78b4e3d, fix fdc31a6)
**As built** (later tasks use these names, not the interface block below):
```ts
// net/protocol.ts re-exports (REST only so far): ApiErrorSchema, DEFAULT_SETTINGS, GRAPHICS_QUALITIES, KEY_ACTIONS, LANGUAGES,
//   MatchHistoryResponseSchema, ProfileResponseSchema, SettingsDtoSchema, SettingsResponseSchema, UpdateProfileResponseSchema,
//   UserResponseSchema and the types ApiError, FieldErrorCode, GraphicsQuality, KeyAction, KnownApiErrorCode, Language,
//   LevelProgressDto, LoginRequest, MatchHistoryEntry, MatchHistoryQuery, MatchHistoryResponse, ProfileDto, ProfileResponse,
//   RegisterRequest, SettingsDto, SettingsResponse, UpdateProfileRequest, UpdateProfileResponse, UserDto, UserResponse.
// net/api.ts
export type ApiResult<T> = { ok: true; data: T }
  | { ok: false; status: number; code: string; fields: Readonly<Record<string, string>>; retryAfterSeconds?: number };
export interface ApiClient {
  register(body: RegisterRequest): Promise<ApiResult<UserResponse>>; login(body: LoginRequest): Promise<ApiResult<UserResponse>>;
  logout(): Promise<ApiResult<null>>; me(): Promise<ApiResult<UserResponse>>;
  getProfile(): Promise<ApiResult<ProfileResponse>>; patchProfile(body: UpdateProfileRequest): Promise<ApiResult<UpdateProfileResponse>>;
  getSettings(): Promise<ApiResult<SettingsResponse>>; putSettings(settings: SettingsDto): Promise<ApiResult<SettingsResponse>>;
  listMatches(query?: Partial<MatchHistoryQuery>): Promise<ApiResult<MatchHistoryResponse>>;
}
export function createApiClient(fetchImpl?: typeof fetch, base?: string): ApiClient;
export const api: ApiClient;
export function setUnauthorizedHandler(fn: (() => void) | null): void; // a 401 from any route except login, register, me
// state/session.ts
export type SessionStatus = "checking" | "authenticated" | "anonymous" | "unreachable";
export type SessionNotice = "expired" | "replaced" | "loggedOut";
export type UnreachableReason = "network" | "server";
export interface SessionState { status: SessionStatus; unreachableReason: UnreachableReason | null; user: UserDto | null; notice: SessionNotice | null;
  bootstrap(): Promise<void>; retryBootstrap(): Promise<void>;
  login(identifier: string, password: string): Promise<ApiResult<UserResponse>>;
  register(username: string, email: string, password: string): Promise<ApiResult<UserResponse>>;
  logout(): Promise<void>; expire(reason: "expired" | "replaced"): void; patchUser(patch: Partial<UserDto>): void; clearNotice(): void }
export const useSession: UseBoundStore<StoreApi<SessionState>>;
// state/settings.ts — the value is the shared SettingsDto (no SettingsValue type)
export { DEFAULT_SETTINGS };                 // from @kc/shared: master 0.8, music 0.6, sfx 0.9, "medium", {}, "en"
export type SaveStatus = "idle" | "saving" | "saved" | "error";
export type LoadStatus = "idle" | "loading" | "loaded" | "error";
export interface SettingsState { value: SettingsDto; loaded: boolean; saveStatus: SaveStatus; loadStatus: LoadStatus;
  load(): Promise<void>; update(patch: (v: SettingsDto) => SettingsDto): void; retry(): Promise<void>; reset(): void }
export const useSettings: UseBoundStore<StoreApi<SettingsState>>;
export const SAVE_DEBOUNCE_MS = 600;
export function setSettingsApplier(fn: (v: SettingsDto) => void): void; // called on load, every update and reset
```
Behaviour as built: `bootstrap` → 200 authenticated (then `useSettings.load()`), 401 anonymous, network error or 5xx `unreachable` (no toast; Task 7 shows the unreachable screen with `retryBootstrap`). The session registers `expire("expired")` as the unauthorized handler. Responses are validated with the shared zod schemas, so out-of-range settings make `load` fail (`loadStatus: "error"`) instead of being clamped. Changes are saved only when `loaded`; `retry()` re-runs a failed load or a failed save. `keyBindings` is `Partial<Record<KeyAction, string[]>>`. The language store is the single source of truth: `update` with a new language calls `useLanguage.setLang`, and a `setLang` from anywhere is mirrored into the settings (and saved when logged in).

**Difficulty:** medium — error mapping, the settings save debounce and applying settings to language and audio need care.
**Milestone:** 2.7, 6.6
**Depends on:** Task 2; `@kc/shared` REST types (1.6).
**Files:**
- `apps/web/src/net/protocol.ts` (create: the only file that imports protocol types from `@kc/shared`; re-exports them)
- `apps/web/src/net/api.ts`, `apps/web/src/net/api.test.ts` (create)
- `apps/web/src/state/session.ts`, `apps/web/src/state/session.test.ts` (create)
- `apps/web/src/state/settings.ts`, `apps/web/src/state/settings.test.ts` (create)

**Interfaces:**
- Produces:
```ts
// net/api.ts
export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; code: string; fields: Readonly<Record<string, string>> };
export interface ApiClient {
  register(b: { username: string; email: string; password: string }): Promise<ApiResult<{ user: PublicUser }>>;
  login(b: { identifier: string; password: string }): Promise<ApiResult<{ user: PublicUser }>>;
  logout(): Promise<ApiResult<null>>;
  me(): Promise<ApiResult<{ user: PublicUser }>>;
  getProfile(): Promise<ApiResult<{ profile: ProfileDto; levelProgress: LevelProgressDto[] }>>;
  patchProfile(b: { displayName?: string; chefId?: string }): Promise<ApiResult<{ profile: ProfileDto }>>;
  getSettings(): Promise<ApiResult<{ settings: SettingsDto }>>;
  putSettings(s: SettingsDto): Promise<ApiResult<{ settings: SettingsDto }>>;
  listMatches(q: { cursor?: string; limit?: number }): Promise<ApiResult<{ matches: MatchSummaryDto[]; nextCursor: string | null }>>;
}
export function createApiClient(fetchImpl?: typeof fetch, base?: string): ApiClient;
export const api: ApiClient;
// state/session.ts
export type SessionStatus = "checking" | "authenticated" | "anonymous";
export interface SessionState { status: SessionStatus; user: PublicUser | null; notice: "expired" | "replaced" | "loggedOut" | null;
  bootstrap(): Promise<void>; login(identifier: string, password: string): Promise<ApiResult<{ user: PublicUser }>>;
  register(username: string, email: string, password: string): Promise<ApiResult<{ user: PublicUser }>>;
  logout(): Promise<void>; expire(reason: "expired" | "replaced"): void; patchUser(p: Partial<PublicUser>): void; clearNotice(): void }
export const useSession: UseBoundStore<StoreApi<SessionState>>;
// state/settings.ts
export type Quality = "low" | "medium" | "high";
export interface SettingsValue { audio: { master: number; music: number; sfx: number }; graphics: { quality: Quality }; keyBindings: Partial<Record<string, string[]>>; language: "en" | "vi" }
export const DEFAULT_SETTINGS: SettingsValue; // master 0.8, music 0.6, sfx 0.9, medium, {}, "en"
export interface SettingsState { value: SettingsValue; loaded: boolean; saveStatus: "idle" | "saving" | "saved" | "error";
  load(): Promise<void>; update(patch: (v: SettingsValue) => SettingsValue): void; retrySave(): Promise<void>; reset(): void }
export const useSettings: UseBoundStore<StoreApi<SettingsState>>;
export function setSettingsApplier(fn: (v: SettingsValue) => void): void; // Task 13 registers audio volumes
```

**Behaviour:**
- Every request uses `credentials: "same-origin"`, JSON bodies, `Accept: application/json`. A non-2xx response with the error shape gives `{ ok: false, status, code, fields }`; a network failure gives `code: "network"`; a body that is not the error shape gives `code: "unknown"`. 204 gives `data: null`.
- Session: `bootstrap` calls `me()`: 200 → authenticated (then `useSettings.load()`), 401 → anonymous, network → anonymous with a toast `error.network`. `login`/`register` success → authenticated and settings loaded. `logout` → calls the API, resets settings (keeps the language), status anonymous, `notice: "loggedOut"`. `expire` → anonymous with the notice.
- Settings: `update` applies immediately (language through `useLanguage.setLang`, everything through the registered applier) and schedules one `PUT /api/settings` 600 ms after the last change, with the whole value. Status `saving` while in flight, `saved` on success, `error` on failure (`retrySave` re-sends). Before login the language comes from `initialLang()`; after `load` the server's language wins and is written to `localStorage`. Values are validated on load: volumes clamped to 0–1, unknown quality → `medium`, unknown language → `en`.

**Tests:**
- With a fake `fetch`: a 409 `{ error: { code: "username_taken", … } }` → `{ ok: false, status: 409, code: "username_taken" }`; a 400 with `fields: { password: "too_short" }` is preserved; a thrown `TypeError` → `code: "network"`; 204 → `{ ok: true, data: null }`.
- `bootstrap` with 200 → `authenticated` and `user` set; with 401 → `anonymous`.
- `logout` → `anonymous`, `notice: "loggedOut"`, language kept.
- Settings (fake timers): three `update` calls within 600 ms → exactly one `PUT` with the last value; status goes `saving` → `saved`; a failing `PUT` → `error`, `retrySave` → `saved`.
- `load` with `{ language: "vi", audio: { master: 3, … } }` → `vi` applied, master clamped to 1.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/net/api apps/web/src/state` passes.

### Task 7: App shell, routes, guards, Login, Register and Main menu

**Difficulty:** medium — screens are built from existing components, with server error mapping and guard redirects.
**Milestone:** 2.7
**Depends on:** Tasks 3, 5, 6; the shared validators (`checkUsername`, `checkEmail`, `checkPassword(password, username)`, built). Server Task 8 only for the manual check.
**Files:**
- `apps/web/src/app/App.tsx` (replace the foundation's), `apps/web/src/app/paths.ts`, `apps/web/src/app/routes.tsx`, `apps/web/src/app/guards.tsx`, `apps/web/src/app/guards.test.tsx` (create)
- `apps/web/src/screens/auth/AuthLayout.tsx`, `AuthLayout.module.css`, `LoginScreen.tsx`, `LoginScreen.test.tsx`, `RegisterScreen.tsx`, `RegisterScreen.test.tsx`, `formErrors.ts`, `formErrors.test.ts` (create, under `apps/web/src/screens/auth/`)
- `apps/web/src/screens/menu/MainMenuScreen.tsx`, `MainMenuScreen.module.css`, `MainMenuScreen.test.tsx` (create)
- `apps/web/src/app/UnreachableScreen.tsx`, `UnreachableScreen.module.css` (create)
- `apps/web/vite.config.ts` (modify: the dev proxy target reads the server port from the environment)
- `apps/web/src/i18n/en.ts`, `apps/web/src/i18n/vi.ts` (modify: add `error.retryAfter`: "Try again in {n} s." / "Thử lại sau {n} giây nhé." and `app.unreachable.title`: "The kitchen is closed right now" / "Bếp đang tạm đóng cửa")
- delete `apps/web/src/state/appStore.ts`, `appStore.test.ts`, `apps/web/src/net/health.ts`, `health.test.ts` and `apps/web/src/scene/HelloScene.tsx` (the foundation's placeholders)

**Interfaces:**
- Produces:
```ts
// app/paths.ts
export const PATHS: { login: "/login"; register: "/register"; menu: "/"; lobby: "/lobby"; game: "/game"; results: "/results"; profile: "/profile"; history: "/history"; howToPlay: "/how-to-play"; settings: "/settings" };
// app/guards.tsx
export function RequireAuth(): JSX.Element;   // checking -> app-loading; unreachable -> <UnreachableScreen/>; anonymous -> /login?next=<path>; else <Outlet/>
export function RequireGuest(): JSX.Element;  // authenticated -> next or /; unreachable -> <UnreachableScreen/>
// app/UnreachableScreen.tsx
export function UnreachableScreen(): JSX.Element; // app-unreachable (data-reason) with errorMessage(network | internal_error) and an app-retry Button -> useSession.retryBootstrap()
// app/routes.tsx
export function AppRoutes(): JSX.Element;     // later tasks add their <Route> here
// screens/auth/formErrors.ts
export type FormErrors<F extends string> = { form: string | null; fields: Partial<Record<F, string>> };
export function mapApiError<F extends string>(t: T, r: { code: string; fields: Readonly<Record<string, string>> }, fields: readonly F[]): FormErrors<F>;
export function MainMenuScreen(): JSX.Element;
```

**Behaviour:**
- `App` = `BrowserRouter` + `AppRoutes` + `ToastHost`; calls `useSession.getState().bootstrap()` once on mount.
- Session states (Task 6 as built): `checking` shows `app-loading`; `unreachable` (network error or 5xx on `me`) shows `UnreachableScreen`, never a bare login form; `anonymous` only after a 401.
- `vite.config.ts`: `export default defineConfig(({ mode }) => …)`; the proxy target is `http://localhost:${env.PORT ?? "122"}` with `env = loadEnv(mode, <repository root>, "")`, so server and proxy read the same `PORT` from the root `.env` and cannot drift (deferred review finding of foundation Task 5).
- Login: fields identifier and password; client-side required checks; on submit disables the button (loading), calls `login`; `invalid_credentials` / `too_many_attempts` / `network` → form error (`login-error`); a failure with `retryAfterSeconds` (429) adds `error.retryAfter` with `{ n }`; success → navigate to `next` or `/`. Both password fields pass `revealLabels={{ show: t("auth.showPassword"), hide: t("auth.hidePassword") }}` and `revealTestId` (`login-password-reveal`, `register-password-reveal`). Register: validates on blur and on submit with the shared validators (`fieldError.*` text), server errors mapped by `mapApiError` (`username_taken` → username field, `email_taken` → email field, `validation` with `fields` → per field, others → form). Session notices (`expired`, `replaced`, `loggedOut`) show as a toast on the login screen and are cleared. Errors on Login, Register and Forgot password are kept as messages (`Message = (t) => string`, `apiMessages`) and translated when shown, so they follow a language switch.
- Main menu: logo, greeting with `ChefPortrait`, the 2×2 navigation buttons and Log out (layout in "Screen layouts"). The Play panel is added by Task 14. Unknown paths redirect to `/`.

**Tests:**
- Guards in a `MemoryRouter`: anonymous at `/profile` → login screen, and after a successful login it lands on `/profile`; authenticated at `/login` → menu; `unreachable` → `app-unreachable`, and `app-retry` calls `retryBootstrap`.
- Login with a fake 429 `too_many_attempts` and `retryAfterSeconds: 30` shows the attempts text plus "Try again in 30 s.".
- Login: wrong password (fake API 401 `invalid_credentials`) shows `login-error` with the `error.invalid_credentials` text and keeps the identifier.
- Register: username "ab" on blur shows `register-username-error` "At least 3 characters"; server 409 `email_taken` shows `register-email-error`; success navigates to `/`.
- `mapApiError` with `{ code: "validation", fields: { password: "too_common" } }` → `fields.password` = the `too_common` text, `form` = `error.validation` text.
- Disabled submit buttons are asserted with `aria-disabled="true"`.
- Main menu: `menu-logout` calls `logout` and shows the login screen with the "See you next shift!" toast; all `data-testid`s from the list are present.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/app apps/web/src/screens` passes, and with `pnpm dev` and the server's auth routes a user can register, log out and log in, and a reload keeps them logged in.

### Task 8: Key bindings and the input sampler

**Difficulty:** hard — held-versus-pressed semantics per tick, suspension rules and default blocking must match `InputMsg` exactly and never leak keys between states.
**Milestone:** 3.6, 6.6
**Depends on:** Task 6 (`KEY_ACTIONS`, `KeyAction`, `SettingsDto` re-exported by `net/protocol.ts`).
**Files:**
- `apps/web/src/game/bindings.ts`, `apps/web/src/game/bindings.test.ts` (create)
- `apps/web/src/game/keyLabels.ts`, `apps/web/src/game/keyLabels.test.ts` (create)
- `apps/web/src/game/inputSampler.ts`, `apps/web/src/game/inputSampler.test.ts` (create)
- `apps/web/src/i18n/en.ts`, `apps/web/src/i18n/vi.ts` (modify: rename `bindings.openSettings` to `bindings.settings`, same texts)

**Interfaces:**
- Produces:
```ts
// bindings.ts
export type BindingAction = KeyAction;                   // the shared list: moveUp, moveDown, moveLeft, moveRight, interact, prepare, dash, throw, settings
export const BINDING_ACTIONS: readonly BindingAction[] = KEY_ACTIONS; // the shared array itself (settings table order)
export type KeyPair = readonly [primary: string, secondary: string | null];
export type ResolvedBindings = Readonly<Record<BindingAction, KeyPair>>;
export type StoredKeyBindings = SettingsDto["keyBindings"];   // Partial<Record<KeyAction, string[]>>
export const DEFAULT_BINDINGS: ResolvedBindings;
export function resolveBindings(stored: unknown): ResolvedBindings;
export function toStored(b: ResolvedBindings): StoredKeyBindings;
export function isReservedCode(code: string): boolean;
export function findConflict(b: ResolvedBindings, code: string, except?: { action: BindingAction; index: 0 | 1 }): { action: BindingAction; index: 0 | 1 } | null;
export function assignKey(b: ResolvedBindings, action: BindingAction, index: 0 | 1, code: string, mode: "reject" | "swap"):
  | { ok: true; bindings: ResolvedBindings; swappedWith: { action: BindingAction; index: 0 | 1 } | null }
  | { ok: false; reason: "reserved" | "conflict"; conflict?: { action: BindingAction; index: 0 | 1 } };
export function clearSecondary(b: ResolvedBindings, action: BindingAction): ResolvedBindings;
export function actionsForCode(b: ResolvedBindings): ReadonlyMap<string, readonly BindingAction[]>;
// keyLabels.ts
export function keyLabel(code: string, spaceWord: string, layout?: ReadonlyMap<string, string> | null): string;
export function loadLayoutMap(): Promise<ReadonlyMap<string, string> | null>; // navigator.keyboard.getLayoutMap() when present
// inputSampler.ts
export interface InputFrame { mx: -1 | 0 | 1; my: -1 | 0 | 1; dash: boolean; interact: boolean; throw: boolean; prep: boolean }
export const ZERO_INPUT: Readonly<InputFrame>;
export type SuspendReason = "overlay" | "capture" | "notPlaying";
export interface InputTarget { addEventListener: Window["addEventListener"]; removeEventListener: Window["removeEventListener"] }
export class InputSampler {
  constructor(opts: { target: InputTarget; doc: Pick<Document, "addEventListener" | "removeEventListener" | "visibilityState" | "activeElement">; bindings: ResolvedBindings });
  attach(): void; detach(): void;
  setBindings(b: ResolvedBindings): void;
  setBlockDefaults(on: boolean): void;              // true while a match is on screen
  suspend(r: SuspendReason): void; resume(r: SuspendReason): void; isSuspended(): boolean;
  sample(): InputFrame;                             // called once per fixed step; consumes latched presses
  onOpenSettings(cb: () => void): () => void;
  onFocusLost(cb: () => void): () => void;          // window blur or document hidden
}
```

**Behaviour:**
- Defaults: moveUp `KeyW`/`ArrowUp`, moveDown `KeyS`/`ArrowDown`, moveLeft `KeyA`/`ArrowLeft`, moveRight `KeyD`/`ArrowRight`, interact `KeyE`/null, prepare `Space`/null, dash `ShiftLeft`/`ShiftRight`, throw `KeyQ`/null, settings `Escape`/null.
- Reserved (can't be bound): `Tab`, `Escape` (except as the `settings` action's primary), `F1`–`F12`, `MetaLeft`, `MetaRight`, `OSLeft`, `OSRight`, `ContextMenu`, `PrintScreen`, `CapsLock`, `NumLock`, `ScrollLock`. `resolveBindings` ignores entries that are not arrays of strings, unknown actions, reserved codes and codes already used by an earlier action (the affected action keeps its default); `toStored` writes only actions that differ from the defaults.
- `assignKey` in `swap` mode moves the conflicting slot's key into the target slot and gives the target's old key to the conflicting slot; if that would leave a primary empty (the target slot was an empty secondary and the conflict is a primary), it returns `conflict` instead.
- `keyLabel`: `KeyA`→"A", `Digit1`→"1", `Numpad1`→"Num 1", arrows → "↑", "↓", "←", "→", `Space` → `spaceWord`, `ShiftLeft`/`ShiftRight` → "Shift", `ControlLeft`/`ControlRight` → "Ctrl", `AltLeft`/`AltRight` → "Alt", `Enter` → "Enter", `Backspace` → "Backspace", `Escape` → "Esc", `Semicolon` → ";", `Quote` → "'", `Comma` → ",", `Period` → ".", `Slash` → "/", `Backquote` → "`", `BracketLeft`/`BracketRight` → "[" / "]", `Minus` → "-", `Equal` → "=", `Backslash` → "\"; with a layout map, the map's character (upper-cased) wins for `Key*`, `Digit*` and punctuation; anything else shows the code itself.
- Sampler semantics (match `InputMsg` in `network-protocol.md` §4):
  - Listens to `keydown`/`keyup`/`blur` on `target` and `visibilitychange` on `doc`.
  - Held set: codes currently down. Tap latch: codes pressed since the last `sample()`, even if already released.
  - `mx = right − left`, `my = down − up` (W gives `my = −1`, towards the top of the map), where a direction counts if any of its keys is held **or** latched. Opposite keys cancel to 0. Raw integers only; no normalisation (Assumption 4).
  - `prep` = a prepare key is held or latched. `dash`, `interact`, `throw` = a non-repeat `keydown` of that action happened since the last sample; each press is consumed by exactly one sample (two steps in one frame see it once).
  - `e.repeat` keydowns never latch.
  - Typing: when the event target or `doc.activeElement` is an `input`, `textarea`, `select` or `[contenteditable]` element, key events are ignored entirely and the held set is cleared.
  - Suspended (any reason): `sample()` returns `ZERO_INPUT`, the held set and latches are cleared when the suspension starts, and keys pressed while suspended are not remembered after resume. The caller keeps sampling and sending one message per tick (zero inputs), because sending nothing would make the server repeat the last move for 250 ms.
  - A `settings` keydown (non-repeat, not typing, not suspended by `capture`) calls the `onOpenSettings` listeners instead of latching.
  - Window `blur` or `visibilityState === "hidden"`: clears held keys and latches, then calls the `onFocusLost` listeners (the runtime sends one zero input immediately).
  - Default blocking: while `setBlockDefaults(true)` and not typing, `preventDefault()` on `keydown`/`keyup` of every bound code and of `Space`, `ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`, `PageUp`, `PageDown`, `Home`, `End`; never on `Escape`, `Tab`, `F5`, `F11`, `F12`.

**Tests:** (dispatch real `KeyboardEvent`s on the jsdom `window` and `document`)
- Hold `KeyD` → `sample()` gives `mx: 1, my: 0` on every call until keyup.
- `KeyW` + `KeyD` → `mx: 1, my: -1`; `KeyA` + `KeyD` → `mx: 0`.
- Tap `KeyE` down and up between two samples → the next sample has `interact: true`, the one after `false`.
- `KeyE` keydown with `repeat: true` after the first → only one `interact: true`.
- Tap `Space` down and up between samples → `prep: true` for exactly one sample; hold `Space` → `prep: true` every sample.
- `ArrowLeft` works like `KeyA`; after `setBindings` moves `moveLeft` to `["KeyJ", null]`, `KeyA` and `ArrowLeft` do nothing.
- Focus an `<input>` and type "wasd" → all samples are zero; those keydowns are not `defaultPrevented` even with blocking on.
- `suspend("overlay")` while holding `KeyD` → zero; `resume("overlay")` → still zero until a new keydown.
- `Escape` keydown calls the `onOpenSettings` listener; while suspended by `capture` it does not.
- Window `blur` while holding `KeyW` → `onFocusLost` fires and the next sample is zero.
- `setBlockDefaults(true)`: `Space` keydown is `defaultPrevented`; `Escape` and `F5` are not; with `false`, `Space` is not.
- `resolveBindings({ moveUp: ["KeyI"], dash: "oops", throw: ["Tab"] })` → moveUp `["KeyI", null]`, dash and throw defaults.
- `assignKey(DEFAULT_BINDINGS, "throw", 0, "KeyE", "reject")` → `conflict` with interact 0; with `"swap"` → throw `KeyE`, interact `KeyQ`.
- `assignKey(DEFAULT_BINDINGS, "interact", 0, "F5", "swap")` → `reserved`.
- `toStored(resolveBindings(toStored(x)))` equals `toStored(x)` for a binding set with two changes; `toStored(DEFAULT_BINDINGS)` is `{}`.
- `keyLabel("ShiftLeft", "Space")` → "Shift"; `keyLabel("Space", "Phím cách")` → "Phím cách"; with a layout map `{ KeyQ: "a" }` → "A".

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/game/bindings apps/web/src/game/keyLabels apps/web/src/game/inputSampler` passes.

### Task 9: Prediction and reconciliation

**Difficulty:** hard — exactness against the server's float state, the quantised snapshot, replay and visual error smoothing are subtle.
**Milestone:** 3.6
**Depends on:** Task 8 (the `InputFrame` type only); Task 11 (the wire types in `net/protocol.ts`); core Task 10 (`@kc/game-core` index with `loadLevel`, `TICK_DT`, `toMoveInput`, `stepMovement`, `bodyFromSnap`, `facingVector`, `ChefBody`, `CollisionWorld`, `LevelRuntime`); content `getLevel("starter-kitchen")` (built).
**Files:**
- `apps/web/src/game/coreAdapter.ts`, `apps/web/src/game/coreAdapter.test.ts` (create)
- `apps/web/src/game/prediction.ts`, `apps/web/src/game/prediction.test.ts` (create)
- `apps/web/src/game/testing/fakeServer.ts` (create; test helper, imported only by tests)

**Interfaces:**
- Produces:
```ts
// coreAdapter.ts — the only file in apps/web that imports movement code from @kc/game-core
export type { ChefBody, LevelRuntime } from "@kc/game-core";
export interface PredictionWorld { readonly level: LevelRuntime; readonly world: CollisionWorld } // world = level.world (the client's own copy from loadLevel)
export function createPredictionWorld(level: LevelRuntime): PredictionWorld;
export function stepBody(body: ChefBody, msg: InputMsg, world: PredictionWorld): void; // stepMovement(body, toMoveInput(msg), world.world, TICK_DT)
export function bodyFromOwnSnap(p: PlayerSnap): ChefBody;          // game-core bodyFromSnap
export function copyBody(from: Readonly<ChefBody>, to: ChefBody): void;
export function facingRadians(facingByte: number): number;          // byte · 2π / 256
// prediction.ts
export const RECONCILE_EPS = 0.05; // tiles: the one threshold (network-protocol §5, contracts O-17); within it the local prediction is kept
export const SNAP_DIST = 1.5;      // tiles
export const SMOOTH_MS = 100;
export type CorrectionKind = "none" | "smoothed" | "snapped" | "stale";
export interface Reconciliation { kind: CorrectionKind; error: number; replayed: number }
export class Predictor {
  constructor(opts: { world: PredictionWorld; initial: ChefBody; firstSeq: number; capacity?: number /* 256 */ });
  readonly current: Readonly<ChefBody>;
  readonly previous: Readonly<ChefBody>;
  readonly lastAck: number;
  nextSeq(): number;
  step(input: InputFrame): InputMsg;
  reconcile(own: PlayerSnap, ack: number, nowMs: number): Reconciliation;
  renderPose(alpha: number, nowMs: number, out: { x: number; y: number; facing: number }): void; // facing in radians
  pendingCount(): number;
}
export function buildInputMsg(seq: number, f: InputFrame): InputMsg; // omits false press flags; prep always present
// testing/fakeServer.ts
export class FakeServer {
  constructor(world: PredictionWorld, initial: ChefBody);
  receive(msg: InputMsg): void; tick(): void;
  body(): Readonly<ChefBody>; ack(): number;
  ownSnap(): PlayerSnap;                 // quantised exactly like contracts §4.1
  teleport(dx: number, dy: number): void;
}
```

**Behaviour:** (`network-protocol.md` §4 "One input is one tick", §5.1–§5.2; contracts §3.4, §5.3)
- `step`: `seq = nextSeq()` (starts at `firstSeq`, +1 per call); `msg = buildInputMsg(seq, input)`; `previous ← current`; `stepBody(current, msg)`; store `msg` in a ring buffer (when full, the oldest entry is overwritten); return `msg`. The client never clamps the vector itself: `toMoveInput` does it, exactly as on the server.
- `reconcile(own, ack, now)`:
  1. If `ack < lastAck` → `stale`, change nothing. Otherwise drop buffered entries with `seq ≤ ack` and set `lastAck`.
  2. `replay ← bodyFromOwnSnap(own)`; apply `stepBody` for each remaining buffered message in order.
  3. `error` = distance between `replay` and `current` (x, y).
  4. `error ≤ RECONCILE_EPS` → `none`: keep `current` untouched. It is the unquantised state and equals the server's internal state; adopting the replay would feed snapshot rounding (up to 0.005 tile per axis) back in on every snapshot.
  5. `RECONCILE_EPS < error ≤ SNAP_DIST` → `smoothed`: `current ← replay`, `previous` shifted by the same delta, plus a render offset `old − new` that decays linearly to 0 over `SMOOTH_MS`.
  6. `error > SNAP_DIST` → `snapped`: adopt, clear any offset.
- `renderPose(alpha, now)`: `lerp(previous, current, alpha)` for x and y, shortest-arc lerp of `facingRadians` for facing, plus the remaining offset at `now`.
- `buildInputMsg`: `{ seq, mx, my, prep }` plus `dash: true`, `interact: true`, `throw: true` only when set.
- `FakeServer` follows `network-protocol.md` §4 for one player: one queued input per tick (two when at least `INPUT_CATCHUP_THRESHOLD` are queued; oldest dropped beyond `INPUT_QUEUE_MAX`); an empty queue repeats the last `mx`, `my`, `prep` without press actions and without advancing `ack`. Each tick runs `stepMovement(body, toMoveInput(msg), world, TICK_DT)`. `ownSnap` rounds `x, y` with `Math.round(v × 100)`, `vx, vy` the same, copies `facing`, `dashT = dashTicks`, `dashCd = dashCooldownTicks`.
- Dynamic tiles (gangplank) are added by Task 27.

**Tests:** (world from `loadLevel(getLevel("starter-kitchen"), 2)`, starting at the centre of `level.spawns[0]`)
- **Exact agreement:** a scripted 600-tick input sequence (straight lines, diagonals, wall slides, two dashes, stops) goes to `Predictor.step` and, 6 ticks later, to `FakeServer`; a snapshot every 3rd server tick is reconciled. Every reconciliation is `none`, and once the server has processed the last input, `predictor.current` equals `server.body()` with `toBe` on every field.
- **Forced correction:** at server tick 200, `teleport(0.3, 0)`; the next reconciliation is `smoothed`; `current` equals the body the test computes independently by replaying the pending inputs from the quantised snapshot; `renderPose` at +0 ms is still at the old position, at +50 ms halfway, at +100 ms exactly `current`.
- **Snap:** `teleport(2, 0)` → `snapped`; `renderPose` at +0 ms equals `current`.
- **Below the threshold:** `teleport(0.03, 0)` → `none`, `current` unchanged, no offset.
- **Burst of delayed snapshots:** hold delivery for 30 ticks, then deliver the 10 queued snapshots in one go: all reconcile `none`; `pendingCount()` equals `nextSeq() − 1 − lastAck`; a cloned predictor that reconciles only the last of them ends with an identical `current`.
- **Stale ack:** reconcile with ack 50, then with ack 40 → `stale`, nothing changes.
- **Late input on the server** (queue empty for one tick, so the server repeats the last move): the result is `none` or `smoothed`, and the following snapshots return to `none`.
- **Overflow:** 300 steps without reconciling keep 256 entries; reconciling with an ack older than the oldest kept entry replays what remains without throwing.
- **Rejoin:** `firstSeq = 413` (a keyframe with `ack: 412`) → the first message has `seq: 413`, the next 414.
- `renderPose(0.5)` with no offset is the midpoint of `previous` and `current`; facing byte 249 → byte 7 at 0.5 is ≈ 0 rad (shortest arc).
- `buildInputMsg(7, { mx: 1, my: -1, dash: false, interact: true, throw: false, prep: false })` deep-equals `{ seq: 7, mx: 1, my: -1, prep: false, interact: true }`.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/game/prediction apps/web/src/game/coreAdapter` passes.

### Task 10: Tick clock and interpolation buffers

**Difficulty:** hard — clock estimation from arrival times must stay monotonic through stalls and bursts, and interpolation must never extrapolate.
**Milestone:** 3.6
**Depends on:** nothing (the shared constants are built).
**Files:**
- `apps/web/src/game/clock.ts`, `apps/web/src/game/clock.test.ts` (create)
- `apps/web/src/game/interpolation.ts`, `apps/web/src/game/interpolation.test.ts` (create)

**Interfaces:**
- Produces:
```ts
// clock.ts
// TICK_RATE and INTERPOLATION_DELAY_MS are imported from @kc/shared (constants), not redefined
export const INTERP_DELAY_TICKS = (INTERPOLATION_DELAY_MS * TICK_RATE) / 1000; // 6
export const LAG_AFTER_MS = 500;
export class TickClock {
  constructor(opts?: { windowSize?: number /* 40 samples = 2 s */; snapTicks?: number /* 30 */ });
  onSnapshot(tick: number, nowMs: number): void;
  serverTick(nowMs: number): number;      // float; never lower than the value returned by the previous call
  renderTick(nowMs: number): number;      // serverTick - INTERP_DELAY_TICKS
  msSinceSnapshot(nowMs: number): number; // Infinity before the first snapshot
  isReady(): boolean;
  reset(): void;
}
// interpolation.ts
export interface Pose2D { x: number; y: number; facing: number }
export const TELEPORT_DIST = 1.5;
export class PoseBuffer {
  constructor(capacity?: number /* 32 */);
  push(tick: number, pose: Readonly<Pose2D>): void;   // a tick older than the newest is ignored; the same tick replaces
  sample(tick: number, out: Pose2D): boolean;         // false when empty
  latestTick(): number | null;
  clear(): void;
}
export class PoseBufferSet<K> {
  push(key: K, tick: number, pose: Readonly<Pose2D>): void;
  sample(key: K, tick: number, out: Pose2D): boolean;
  delete(key: K): void;
  keys(): IterableIterator<K>;
}
export function lerpAngle(a: number, b: number, t: number): number;
```

**Behaviour:** (`network-protocol.md` §5.3, §5.5; ruling: there is no ping event and `MatchStart.serverTime` is not used, so the clock is estimated from snapshot arrival times)
- Each snapshot gives a sample `offset = tick − nowMs × 0.06`. The target offset is the **maximum** sample over the last `windowSize` samples (the least-delayed arrival). The used offset moves 10% of the way to the target on each snapshot, or jumps to it when they differ by more than `snapTicks` (a rejoin). `serverTick` is clamped to never go below the last value it returned, so a burst of late snapshots never moves time backwards.
- `PoseBuffer.sample(t)`: before the oldest → the oldest; after the newest → the newest (hold, no extrapolation); between `a` and `b` → linear in tick for x and y and `lerpAngle` for facing; if `a` and `b` are more than `TELEPORT_DIST` apart → `a` until `b.tick`, then `b`.

**Tests:**
- Snapshots every 50 ms (ticks +3) with a constant 40 ms delay: after 1 s, `serverTick(now)` is within 0.5 tick of the true tick and `renderTick` is exactly 6 less.
- The delay rises from 40 ms to 140 ms and stays: within 3 s the estimate follows the new delay (within 1 tick).
- A 600 ms stall, then 12 snapshots arriving within 5 ms: `serverTick` sampled every 16 ms across the whole period never decreases.
- A jump of +600 ticks (rejoin) is adopted on the next snapshot.
- `msSinceSnapshot` passes 500 ms 500 ms after the last snapshot.
- Poses at tick 100 (x 0) and 103 (x 3): `sample(101.5)` → 1.5; `sample(99)` → 0; `sample(110)` → 3.
- Teleport: (0, 0)@100 and (5, 0)@103 → `sample(102)` → 0, `sample(103)` → 5.
- Facing 350° → 10° sampled halfway → 0° (± 1e−9).
- Pushing tick 98 after 103 is ignored; pushing 103 again replaces it.
- A burst of 10 poses pushed at once, sampled at the newest tick − 6, gives the right interpolated value.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/game/clock apps/web/src/game/interpolation` passes.

### Task 11: Entity view store

**Difficulty:** hard — keyframe and delta application, consistency detection and the derived indexes are the base of the whole scene.
**Milestone:** 3.6, 4.9
**Depends on:** Task 6 (`net/protocol.ts` exists); the shared match types (built).
**Files:**
- `apps/web/src/game/entityView.ts`, `apps/web/src/game/entityView.test.ts` (create)
- `apps/web/src/game/testing/snapshots.ts` (create; builders for test snapshots and `MatchStart`s)
- `apps/web/src/net/protocol.ts` (modify: re-export the room and match wire names every later task uses: `RoomState`, `RoomPlayer`, `RoomPhase`, `SocketErrorCode`, `AckResponse`, `Ack`, `RoomResult`, `RoomResyncResult`, `RoomClosed`, `EmptyPayload`, `MatchStart`, `MatchStartPlayer`, `Snapshot`, `PlayerSnap`, `ItemSnap`, `ItemLoc`, `StationSnap`, `OrderSnap`, `EnvSnap`, `GameEvent`, `MatchResult`, `MatchSaved`, `PlayerMatchStats`, `InputMsg`, `IngredientState`, `CookingMethod`, `DifficultyProfile`, `Stars`, `ServerToClientEvents`, `ClientToServerEvents`, and the value `PLAYER_FLAG`)

**Interfaces:**
- Produces:
```ts
// IngredientState, CookingMethod and PLAYER_FLAG are the shared ones (from ../net/protocol), not redefined.
export interface PlayerView { slot: number; x: number; y: number; facing: number; flags: number; connected: boolean } // tiles, facing byte 0–255
export type ItemLocView =
  | { t: "held"; slot: number } | { t: "station"; id: number } | { t: "in"; item: number; index: number }
  | { t: "floor"; x: number; y: number } | { t: "fly"; x: number; y: number; dx: number; dy: number }; // tiles
export interface ItemView { id: number; def: string; state: IngredientState | null; method: CookingMethod | null; progress: number; burn: number; stack: { plates: number; bowls: number } | null; loc: ItemLocView }
export interface StationView { id: number; type: string; x: number; y: number; onFire: boolean; progress: number; plates: number; bowls: number }
export interface OrderView { id: number; recipeId: string; duration: number; expiresAtTick: number }
export interface ApplyResult {
  applied: boolean; full: boolean; inconsistent: string | null;
  itemsAdded: readonly number[]; itemsRemoved: readonly number[]; itemsChanged: readonly number[];
  stationsChanged: readonly number[]; ordersChanged: boolean; envChanged: boolean; hudChanged: boolean;
}
export class EntityView {
  constructor(stations: readonly { id: number; type: string; x: number; y: number }[]); // LevelRuntime.stations
  readonly tick: number; readonly hasKeyframe: boolean;
  readonly timeLeft: number; readonly score: number; readonly combo: number;
  readonly players: ReadonlyMap<number, PlayerView>;
  readonly items: ReadonlyMap<number, ItemView>;
  readonly stations: ReadonlyMap<number, StationView>;
  readonly orders: readonly OrderView[];
  readonly env: ReadonlyMap<string, EnvSnap>;
  readonly itemSnaps: ReadonlyMap<number, ItemSnap>;       // the raw wire entries, for game-core promptFor (SnapViewInput.items)
  readonly stationSnaps: ReadonlyMap<number, StationSnap>; // the latest StationSnap per id (SnapViewInput.stations)
  apply(s: Snapshot): ApplyResult;
  heldBy(slot: number): ItemView | null;
  onStation(stationId: number): ItemView | null;
  contentsOf(itemId: number): readonly ItemView[];   // sorted by loc.index
  floorItems(): readonly ItemView[];
  flyingItems(): readonly ItemView[];
  ownSnap(slot: number): PlayerSnap | null;          // the raw entry from the last applied snapshot, for reconciliation
}
```

**Behaviour:** (contracts §4.2 for delta semantics)
- Before the first keyframe, a delta is not applied: `applied: false`, `inconsistent: "delta before keyframe"`.
- A delta whose `tick ≤ view.tick` is ignored (`applied: false`, not inconsistent). A keyframe is always applied.
- Keyframe: the item table is cleared first, then players, items, stations' dynamic fields, orders and env are all replaced; items missing from it are reported in `itemsRemoved`. A later delta whose changes are older than the keyframe is harmless (deltas carry absolute values; contracts §4.2).
- Delta: `players` replaced (the list holds **present** players only, so a slot that is missing has left the match); each `ItemSnap` replaces that item whole (a new id → `itemsAdded`; an existing one → `itemsChanged` only if a field differs); `removedItems` are deleted (an unknown id is ignored, contracts §4.2); each `StationSnap` replaces the station's dynamic fields (absent = false / 0); `orders` present → the whole list is replaced and `ordersChanged`; `env` (a whole list when present) merged by `id`. `itemSnaps` and `stationSnaps` are updated in the same pass.
- After applying, every item location is checked: a `held` slot exists in `players`, a `station` id exists, an `in` container exists and is not the item itself or one of its own containers, no slot holds two items, no station holds two items directly. A failure sets `inconsistent` with a short reason (the runtime then asks for `room:resync`).
- Units: `PlayerSnap.x/y` and floor/fly `x, y, dx, dy` ÷ 100 (a floor item's `x, y` is its tile centre); facing stays a byte. `OrderView.expiresAtTick = snapshot.tick + round(timeLeft × 60)`. `hudChanged` is true when `score`, `combo` or `ceil(timeLeft)` changed.
- The indexes behind `heldBy`, `onStation` and `contentsOf` are updated inside `apply`, not rebuilt on each call.

**Tests:**
- Keyframe with 3 items, then a delta removing 1 and adding 1 → `items.size` 3, `itemsRemoved: [old]`, `itemsAdded: [new]`.
- A delta changing only an item's `progress` → `itemsChanged: [id]`; the same item data again at a later tick → `itemsChanged: []`.
- A delta with the same `tick` as the current one → `applied: false`, `inconsistent: null`.
- A delta before any keyframe → `inconsistent`.
- `removedItems: [999]` (unknown) → ignored, `inconsistent: null`.
- A delta whose `players` lacks slot 2 → `players.has(2)` is false.
- `itemSnaps.get(id)` is the exact last `ItemSnap` object received for that id; a keyframe without it removes it.
- `loc: { t: "in", item: 77, index: 0 }` with 77 missing → `inconsistent`; an item inside itself → `inconsistent`.
- Station delta `{ id: 4, onFire: true }`, then `{ id: 4 }` → `onFire` false.
- `orders` absent in a delta → kept; present → replaced with `ordersChanged`; `expiresAtTick` = tick + timeLeft × 60.
- `heldBy(1)` returns the item with `loc { t: "held", slot: 1 }`; after it moves to station 9, `heldBy(1)` is null and `onStation(9)` returns it.
- `contentsOf(plate)` is sorted by index when contents arrive out of order.
- A floor item at `{ x: 350, y: 420 }` → `loc.x` 3.5, `loc.y` 4.2.
- `hudChanged`: `timeLeft` 100.0 → 99.9 gives false (both display 100); 99.9 → 99.0 gives true; a score change gives true.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/game/entityView` passes.

### Task 12: Socket client, room store, connection manager and phase routing

**Difficulty:** hard — reconnection, server-driven rejoin, session replacement and phase-based navigation interact in ways that are easy to get subtly wrong.
**Milestone:** 3.6, 3.8
**Depends on:** Tasks 6, 7, 11 (wire names in `net/protocol.ts`); `room:none` in the shared `RoomServerEvents` (ruling; cross-track need, built). Server Tasks 13 and 16 for manual runs.
**Files:**
- `apps/web/src/net/socket.ts` (create)
- `apps/web/src/net/roomClient.ts`, `apps/web/src/net/roomClient.test.ts` (create)
- `apps/web/src/net/connection.ts`, `apps/web/src/net/connection.test.ts` (create)
- `apps/web/src/net/testing/fakeSocket.ts` (create; test helper)
- `apps/web/src/state/room.ts`, `apps/web/src/state/room.test.ts` (create)
- `apps/web/src/app/RoomPhaseRouter.tsx`, `apps/web/src/app/RoomPhaseRouter.test.tsx` (create)
- `apps/web/src/app/App.tsx` (modify: `connection.start()` once, mount `<RoomPhaseRouter />` inside the router)
- `apps/web/src/i18n/en.ts`, `apps/web/src/i18n/vi.ts` (modify: add `error.offline`: "You're offline. Reconnecting…" / "Bạn đang mất kết nối, đang kết nối lại…")

**Interfaces:**
- Produces:
```ts
// net/socket.ts
export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
export function createGameSocket(): GameSocket; // io({ path: "/socket.io", transports: ["websocket"], parser: msgpackParser, autoConnect: false, withCredentials: true })
// net/roomClient.ts
export type AckResult<T> = { ok: true; value: T } | { ok: false; code: SocketErrorCode | "timeout" | "offline" };
export interface RoomClient {
  create(): Promise<AckResult<RoomState>>; join(code: string): Promise<AckResult<RoomState>>; leave(): Promise<AckResult<null>>;
  setReady(ready: boolean): Promise<AckResult<null>>; setChef(chefId: string): Promise<AckResult<null>>; setLevel(levelId: string): Promise<AckResult<null>>;
  start(): Promise<AckResult<null>>; restart(): Promise<AckResult<null>>; backToLobby(): Promise<AckResult<null>>;
  resync(): Promise<AckResult<{ room: RoomState; keyframe: Snapshot | null }>>; // RoomResyncResult.keyframe is optional on the wire
}
export function createRoomClient(getSocket: () => GameSocket | null, onLeft: () => void, timeoutMs?: number /* 5000 */): RoomClient;
export const roomClient: RoomClient;
// state/room.ts
export type ConnectionStatus = "idle" | "connecting" | "connected" | "reconnecting" | "offline";
export interface RoomStoreState {
  room: RoomState | null; status: ConnectionStatus; closedNotice: "closed" | "idle" | null;
  setRoom(r: RoomState | null): void; setStatus(s: ConnectionStatus): void; setClosedNotice(n: "closed" | "idle" | null): void;
}
export const useRoom: UseBoundStore<StoreApi<RoomStoreState>>;
export function selectMyPlayer(s: RoomStoreState, userId: string | undefined): RoomPlayer | null; // userId = useSession user.id (UserDto.id)
export function selectIsHost(s: RoomStoreState, userId: string | undefined): boolean;
// net/connection.ts
export interface MatchSink {
  onMatchStart(m: MatchStart): void; onSnapshot(s: Snapshot): void; onEvents(e: readonly GameEvent[]): void;
  onMatchEnd(r: MatchResult): void; onMatchSaved(s: MatchSaved): void;
  onConnectionChange(connected: boolean): void; onRoomLeft(): void;
}
export class ConnectionManager {
  constructor(opts: { createSocket: () => GameSocket; setTimeout?: typeof setTimeout; clearTimeout?: typeof clearTimeout });
  start(): void;   // subscribes to useSession: connect when authenticated, disconnect when anonymous
  stop(): void;
  setMatchSink(s: MatchSink | null): void;
  socket(): GameSocket | null;
}
export const connection: ConnectionManager;
// app/RoomPhaseRouter.tsx
export function RoomPhaseRouter(): null;
export function routeForPhase(room: RoomState | null, currentPath: string): string | null; // pure; null = stay
```

**Behaviour:** (`network-protocol.md` §2, §3, §6)
- Connect when the session becomes `authenticated`; disconnect and clear the room when it becomes `anonymous` or `unreachable`. Status: `connecting` before the first connect, `connected` on `connect`, `reconnecting` on a `disconnect` that Socket.IO will retry, `offline` when the server disconnected us (`io server disconnect`) or the manager gave up.
- `room:state` → `setRoom`. `room:closed { reason }` → room null, `closedNotice` `idle` when `reason === "idle"`, else `closed`, and a warning toast (`menu.roomClosedIdle` / `menu.roomClosed`); the sink's `onRoomLeft` is called.
- **Room gone while away (ruling: `room:none` replaces the 3-second guess):** the server sends `room:none {}` on connect when the user holds no slot. If the store still has a room (a reconnect after the slot was freed or the room closed), clear it, set `closedNotice: "lost"`, show the warning toast `menu.roomLost` and call `onRoomLeft`. With no room in the store (the first connect after a page load) it changes nothing and shows nothing. There is no timer.
- `session:replaced` → `useSession.getState().expire("replaced")`; `session:expired` → `expire("expired")`; a `connect_error` whose message is `unauthorized` → `expire("expired")`.
- `match:start`, `match:snap`, `match:events`, `match:end`, `match:saved` go to the `MatchSink`; connection changes call `onConnectionChange`. Without a sink they are dropped.
- Room client: each call emits with an ack; requests without fields send `{}` (the shared `EmptyPayloadSchema` rejects `undefined`); it resolves `{ ok: false, code: "timeout" }` after 5 s, and `{ ok: false, code: "offline" }` at once when not connected (nothing emitted). `join` upper-cases the code. A successful `leave` calls `onLeft` (which clears the room and calls the sink's `onRoomLeft`).
- `routeForPhase`: room null and current path in `/lobby`, `/game`, `/results` → `/`; phase `lobby` → `/lobby`; `countdown` or `playing` → `/game`; `results` → `/results`; null when already there. Exception: while the phase is `lobby`, `/settings`, `/how-to-play`, `/profile` and `/history` are allowed (players may browse while waiting) and return null. `RoomPhaseRouter` applies the result with `navigate(path, { replace: true })` whenever the room phase or the path changes.

**Tests:** (`FakeSocket` implements `on`, `off`, `emit` with an ack callback, `connect`, `disconnect`, `connected`, and lets the test fire server events)
- Session `authenticated` → `connect()` called; `anonymous` → `disconnect()` and room cleared.
- `room:state` updates the store; `room:closed { reason: "idle" }` → room null, `closedNotice: "idle"`.
- Reconnect while holding a room, then `room:none` → room null, `closedNotice: "closed"`, one toast, `onRoomLeft` called; a reconnect followed by `room:state` → room kept, no notice.
- `room:none` on the first connect with no room → no notice, no toast.
- `roomClient.leave()` emits `room:leave` with `{}`.
- `session:replaced` → session `anonymous` with notice `replaced`.
- `roomClient.join("abc234")` emits `room:join` with `{ code: "ABC234" }`; ack `{ ok: false, code: "room_full" }` → `{ ok: false, code: "room_full" }`; no ack in 5 s → `timeout`; while disconnected → `offline`, nothing emitted.
- `match:snap` with a sink → `onSnapshot` gets the payload; without a sink → nothing thrown.
- `routeForPhase`: (lobby, "/") → "/lobby"; (playing, "/lobby") → "/game"; (results, "/game") → "/results"; (null, "/game") → "/"; (lobby, "/settings") → null; (playing, "/settings") → "/game"; (null, "/profile") → null.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/net apps/web/src/state/room apps/web/src/app/RoomPhaseRouter` passes.

### Task 13: Match runtime, HUD store, audio bridge and debug hook

**Difficulty:** hard — this joins the fixed-step loop, prediction, the clock, the view store, input and sending, and decides exactly when inputs start, pause and stop.
**Milestone:** 3.6, 3.8, 4.11, 6.5
**Depends on:** Tasks 8, 9, 10, 11, 12; content `getLevel` (built); core Task 10 (`loadLevel`); audio Task 1 (`createAudioEngine`, built) and audio Task 7 (`attachVisibilityHandling`, and `playEvent` mapping through `mapEvent`); the tests use a spy engine.
**Files:**
- `apps/web/src/game/runtime.ts`, `apps/web/src/game/runtime.test.ts` (create)
- `apps/web/src/game/matchController.ts`, `apps/web/src/game/matchController.test.ts` (create)
- `apps/web/src/state/matchHud.ts`, `apps/web/src/state/matchHud.test.ts` (create)
- `apps/web/src/game/audioBridge.ts`, `apps/web/src/game/audioBridge.test.ts` (create)
- `apps/web/src/game/soundDeriver.ts`, `apps/web/src/game/soundDeriver.test.ts` (create)
- `apps/web/src/game/debugHook.ts`, `apps/web/src/game/debugHook.test.ts` (create)
- `apps/web/src/app/App.tsx` (modify: create the controller and register it with `connection.setMatchSink`, attach `inputSampler`, `installDebugHook(window, import.meta.env)`, `unlockAudioOnFirstGesture(window)`, `setSettingsApplier((v) => { applyVolumes(v.audio); inputSampler.setBindings(resolveBindings(v.keyBindings)); })`, `setUiSoundHandler(uiClickSound)`)

**Interfaces:**
- Produces:
```ts
// runtime.ts
export const MAX_STEPS_PER_FRAME = 15;
export interface ChefFrame { slot: number; x: number; y: number; facing: number /* radians */; flags: number; connected: boolean; isLocal: boolean; speed: number }
export interface RenderFrame { nowMs: number; serverTick: number; renderTick: number; chefs: ChefFrame[]; flying: Map<number, Pose2D> } // reused every frame
export type RuntimePhase = "countdown" | "playing" | "ended";
export interface RuntimeListener { onApplied?(r: ApplyResult): void; onEvents?(e: readonly GameEvent[]): void }
export class MatchRuntime {
  constructor(opts: { start: MatchStart; myUserId: string; sampler: InputSampler; send: (m: InputMsg) => void; isConnected: () => boolean; requestResync: () => void; nowMs: () => number });
  readonly start: MatchStart; readonly level: LevelRuntime; readonly mySlot: number;
  readonly view: EntityView; readonly clock: TickClock; readonly predictor: Predictor; readonly world: PredictionWorld;
  readonly phase: RuntimePhase;
  frame(nowMs: number): RenderFrame;   // the only per-frame entry point
  onSnapshot(s: Snapshot): void;
  onEvents(e: readonly GameEvent[]): void;
  onEnd(r: MatchResult): void;
  onConnectionChange(connected: boolean): void;
  subscribe(l: RuntimeListener): () => void;
  eventLog(sinceIndex?: number): readonly { index: number; event: GameEvent }[]; // last 200
  stats(): { snapshots: number; corrections: { smoothed: number; snapped: number }; inputsSent: number };
  dispose(): void;
}
// matchController.ts
export const inputSampler: InputSampler;   // the app-wide sampler on window/document
export const useRuntimeHolder: UseBoundStore<StoreApi<{ runtime: MatchRuntime | null; generation: number }>>;
export function createMatchController(deps: { sampler: InputSampler; send: (m: InputMsg) => void; isConnected: () => boolean; resync: () => void; myUserId: () => string | null }): MatchSink;
// state/matchHud.ts
export type HudConnection = "good" | "lagging" | "lost";
export interface HudState {
  phase: "none" | RuntimePhase; countdown: 3 | 2 | 1 | 0 | null; score: number; combo: number; timerSeconds: number;
  orders: readonly OrderView[]; connection: HudConnection;
  result: MatchResult | null; saved: MatchSaved | null;
  overlayOpen: boolean; captureActive: boolean;
  set(p: Partial<Omit<HudState, "set" | "reset">>): void; reset(): void;
}
export const useMatchHud: UseBoundStore<StoreApi<HudState>>;
// audioBridge.ts — owns the app's one AudioEngine; the only game file that imports ../audio
export const audioEngine: AudioEngine;                       // createAudioEngine()
export function playEvents(events: readonly GameEvent[], mySlot: number): void; // engine.playEvent(e, { localSlot: mySlot }) for each
export function applyVolumes(v: SettingsDto["audio"]): void;  // engine.setVolumes
export function startMatchMusic(): void; export function setFinalTempo(): void; export function stopMatchMusic(): void;
export function setLoop(key: string, name: LoopName | null): void; // startLoop(name, key) / stopLoop(key)
export function playSound(name: OneShotName, options?: PlayOptions): void;
export function uiClickSound(): void;                         // play("uiClick")
export function unlockAudioOnFirstGesture(target: Pick<Window, "addEventListener" | "removeEventListener">): void; // engine.unlock() on the first pointerdown or keydown; also calls attachVisibilityHandling(audioEngine) once
// soundDeriver.ts (pure) — sounds no server event announces
export interface DerivedSoundInput { nowMs: number; mySlot: number; chefs: readonly { slot: number; flags: number }[]; localDashSent: boolean; timeLeft: number; playing: boolean }
export interface DerivedSounds { oneShots: { name: OneShotName; options?: PlayOptions }[]; loopsOn: { key: string; name: LoopName }[]; loopsOff: string[]; finalTempo: boolean }
export class SoundDeriver { update(input: DerivedSoundInput): DerivedSounds; reset(): void }
// debugHook.ts
export function isDebugEnabled(env: { MODE: string; VITE_KC_DEBUG?: string }): boolean;
export function installDebugHook(target: { __kcDebug?: KcDebug }, env: { MODE: string; VITE_KC_DEBUG?: string }): void; // KcDebug as in "Test hooks"
```

**Behaviour:** (`network-protocol.md` §4–§6, `architecture.md` §5)
- Construction: `level = loadLevel(getLevel(start.levelId), start.playerCount)`; `world = createPredictionWorld(level)`; `mySlot` from `start.players` by `myUserId`; `view` built from `level.stations` and given `start.keyframe`; `predictor` from my `PlayerSnap` in the keyframe with `firstSeq = keyframe.ack + 1` (ruling: on rejoin the sequence restarts from the keyframe's ack); `clock.onSnapshot(keyframe.tick, now)`. Phase `countdown`, or `playing` at once if `keyframe.tick ≥ startsAtTick` (a rejoin mid-match).
- `onSnapshot(s)`: `clock.onSnapshot`; `view.apply`; if `inconsistent` → `requestResync()` (at most once per second) and stop here; push every other present player's pose and every flying item into the interpolation sets at `s.tick`; when playing, `predictor.reconcile(view.ownSnap(mySlot), s.ack, now)` and count the correction kind; **the first snapshot with `tick ≥ startsAtTick` switches to `playing` and resets the step accumulator — inputs are sent only from then on (ruling)**; write `useMatchHud` only for changed fields (`hudChanged` → score, combo, `timerSeconds = ceil(timeLeft)`; `ordersChanged` → orders); notify listeners.
- `frame(nowMs)`:
  1. If `playing`, connected, and not ended: `acc += nowMs − lastFrameMs`; run `floor(acc / STEP)` steps, at most `MAX_STEPS_PER_FRAME`, dropping the rest of `acc` when capped; each step is `send(predictor.step(sampler.sample()))`. Never send during `countdown`, after `ended`, or while disconnected (Socket.IO would buffer them and flood the server on reconnect; `network-protocol.md` §6.1 says inputs pause).
  2. Fill `RenderFrame`: my chef from `predictor.renderPose(acc / STEP, nowMs)`; other present chefs and flying items sampled at `clock.renderTick(nowMs)` (positions in tiles, facing in radians); flags and `connected` from the view; `speed` = distance since the previous frame ÷ dt.
  3. Connection: `lost` while disconnected, `lagging` when `msSinceSnapshot > 500`, else `good` (store write only on change).
  4. Sounds: `soundDeriver.update(...)` with the frame's chefs, whether a sent message this frame had `dash`, `timeLeft` and the phase; its one-shots go to `playSound`, its loops to `setLoop`, `finalTempo` to `setFinalTempo()`.
- `sampler.onFocusLost` → if playing and connected, send one `predictor.step(ZERO_INPUT)` at once (`network-protocol.md` §4).
- `onEvents`: `countdown` events set `useMatchHud.countdown` (0 shows "COOK!" and is cleared after 800 ms; `countdown 0` also calls `startMatchMusic()`); `playEvents(events, mySlot)`; listeners; event log.
- `onEnd`: phase `ended`, `result` stored, `stopMatchMusic()`, `setLoop` off for every derived loop.
- `SoundDeriver` (audio plan "How the web track should call it"): footsteps every 0.28 s per chef while its `moving` flag is set (`gain` 1 for my slot, 0.4 for others); `dash` once when `localDashSent`, and once for another chef on the rising edge of its `dashing` flag; `chop` every 0.33 s per chef while its `chopping` flag is set; loop `"spray:<slot>"` (`extinguisher`) while a chef's `spraying` flag is set; `finalTempo` once when `timeLeft ≤ 30` while playing (the 30-seconds-left warning). Cooking and fire loops are derived by Task 16/17 from snapshots and sent through `setLoop`.
- Controller: `onMatchStart` disposes the old runtime, creates a new one, bumps `generation`, resets the HUD store (keeping `overlayOpen`), `sampler.setBlockDefaults(true)`, `sampler.resume("notPlaying")`. `onMatchEnd` stores the result in `useMatchHud` even when no runtime exists (a player who reloads during results gets `match:end` and `match:saved` again from the server, without `match:start`). `onRoomLeft` and a lost session dispose the runtime, set `runtime: null`, `setBlockDefaults(false)`, `suspend("notPlaying")`, `audioEngine.stopAllLoops()`. `onMatchSaved` → `useMatchHud.saved`. A rejoin `match:start` simply rebuilds: the runtime is rebuilt on every `match:start`. There is no input jitter buffer for now (owner decision: measure prediction corrections first); `__kcDebug.stats().corrections` exposes the count, and a buffer in core's input queue is added only if corrections are visible.
- `useMatchHud.overlayOpen` / `captureActive` are mirrored into `sampler.suspend/resume("overlay" | "capture")` by a store subscription in the controller.
- Debug hook getters read `useSession`, `useRoom`, `useMatchHud`, `useRuntimeHolder` and the runtime (`target` and `prompt` come from Task 18's `useTargetStore`; until then they are `null`); positions in tiles, facing as bytes; results are `structuredClone`d and deep-frozen.

**Tests:** (fake sampler, fake `send`, fake time; `MatchStart` from `testing/snapshots.ts` on the starter kitchen; a spy `AudioEngine`)
- During `countdown`, 1 s of `frame` calls sends nothing.
- After a snapshot with `tick ≥ startsAtTick`: 60 frames 16.667 ms apart send exactly 60 messages with consecutive `seq`; `frame(t)` then `frame(t + 1000)` sends exactly 15.
- The first `seq` is the keyframe's `ack + 1`.
- Disconnected → `frame` sends nothing; HUD `connection: "lost"`.
- No snapshot for 600 ms → `lagging`; the next snapshot → `good`.
- `onFocusLost` while playing → one immediate message with `mx: 0, my: 0, prep: false`.
- `suspend("overlay")` → a message still goes out every tick, all zero.
- A snapshot changing only an item's progress does not call `useMatchHud.set`; a score change writes only `score`.
- Three inconsistent snapshots within one second call `requestResync` once.
- `onEnd` → phase `ended`, no more messages, `result` stored, `stopMusic` called.
- Controller: a second `match:start` disposes the first runtime and bumps `generation`; `onRoomLeft` sets `runtime: null` and `isSuspended()` true; `onMatchEnd` with no runtime stores the result.
- `playEvents([{ e: "countdown", n: 0 }], 0)` calls `engine.playEvent` with `{ localSlot: 0 }`; `countdown 0` through the runtime calls `startMusic` once.
- `SoundDeriver`: a chef moving for 1 s gives 4 footsteps (at 0, 0.28, 0.56 and 0.84 s) at gain 1 for my slot and 0.4 for another; a `dashing` rising edge of another chef gives one `dash`; `spraying` on → loop `spray:1` on, off → `spray:1` in `loopsOff`; `timeLeft` crossing 30 gives `finalTempo` once.
- `unlockAudioOnFirstGesture`: the first `keydown` calls `unlock` once and removes the listeners.
- Debug hook: absent for `MODE: "production"`; present for `MODE: "test"` and for `VITE_KC_DEBUG: "1"`; `match()` is null without a runtime; with one, it returns deep-frozen data whose mutation throws in strict mode and leaves the runtime unchanged; `me.seq` grows as messages are sent.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/game apps/web/src/state/matchHud` passes.

### Task 14: Lobby screen and the Play panel

**Difficulty:** medium — a screen built from existing components and the room client, with host-only rules.
**Milestone:** 3.7
**Depends on:** Tasks 5, 7, 12; content `CHEFS`, `listLevels({ includeTest })`, `getLevel` (built); core Task 10 (`loadLevel`).
**Files:**
- `apps/web/src/screens/menu/PlayPanel.tsx`, `PlayPanel.module.css`, `PlayPanel.test.tsx` (create, under `apps/web/src/screens/menu/`)
- `apps/web/src/screens/menu/MainMenuScreen.tsx` (modify: add the Play panel)
- `apps/web/src/screens/lobby/LobbyScreen.tsx`, `LobbyScreen.module.css`, `LobbyScreen.test.tsx` (create)
- `apps/web/src/screens/lobby/ChefPicker.tsx`, `ChefPicker.module.css` (create)
- `apps/web/src/screens/lobby/LevelPicker.tsx`, `LevelPicker.module.css` (create)
- `apps/web/src/screens/lobby/LevelMiniMap.tsx`, `LevelMiniMap.module.css`, `LevelMiniMap.test.tsx` (create)
- `apps/web/src/screens/lobby/lobbyRules.ts`, `lobbyRules.test.ts` (create)
- `apps/web/src/app/routes.tsx` (modify: `/lobby` inside `RequireAuth`)

**Interfaces:**
- Consumes: `roomClient`, `useRoom`, `selectIsHost`, `selectMyPlayer` (Task 12); `useSession` (Task 6); UI components.
- Produces:
```ts
export function PlayPanel(): JSX.Element;
export function LobbyScreen(): JSX.Element;
export function ChefPicker(p: { value: string; onChange(id: string): void; testIdPrefix: string; disabled?: boolean }): JSX.Element; // reused by Profile
export function LevelMiniMap(p: { levelId: string; playerCount: 2 | 3 | 4; cell?: number }): JSX.Element;
// lobbyRules.ts (pure)
export function startState(room: RoomState, myUserId: string): { canStart: boolean; hint: "notHost" | "needPlayers" | "needReady" | null };
export function effectivePlayerCount(room: RoomState): 2 | 3 | 4;            // connected players clamped to MIN_PLAYERS..MAX_PLAYERS
export function pickableLevels(mode: string): readonly string[];            // listLevels({ includeTest: mode === "test" }).map((l) => l.id)
```

**Behaviour:** (`network-protocol.md` §3; layout in "Screen layouts → Lobby")
- Play panel: `Create room` → `roomClient.create()` (loading state; the phase router then opens `/lobby`); the join row uses `TextField kind="code"`, Join is enabled at 6 characters, errors show under the field (`menu-join-error`, `errorMessage`). The `offline` error of either request goes away once the connection is up.
- Lobby: code chip with copy (`navigator.clipboard.writeText`, success toast `lobby.codeCopied`); four `PlayerSlot`s from `room.players` by slot; chef picker → `setChef` (optimistic highlight, reverted on error); the ready button toggles `setReady`; the level picker is interactive only for the host → `setLevel`; mini-maps draw the level grid as coloured cells (`MAP_COLORS`) for `effectivePlayerCount` (extra stations included); Start → `start()`; errors → `lobby-error` and an error toast; Leave → `leave()`. Leave, Ready and Start share a row that stays at the bottom of the window (sticky, with `scroll-padding-bottom` so the focused control is never under it, and an equal negative `scroll-margin-bottom` on the row's buttons so that focusing them does not scroll the page); in a window 480 px high or less it sits after the content.
- `startState` (host = `room.hostUserId === useSession user.id`): not host → `notHost`; fewer than `MIN_PLAYERS` connected players → `needPlayers`; any connected player not ready → `needReady`; else `canStart`.
- The difficulty panel is added by Task 21; this task leaves a `<section>` with `data-testid="lobby-difficulty"` showing only the level name and blurb.

**Tests:**
- `startState`: host alone → `needPlayers`; host + 1 not ready → `needReady`; both ready → `canStart: true`; a disconnected unready player does not block; non-host → `notHost`.
- `effectivePlayerCount` with 1 connected → 2; with 3 → 3.
- `otherLevels("production", …)` has no `test-kitchen`; `otherLevels("test", …)` has it (Milestone 11; it was `pickableLevels`).
- Lobby render with a 2-player room (fake stores): `lobby-slot-0` has `data-host="true"`, `lobby-slot-2` `data-state="empty"`; non-host's `lobby-level-*` buttons have `aria-disabled="true"`; clicking `lobby-chef-basil` calls `setChef("basil")`.
- Play panel: typing "abc2" leaves Join with `aria-disabled="true"`; "abc234" enables it and submits "ABC234"; a `room_not_found` result shows its message.
- `LevelMiniMap` for `starter-kitchen` renders 14 × 10 cells.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/screens/lobby apps/web/src/screens/menu` passes, and with the server from milestone 3 two browsers can create, join by code, pick chefs, ready up and start.

### Task 15: Game screen — canvas, renderer kit, camera, blockout kitchen, chefs, countdown, Reconnecting overlay

**Difficulty:** hard — this sets up the per-frame path (one runtime frame per animation frame, refs only), the renderer kit, the camera fit and the reconnect overlay that every later scene task builds on.
**Milestone:** 3.7, 3.8
**Depends on:** Tasks 5, 13; renderer Task 3 (`createRendererKit`) and Task 4 (`fitGameCamera`, `RENDER_SETTINGS`, `QUALITY_PRESETS`); core `LevelRuntime` (Task 10).
**Files:**
- `apps/web/src/screens/game/GameScreen.tsx`, `GameScreen.module.css`, `GameScreen.test.tsx` (create)
- `apps/web/src/screens/game/ReconnectingOverlay.tsx`, `ReconnectingOverlay.test.tsx` (create)
- `apps/web/src/screens/hud/CountdownOverlay.tsx`, `CountdownOverlay.module.css`, `CountdownOverlay.test.tsx` (create)
- `apps/web/src/scene/coords.ts`, `coords.test.ts` (create; plain numbers, no `three` import)
- `apps/web/src/scene/kit.ts` (create: the React context that holds the canvas's `RendererKit`)
- `apps/web/src/scene/GameCanvas.tsx` (create)
- `apps/web/src/scene/RuntimeDriver.tsx` (create)
- `apps/web/src/scene/frameBus.ts`, `frameBus.test.ts` (create)
- `apps/web/src/scene/cameraFit.ts`, `cameraFit.test.ts` (create; a thin wrapper around `fitGameCamera`)
- `apps/web/src/scene/CameraRig.tsx` (create)
- `apps/web/src/scene/blockout.ts`, `blockout.test.ts` (create)
- `apps/web/src/scene/LevelBlockout.tsx` (create)
- `apps/web/src/scene/chefObject.ts`, `chefObject.test.ts` (create)
- `apps/web/src/scene/ChefsLayer.tsx` (create)
- `apps/web/src/app/routes.tsx` (modify: `/game` inside `RequireAuth`)

**Interfaces:**
- Consumes: `MatchRuntime`, `RenderFrame`, `ChefFrame`, `useRuntimeHolder`, `useMatchHud` (Task 13); `useRoom` (Task 12); `useSettings` (Task 6); from `@kc/game-renderer`: `createRendererKit`, `RendererKit`, `fitGameCamera`, `RENDER_SETTINGS`, `QUALITY_PRESETS`, `DIMENSIONS`.
- Produces:
```ts
// coords.ts (contracts §5.3)
export const FLOOR_ITEM_Y = 0.05; export const FLY_Y = 0.9;
export interface XYZ { x: number; y: number; z: number }      // structurally compatible with three's Vector3
export function tileCenter(tx: number, ty: number): { x: number; z: number };      // (tx + 0.5, ty + 0.5)
export function gridToWorld<T extends XYZ>(x: number, y: number, height: number, out: T): T; // grid x -> world x, grid y -> world z
export function facingToRotationY(facingRadians: number): number;  // π/2 − θ (models face +z at rotation 0)
// kit.ts
export function useRendererKit(): RendererKit;                   // throws outside GameCanvas
// frameBus.ts — per-frame fan-out outside React
export function publishFrame(f: RenderFrame): void;
export function subscribeFrame(cb: (f: RenderFrame) => void): () => void;
export function latestFrame(): RenderFrame | null;
// cameraFit.ts
export function levelBox(level: LevelRuntime, out?: Box3): Box3;    // (0, 0, 0)–(width, DIMENSIONS.wallHeight.back, height); replaced by LevelView.bounds in Task 17
export function hudFitOptions(viewport: { width: number; height: number }): CameraFitOptions; // { hudTop: layout.band / height, hudBottom: layout.bottom / height } with layout = hudLayoutFor(viewport) from ui/hudLayout.ts (as built, Milestone 4: band 152 px normal, 94 px small; was a fixed 148)  // History: the UI rework replaced this; order cards now show raw ingredients with step signs, and the HUD scales continuously with the window (apps/web/src/ui/hudLayout.ts).
// blockout.ts
export function buildBlockoutLevel(level: LevelRuntime): Group;   // instanced floor, walls, water, gangplank, one box per station type, MAP_COLORS
// chefObject.ts
export interface ChefObject { root: Object3D; carryAnchor: Object3D; setFrame(c: ChefFrame, dt: number): void; dispose(): void }
export function createBlockoutChef(chefId: string, slot: number): ChefObject;      // capsule in CHEF_COLORS + ring in the slot colour
// components
export function GameScreen(): JSX.Element;
export function GameCanvas(p: { runtime: MatchRuntime }): JSX.Element;
export function RuntimeDriver(p: { runtime: MatchRuntime }): null;                // the one useFrame that calls runtime.frame + publishFrame + kit.update
export function CameraRig(p: { level: LevelRuntime }): null;
export function CountdownOverlay(): JSX.Element | null;
export function ReconnectingOverlay(): JSX.Element | null;
```

**Behaviour:**
- `GameScreen` reads `useRuntimeHolder` and ignores a runtime whose `start.matchId` differs from the room's `matchId`; while there is no usable runtime it shows `app-loading`, and when the room is in `countdown`/`playing` and no runtime could be built (a `match:start` arrived but built none, or none arrived within 5 s of being connected) it shows a fallback panel with Reload and Leave room. It renders a full-viewport `div[data-testid="game-canvas"]` with `<GameCanvas key={generation} runtime={runtime} />`, then the HUD layer (Task 19 adds it), `CountdownOverlay` and `ReconnectingOverlay`. No React state changes per frame.
- `GameCanvas`: `<Canvas orthographic shadows="percentage" dpr={[1, QUALITY_PRESETS[q].maxPixelRatio]} gl={{ antialias: true, powerPreference: "high-performance", toneMapping: RENDER_SETTINGS.toneMapping, toneMappingExposure: RENDER_SETTINGS.toneMappingExposure, outputColorSpace: RENDER_SETTINGS.outputColorSpace }} frameloop="always">` where `q = useSettings.value.graphics.quality`. It creates one kit with `createRendererKit({ quality: q })` in a `useMemo`, provides it through `kit.ts`, and calls `kit.dispose()` on unmount. Children: `RuntimeDriver`, `CameraRig`, `LevelBlockout`, `ChefsLayer`, a hemisphere light and one directional light (the renderer's lighting rig replaces them in Task 22).
- `RuntimeDriver`: `useFrame((state, dt) => { publishFrame(runtime.frame(performance.now())); kit.update(dt, state.camera); }, -1)` — negative priority runs it before the default-priority callbacks and leaves rendering automatic (a positive priority would turn automatic rendering off). `kit.update` runs exactly once per frame.
- `ChefsLayer`: one `ChefObject` per `start.players` entry, created imperatively in a `useEffect` and added to a `group` ref; one `useFrame` (priority 0) reads the latest frame from the bus and calls `setFrame` on each present chef (a chef missing from the frame is hidden). Chef positions never touch React state.
- `chefObject.setFrame`: position from `gridToWorld(x, y, 0)`, `rotation.y = facingToRotationY(facing)`, a 2 Hz bob of ±0.04 while `moving`, a dash stretch (scale z 1.15) while `dashing`, greyed material while not `connected`.
- `CameraRig`: on mount and on every size change, `fitGameCamera(camera, levelBox(level), size, hudFitOptions(size))` on the default orthographic camera. The renderer owns the 55° angle and the fit math.
- `CountdownOverlay`: shows `useMatchHud.countdown` 3, 2, 1 as `--kc-text-countdown` digits and 0 as `hud.go` ("COOK!"), each entering with `kc-pop`; `data-testid="hud-countdown"` with `data-n`. The countdown is 2D UI owned by this track (the renderer's `TextFx.countdown` is not used in the Milestone 3 Game screen).
- `ReconnectingOverlay`: a `dialog` `Modal` without a close button, shown while `useRoom.status` is `reconnecting` or `offline`, mounted once by `App`, over whatever screen a player in a room is on (the lobby's Ready and Start and the host's buttons on the results are disabled meanwhile); after 15 s it adds `game.reconnecting.slow`; `data-testid="reconnecting-overlay"`. When the connection returns, the server's `match:start` rebuilds the scene (Task 13) and the overlay closes.

**Tests:**
- `coords`: `tileCenter(3, 4)` → `{ x: 3.5, z: 4.5 }`; `facingToRotationY(Math.PI / 2)` → 0 (facing +y = +z); `facingToRotationY(0)` → π/2; for every byte f, `facingToRotationY(f · 2π / 256)` equals the renderer's `yawFromGridDirection(cos θ, sin θ)` within 1e-9 (checked in `cameraFit.test.ts`, which may import the renderer).
- `cameraFit`: `levelBox` of the starter kitchen is (0, 0, 0)–(14, 1.3, 10); `hudFitOptions({ width: 1280, height: 720 })` → `hudTop` 152/720, `hudBottom` 24/720; after `fitGameCamera` with them on a real `OrthographicCamera`, every corner of the box projects inside the viewport below the HUD band (152 px at 1280×720 and 1920×1080, 94 px at 640×360; checked at all three sizes). *History: the UI rework replaced this; order cards now show raw ingredients with step signs, and the HUD scales continuously with the window (`apps/web/src/ui/hudLayout.ts`).*
- `buildBlockoutLevel` for the starter kitchen: the floor `InstancedMesh` has as many instances as floor tiles plus station tiles; walls count = `#` tiles.
- `createBlockoutChef("basil", 2)` ring colour is `SLOT_COLORS.lime`; `setFrame` with `x: 2.5, y: 3.5, facing: 0` → `root.position` (2.5, 0, 3.5) and `rotation.y` π/2.
- `frameBus`: two subscribers both receive a published frame; an unsubscribed one does not.
- `CountdownOverlay` with `countdown: 0` renders "COOK!" (en) / "NẤU!" (vi) and `data-n="0"`; with `null` renders nothing.
- `ReconnectingOverlay`: status `reconnecting` → visible; after 15 s (fake timers) the slow text appears; status `connected` → gone.
- `GameScreen` with no runtime shows `app-loading`; with a runtime it renders `game-canvas` (Canvas mocked with `vi.mock("@react-three/fiber")` returning a `div`).

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/scene apps/web/src/screens/game apps/web/src/screens/hud` passes, and with the server two browsers see each other's capsule chefs move smoothly in the blockout kitchen, the countdown plays, the console shows no `PCFSoftShadowMap` warning, and turning one browser's network off for 5 s (DevTools offline) shows "Reconnecting…" and then resumes.

### Task 16: Scene view-model — model keys, dish lookup, item placement, station indicators, ambient loops

**As built (Milestone 4):** the files live in `apps/web/src/game/view/` (not `scene/view/`), plus a test helper `testing.ts` that builds an `EntityView` from item and station snaps. Where the burn timer lives: `burn` is on the vessel (the pot, pan or steamer on a stove) or on the ingredient lying on a grill, never on a vessel's contents; cooking `progress` is on the ingredients. `stationIndicators` and `ambientLoops` read it from there (a stove's cook loop is active when the vessel's `burn > 0` or any content is cooking; a progress ring is chop on a board, cook on a stove or grill, none elsewhere).

**Difficulty:** medium — contained pure functions with clear rules, but many cases.
**Milestone:** 4.9
**Depends on:** Tasks 11, 15 (`scene/coords.ts`); content `getRecipe`, `itemKindOf`, `findTransition` and the model-key functions (built); core Task 25 (`isExactDish`, `componentOf` in the public index).
**Files:** under `apps/web/src/game/view/`: `modelKeys.ts`, `modelKeys.test.ts`, `dishLookup.ts`, `dishLookup.test.ts`, `itemPlacement.ts`, `itemPlacement.test.ts`, `stationIndicators.ts`, `stationIndicators.test.ts`, `ambientLoops.ts`, `ambientLoops.test.ts` (create). These files import no `three` and no `@kc/game-renderer` (they stay pure); the renderer's key fallback, item anchors, content arrangement and station facing are used by Task 17.

**Interfaces:**
- Produces:
```ts
// dishLookup.ts — display only; the server decides what is served
export function exactDish(container: "plate" | "bowl", contents: readonly ItemView[], menu: readonly RecipeDef[]): string | null;
// = the first recipe r in menu with isExactDish({ container, contents: contents.map(componentOf-of-view) }, r), else null.
//   componentOf gets { kind: itemKindOf(def), def, state, method }; a non-ingredient content means null.
// modelKeys.ts — most specific key; the renderer's registry.resolve() walks the fallbacks (cooked:<method> → cooked)
export function modelKeyForItem(item: ItemView, view: EntityView, menu: readonly RecipeDef[]): string;
// itemPlacement.ts (FLOOR_ITEM_Y and FLY_Y from ../../scene/coords, Task 15, which imports no three)
export type ItemPlacement =
  | { parent: "chef"; slot: number }                                 // attach to that chef rig's carry anchor (floor-space (0, 0.5, 0.46); the rig scales the item by DIMENSIONS.carryScale 0.65 and resets it to 1 on detach)
  | { parent: "station"; stationId: number }                         // at LevelView.itemAnchor(stationId)
  | { parent: "item"; containerId: number; index: number; hidden: boolean } // arranged by the renderer's arrangeContents; hidden under a dish model
  | { parent: "world"; x: number; y: number; z: number };           // floor (FLOOR_ITEM_Y) and flying (FLY_Y; the runtime overrides with the interpolated pose)
export function placeItem(item: ItemView, view: EntityView, hiddenByDish: ReadonlySet<number>): ItemPlacement;
// stationIndicators.ts — the renderer's RingKind names, drawn as DOM ProgressRings by Task 18
export interface Indicator { ring: { kind: "chop" | "cook" | "wash" | "burn"; progress: number /* 0..1 */ } | null; warning: boolean; fire: boolean }
export function stationIndicator(stationId: number, view: EntityView): Indicator | null;   // null when nothing to show
// ambientLoops.ts — audio LoopName and renderer FxLoopKind names
export interface LoopSpec { id: string; sound: LoopName | null; fx: "steam" | "frySpatter" | "grillSmoke" | "smoke" | "flames" | null; stationId: number }
export function activeLoops(view: EntityView): ReadonlyMap<string, LoopSpec>;
export function diffLoops(prev: ReadonlyMap<string, LoopSpec>, next: ReadonlyMap<string, LoopSpec>): { start: LoopSpec[]; stop: LoopSpec[] };
```

**Behaviour:**
- `exactDish` uses game-core's `componentOf` and `isExactDish` only; no matching code is written here (contracts O-22).
- `modelKeyForItem` (content's model-key functions): ingredient → `ingredientModelKeys(def, state, method)[0]` (the method key for cooked/burnt with a method); `pot`/`pan`/`steamer` → `cookwareModelKey(def)`; `plate`/`bowl` → `dishModelKey(recipeId)` when `exactDish` matches its contents, else `containerModelKey(def, false)`; `extinguisher` / `dirty-stack` → `equipmentModelKey(def)`; an unknown def → `item:unknown` (Task 17 shows a blockout box).
- `placeItem`: `held` → `chef`; `station` → `station`; `in` → `item` with the content index and `hidden` when the container is in `hiddenByDish`; `floor` → world `(x, FLOOR_ITEM_Y, y)` in tiles (the tile centre); `fly` → world `(x, FLY_Y, y)`.
- `stationIndicator` (`game-design.md` §3; contracts §4.1 "no progress field on cookware"): a burning station → `{ ring: null, warning: false, fire: true }`; a sink with `progress > 0` → ring `wash`; for the item on the station and, if it is cookware or a container, its contents: any `burn > 0` → ring `burn` with the highest burn, and `warning` when it is ≥ 50 (4 s of the 8 s); otherwise any `0 < progress < 100` → ring `chop` on a board, else `cook`, with the **lowest** such value; otherwise null.
- `activeLoops`: per stove whose cookware holds an ingredient with `0 < progress < 100` or `burn > 0`: pot → sound `boil`, fx `steam`; pan → `fry`, `frySpatter`; steamer → `steam`, `steam`; per grill with an item cooking → `grill`, `grillSmoke`; any item with state `burnt` on a heat station → an extra fx `smoke` loop without sound; per burning station (`onFire`) → `fire`, `flames`. Ids are the audio plan's keys: `"cook:<stationId>"` for the cooking loop, `"smoke:<stationId>"`, `"fire:<stationId>"`. Fire loops come from the snapshot's `onFire`, so a rejoin restores them without the `fireStart` event.

**Tests:**
- `exactDish`: fried-rice contents in any order → `"fried-rice"`; one carrot missing → null; the right items on a bowl → null; egg cooked with `boil` where the recipe needs `fry` → null (real content recipes).
- `modelKeyForItem`: chopped pork → `ingredient:pork:chopped`; fried egg → `ingredient:egg:cooked:fry`; a plate holding all four fried-rice components → `dish:fried-rice`; a plate with two → `container:plate`; `dirty-stack` → `item:dirty-stack`.
- `placeItem`: a held item → `{ parent: "chef", slot }`; an item on station 7 → `{ parent: "station", stationId: 7 }`; contents of a dish plate are `hidden`; a floor item at loc (350, 450) → world (3.5, 0.05, 4.5).
- `stationIndicator`: board with chopping progress 40 → ring `chop` 0.4; pot with two ingredients at 30 and 70 → `cook` 0.3; pot with burn 60 → `burn` 0.6 and `warning`; burn 20 → `burn` 0.2, no warning; burning counter → `fire: true`; empty counter → null.
- `activeLoops` + `diffLoops`: a pan starting to fry adds `cook:<id>` with sound `fry` and fx `frySpatter`; when it finishes cooking and has no burn the loop stops; when it starts burning the loop starts again; a station with `onFire` has `fire:<id>`.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/game/view` passes.

### Task 17: Kitchen scene with renderer models — level, stations, items, carried items, chefs, effects

**As built (Milestone 4):** `LevelStatic.tsx` exports the hook `useLevelStatic(kit, parent, level, levelId)`, which returns the `LevelView`. `CameraRig` takes `bounds: Box3` (`levelView.bounds`, read only) instead of the level. `ChefsLayer` is a plain class (no JSX) managing one rig per player, driven by `KitchenScene`'s single per-frame update (it has no `useFrame` of its own). An item whose key has no model is created through the registry's `create(key)`, so it gets the renderer's visible blockout and one development warning; the layer does not pre-resolve to an unknown key first (the code at the time of the sync still did, `create(resolve(key) ?? "item:unknown")`; a fix is in progress to make the code match this requirement). `StationLayer` also stops every loop and its sound on dispose.

**Difficulty:** hard — imperative object management (create, swap, reparent, dispose) driven by snapshot changes, async model loading, and the per-frame update path must stay allocation-free.
**Milestone:** 4.9
**Depends on:** Tasks 15, 16; renderer Tasks 7 (`createChef`, `ChefRig`), 11–13 (`setCookwareLiquid`, `liquidFor`, `setStackCounts`, `setHeatActive`, `arrangeContents`, dish models), 14 (`buildLevel`, `LevelView`) and 18 (`createFxSystem`, `fxColorFor`).
**Files:**
- `apps/web/src/scene/levelLayout.ts`, `levelLayout.test.ts` (create: `LevelRuntime` → the renderer's `LevelLayout`)
- `apps/web/src/scene/LevelStatic.tsx` (create; replaces `LevelBlockout` in the canvas)
- `apps/web/src/scene/ItemLayer.ts`, `ItemLayer.test.ts` (create)
- `apps/web/src/scene/StationLayer.ts`, `StationLayer.test.ts` (create)
- `apps/web/src/scene/effectsForEvents.ts`, `effectsForEvents.test.ts` (create)
- `apps/web/src/scene/gangplank.ts`, `gangplank.test.ts` (create)
- `apps/web/src/scene/KitchenScene.tsx` (create)
- `apps/web/src/scene/chefObject.ts` (modify: `createChefObject(kit, chefId, slot)` wrapping the renderer's `ChefRig`; the blockout chef stays for tests)
- `apps/web/src/scene/ChefsLayer.tsx` (modify: rig drive input and gestures)
- `apps/web/src/scene/CameraRig.tsx`, `apps/web/src/scene/GameCanvas.tsx` (modify: mount `KitchenScene`; frame the camera on `LevelView.bounds`)

**Interfaces:**
- Consumes (renderer Public API): `RendererKit`, `buildLevel`, `LevelLayout`, `LevelView`, `createChef`, `ChefRig`, `ChefDriveInput`, `yawFromGridDirection`, `setCookwareLiquid`, `liquidFor`, `setStackCounts`, `setHeatActive`, `arrangeContents`, `createFxSystem`, `FxSystem`, `FxLoopHandle`, `fxColorFor`; `kit.registry.resolve` / `create`. Audio through the bridge: `setLoop`, `playSound`.
- Produces:
```ts
// levelLayout.ts
export function levelLayoutFrom(level: LevelRuntime, levelId: string): LevelLayout; // tiles as-is; stations { id, type, x, y, ingredient: crateIngredient ?? undefined }
// ItemLayer.ts
export class ItemLayer {
  constructor(root: Object3D, kit: RendererKit, levelView: LevelView, menu: readonly RecipeDef[]);
  sync(view: EntityView, changes: ApplyResult, chefRig: (slot: number) => ChefRig | null): void; // after each applied snapshot
  update(frame: RenderFrame): void;                     // per frame: flying items only
  objectFor(itemId: number): Object3D | null;
  dispose(): void;
}
// StationLayer.ts
export class StationLayer {
  constructor(levelView: LevelView, fx: FxSystem, sound: (key: string, name: LoopName | null) => void);
  sync(view: EntityView): void;                         // stacks, heat glow, fire, ambient loops
  dispose(): void;                                      // stops every loop
}
// effectsForEvents.ts (pure over plain positions)
export type FxCall = { burst: FxBurstKind; at: { x: number; y: number; z: number }; color?: number };
export function effectsForEvents(events: readonly GameEvent[], view: EntityView, anchor: (stationId: number) => { x: number; y: number; z: number }): FxCall[];
// gangplank.ts (pure)
export function gangplankVisual(env: EnvSnap, def: GangplankDef, tick: number): { extension: 0 | 1; warning: boolean };
export function KitchenScene(p: { runtime: MatchRuntime }): JSX.Element;
```

**Behaviour:**
- `LevelStatic`: `buildLevel(kit, levelLayoutFrom(level, levelId))`; the `LevelView.root` replaces the blockout, and `CameraRig` now fits `levelView.bounds`. Station facing, env models and static merging are the renderer's (`inferFacing`).
- `ItemLayer.sync`: `itemsAdded` → create a holder `Group` and load `kit.registry.create(kit.registry.resolve(key) ?? "item:unknown")` for `modelKeyForItem` (a `Promise` result is awaited; a model that resolves after the item was removed is discarded); `itemsChanged` → recompute the key and swap the model only if it changed (raw → chopped), keeping the holder; `itemsRemoved` → remove and dispose the holder. Then place every changed item per `placeItem`: `chef` → `rig.attach(holder)`; `station` → world root at `levelView.itemAnchor(id)`; `item` → collect the container's visible content models and call `arrangeContents(containerObject, models)`; cookware gets `setCookwareLiquid(obj, liquidFor(def, contents))`; a dirty stack gets `setStackCounts(obj, stack)`. Geometries and materials belong to the kit and are never disposed here.
- `ItemLayer.update`: only flying items are moved (position from `frame.flying`, preallocated `Vector3`s, no allocations); held items follow their rig's carry anchor (the rig applies `DIMENSIONS.carryScale` on attach and resets the scale on detach; the layer never scales the anchor).
- `StationLayer.sync`: plate and bowl stacks, the sink and the dirty return → `setStackCounts(levelView.station(id), { plates, bowls })`; a stove whose cookware is cooking or a grill with an item → `setHeatActive(station, true)`, else false; ambient loops from `diffLoops(activeLoops(view))` → `fx.loop(kind, levelView.station(id))` handles kept by id (`stop()` on removal) and `sound(id, name)` (the audio bridge's `setLoop`, keys `cook:<id>` and `fire:<id>`).
- `effectsForEvents` (renderer "Suggested wiring"): `chopDone` → `chopFlecks` at the board holding the item with `fxColorFor(ingredient)`; `orderServed` → `confetti` and `sparkle` at the serving window nearest the serving chef; `fireOut` → `extinguish` at the station; others → none. The score "+total" pop is DOM (Task 18).
- Chefs: `createChef(kit, chefId, { slot })` per player; each frame `rig.setFacing(facingToRotationY(c.facing))` and `rig.update(dt, { speed, dashing, activity, carrying: view.heldBy(slot) !== null, connected })`, where `activity` is `chop`/`wash`/`spray` from `PLAYER_FLAG`, and `cook` for 1.0 s after a `place` event by that chef into cookware (the renderer's suggested rule; there is no cooking flag). A rising `dashing` flag → `fx.burst("dashPuff", feet)`. Rig `chopHit` events → `chopFlecks` at the board in front. Gestures: `pickup` → `play("pickUp")`, `place` → `"putDown"`, `throw` → `"throw"`, `catch` → `"catch"`, `orderServed` → `"serve"` for that slot.
- Gangplank (only levels with a `gangplank` environment): `gangplankVisual` from the latest `EnvSnap` — `extension` 1 in phase 0, 0 in phase 1; `warning` while extended and `tick − since ≥ ticks(extendedSeconds) − 90` (the last 1.5 s) — then `levelView.setGangplank(extension, warning)` whenever it changes. **As built, Milestone 5:** `scene/gangplank.ts` exports `gangplankLook(level)`, which returns `(env, tick) => look | null` over game-core's `ENV_MECHANICS.gangplank` and keeps the last good look on a bad snapshot; `KitchenScene` draws the plank at `max(view.tick, predictor.predictedTick())`, the tick the local prediction is at; the view is updated on every frame while the retract warning is on (so the planks rock and the lamps blink) and only on change while steady.
- `KitchenScene`: creates `fx = createFxSystem(kit)` and adds `fx.root`; owns one `useFrame` (priority 0) that pulls the latest frame from the bus, updates chefs, then `itemLayer.update`. (`kit.update` in `RuntimeDriver` advances fx, water and every other kit-owned resource.) It subscribes to the runtime for `onApplied` (→ `itemLayer.sync`, `stationLayer.sync`, gangplank) and `onEvents` (→ effects and rig gestures). On unmount it disposes the layers, `fx` and the chef rigs.

**Tests:** (plain `three` objects and a real `createRendererKit()`, whose blockout models work without WebGL)
- `levelLayoutFrom(starter kitchen)` has the level's width, height, tiles and one station per `StationInstance`, crates with their ingredient.
- `ItemLayer`: keyframe with a held pork → its holder is attached to slot 0's rig carry anchor; delta changing it to chopped on a board → the model key becomes `ingredient:pork:chopped` and the holder sits at `levelView.itemAnchor(board)`; delta removing it → the holder is gone and a late-resolving model is not attached anywhere.
- A plate that becomes a complete fried rice → the plate object is the `dish:fried-rice` model and its four content holders are invisible.
- A flying item follows `frame.flying` across two `update` calls.
- `StationLayer`: plate stack with `plates: 3` → `setStackCounts` called with 3 (spy); later `plates: 1` → 1; a pan that starts frying calls `sound("cook:<id>", "fry")` once and `fx.loop("frySpatter", …)` once; `dispose` stops it (`sound("cook:<id>", null)` and `handle.stop()`).
- `effectsForEvents` for `chopDone` on an item on board 7 → one `chopFlecks` at board 7's anchor.
- `gangplankVisual`: phase 0 since 181 with 10 s extended → no warning at tick 600, warning at tick 691; phase 1 → extension 0, no warning.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/scene` passes, and in a real browser a 2-player Fried rice match in the Starter Kitchen shows the renderer's models, carried items in the chefs' hands, cooking loops and effects (screenshots checked as in master task 4.12).

### Task 18: Targeting highlight, action prompts and world-anchored labels

**As built (Milestone 4):** `scene/TargetLayer.tsx`, `scene/targetDriver.ts` (`TargetDriver`) and `scene/promptTracker.ts` (`PromptTracker`) do the work this text puts inside `KitchenScene` (the prompt computation, the highlight, the final `anchors.project`); `KitchenScene` mounts `<TargetLayer runtime>`. The scene registers its lookup with `registerSceneLookup(levelViewLookup(levelView, objectFor), 1)` (`scene/sceneLookup.ts`); the blockout's lookup (`scene/blockoutLookup.ts`) is the priority-0 fallback, and the highest priority wins. `promptLabel` takes a fourth argument, `slot`: `promptLabel(t, prompt, view, slot)`. Labels are written with an `!important` inline `transform` (so no stylesheet rule can pin them to the corner), and a label is hidden behind the HUD bands taken from `hudLayoutFor(size)` (`scene/anchors.ts`: 152 px top and 24 px bottom normally, 94 and 12 in the small layout). `__kcDebug.match().target` and `.prompt` are filled from the target store (`state/target.ts`). The global reduced-motion rule stops animations and transitions only. *History: the UI rework replaced this; order cards now show raw ingredients with step signs, and the HUD scales continuously with the window (`apps/web/src/ui/hudLayout.ts`).*

**Difficulty:** hard — the prompt must come from game-core's own rules on snapshot data, and the DOM labels must follow 3D positions every frame without React renders.
**Milestone:** 4.9
**Depends on:** Tasks 15, 16; core Task 25 (`promptFor`, `Prompt`, `Target`, `InteractRule`, `PrepKind`, `SnapViewInput`); renderer Task 20 (`createTargetHighlight`).
**Files:**
- `apps/web/src/game/view/promptLabel.ts`, `promptLabel.test.ts` (create)
- `apps/web/src/state/target.ts`, `apps/web/src/state/target.test.ts` (create)
- `apps/web/src/scene/anchors.ts`, `anchors.test.ts` (create)
- `apps/web/src/scene/KitchenScene.tsx` (modify: compute the prompt each frame, drive the highlight, call `anchors.project` last)
- `apps/web/src/screens/hud/WorldLabels.tsx`, `WorldLabels.module.css`, `WorldLabels.test.tsx` (create)
- `apps/web/src/screens/game/GameScreen.tsx` (modify: mount `WorldLabels`)
- `apps/web/src/i18n/en.ts`, `apps/web/src/i18n/vi.ts` (modify: replace the `prompt` namespace by the keys below)

**Interfaces:**
- Produces:
```ts
// promptLabel.ts (pure)
export interface PromptLabel { eKey: MessageKey | null; eParams: Params; spaceKey: MessageKey | null }
export function promptLabel(t: T, p: Prompt, view: EntityView): PromptLabel;
// state/target.ts
export const useTargetStore: UseBoundStore<StoreApi<{ prompt: Prompt | null; set(p: Prompt | null): void }>>; // set() is a no-op when target, interact kind, prep and subject are unchanged
// anchors.ts
export class AnchorRegistry {
  register(id: string, el: HTMLElement, world: (out: Vector3) => boolean): () => void; // world() returns false to hide
  project(camera: Camera, size: { width: number; height: number }): void;           // writes style.transform / visibility
}
export const anchors: AnchorRegistry;
export function WorldLabels(): JSX.Element;
```
- Catalogue keys (both languages; contracts §9 "`prompt.<InteractRule kind>`"):

| Key | en | vi |
|---|---|---|
| `prompt.takeFromCrate` | Take {item} | Lấy {item} |
| `prompt.pickUp` | Pick up {item} | Cầm {item} |
| `prompt.takeClean` | Take a {item} | Lấy một {item} |
| `prompt.takeDirty` | Grab the dirty dishes | Ôm chồng chén bẩn |
| `prompt.loadSink` | Put in the sink | Bỏ vào bồn rửa |
| `prompt.putDown` | Put down | Đặt xuống |
| `prompt.addToCookware` | Add {item} | Cho {item} vào |
| `prompt.addToContainer` | Add {item} | Cho {item} vào |
| `prompt.scoopIngredient` | Scoop up {item} | Xúc {item} lên |
| `prompt.pourIntoContainer` | Pour it out | Đổ ra |
| `prompt.pourFromCookware` | Scoop from the {item} | Múc từ {item} |
| `prompt.serve` | Serve! | Trả món! |
| `prompt.trash` | Throw away | Vứt đi |
| `prompt.empty` | Empty it | Đổ bỏ |
| `prompt.drop` | Drop | Thả xuống đất |
| `prompt.chop` | Chop | Thái |
| `prompt.wash` | Wash | Rửa |
| `prompt.spray` | Spray | Xịt |

**Behaviour:**
- `KitchenScene` calls, each frame, `promptFor({ slot: mySlot, body: predictor.current, level, items: view.itemSnaps, stations: view.stationSnaps, menu })` (`menu` = the level's menu recipes from `getRecipe`) and `useTargetStore.set` (which notifies only on change). Targeting and the E/Space rules are game-core's; nothing here decides what E or Space does.
- `promptLabel`: `interact.kind === "reject"` → `eKey: null` (hidden); `trash` whose `subject` is cookware or a container → `prompt.empty`; any other kind → `prompt.<kind>`; `{item}` = `itemLabel(t, subject, state, method)` with the state and method of the item the prompt is about (looked up from `view` by the target or held item; `null` for crates, so a crate shows the raw name). `spaceKey` = `prompt.<prep>` or null.
- Highlight: `createTargetHighlight(kit)` added to the scene, `setSlot(mySlot)`; each frame `setTarget(levelView.stationProxy(target.stationId))` for a station target, `setTarget(itemLayer.objectFor(target.itemId))` for a floor item, `setTarget(null)` for none. The renderer draws the outline in the slot colour.
- `KitchenScene` finally calls `anchors.project(camera, size)`.
- `WorldLabels` (DOM, `--kc-z-world-labels`, `pointer-events: none`): name tags for each present chef (`Badge slot`, `hud.nameTagYou` for me; as built, Milestone 5, a tag never shrinks: `flex-shrink: 0`; the name span is ellipsised at 140 px and the " (you)" / " (bạn)" suffix is a separate span that always stays; the name is shown as typed in both languages, `Badge` `upper={false}`); the prompt above the target (**as built, Milestone 5:** `scene/promptPlacement.ts` places it above the ring with 28 px clearance, flips it below when the acting chef or the top HUD band is in the way, and clamps it sideways; contents: `KeyCap small` with the bound key label + the `promptLabel` text; `data-testid="hud-prompt"` with `data-e` = the interact kind (empty when hidden) and `data-space` = the prep kind); a `ProgressRing` per station whose `stationIndicator` is not null, at `levelView.ringAnchor(id)` (the set of ringed stations lives in a tiny store updated only when a station gains or loses an indicator or changes ring kind; values are written per frame through `setRingValue`; `warning` uses the ring's `warning` variant); stack counts `×N` on plate and bowl stacks; a speech bubble `hud.dishRejected` over the chef for 1.5 s on `dishRejected` (`bubble-<slot>`), and the same bubble with `hud.needsPlate` on an `interactRejected` with `nothing_to_serve` while the chef holds filled bread that is a dish of the level's menu but for the plate (the one dish that is carried without a plate or bowl); `+total` score pops at the serving window on `orderServed` (`kc-rise-fade`); a `done` ring for 0.6 s on `chopDone`/`cookDone`.

**Tests:**
- `promptLabel` (with prompts built by hand in the `Prompt` shape): `{ interact: { kind: "takeFromCrate" }, subject: "pork" }` → "Take Pork" (en) / "Lấy Thịt heo" (vi); a reject → `eKey` null; `trash` with subject `pan` → `prompt.empty`; prep `chop` → `spaceKey` `prompt.chop`.
- `useTargetStore.set` with an equal prompt does not notify subscribers.
- `AnchorRegistry.project` with an `OrthographicCamera` looking at the origin: an anchor at the target point is placed at the viewport centre; `world()` returning false sets `visibility: hidden`.
- `WorldLabels` with a stubbed target store renders `hud-prompt` with `data-e="takeFromCrate"` and the text "Take Pork" in en and "Lấy Thịt heo" in vi.
- Integration (real core, real content): on the starter kitchen with a keyframe putting my chef at a crate facing it, the `KitchenScene` prompt computation gives `interact.kind` `takeFromCrate` with the crate's ingredient as `subject`.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/game/view apps/web/src/scene apps/web/src/screens/hud apps/web/src/state/target` passes, and in a real browser the highlight and prompt follow the chef and match what E and Space then do.

### Task 19: HUD — order queue, score and combo, timer, connection badge, event feedback

**As built (Milestone 4, fix round 1):** one module, `apps/web/src/ui/hudLayout.ts`, says how much of the window the HUD occupies. It exports `HUD_CARD` (152×136 since Milestone 10, the order card's size, checked against `OrderCard.module.css` by a test), `HUD_CLUSTER` (304×104, the top-right cluster of timer, connection badge, gear, score and combo, in two rows), `isSmallViewport` (width ≤ 900 or height ≤ 480; the same test for the CSS and the camera fit), `hudLayoutFor`, `usableShare` and `visibleOrderCount`. The band the camera keeps clear is 152 px in the normal layout and 94 px in the small layout (scale 0.6); the bottom margin is 24 and 12 px. The HUD sets `--hud-scale`, `--hud-top`, `--hud-side`, `--hud-bottom`, `--hud-cluster-w` and `--hud-cluster-h` on its root (and `data-size`) from `hudLayoutFor(window size)`; `Hud.module.css` has no media query (a test forbids one). `hudFitOptions` (`scene/cameraFit.ts`) and the world-label cut-off (`scene/anchors.ts`) use the same `hudLayoutFor`. Order cards that do not fit between the left edge and the cluster are cut newest-first (the oldest order is the most urgent) and a `+N` chip (`hud-orders-more`, `hud.moreOrders`) is shown; at least one card is always shown. *History: the UI rework replaced this; order cards now show raw ingredients with step signs, and the HUD scales continuously with the window (`apps/web/src/ui/hudLayout.ts`).*

**Difficulty:** medium — composed from existing components; the order bars are written per frame through refs.
**Milestone:** 4.9
**Depends on:** Tasks 5, 13, 15; content `getRecipe` (built).
**Files:** under `apps/web/src/screens/hud/`: `Hud.tsx`, `Hud.module.css`, `OrderQueue.tsx`, `OrderQueue.test.tsx`, `orderCardData.tsx`, `orderCardData.test.tsx`, `ScoreBox.tsx`, `ScoreBox.test.tsx`, `TimerBox.tsx`, `TimerBox.test.tsx`, `ConnectionBadge.tsx`, `ConnectionBadge.test.tsx`, `HudFlash.tsx`, `ControlsHint.tsx`, `hudEvents.ts`, `hudEvents.test.ts` (create); `apps/web/src/screens/game/GameScreen.tsx` (modify: mount `Hud`).

**Interfaces:**
- Produces:
```ts
export function Hud(): JSX.Element;
export function buildOrderCardData(t: T, order: OrderView): OrderCardData;   // icons: fallback dots until Task 21
export function orderFraction(order: OrderView, serverTick: number): number;  // clamp((expiresAtTick - serverTick) / (duration * 60), 0, 1)
export interface HudEffects { toasts: { variant: "info" | "warning"; key: MessageKey; params?: Params; about?: string }[]; flash: boolean; cardStatus: { id: number; status: "served" | "expired" }[]; comboLost: boolean }
export function hudEffectsForEvents(events: readonly GameEvent[], names: ReadonlyMap<number, string>, prevCombo: number, gone?: ReadonlySet<number>, own?: number): HudEffects; // names: slot → displayName from MatchStart.players; gone: slots the room no longer has; own: this player's slot
```

**Behaviour:** (layout in "Screen layouts → Game")
- `OrderQueue` renders `useMatchHud.orders` (re-renders only when the list changes) as `OrderCard`s with `hud-order-<id>`; each card's bar ref is updated from the frame bus with `orderFraction` and `setOrderBar` (green > ⅔, yellow > ⅓, red ≤ ⅓, matching the tip tiers in `game-design.md` §7). A card that leaves the list because of `orderServed` or `orderExpired` stays for 600 ms with the `served`/`expired` status animation.
- `ScoreBox`: score (`hud-score`, `data-score`) and combo chip (`hud-combo`, `data-combo`, shown from ×2; pops when the store's combo rises).
- `TimerBox`: `m:ss` from `timerSeconds` (`hud-timer`, `data-seconds`); at ≤ 30 s it turns `--kc-chili-700`, pulses, and shows the `hud.lastSeconds` toast once (the music's final tempo is Task 13's `SoundDeriver`).
- `ConnectionBadge`: `hud-connection` with `data-status`; good = success badge + wifi icon, lagging = warning, lost = danger + wifi-off.
- `HudFlash`: a full-screen red vignette (`kc-flash-red`) on `orderExpired`.
- `hudEffectsForEvents`: `orderExpired` → flash, card `expired`, combo lost when the previous combo > 1; `orderServed` → card `served`; `playerLeft`/`playerBack` → info toasts with the player's name (`hud.playerQuit` in place of `hud.playerLeft` when the room no longer has the player: they left for good; none about the own slot; a newer one about a player replaces the older one); `fireStart` → a warning toast `hud.fire` (at most once per 5 s).
- `ControlsHint`: bottom-left strip of `KeyCap small` + labels for move, interact, prepare, dash, throw using the current bindings; fades out 20 s after play starts.
- The gear `IconButton` (`hud-settings`) sets `useMatchHud.overlayOpen = true` (Task 23 renders the overlay).

**Tests:**
- `orderFraction`: expires at tick 1000, duration 80 s, server tick 1000 − 2400 → 0.5; past expiry → 0.
- `OrderQueue` with 3 orders renders 3 cards in order; publishing a frame updates a bar's width without re-rendering the component (render-count spy).
- After an `orderServed` event for order 2 and a new list without it, card 2 is still present with `served` for 600 ms (fake timers), then removed.
- `TimerBox` at 95 s → "1:35"; at 30 s it has the danger class.
- `ConnectionBadge` with `lagging` → `data-status="lagging"` and the "Laggy" text.
- `hudEffectsForEvents`: `orderExpired` with previous combo 3 → flash, comboLost; `playerLeft` slot 1 with name "Minh" → toast `hud.playerLeft` `{ name: "Minh" }`.
- `buildOrderCardData` for `fried-rice` → title "Fried rice" in en and "Cơm chiên" in vi (`recipe.<id>`, owner's ruling) and 4 components with states cooked/cooked/chopped/chopped.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/screens/hud` passes.

### Task 20: Results screen

**Difficulty:** medium — a screen from existing components with host rules, saving state and the personal-best badge.
**Milestone:** 4.10, 7.4
**Depends on:** Tasks 5, 12, 13. Server Tasks 16 and 18 for manual runs.
**Files:** `apps/web/src/screens/results/ResultsScreen.tsx`, `ResultsScreen.module.css`, `ResultsScreen.test.tsx`, `apps/web/src/screens/results/countUp.ts`, `countUp.test.ts` (create); `apps/web/src/app/routes.tsx` (modify: `/results`); `apps/web/src/i18n/en.ts`, `apps/web/src/i18n/vi.ts` (modify: add `results.missed`: "You missed the end of this match." / "Bạn lỡ mất đoạn kết trận này rồi." and `results.loading`: "Counting the score…" / "Đang tính điểm…").

**Interfaces:**
- Produces:
```ts
export function ResultsScreen(): JSX.Element;
export function countUpValue(target: number, elapsedMs: number, durationMs?: number /* 800 */): number; // ease-out, integer, reaches target exactly
export function savingStatus(result: MatchResult | null, saved: MatchSaved | null, msSinceEnd: number): "saving" | "saved" | "delayed";
export const MISSED_AFTER_MS = 5000;   // results phase with no MatchResult for this long → the "missed" fallback
```

**Behaviour:** (layout in "Screen layouts → Results"; `database-schema.md` §5 retry wording)
- Reads `useMatchHud.result`, `saved`, the room and the session. Player names and chefs come from `useRoom` (`RoomPlayer.displayName`, `chefId`, by `userId`), because `MatchResult.players` has only `userId`, `slot` and `stats` and a reloaded player has no runtime.
- Headline `results.headline.<stars>`; score counts up with `countUpValue`; `StarRating lg reveal` with `results.starThreshold` captions from `result.starThresholds`; stats; `results-personal-best` badge when `saved.personalBests[myUserId]`; saving line `saving` → `saved` when `saved.matchId === result.matchId`, `delayed` (`results.savingSlow`) after 10 s without it.
- Plays `fanfare<stars>` once when the first star lands (at once where the stars do not come one by one), via `playSound` (nothing for 0 stars).
- Ruling: `Play again` and `Back to lobby` are host-only. Host: `Play again` → `roomClient.restart()`, `Back to lobby` → `backToLobby()` (the phase router navigates). Others: `results-waiting-host` ("Waiting for the host…") and `Leave room` (`results-leave`) → `leave()`. Ack errors → error toast (`errorMessage`).
- A player who reloads during the results phase gets `match:end` and `match:saved` again from the server (ruling), so the normal screen shows. Until the result arrives the score area shows `results.loading`; only if none has arrived `MISSED_AFTER_MS` after the screen opened does it show `results.missed` (`results-missed`) with the same footer — a fallback, not the normal path.

**Tests:**
- `countUpValue(200, 0)` → 0, `(200, 400)` between 100 and 200, `(200, 800)` → 200, `(200, 5000)` → 200.
- `savingStatus`: no `saved` at 2 s → `saving`; at 11 s → `delayed`; matching `saved` → `saved`; `saved` for another match → `saving`.
- Render as host with a 2-star result → `results-stars` `data-stars="2"`, `results-play-again` enabled, clicking it calls `restart`.
- Render as non-host → no `results-play-again`, `results-waiting-host` shown.
- With `saved.personalBests[me] = true` → `results-personal-best` visible.
- No result: `results.loading` at first; after 5 s (fake timers) `results-missed`; a result arriving at 2 s shows the normal screen and never the missed text.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/screens/results` passes, and in a real browser a finished match shows results on every client, the host's Play again starts a new match, and Back to lobby returns everyone to the lobby.

### Task 21: Rendered icons (recipes, ingredients, chefs) and the map difficulty panel

**Changed in Milestone 11:** the pictures are no longer drawn in the player's browser. `pnpm pictures:build` (`apps/web/pictures`) draws them from the models into two sheets (`apps/web/src/assets/pictures`), `ui/pictures.ts` loads the sheets when the app starts, and `ModelIcon` and `ChefPortrait` show one place of a sheet. `scene/thumbnails.ts` and `useThumbnail.ts` are gone. `apps/web/pictures/pictures.test.ts` fails when a model changed and the pictures were not drawn again. The text below is the first design.

**Difficulty:** medium — an offscreen thumbnail renderer with caching and fallbacks, plus a data panel built from existing components.
**Milestone:** 5.9
**Depends on:** Tasks 14, 17, 19; core `selectProfile` (Task 10); content `getLevel`, `getRecipe` (built); renderer Task 4 (`createIconStage`) and Task 13 (dish models; until a model exists the registry's blockout is rendered).
**Files:**
- `apps/web/src/scene/thumbnails.ts`, `apps/web/src/scene/thumbnails.test.ts` (create)
- `apps/web/src/scene/useThumbnail.ts` (create)
- `apps/web/src/ui/ModelIcon.tsx`, `ModelIcon.module.css`, `ModelIcon.test.tsx` (create)
- `apps/web/src/ui/ChefPortrait.tsx` (modify: rendered `chef:<id>` thumbnail, fallback kept)
- `apps/web/src/screens/hud/orderCardData.tsx` (modify: `ModelIcon` for `dish:<id>` and `ingredient:<id>:<state>`)
- `apps/web/src/screens/lobby/DifficultyPanel.tsx`, `DifficultyPanel.module.css`, `DifficultyPanel.test.tsx` (create)
- `apps/web/src/screens/lobby/LobbyScreen.tsx` (modify: mount `DifficultyPanel` in `lobby-difficulty`)
- `apps/web/src/i18n/en.ts`, `apps/web/src/i18n/vi.ts`, `apps/web/src/i18n/catalogue.test.ts` (modify: delete the unused `recipeSubtitle` namespace and its count check; dish names follow the owner's ruling, no subtitles)

**Interfaces:**
- Produces:
```ts
// thumbnails.ts
export interface ThumbnailBackend { render(model: Object3D, size: number): string | null } // returns a PNG data URL
export function createWebGLBackend(kit: RendererKit): ThumbnailBackend | null;   // null when WebGL is unavailable; uses the renderer's createIconStage(kit)
export class ThumbnailService {
  constructor(backend: ThumbnailBackend | null, kit: RendererKit, schedule?: (cb: () => void) => void /* requestAnimationFrame */);
  get(key: string, size: number): string | null;       // cached URL or null
  request(key: string, size: number): void;            // queues; one render per scheduled callback
  subscribe(cb: () => void): () => void;
}
export const thumbnails: ThumbnailService;
// useThumbnail.ts
export function useThumbnail(key: string, size: number): string | null;
// ui
export function ModelIcon(p: { modelKey: string; size: number; fallback: ReactNode; alt: string }): JSX.Element;
export function DifficultyPanel(p: { levelId: string; playerCount: 2 | 3 | 4 }): JSX.Element;
```

**Behaviour:**
- One shared `WebGLRenderer` on an offscreen canvas (`alpha: true`, `preserveDrawingBuffer: true`, `RENDER_SETTINGS` tone mapping) and one renderer `IconStage` from `createIconStage(kit)` (the game's angle and lighting); each model comes from `kit.registry.create(kit.registry.resolve(key) ?? key)` and is framed with `stage.frame(object)`. The web track owns these rendered icons. Results are cached by `key@size@quality` for the session. **As built, Milestone 5:** one canonical render size per kind (ingredient 64 px, dish and chef 128 px, scaled by CSS wherever shown, so a model is rendered once); the cache holds at most 128 images (`MAX_THUMBNAILS`); blockout models are never rendered as icons (the fallback stays); `GameScreen` calls `thumbnails.setBusy` while a match is in countdown or playing, so nothing is forced during a match (the idle deadline is honoured, and without `requestIdleCallback` nothing is scheduled until `setBusy(false)`); a lost WebGL context is detected before and after a render, the backend is released, the blank result is not cached, and at most 2 retries follow. **Match start:** when the match starts `GameScreen` calls `thumbnails.prepare()`, which makes the icon WebGL context synchronously (before the preload and before the lazily loaded match canvas mounts; in play it makes one only for a page that enters a match already in play), and then `thumbnails.preload(matchIconKeys(menu))` (`scene/thumbnailsPreload.ts` derives every dish on the level's menu and each component from the content data; a test checks the set equals the keys the order cards render), larger icons first so the canvas is resized once. Icon work is held (`setHeld`) from the match canvas's mount until the scene has settled (`ShaderWarmup`'s `onSettled`: a fence placed after the first shown frames has signalled), because an image read waits for the GPU process while it compiles and draws those frames. After that the backend renders in stages across idle slices (compile, draw once the programs report ready, a fence, then the image is encoded asynchronously with `toBlob`); no call waits for a compile or the GPU. While play is on (`setPlaying`) the service makes no context (the one exception is below), renders nothing in one shot and forces no finish: staged draws go on, on the context made at match entry, even when the scene settled only after play started, and a staged render in flight keeps polling without a give-up. An encode that never reports back gives up after `MAX_ENCODE_POLLS` (600 polls, about 10 s) and a failed encode returns at once, each leaving the labelled dot; a shader link failure drops only the icon whose compile it surfaced in and is reported once. Without `requestIdleCallback` (desktop Safari) staged work runs in timer slices during the match; Safari is not a supported browser and this path is untested in a real Safari. A page that enters a match already in play (a reload mid-match) makes the icon context once, at entry (`prepare()` allows one per play, and a second call makes none even if the context has since gone; `GameScreen` tells the service play is on before it calls `prepare()`), and then draws the icons through the same staged, never-forced path: every order card's icons are images within about 1 s of the canvas appearing and later orders' icons are ready on arrival (measured on the development PC, Night Market, 4 players, Medium and High); a reconnect in the same tab keeps the context. Measured on the development PC (4 players, Medium): no long task over 50 ms in play, every order card's icons already images on arrival, and no WebGL context made during play, where before each new dish cost a 130–150 ms task and a new context. Rendering happens one model per animation frame so the lobby stays smooth. If the backend is null, every `get` returns null and the fallback stays.
- `DifficultyPanel` (`game-design.md` §8): `selectProfile(getLevel(levelId), playerCount)` → "With N chefs", order interval, max orders, deadline multiplier, star targets (three small `StarRating`s with scores), plates and bowls, an "extra stations" line when the profile has any, the match length (`formatDuration`), and the menu: one row per recipe with `ModelIcon dish:<id>`, the `recipe.<id>` name, and a difficulty badge. `data-testid="lobby-difficulty"` with `data-player-count`.

**Tests:**
- `ThumbnailService` with a fake backend returning `"data:x"` and a manual scheduler: `request` twice for the same key renders once; `get` returns null before the scheduled callback and `"data:x"` after; subscribers are notified once.
- With a null backend, `get` stays null and nothing is scheduled.
- `ModelIcon` shows the fallback until the service has the URL, then an `<img alt>` with it.
- `DifficultyPanel` for `starter-kitchen` with 3 players (real content data) shows "New order every 18 s", "Up to 4 orders at once", stars 190 / 320 / 550 (the balance model's values) and 2 menu rows ("Bánh mì", "Fried rice" in en; "Bánh mì", "Cơm chiên" in vi), using whatever the content track's data holds for these fields.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/scene/thumbnails apps/web/src/ui/ModelIcon apps/web/src/screens/lobby` passes, and in a real browser the lobby shows chef portraits, recipe icons and the panel updates when a player joins.

### Task 22: Quality settings in the scene — lighting, shadows, ambient occlusion, particles, pixel ratio

**Difficulty:** medium — applying the renderer's presets live without remounting the scene.
**Milestone:** 6.4
**Depends on:** Tasks 6, 17; renderer Task 4 (`QUALITY_PRESETS`, `createLightingRig`, `RENDER_SETTINGS`).
**Files:**
- `apps/web/src/scene/quality.ts`, `apps/web/src/scene/quality.test.ts` (create)
- `apps/web/src/scene/Lighting.tsx` (create)
- `apps/web/src/scene/PostFx.tsx`, `apps/web/src/scene/PostFx.test.tsx` (create)
- `apps/web/src/scene/QualityApplier.tsx` (create)
- `apps/web/src/scene/GameCanvas.tsx` (modify: replace the placeholder lights by `Lighting`, mount `PostFx` and `QualityApplier`)

**Interfaces:**
- Consumes: `QUALITY_PRESETS`, `QualitySettings`, `QualityLevel`, `createLightingRig`, `LightingRig`, `RendererKit` from `@kc/game-renderer`; `useSettings` (Task 6).
- Produces:
```ts
export function applyQuality(target: { kit: { setQuality(q: QualityLevel): void }; renderer: { shadowMap: { enabled: boolean }; setPixelRatio(r: number): void }; scene: Object3D; devicePixelRatio: number }, q: QualityLevel): void;
export function Lighting(p: { levelId: string; bounds: Box3 | null }): null;      // createLightingRig(kit, levelId); rig.fitShadow(bounds) once bounds is not null; disposed on unmount
export function PostFx(): JSX.Element | null;                                    // N8AO only when QUALITY_PRESETS[q].ao !== null (High)
export function QualityApplier(): null;
```

**Behaviour:** (`game-design.md` §11; renderer "Needs from other tracks")
- The presets are the renderer's `QUALITY_PRESETS` (shadows, map size and radius, AO settings, particle scale, `maxPixelRatio`, water waves); nothing is redefined here. `kit.setQuality(q)` makes the lighting rig, the effects and the water follow.
- Canvas: `shadows="percentage"` always (PCF; three r187 removed `PCFSoftShadowMap`, and `shadows` / `shadows="soft"` would log a warning every frame); softness comes from the rig's `shadow.radius`. `gl.shadowMap.enabled` follows the preset.
- `applyQuality`: `kit.setQuality(q)`; sets `shadowMap.enabled = preset.shadows`; marks every material in the scene `needsUpdate = true` when shadows toggle; sets the pixel ratio to `min(devicePixelRatio, preset.maxPixelRatio)`. `QualityApplier` runs it whenever `useSettings.value.graphics.quality` changes, without remounting.
- `Lighting`: `createLightingRig(kit, levelId)`; adds `rig.root`; sets the scene background (and fog when the rig has one); `rig.fitShadow(levelView.bounds)`. Lighting colours live in the renderer, not here.
- `PostFx` (High only, mounted only when `preset.ao` is not `null`): `<EffectComposer multisampling={4}><N8AO aoRadius={ao.aoRadius} distanceFalloff={ao.distanceFalloff} intensity={ao.intensity} quality={ao.quality} halfRes={ao.halfRes} /></EffectComposer>` from `@react-three/postprocessing`. Verified in a headless experiment: N8AO from `@react-three/postprocessing` 3.2.2 renders with an orthographic camera under R3F 9.8.2 and three 0.187 without errors.

**Tests:**
- `applyQuality(fakes, "low")` → `kit.setQuality("low")`, `shadowMap.enabled` equals `QUALITY_PRESETS.low.shadows`, pixel ratio `min(dpr, QUALITY_PRESETS.low.maxPixelRatio)`; then `"high"` with `devicePixelRatio` 3 → pixel ratio `QUALITY_PRESETS.high.maxPixelRatio`, materials flagged when the shadow setting changed.
- `PostFx` renders nothing for `low` and `medium` (mocked `@react-three/postprocessing`), and one `N8AO` with the preset's values for `high`.

**As built (Milestone 6):**
- `Lighting` takes `bounds: Box3 | null` and is mounted from the first commit with the kit, before the level is built: the rig, the scene background and the fog are in place from the level id alone (the previous background and fog are restored on unmount or a level change), and the shadow camera is fitted in its own effect when the bounds arrive, without a new rig. `KitchenScene` has an optional `onLevelView` prop that gives `GameCanvas` the level view (and so the bounds).
- `GameCanvas` passes `shadows="percentage"` as a constant; `QualityApplier` calls `applyQuality` on a quality change.
- `PostFx` (High only) is `<EffectComposer multisampling={4}>` with `N8AO` followed by `Bloom`. It has no tone-mapping effect: `@react-three/postprocessing` sets `gl.toneMapping = NoToneMapping` while the composer is mounted, so its render pass is `SceneRenderPass` (`scene/SceneRenderPass.ts`), which has the scene's materials apply `RENDER_SETTINGS.toneMapping` while they draw into the composer's buffer (`withSceneToneMapping`, `scene/sceneToneMapping.ts`, the one place with this trick: it marks the buffer as three's `isXRRenderTarget`, an internal switch, checked at r187). So the whole scene is drawn with the neutral curve once; `N8AO` and `Bloom` follow without a second mapping, and the final pass only converts to sRGB. What is kept out of tone mapping (`toneMapped: false`: lava, flames, lamps, sky, water) stays out, as at Medium. Medium and Low have no composer and are unchanged. (Changed in Milestone 12; before, a `ToneMapping` effect in `NEUTRAL` mode ended the chain and mapped those too.)
- Match start (as built, replacing the first warm-up that only called `gl.compileAsync`): `ShaderWarmup` (`scene/ShaderWarmup.tsx`, helpers in `ShaderWarmupPrograms.ts`) is the canvas's renderer (frame priority 1) and holds the scene back until it can be drawn without a stall. A draw with a program the driver has not finished linking waits for it on the main thread, which used to freeze the first frames and the countdown. So once the level, chefs, items and effect pools are mounted it issues, in one go, every program the first frames need: the scene's materials, the shadow pass's depth programs (depth stand-ins per caster, compiled with exactly the shadow pass's keys) at shadow qualities, and, at High, the composer's pass programs once its effect passes exist; where a buffer is drawn into (the composer), a private 1×1 `WebGLRenderTarget` is bound for the compile so the keys match (three keys a program on the output colour space and the tone mapping: they follow from whether a render target is bound and, for the scene at High, from `SceneRenderPass`'s flag, so the scene is compiled through `withSceneToneMapping`, and what is transparent once more without it, as the ambient occlusion draws it), and it is bound once at mount while the GPU is idle. Until all of them report ready (`COMPLETION_STATUS_KHR`, which never blocks) nothing is drawn: the canvas stays clear and the match screen's backdrop with the countdown shows through, then the kitchen appears complete. The composer stays off (`PostFx` `enabled={presented}`) until the scene is shown. The simulation, input, network and countdown never wait: they run in other frame callbacks and in the DOM.
- The hold ends anyway when play starts, on a rejoin into a running match (the scene is shown at once), or after `MAX_HOLD_MS` (6 s, counted from the level's first frame; toggles do not extend it): a late compile is better than a hidden kitchen. Shadow or composer toggles mid-match issue programs again but never hide the scene. The composer ref is `undefined` (not `null`) until the composer exists, so the warm-up waits for it, then compiles its passes; a composer switched on mid-match stays disabled until its programs are ready (the waiting state lives in `GameCanvas` as `composerWaits`, passed to the warm-up as `composerWaiting`), so its first frame does not stall; meanwhile the warm-up keeps drawing the plain scene every frame with the renderer's own Neutral tone mapping (put back for that draw, because the mounted composer turns it off), so the picture never freezes and looks like Medium, and it tells `GameCanvas` every frame (`onComposerWarm`) once the programs are ready, so a High, Low, High switch between two frames cannot leave the composer disabled, and `warmedUp` also waits for them and returns to true after the switch. Without `KHR_parallel_shader_compile` (software GL in the end-to-end run) `isReady()` is always true and the scene shows on the first frame.
- Link failures: each program's link status is read once, after it reports ready (`LinkCheck`), and a failure is logged with the program's name and counted; `warmedUp` never turns true with one. Shader info logs are read only when `import.meta.env.MODE !== "production"` (`shaderLogsWanted()`, also for the icon renderer): each read is a synchronous GPU round trip, and the repo's `.env` makes `DEV` true in `vite build`, so the mode is used, not `DEV`. `warmedUp` is true once the scene has been drawn for 3 frames with every program ready and linked, and turns false when the level, shadows or composer change.
- Measured on the development PC (a real GPU, 4 players in one browser, 1280×720, all levels at Medium and High): the first draw used to block for 0.26–1.4 s and the countdown's "2" was late or never shown at High; with the hold the countdown digits change 1000 ± 50 ms apart on every page, and the scene appears 1.0–1.8 s after entering the game screen with no task over 100 ms other than the level build. Accepted and open: the level build is 230–530 ms of JavaScript at match entry; at High in a cold browser with four pages on one GPU the last countdown digit can appear up to about 170 ms late while the GPU is busy with the first post-processing frames (no main-thread task).
- Console warning X3595 from the ambient-occlusion pass's blur at High (N8AO's `PoissonBlur` samples a texture in a loop; harmless, the render targets have no mipmaps) is accepted: it is printed in non-production modes only, since production builds no longer read shader logs.
- Still compiled lazily on first use: materials created late (fire and smoke on stations, plates, burnt food, the gangplank barrier).
- Reduced motion: `scene/reducedMotion.ts` (`prefersReducedMotion`, `subscribeReducedMotion`) reads the OS `prefers-reduced-motion` query (the game has no setting of its own); `GameCanvas` creates the kit with `createRendererKit({ reducedMotion })` and follows changes with `kit.setReducedMotion`; `ScreenTransition` and the Results count-up use the same helper.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/scene/quality apps/web/src/scene/PostFx` passes, and in a real browser switching Low / Medium / High during a match changes shadows and AO at once with no console warnings other than R3F's one-time "THREE.Clock: This module has been deprecated" (R3F 9.8.2 creates a `THREE.Clock`; nothing in this repo can remove it).

### Task 23: Settings screen and in-match overlay with key rebinding

**Difficulty:** medium — tabs built from existing components plus a key-capture state machine that must cooperate with the input sampler.
**Milestone:** 6.6
**Depends on:** Tasks 5, 6, 7, 8, 13, 19.
**Files:** under `apps/web/src/screens/settings/`: `SettingsPanel.tsx`, `SettingsPanel.module.css`, `SettingsPanel.test.tsx`, `AudioTab.tsx`, `GraphicsTab.tsx`, `ControlsTab.tsx`, `ControlsTab.test.tsx`, `LanguageTab.tsx`, `bindingCapture.ts`, `bindingCapture.test.ts`, `SettingsScreen.tsx`, `SettingsOverlay.tsx`, `SettingsOverlay.test.tsx` (create); `apps/web/src/game/fullscreen.ts`, `apps/web/src/game/fullscreen.test.ts` (create); `apps/web/src/screens/game/GameScreen.tsx` (modify: mount the overlay, `inputSampler.onOpenSettings` toggles it); `apps/web/src/app/routes.tsx` (modify: `/settings`).

**Interfaces:**
- Produces:
```ts
// bindingCapture.ts (pure)
export type CaptureState =
  | { t: "idle" } | { t: "capturing"; action: BindingAction; index: 0 | 1; error: "reserved" | null }
  | { t: "conflict"; action: BindingAction; index: 0 | 1; code: string; with: { action: BindingAction; index: 0 | 1 } };
export type CaptureEvent = { t: "start"; action: BindingAction; index: 0 | 1 } | { t: "key"; code: string } | { t: "swap" } | { t: "cancel" };
export function captureReducer(s: CaptureState, e: CaptureEvent, b: ResolvedBindings): { state: CaptureState; bindings: ResolvedBindings | null }; // bindings non-null when they changed
// fullscreen.ts
export function isFullscreen(doc: Document): boolean;
export function toggleFullscreen(doc: Document): Promise<void>;
export function onFullscreenChange(doc: Document, cb: (on: boolean) => void): () => void;
export function SettingsPanel(p: { inMatch: boolean }): JSX.Element;
export function SettingsScreen(): JSX.Element;
export function SettingsOverlay(): JSX.Element | null;
```

**Behaviour:** (layout in "Screen layouts → Settings")
- Sound: three `Slider`s (0–100 ↔ 0–1, ``formatValue={(v) => `${v}%`}``) → `useSettings.update((v) => ({ ...v, audio: { ...v.audio, master } }))`; volumes apply live through the settings applier (Task 13 registers `applyVolumes`).
- Graphics: three choice cards (`settings-quality-*`, `aria-pressed`) with the `settings.quality.*Desc` lines; a Fullscreen `Toggle` (not saved; the browser needs a click each time).
- Controls: a table of `BINDING_ACTIONS` (the shared `KEY_ACTIONS`, labels `bindings.<action>`) with two `KeyCap` buttons each (`settings-bind-<action>-<i>`, `data-code`), labels from `keyLabel` (with `loadLayoutMap()` when available). Clicking starts capture; while capturing, `useMatchHud.captureActive = true` (the sampler is suspended with `capture`), the overlay's `Modal` has `closeOnEscape={false}`, and a window `keydown` listener in the capture phase takes the next key with `preventDefault` + `stopPropagation`. `Escape` cancels; a reserved key shows `settings.bindings.reserved` and keeps capturing; a conflict shows `settings.bindings.conflict` with Swap / Cancel; a free key is assigned. The alternative key of an action can be removed (`settings-bind-clear`); "Reset to defaults" restores `DEFAULT_BINDINGS`. Changes go to `useSettings.update((v) => ({ ...v, keyBindings: toStored(b) }))`.
- Language: two cards (`settings-language-en` / `-vi`) that call `useLanguage.setLang` (the language store is the single source of truth; the settings store mirrors and saves it).
- Save status bottom-right from `useSettings.saveStatus` (`settings-save-status`), with Retry (`useSettings.retry()`) on error. When `loadStatus` is `error` the panel shows `settings.saveStatus.error` with the same Retry, and edits are not saved until the load succeeds.
- `SettingsScreen` = `ScreenFrame` + `SettingsPanel inMatch={false}`.
- `SettingsOverlay`: open while `useMatchHud.overlayOpen`; `hudOverlay` `Modal` with `settings.overlayNote`, the panel, and `Leave match` → a confirm `Modal` → `roomClient.leave()`. Opening sets `overlayOpen` (the sampler sends zero inputs), closing clears it. **The match never pauses:** the runtime keeps stepping, sending and applying snapshots underneath.

**Tests:**
- `captureReducer`: start(throw, 0) + key `KeyR` → bindings with throw `KeyR`, idle; key `KeyE` → conflict with interact 0; then swap → throw `KeyE`, interact `KeyQ`; key `F5` → still capturing with error `reserved`; key `Escape` → idle, bindings null.
- `ControlsTab`: clicking `settings-bind-throw-0` shows "Press a key…", sets `captureActive`; pressing `KeyE` shows `settings-bind-conflict`; `settings-bind-swap` updates both `data-code`s and calls `useSettings.update` once.
- `SettingsOverlay` (with a fake runtime and fake time): while open, `frame()` keeps sending one zero input per tick; a snapshot with a lower `timeLeft` arriving while open changes `hud-timer`; Escape while capturing does not close the overlay; Escape while not capturing does.
- Leave match → confirm → `roomClient.leave` called.
- `toggleFullscreen` calls `requestFullscreen` when off and `exitFullscreen` when on (fake document).

**As built (Milestone 6):**
- Test ids: `settings-bind-clear-<action>` (the Remove button of an action's alternative key) and `settings-close` (the overlay's close button), besides those above.
- `KeyCap` gains the optional props `dataCode` and `ariaLabel`, so a key cap is a named button (`settings.bindings.slotPrimary`, `slotSecondary`, `slotEmpty`, `clearFor`); a refused swap shows `settings.bindings.refused` and focus returns to the key cap. While a conflict is shown only Escape (cancel) and the Swap / Cancel buttons act, so the buttons are reachable by keyboard.
- The match controller owns the flags `overlayOpen` and `captureActive` of `useMatchHud`: they are cleared when a match ends and when the room is left, and kept on a match start only for a rejoin into the same match while it is in `countdown` or `playing`; the overlay's open state is derived from the store. The sampler is suspended (`overlay`, `capture`) while either is set.
- The Graphics tab shows `settings.qualityNote`: edge smoothing is fixed when the canvas is created, so it changes from the next match; the rest applies at once.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/screens/settings apps/web/src/game/fullscreen` passes, and in a real browser rebinding a key works in the next match, survives a reload (saved per account), and the timer keeps running while the overlay is open.

### Task 24: How to play

**Difficulty:** medium — a content screen from existing components and game data, in both languages.
**Milestone:** 6.7
**Depends on:** Tasks 7, 8, 21; content `getRecipe`, `listRecipes`, `listLevels` (built).
**Files:** `apps/web/src/screens/howto/HowToPlayScreen.tsx`, `HowToPlayScreen.module.css`, `HowToPlayScreen.test.tsx`, `apps/web/src/screens/howto/recipeCards.ts`, `recipeCards.test.ts` (create); `apps/web/src/app/routes.tsx` (modify: `/how-to-play`).

**Interfaces:**
- Produces:
```ts
export interface RecipeCardInfo { recipeId: string; container: "plate" | "bowl"; components: readonly { def: string; state: "raw" | "chopped" | "cooked"; method: CookMethod | null }[]; levels: readonly string[] }
export function recipeCards(): RecipeCardInfo[];   // listRecipes() in id-registry order; levels = listLevels() (test-kitchen excluded) whose menu has it
export function HowToPlayScreen(): JSX.Element;
```

**Behaviour:** sections in "Screen layouts → How to play" with the `howto.*` text; `{prepare}`, `{throw}`, `{dash}` filled with `keyLabel` of the player's current primary bindings; the controls section lists every `BINDING_ACTIONS` (shared `KEY_ACTIONS`) entry with its `KeyCap`s; recipe cards show the `recipe.<id>` name (no subtitle), use `ModelIcon` for the dish and ingredients, state badges as on order cards, the container line and `howto.recipes.levels` with `level.<id>` names joined by ", ".

**Tests:**
- `recipeCards()` → 6 entries; `banh-mi` levels `["starter-kitchen", "night-market"]`; `ramen` container `bowl`.
- The screen shows "Bấm Q để ném…" in vi with default bindings, and the new key after rebinding throw to `KeyR` ("Press R to toss…").
- All five `howto-section-*` and six `howto-recipe-*` test ids exist.

**As built (Milestone 6):** the page uses `ScreenFrame` in `fill` mode (the panel takes the remaining height and scrolls inside itself, no height arithmetic); `METHOD_ICON` is exported from `ui/OrderCard.tsx` and shared; the recipe cards are built with `buildOrderCardData` and `componentRow`; the route is inside `RequireAuth`; the throw tip states the catch rule and the plank tip says what happens to a chef and to food on the plank (strings in the `howto` table above).

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/screens/howto` passes.

### Task 25: Profile and match history

**Difficulty:** medium — two screens from existing components with paging and a validated edit form.
**Milestone:** 7.4
**Depends on:** Tasks 6, 7, 14 (`ChefPicker`), 21 (`ChefPortrait`); server Tasks 9 and 19 for manual runs.
**Files:** `apps/web/src/screens/profile/ProfileScreen.tsx`, `ProfileScreen.module.css`, `ProfileScreen.test.tsx` (create); `apps/web/src/screens/history/HistoryScreen.tsx`, `HistoryScreen.module.css`, `HistoryScreen.test.tsx`, `apps/web/src/screens/history/useMatchHistory.ts`, `useMatchHistory.test.ts` (create); `apps/web/src/app/routes.tsx` (modify: `/profile`, `/history`).

**Interfaces:**
- Produces:
```ts
export interface HistoryState { items: readonly MatchHistoryEntry[]; status: "loading" | "idle" | "error" | "done"; loadMore(): void; retry(): void }
export function useMatchHistory(pageSize?: number /* 20 */, client?: Pick<ApiClient, "listMatches">): HistoryState;
export function ProfileScreen(): JSX.Element;
export function HistoryScreen(): JSX.Element;
```

**Behaviour:** (layouts in "Screen layouts")
- Profile loads `getProfile()` (`{ profile: ProfileDto, levelProgress: LevelProgressDto[] }`) and `listMatches({ limit: 5 })`. Display name: validated with `checkDisplayName` on change, saved with `patchProfile({ displayName })` (`profile-display-name-save`, loading state, success toast `profile.updated`, field error on 400 from `fields.displayName`), then `useSession.patchUser({ displayName: profile.displayName })` from the response. Chef: `ChefPicker` with prefix `profile-chef-`, saved immediately with `patchProfile`, reverted on error. Stats tiles (`matchesPlayed`, `bestScore`, `totalStars`), one row per level from `listLevels()` (levels without progress show `profile.notPlayed`), recent matches with "See all" → `/history`.
- History: `useMatchHistory` loads the first page, `loadMore` appends the next page by `nextCursor`, drops duplicate `matchId`s, status `done` when `nextCursor` is null; rows (`history-row-<matchId>`) show the date (`formatDate(endedAt)`), level name, chef portraits from `players[].chefId`, `finalScore`, `StarRating sm` of `stars`, `ordersCompleted` / `ordersFailed`, and a `personalBest` badge.

**Tests:**
- `useMatchHistory` with a fake client: first page 20 items + cursor → `idle`; `loadMore` → 40; a page overlapping by one id → no duplicate; `nextCursor: null` → `done`; a failure → `error`, `retry` refetches the same cursor.
- Profile: display name "a" shows the `too_short` error and gives Save `aria-disabled="true"`; a valid name calls `patchProfile({ displayName })` and updates the session user; clicking `profile-chef-mango` calls `patchProfile({ chefId: "mango" })`.
- A level with progress `{ bestScore: 180, bestStars: 3, matchesCompleted: 4 }` → `profile-level-starter-kitchen` has `data-best-score="180"`, `data-stars="3"`.
- History empty → `history-empty`.

**As built (Milestone 7):**
- Test ids and data attributes. Profile: `profile-username`, `profile-display-name-save`, the chef picker's `profile-chef-<id>` options (they use `aria-selected`), stat tiles `profile-stat-matches`, `profile-stat-best-score` and `profile-stat-stars` (each with `data-value`), `profile-level-<levelId>` for every level from `pickableLevels(MODE)` (`data-best-score`, `data-stars`, `data-matches`, zeros when there is no progress), `profile-recent-<matchId>`, `profile-see-all`, `profile-no-matches`, `profile-scroll` (the scroll region). History: `history-row-<matchId>` (`data-score`, `data-stars`, `data-level`, `data-personal-best`), `history-scroll`, `history-load-more`, `history-empty`, `history-loading`, `history-error` and `history-retry`.
- When either Profile request fails, one error state with Retry shows (`profile.loadFailed`); the History hook's page failure shows `history.loadFailed` with Retry. The empty History state shows only when the list is complete (status `done`) with no items.
- A chef change toasts `profile.updated` like a name change. Chef saves go one at a time: a click while one runs only records the wanted chef, the next save is sent when the running one settles, and a failure goes back to the last chef the server confirmed, so the picker, the session and the server agree.
- Fix round 3: the badge on History rows and Profile recent rows is the shared `PersonalBestBadge` (`screens/history/PersonalBestBadge.tsx`): `history.pb` ("New best" / "Kỷ lục mới") with a hidden description `history.pbHint` (also its `title`), because the stored flag means a personal best when the match was played and an older row can no longer be the best. Below 700 px wide the History table gets tighter cells, wrapping dates and column titles and smaller portraits, so it fits a 640×360 window without sideways scrolling. After "Load more" loads the last page, focus moves to the labelled scroll region (`history-scroll`) when the button has gone.
- Profile and History are routed inside the signed-in layout; the main menu reaches them through `menu.profile` and `menu.history`.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/screens/profile apps/web/src/screens/history` passes.

### Task 26: UI polish and responsiveness pass

**Difficulty:** medium — no new features, but it touches many screens and is checked in a real browser.
**Milestone:** 6.8
**Depends on:** all earlier tasks.
**Files:** `apps/web/src/app/ScreenTransition.tsx`, `ScreenTransition.module.css`, `ScreenTransition.test.tsx` (create); `apps/web/src/app/routes.tsx` (modify: wrap screens); `apps/web/src/i18n/lengths.test.ts` (create); `apps/web/src/app/focusOrder.test.tsx` (create); `apps/web/src/ui/global.css` and the `*.module.css` files under `apps/web/src/ui/` and `apps/web/src/screens/` that the checklist below finds wrong (modify).

**Interfaces:**
- Produces: `export function ScreenTransition(p: { routeKey: string; children: ReactNode }): JSX.Element;` (fade + 12 px rise over `--kc-dur-base`; nothing under reduced motion). The entry animation is clipped from a wrapper (`.clip.entering`, `overflow: clip`, class dropped on `animationend`), not from the translated box, so it adds no scrollable height while it runs and nothing is clipped once settled; the match route (`animate={false}`) never gets it.

**Behaviour / checklist:**
- Every screen at 640×360, 1280×720 and 1920×1080, in both languages: nothing clipped, nothing overlapping, no page scrollbar (History scrolls inside its panel), HUD cards and the timer cluster don't cover the kitchen (the camera safe area is the band of `ui/hudLayout.ts`: 152 px normal, 94 px in the small layout, set on the HUD as CSS variables). *History: the UI rework replaced this; order cards now show raw ingredients with step signs, and the HUD scales continuously with the window (`apps/web/src/ui/hudLayout.ts`).*
- Vietnamese: no clipped diacritics in display text (check "Đỉnh của chóp!", "Bếp Khoai Môn", "Nhà Hàng Nổi"); no uppercase applied in `vi`.
- Every interactive element has a visible `--kc-ring-focus` when reached by Tab; tab order follows the visual order; dialogs trap focus.
- Hover, press and disabled states match "UI design system → Components"; motion respects `prefers-reduced-motion`.
- No raw hex colours outside `tokens.css` and `theme.ts` (grep).

**Tests:**
- `lengths.test.ts`: every button, tab, badge and prompt string (`common.ok`, `common.cancel`, `common.back`, `common.close`, `common.save`, `common.retry`, `common.copy`, `common.copied`, `menu.play`, `menu.createRoom`, `menu.joinRoom`, `menu.join`, `menu.profile`, `menu.history`, `menu.howToPlay`, `menu.settings`, `menu.logout`, `lobby.setReady`, `lobby.setNotReady`, `lobby.start`, `lobby.leave`, `results.playAgain`, `results.backToLobby`, `results.leaveRoom`, `settings.tab.*`, `settings.bindings.swap`, `settings.bindings.clear`, `settings.bindings.reset`, `prompt.*`, `hud.connection.*`, `lobby.host`, `lobby.ready`, `lobby.notReady`, `history.pb`) is at most 24 characters in both languages, with parameters filled with a 10-character sample.
- `focusOrder.test.tsx`: tabbing through Login reaches identifier, password, reveal, submit, register link in that order; through the main menu, Create room comes first and Log out last.
- `ScreenTransition` with reduced motion stubbed on renders children without the animation class.
- A grep test fails if any `.ts`, `.tsx` or `.module.css` file under `apps/web/src` other than `ui/tokens.css`, `ui/theme.ts` and test files contains `#[0-9a-fA-F]{3,8}\b` colour literals (lighting colours come from the renderer's lighting rig, Task 22).

**As built (Milestone 6):**
- `ScreenTransition` wraps the routed screen: it fades and rises 12 px (nothing under reduced motion), and on a route change focus moves to the new screen's `h1` (given `tabindex="-1"`, so by script only; the global `:focus-visible` rule keeps mouse users free of a ring). `ScreenFrame` has a `fill` prop; the main menu bar, Log out and the auth language switch sit in the layout flow, so they cannot cover content in a small window.
- `lengths.test.ts` limits every button, tab, badge and prompt string to 24 characters in both languages; `rawColours.test.ts` is the grep test for colour literals (three literals in `scene/blockout.ts` and `scene/chefObject.ts` are still allowed through a `PENDING_SCENE_FILES` list); `focusOrder.test.tsx` and the field-error announcement (an error that appears on blur is announced; `tabindex="-1"` elements stay out of the modal's focus trap) are tested.
- Compact HUD: in a window 400 px high or less (640×360) the small layout becomes the compact one in `ui/hudLayout.ts`: band 85 px, scale 0.55 (kept until a real-browser pass judges legibility). Only one toast is shown there, the newest error if any error is active, otherwise the newest, on one line with an ellipsis, docked on the bottom edge (`toastDock`: the strip the controls hint uses, over the floor apron below the kitchen); while the controls hint shows (the first 20 s) and at least 200 px are free in the HUD band between the last order card and the score cluster, it goes there instead (`toastInBand`), and with three or more order cards at 640×360 there is no such room and it keeps the bottom strip (accepted); a hidden toast stays mounted and its timer runs from the push. The toast host announces every toast once, at push, through one visually hidden live region (polite for info, success and warning, assertive for errors); no toast element carries a live role. *History: the UI rework replaced this; order cards now show raw ingredients with step signs, and the HUD scales continuously with the window (`apps/web/src/ui/hudLayout.ts`).*
- The language chosen before registering is kept: the choice is mirrored in `sessionStorage` under `kc.keepLanguage`, applied and saved with the next successful settings load, and cleared after that, on reset, on a 401 bootstrap and on a login. A pending settings change is flushed with a `keepalive` PUT on `pagehide` and when the page becomes hidden.
- Layout fixes after the real-browser pass (Milestone 6, all measured at 1280×720 in both languages): the lobby fits the window with the whole menu list visible (from 1101 px wide the difficulty panel is two columns, what the kitchen asks | star targets and the menu, with no inner scroller; the start hint and `lobby-error` share the button row, the hint hidden while an error shows); the main menu, Login, Register and Settings no longer scroll as a page (Settings uses `ScreenFrame` `fill`, and the open tab scrolls inside its panel; the Controls tab's message slot takes no room while empty, so the key table starts under the tabs); at 640×360 Login and the Main menu still scroll as a page (their content is taller than 360 px at the design's minimums; accepted) and so does the lobby; the Results action bar is `position: static` at 480 px high or less, after the content, so the stars show on arrival (sticky in taller windows); the Settings save status takes no room while empty in such a window, so the open tab gets it; chef name tags are painted above stack counts, bubbles and pops (`.anchor:has(> .nametag)` gets a z-index), so the (you) marker is never covered; a toast outside a match stays at the top and can cover the Results title for its few seconds (accepted).
- Tokens: `--kc-shadow-edge-sm` is `0 3px 0 var(--kc-cream-300)` and `--kc-shadow-edge-md` is `0 6px 0 var(--kc-ink-800)` (they used to name `--kc-edge`, which never reaches `:root`, so every box-shadow using them was dropped); `ui/cssVars.test.ts` fails when any `var(--x)` has no declaration.

**Done when:** `pnpm exec vitest run --project @kc/web` (the whole web suite) passes with no warnings, `pnpm lint` and `pnpm --filter @kc/web typecheck` are clean, and every item in the checklist was checked in a real browser with screenshots of each screen in both languages at 1280×720.

### Task 27: Gangplank in prediction (dynamic tiles)

**Difficulty:** medium — the replayed inputs must see the plank exactly as the server will when it processes them.
**Milestone:** 5.5
**Depends on:** Tasks 9, 13; core Task 24 (`applyEnvSnaps` in the public index) and its Milestone 5 follow-up (`predictEnvStep`, `settleChefsOffTiles`).
**Files:**
- `apps/web/src/game/coreAdapter.ts`, `coreAdapter.test.ts` (modify)
- `apps/web/src/game/prediction.ts`, `prediction.test.ts` (modify)
- `apps/web/src/game/runtime.ts`, `runtime.test.ts` (modify)

**Interfaces:**
- Produces:
```ts
// coreAdapter.ts
export function applyEnvToWorld(world: PredictionWorld, env: readonly EnvSnap[], atTick: number, body: ChefBody): void; // game-core predictEnvStep(world.level, [snap], atTick, body) per snap; a bad snap is skipped with one dev warning
// prediction.ts — Predictor gains
setEnv(env: readonly EnvSnap[]): void;   // the latest EnvSnaps (from EntityView.env)
```

**Behaviour:** (contracts §3.11, §5.9)
- Before every `stepBody` the predictor calls `applyEnvToWorld(world, env, atTick, body)` (game-core's `predictEnvStep`: the push-off is settled on the flip tick only, so the client has no copy of it), where `atTick` is the server tick at which that input will be processed: during a replay after a snapshot at tick `T`, the k-th remaining input (k = 1, 2, …) uses `T + k`; a live `step` uses `lastSnapshotTick + pendingCount()` after buffering. With no env (every level but the Floating Restaurant) nothing is called.
- `MatchRuntime.onSnapshot` passes `view.env` values to `predictor.setEnv` before reconciling.
- **As built, Milestone 5:** the `Predictor` constructor and `reconcile` take the snapshot's tick (`snapshotTick`, required) and `predictedTick()` returns `snapshotTick + pending` (**Milestone 6:** `pending` counts the inputs sent since the last ack, `seq − 1 − ack`, not the ring's size, so the predicted tick and the environment steps keep advancing when the input ring is full); the plank visual is drawn at that tick (`gangplankLook`, Task 17).

**Tests:** (real content `floating-restaurant`, or core's water fixture through `loadLevel`)
- A chef walking onto the plank while it is extended, with a `FakeServer` that also calls `applyEnvSnaps` per tick, reconciles `none` across the retract at `since + ticks(extendedSeconds)`; the predictor is pushed off exactly like the server (`current` equals `server.body()` once the server has processed the last input).
- `applyEnvToWorld` sets the plank tiles solid at a tick inside the retracted phase and walkable inside the extended phase.
- **As built, Milestone 5:** `gangplankAgreement.test.ts` runs the real `createMatch` / `tickMatch` on `floating-restaurant` (walking onto the plank across the retract at 781, a chef drifting off it at x 7.9, pressing east through the extend at 1261), each at latency 0, 4 and 9 ticks: every reconcile is `none` and the bodies end within `RECONCILE_EPS`.

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/game/prediction apps/web/src/game/coreAdapter apps/web/src/game/runtime` passes.

### Task 28: Dev sound-board route

**Difficulty:** easy — one dev-only screen over the audio track's board.
**Milestone:** 6.5
**Depends on:** Tasks 7, 13; audio Task 8 (`mountSoundBoard`).
**Files:**
- `apps/web/src/screens/dev/SoundBoardScreen.tsx`, `SoundBoardScreen.test.tsx` (create)
- `apps/web/src/app/routes.tsx` (modify: `/dev/sound`, only when `devRoutesEnabled()`)

**Interfaces:**
- Produces: `export function SoundBoardScreen(): JSX.Element;` — an empty `<div>` whose effect calls `mountSoundBoard(div, audioEngine)` (the app's one engine from `game/audioBridge.ts`) and returns its cleanup.

**Behaviour:** the route exists only on the Vite dev server (`devRoutesEnabled()` in `app/paths.ts`: `import.meta.env.DEV && import.meta.env.MODE === "development"`, because the repo's `.env` sets `NODE_ENV=development` and `DEV` alone would ship the page in a plain build), needs no login, is outside `PATHS` (never a login target), and is the page the audio plan's Task 8 manual check uses ("open `/dev/sound`, press Start audio, listen to every button").

**Tests:**
- Rendering `SoundBoardScreen` with `mountSoundBoard` mocked calls it once with the div and the shared engine; unmounting calls the returned cleanup.

**As built (Milestone 6):** `routes.tsx` loads the screen with a dynamic `import()`, and `SoundBoardScreen` imports the board straight from `audio/sound-board`: it is not re-exported from `audio/index.ts`, so no build carries it (checked in a plain build and in a `--mode test` build).

**Done when:** `pnpm exec vitest run --project @kc/web apps/web/src/screens/dev` passes, and `/dev/sound` in `pnpm dev` shows the board.

## Notes on the spec

Things this plan had to decide that the spec documents leave open or get slightly wrong. Items marked **Resolved** are settled by a ledger ruling, `contracts.md` or the built code; the rest are still open for the orchestrator:

1. **Resolved — snapshot quantisation vs. exact prediction.** One threshold of 0.05 tiles (ruling; contracts O-17): within it the local prediction is kept, so it stays equal to the server's float state (Task 9).
2. **Resolved — move-vector clamp.** Client and server both call game-core `toMoveInput` on the raw integers (contracts §3.4).
3. **Resolved — dash timers** are integer ticks in `ChefBody` (`dashTicks`, `dashCooldownTicks`), as in `PlayerSnap`.
4. **Resolved — inputs before play.** Ruling: inputs are sent from the first snapshot whose tick ≥ `startsAtTick` (Task 13).
5. **Resolved — no clock-sync message.** Ruling: the clock comes from snapshot arrival times (Task 10).
6. **Resolved — room gone while away.** Ruling: the server sends `room:none` on connect; the 3-second guess is gone (Task 12).
7. **Resolved — delta semantics** and the `EnvSnap`, `PlayerMatchStats` and history shapes are in `contracts.md` §4 and the shared DTOs (`MatchHistoryEntry`).
8. **Resolved — targeting angle, prompts and the exact-dish lookup** come from game-core (`promptFor`, `findTarget`, `isExactDish`, `componentOf`); this plan has no copy (Tasks 16, 18).
9. **Resolved — key bindings JSON** is `Partial<Record<KeyAction, string[]>>` in the shared `SettingsDto`.
10. **Resolved — dish names.** Ruling: `recipe.<id>` per language (English UI "Fried rice"; Vietnamese UI "Cơm chiên"), no subtitles (Tasks 19, 21, 24).
11. **Resolved — Back to lobby and Play again** are host-only (ruling); others see "Waiting for the host…" and Leave room (Task 20).
12. **Resolved — a player who reloads during the results phase** gets `match:end` and `match:saved` again (ruling); the "missed" text is only a timeout fallback (Task 20).
13. **Order timer colours** are not specified beyond "yellow, then red"; the plan uses the tip tiers (⅔ and ⅓).
14. **Library facts (verified 2026-12-10):** three r187 removed `PCFSoftShadowMap` and R3F's `shadows` / `shadows="soft"` still requests it, logging a warning every frame, so the canvas uses `shadows="percentage"` with `shadow.radius`; R3F 9.8.2 logs one "THREE.Clock … deprecated" warning on startup with three 0.187, which "no console errors" checks must tolerate. Escape exits fullscreen in browsers before the page sees it, so in fullscreen the first Escape leaves fullscreen and the second opens Settings.
15. **Resolved — `listLevels`** takes `{ includeTest }` and does not read `process`; the web client passes `includeTest: mode === "test"` (Task 14).
