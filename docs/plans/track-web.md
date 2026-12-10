# Web Client Plan

**Goal:** Build the browser client of Kitchen Chaos (game-style UI in English and Vietnamese, auth and menus, lobby, exact client-side prediction with reconciliation and interpolation, the 3D kitchen scene with HUD, results, settings, profile and history) on top of the foundation's app shell.
**Owns:** `apps/web/**` except `apps/web/src/audio/**`.
**Spec:** `game-design.md` §2 (controls, targeting prompts), §3 (states and burn warning, for indicators), §7 (order cards, scoring display), §10 (chefs, slot colours), §11 (camera, look, quality), §13 (screens); `architecture.md` §5 (web client layout, fast/slow state, prediction, interpolation), §6 (rendering, model keys); `network-protocol.md` §1 (REST), §2–§4 (socket events, input rules), §5 (prediction, reconciliation, interpolation), §6 (reconnection); `database-schema.md` §2 (`PlayerSettings` shape); `implementation-plan.md` tasks 2.6, 2.7, 3.6, 3.7, client half of 3.8, 4.9, 4.10, UI part of 5.9, 6.4, 6.6, 6.7, 6.8, 7.4.

## Dependencies to install

All versions checked with `npm view <pkg> version` on 2026-12-10 (the `latest` tag; every one is a stable release) and peer ranges checked against each other.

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
| `vitest` | 5.1.2 | Probably already installed by the foundation; same version. |
| `jsdom` | 31.1.0 | Test DOM for components. |
| `@testing-library/react` | 16.3.3 | Peers: React 19, `@testing-library/dom` ^10. |
| `@testing-library/dom` | 10.4.2 | |
| `@testing-library/user-event` | 14.6.15 | |
| `@testing-library/jest-dom` | 8.0.0 | Peer `vitest >=5 <6`; import `@testing-library/jest-dom/vitest`. |

Not used, on purpose: `@react-three/drei` 10.7.9 (its `Text` fetches a font from a CDN by default, and everything else we need is a few lines of our own code); `@react-three/test-renderer` 9.1.1 (it hung in a headless experiment; scene logic is tested through pure functions on plain `three` objects instead). If the foundation already installs `vite` 8.4.2 and `@vitejs/plugin-react` 6.3.1, nothing else is needed for the build.

## Needs from other tracks

| From | Plan and task | Exact names |
|---|---|---|
| Foundation | `m1-foundation.md` 1.5 | `apps/web` Vite + React + R3F app: `apps/web/index.html`, `apps/web/src/main.tsx` rendering `<App />` from `apps/web/src/app/App.tsx`, `apps/web/vite.config.ts` with the dev proxy for `/api` and `/socket.io` (with `ws: true`), `apps/web/tsconfig.json` (strict, `noUncheckedIndexedAccess`, `jsx: react-jsx`, `types: ["vite/client"]`). |
| Foundation | `m1-foundation.md` 1.6 | `@kc/shared` types: `InputMsg`, `Snapshot`, `PlayerSnap`, `ItemSnap`, `ItemLoc`, `StationSnap`, `OrderSnap`, `EnvSnap`, `GameEvent`, `MatchStart`, `MatchResult`, `PlayerMatchStats`, `RoomState`, `RoomPlayer`, `RoomPhase`, the socket error-code union, the event maps `ServerToClientEvents` / `ClientToServerEvents`, REST DTOs (`PublicUser`, profile, level progress, settings, match summary, `ApiErrorBody`), constants for the tick rate (60) and the interpolation delay (100 ms). The web client imports them only through `apps/web/src/net/protocol.ts`, so a naming difference is fixed in one file. |
| Server | `track-server.md` 2.1 | `packages/shared/src/validation.ts`: one validator per field (username, email, password with the username, display name) returning `null` or a field error code. Web maps codes to `fieldError.<code>`. |
| Server | `track-server.md` 2.4, 2.5, 3.1–3.3, 3.5, 3.8, 7.2, 7.3 | REST routes and socket events exactly as in `network-protocol.md`, including `match:saved` and automatic rejoin. |
| Content | `track-content.md` | `getLevel(id)`, `listLevels()`, `getRecipe(id)`, `getIngredient(id)`, `CHEFS`; `RecipeDef` with `id`, `container` (`"plate" \| "bowl"`), `components` (`{ ingredient, state, method? }[]`), `difficulty`; `LevelDef` with `id`, `menu` (recipe ids), match duration in seconds. |
| Simulation | `track-core.md` 3.4, 5.5 | `loadLevel(def, playerCount): LevelRuntime` (with tile types and station instances `{ id, type, x, y }` whose ids match `StationSnap.id`); `stepMovement(body, input, world, dt)`; the `ChefBody`, `MoveInput` and `CollisionWorld` types and a way to build the world from a `LevelRuntime`; a way to apply `EnvSnap` state (gangplank) to that world; `selectProfile(def, playerCount)`. Web wraps all of it in `apps/web/src/game/coreAdapter.ts`. |
| Renderer | `track-renderer.md` 4.8, 6.1–6.3 | `registry.create(key)` (returns `Object3D \| Promise<Object3D>`), `registry.has(key)`, a chef rig and a particle-effects API (exact assumptions below). Web wraps all of it in `apps/web/src/scene/rendererAdapter.ts`. |
| Audio | `track-audio.md` 6.5 | `audio` from `apps/web/src/audio/index.ts` (assumptions below). Web calls it only from `apps/web/src/game/audioBridge.ts`. |
| E2E owner | master plan 2.8, 3.9, 4.11, 5.10, 7.5 (`tests/e2e/**`, not owned by this track) | Runs the web app with `vite --mode test` (or a build with `VITE_KC_DEBUG=1`) so `window.__kcDebug` exists, and uses the `data-testid` list in "Test hooks" below. |

### Assumptions to reconcile

1. **App shell.** The foundation's entry is `apps/web/src/main.tsx` → `apps/web/src/app/App.tsx`, the Vitest config for the web package is the `test` block of `apps/web/vite.config.ts`, and the web package has the `vitest` and `tsc` binaries available through `pnpm --filter @kc/web exec`. Task 7 replaces the foundation's placeholder `App.tsx` and deletes the foundation's placeholder store file (any file under `apps/web/src/state/` that Task 7 does not list) and placeholder scene; if the foundation used other names, Task 7 adapts the file list.
2. **Router:** `react-router` 8.5.4 in declarative mode, chosen by this plan.
3. **Coordinates.** Tile `(tx, ty)` covers `[tx, tx+1) × [ty, ty+1)`, so its centre is `(tx+0.5, ty+0.5)`; a chef's `x, y` (and `PlayerSnap.x/100`) use the same frame. `facing` 0–255 maps to `0–2π` measured with `atan2(dy, dx)` in grid axes (0 = +x, π/2 = +y, i.e. towards the bottom of the map). `PlayerSnap.flags` bits are, from bit 0: moving, dashing, chopping, washing, spraying, connected.
4. **Movement input.** The client sends the raw key vector (`mx`, `my` in {−1, 0, 1}); `stepMovement` (or a function game-core exports and the server also calls) does the length clamp. Then the server and the client clamp the same integers with the same code, and diagonals agree bit-for-bit. If the client clamped first and the server clamped again, `0.7071…` could round differently.
5. **ChefBody.** It has `x, y, vx, vy` in tiles and tiles/s, `facing` in radians, and dash timers. If it stores the dash timers in seconds rather than integer ticks, `bodyFromOwnSnap` converts `ticks / 60`, and exactness then depends on core doing the same arithmetic; integer ticks are preferred.
6. **Delta semantics.** An `ItemSnap` or `StationSnap` in a delta is the entity's **complete** current state (an absent optional field means "none / 0 / false"), not a patch. `orders`, when present, is the whole list. `EnvSnap` has a string `id` and is merged by id.
7. **Renderer API** (beyond `registry.create`): `registry.has(key): boolean`; `createChefRig(chefId: string): ChefRig` with `root: Object3D`, `carryAnchor: Object3D`, `setPose(p: { speed: number; dashing: boolean; carrying: boolean; chopping: boolean; washing: boolean; spraying: boolean }): void`, `trigger(a: "pickup" | "place" | "throw" | "catch" | "serve"): void`, `update(dt: number): void`, `dispose(): void`; `createFx(parent: Object3D, quality: "low" | "medium" | "high"): FxSystem` with `emit(kind: string, at: { x: number; y: number; z: number }): void`, `setLoop(id: string, kind: string, at: { x: number; y: number; z: number } | null): void` (null stops it), `setQuality(q): void`, `update(dt: number): void`, `dispose(): void`, and effect kinds `steam`, `spatter`, `chopFlecks`, `smoke`, `flames`, `spray`, `confetti`, `sparkle`. Models and rigs face +z at rotation 0, sit on y = 0, and fit their tile. Surface heights are web constants in `apps/web/src/scene/coords.ts`.
8. **Audio API:** `audio.play(name: string)`, `audio.setVolumes({ master, music, sfx })`, `audio.unlock()`, `audio.setMusic(mode: "off" | "match" | "matchFast")`, `audio.setLoop(id: string, name: string | null)`. Sound names used: `footstep`, `dash`, `chop`, `boil`, `fry`, `steam`, `grill`, `pickup`, `putdown`, `serve`, `success`, `expired`, `burnWarning`, `fire`, `extinguisher`, `countdownTick`, `countdownGo`, `fanfare1`, `fanfare2`, `fanfare3`, `click`.
9. **Key bindings JSON.** `PlayerSettings.keyBindings` is `Partial<Record<BindingAction, string[]>>` with one or two `KeyboardEvent.code` values per action, stored sparse (only actions that differ from the defaults). The schema comment shows one string per action; two are needed because moving has WASD **and** the arrow keys by default.
10. **Field error codes** from `validation.ts` and from the API's `fields` map: `required`, `too_short`, `too_long`, `invalid_chars`, `invalid_format`, `same_as_username`, `too_common`, `control_chars`; `409` maps `username_taken` to the username field and `email_taken` to the email field.
11. **DTO shapes.** Profile: `{ userId, username, displayName, chefId, matchesPlayed, ordersCompleted, ordersFailed, totalScore, bestScore, totalStars }`; level progress: `{ levelId, bestScore, bestStars, matchesCompleted }`; match summary: `{ id, levelId, playerCount, endedAt (ISO string), finalScore, stars, ordersCompleted, ordersFailed, personalBest, participants: { displayName, chefId, slot }[] }`; `PlayerMatchStats`: `{ ordersDelivered, itemsChopped, itemsCooked, dishesWashed, itemsThrown }`; `match:saved` payload `{ matchId, personalBests: Record<userId, boolean> }`.
12. **Test level in the browser.** `listLevels()` must be safe to call in a browser (no bare `process` access). In test mode the web client adds `test-kitchen` to the map picker itself via `getLevel("test-kitchen")`.
13. **Prompts and targeting.** If `track-core.md` exports a pure targeting function and an "what would E / Space do" function that work on plain view data, Task 18 calls them instead of its own display-only versions. Otherwise web's versions are display hints only and never decide anything.

### New ids

These i18n key patterns are added (they are not in `id-registry.md` yet): `equipment.<id>` (pot, pan, steamer, plate, bowl, extinguisher, dirty-stack), `stateAdj.<state>`, `ingredientAs.<id>.<state>` and `ingredientAs.<id>.<state>-<method>` (special names such as Broth), `recipeSubtitle.<recipeId>`, `levelBlurb.<levelId>`, `bindings.<action>`, `fieldError.<code>`, and `error.network`, `error.timeout`, `error.unknown`, `error.validation`, `error.username_taken`, `error.email_taken`, `error.invalid_credentials`, `error.too_many_attempts` (the REST codes). Binding action ids: `moveUp`, `moveDown`, `moveLeft`, `moveRight`, `interact`, `prepare`, `dash`, `throw`, `openSettings`. Quality ids: `low`, `medium`, `high`.

## Global Constraints

- Change only `apps/web/**`, never `apps/web/src/audio/**`. Never run `pnpm add` or edit any `package.json` or the lockfile.
- TypeScript `strict` with `noUncheckedIndexedAccess`, no `any`, named exports only (config files excepted). ES modules.
- **Fast and slow state are separate.** Zustand stores hold only what the UI shows and change at most a few times per second (score, combo, whole timer seconds, orders list, room, phase, connection status). Per-frame values (positions, facing, interpolated poses, progress-ring fill, order-bar width) are written to `three` objects or DOM nodes through refs inside one `useFrame` pass or the frame bus. They never go through React state, props or Zustand.
- **Pure modules stay pure.** Everything in `apps/web/src/game/` except `runtime.ts`, `matchController.ts`, `audioBridge.ts` and `debugHook.ts` imports no React, no `socket.io-client`, no `three`, no DOM globals (the input sampler takes its event target as a parameter). They are unit-tested with plain Vitest.
- Prediction uses exactly one fixed 1/60 s step per input message, the same `stepMovement` as the server, and replays from the server's own-slot state on every snapshot.
- All visible text goes through `useT()` / `t()`; no literal UI strings in components except the brand name "Kitchen Chaos", numbers, and key symbols. Every key exists in both `en.ts` and `vi.ts` (enforced by types). Dish names are the Vietnamese names in both languages.
- Styling uses CSS Modules (`<Component>.module.css`) and the `--kc-*` tokens from the "UI design system" section by name. No raw hex colours outside `ui/tokens.css` and `ui/theme.ts`.
- No runtime requests to third-party hosts (fonts, icons and models are bundled or generated).
- Every interactive element carries its `data-testid` from the "Test hooks" list.
- Zustand v5: a selector that builds a new object or array must be wrapped in `useShallow` (from `zustand/react/shallow`), or it re-renders forever.
- Shadows: `<Canvas shadows="percentage">` plus `light.shadow.radius`. Never `shadows` / `shadows="soft"`: three r187 removed `PCFSoftShadowMap` and logs a warning every frame it is requested.
- Tests: Vitest with `jsdom`, Testing Library for components, colocated `<name>.test.ts(x)`. WebGL does not exist in tests, so scene code puts its logic in plain functions that take `three` objects (which work without WebGL) and the R3F components stay thin. Test output must be clean: no warnings, no `act` warnings.
- Each task ends with one commit of only its own files; the commit message's last line is exactly `Claude-Session: https://claude.ai/code/session_013QapQ3JW2gWseoepfNXLnN`. Never push.
- Each task is done only when its own tests, `pnpm --filter @kc/web exec tsc --noEmit` and `pnpm lint` pass.

## Task order and parallelism

| Wave | Tasks | Needs |
|---|---|---|
| A | 1, 2, 8, 9, 10, 11 in parallel | Foundation only (9 also needs core 3.4; 11 needs shared 1.6) |
| B | 3 (after 2); 4 (after 1, 2); 6 (after 2); 16 (after 11) | |
| C | 5 (after 3, 4); 7 (after 3, 5, 6) | |
| D | 12 (after 6, 7); then 13 (after 8–12) | server 3.3, 3.5 for manual runs |
| E | 14 and 15 in parallel (after 13; 14 also after 5; 15 also after 16) | |
| F | 17, 18, 19, 20 in parallel (after 15; 17 needs renderer 4.8) | |
| G | 21, 22, 23, 24, 25 in parallel | each lists its own |
| H | 26 last | everything |

Difficulty: hard = 8, 9, 10, 11, 12, 13, 15, 17, 18; medium = 2, 4, 5, 6, 7, 14, 16, 19, 20, 21, 22, 23, 24, 25, 26; easy = 1, 3.

## UI design system

The site must feel like a game's menu, not a dashboard: warm cream "paper" panels with chunky outlines and a solid drop edge, food-coloured buttons that squash when pressed and bounce back, a round display font, and small food icons everywhere. Every later task uses these tokens **by name**. They live in `apps/web/src/ui/tokens.css` as CSS custom properties on `:root`, and the few that 3D or canvas code needs are mirrored in `apps/web/src/ui/theme.ts` (a test keeps the two equal).

### Colour tokens

Contrast ratios were computed with the WCAG formula. Body text needs at least 4.5:1, large text (≥ 24 px, or ≥ 18.66 px bold; every button label is) at least 3:1.

| Token | Hex | Use | Contrast |
|---|---|---|---|
| `--kc-cream-50` | `#FFF8EC` | App background ("rice paper") | — |
| `--kc-cream-100` | `#FDEFD6` | Panel face | — |
| `--kc-cream-200` | `#F7E1BC` | Sunken wells, inactive tabs, input fill | — |
| `--kc-cream-300` | `#EBCB98` | Panel borders, panel drop edge, dividers | — |
| `--kc-ink-800` | `#3B2A1E` | Primary text, outlines of buttons, cards and key caps | 12.95 on cream-50, 12.04 on cream-100, 10.71 on cream-200 |
| `--kc-ink-600` | `#6E5038` | Secondary text, hints, captions | 6.45 on cream-100, 5.74 on cream-200 |
| `--kc-white` | `#FFFFFF` | Text on dark buttons | — |
| `--kc-tomato-400` | `#F0644F` | Decoration, logo, glows (never behind text) | — |
| `--kc-tomato-500` | `#D64535` | Primary button hover face | white 4.41 (large text) |
| `--kc-tomato-600` | `#C8392C` | Primary button face | white 5.15 |
| `--kc-tomato-800` | `#8E2419` | Primary button drop edge | — |
| `--kc-basil-600` | `#2E7D3E` | Secondary button face, success | white 5.10 |
| `--kc-basil-500` | `#34894A` | Secondary hover face | white 4.35 (large text) |
| `--kc-basil-800` | `#1D5429` | Secondary drop edge; success text on cream | — |
| `--kc-basil-200` | `#CDE8B5` | Success tint behind ink text | ink 10.29 |
| `--kc-yolk-400` | `#FFC933` | Accent button face, warning, personal-best badge | ink 8.89 |
| `--kc-yolk-700` | `#C78F00` | Accent drop edge | — |
| `--kc-yolk-200` | `#FFE7A3` | Warning tint behind ink text | ink 11.21 |
| `--kc-blueberry-600` | `#2F64C9` | Focus ring, links, info | 5.25 on cream-50; white 5.55 |
| `--kc-chili-700` | `#B3261E` | Error text, danger button face | 6.19 on cream-50; white 6.54 |
| `--kc-chili-900` | `#7A1812` | Danger drop edge | — |
| `--kc-chili-200` | `#FBD3CC` | Error tint behind ink text | ink 9.96 |
| `--kc-slot-coral` | `#FF7A66` | Slot 0 colour (ring, name tag, slot stripe) | ink 5.36 |
| `--kc-slot-sky` | `#4DB2F0` | Slot 1 | ink 5.82 |
| `--kc-slot-lime` | `#9ED24A` | Slot 2 | ink 7.66 |
| `--kc-slot-sun` | `#FFC933` | Slot 3 | ink 8.89 |
| `--kc-timer-ok` | `#5DB85C` | Order bar while more than ⅔ of the time is left (tip 12) | — |
| `--kc-timer-warn` | `#FFC933` | Order bar between ⅔ and ⅓ (tip 8) | — |
| `--kc-timer-danger` | `#E0402F` | Order bar at ⅓ or less (tip 4) | — |
| `--kc-scrim` | `rgba(59, 42, 30, 0.55)` | Behind modals | — |
| `--kc-scrim-hud` | `rgba(59, 42, 30, 0.30)` | Behind the in-match overlay, so the game stays visible | — |

Chef colours (fallback portraits, chef picker swatches), in `theme.ts` as `CHEF_COLORS` and in CSS as `--kc-chef-<id>`: tomato `#E2483B`, basil `#4FA34A`, blueberry `#4C6FD8`, mango `#F4B728`, taro `#9A6BC9`, peach `#F59A62`.

Map colours (blockout scene and the lobby mini-map), in `theme.ts` as `MAP_COLORS` and in CSS as `--kc-map-<type>`: floor `#F3E6CC`, wall `#8B5E3C`, water `#4FA9D6`, gangplank `#B07B48`, counter `#C99A63`, crate `#A8743F`, board `#E8C690`, stove `#5B5F66`, grill `#3D3A3A`, sink `#7FB8D8`, plate-stack `#F4F1EA`, bowl-stack `#EFE6D6`, dirty-return `#9C8E7A`, serving-window `#E2483B`, trash `#6B7A5A`.

Page background: `--kc-cream-50` with a CSS-only kitchen-tile pattern: a 48 px checker of `--kc-cream-50` and `--kc-cream-100` at 60% opacity (two `linear-gradient`s), no image files.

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
- Borders: `--kc-outline: 3px solid var(--kc-ink-800)` (buttons, key caps, order cards, player slots); `--kc-panel-border: 4px solid var(--kc-cream-300)` (panels).
- Widths: `--kc-w-narrow` 440 px (auth), `--kc-w-medium` 760 px (settings, how-to), `--kc-w-wide` 1180 px (lobby, profile).
- HUD safe area (used by the camera fit): `--kc-hud-top` 148 px, `--kc-hud-bottom` 24 px, `--kc-hud-side` 24 px.
- Layers: `--kc-z-scene` 0, `--kc-z-world-labels` 5, `--kc-z-hud` 10, `--kc-z-overlay` 50, `--kc-z-modal` 60, `--kc-z-toast` 70.

### Shadows

- `--kc-shadow-edge-sm: 0 3px 0 var(--kc-edge)` and `--kc-shadow-edge-md: 0 6px 0 var(--kc-edge)` — the solid "3D" drop edge; each component sets `--kc-edge` to its colour's `-700/-800` shade.
- `--kc-shadow-panel: 0 8px 0 var(--kc-cream-300), 0 16px 32px rgba(59, 42, 30, 0.18)`.
- `--kc-shadow-float: 0 10px 24px rgba(59, 42, 30, 0.22)` — toasts, HUD clusters over the scene.
- `--kc-shadow-inset: inset 0 3px 0 rgba(59, 42, 30, 0.08)` — sunken wells, inputs, slider tracks.
- `--kc-ring-focus: 0 0 0 3px var(--kc-cream-50), 0 0 0 6px var(--kc-blueberry-600)` — every `:focus-visible`.

### Motion

- Durations: `--kc-dur-instant` 80 ms, `--kc-dur-fast` 140 ms, `--kc-dur-base` 220 ms, `--kc-dur-slow` 360 ms, `--kc-dur-pop` 480 ms.
- Easings: `--kc-ease-out: cubic-bezier(0.22, 1, 0.36, 1)`, `--kc-ease-in: cubic-bezier(0.5, 0, 0.75, 0)`, `--kc-ease-bounce: cubic-bezier(0.34, 1.56, 0.64, 1)`.
- Keyframes in `global.css`: `kc-pop` (scale 0.6 → 1.08 → 0.97 → 1, opacity 0 → 1, `--kc-dur-pop`), `kc-wiggle` (rotate −3° → 3° → 0, 300 ms), `kc-flash-red` (background to `--kc-chili-200` and back, 400 ms), `kc-pulse` (scale 1 → 1.06 → 1, 900 ms infinite), `kc-rise-fade` (translateY 0 → −40 px, opacity 1 → 0, 900 ms; score pops).
- **Button press bounce:** hover lifts `translateY(-2px)`, edge `6px → 8px`, over `--kc-dur-fast` `--kc-ease-out`. Press (`:active` or `data-pressed`) sinks `translateY(4px) scale(0.98)`, edge `→ 2px`, over `--kc-dur-instant` `--kc-ease-in`. Release returns to rest over `--kc-dur-slow` with `--kc-ease-bounce`, which overshoots, so the button visibly springs back.
- Screen transitions: the incoming screen fades in and rises 12 px over `--kc-dur-base` `--kc-ease-out`. Modals scale from 0.9 with `--kc-ease-bounce` over `--kc-dur-slow`.
- `prefers-reduced-motion: reduce`: all transforms and keyframes are off, durations become 1 ms, and only opacity changes remain (the countdown still shows each number).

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
| `Toast` (+ `ToastHost`, `useToasts`) | `info` (blueberry stripe), `success` (basil), `warning` (yolk), `error` (chili) | Top centre, at most 3 stacked; enters with `kc-pop`; auto-dismiss after 4 s (errors 6 s); close button; `role="status"` (errors `role="alert"`). |
| `Modal` | `dialog` (scrim `--kc-scrim`, centred `Panel` with `--kc-radius-xl`) and `hudOverlay` (scrim `--kc-scrim-hud`, panel aligned centre, the scene stays visible behind) | Opens with the bounce; focus moves to the first focusable element and is trapped; Escape closes unless `closeOnEscape={false}` (used while a key is being captured); focus returns to the opener; `aria-modal`, `aria-labelledby`. |
| `PlayerSlot` | `lobby` (tall card) and `compact` (results row) | empty (dashed `--kc-cream-300` border, "waiting" text, a slowly bobbing chef silhouette), filled (slot colour stripe on top, `ChefPortrait`, display name), you (thicker `--kc-outline` and a "You" badge), ready (a green check stamp that pops in), not ready, host (crown icon), disconnected (greyed with `grayscale(1)`, wifi-off icon). Exposes `data-state`, `data-ready`, `data-host`, `data-connected`, `data-you`. |
| `OrderCard` | `hud` (168×136 px) | Recipe icon (64 px), dish name (`--kc-text-small` bold, one line, ellipsis), component row (ingredient icons 28 px, each with a state badge: knife for chopped, flame for cooked, plus a method mini-icon: pot = boil, pan = fry, grill bars = grill, steamer = steam), a 10 px timer bar whose fill and colour (`--kc-timer-ok`/`-warn`/`-danger`) are written per frame through a ref. States: new (drops in with `kc-pop`), urgent (≤ ⅓ left: `kc-pulse` on the bar), served (basil flash, then rises and fades), expired (`kc-flash-red` + `kc-wiggle`, then shrinks). |
| `StarRating` | sizes `sm` 18 px, `md` 32 px, `lg` 64 px | 3 stars, filled `--kc-yolk-400` with ink outline, empty `--kc-cream-300`; optional `reveal` animates each star in with `kc-pop` 300 ms apart; `aria-label` "N of 3 stars"; optional threshold caption under each star. |
| `KeyCap` | `default`, `small` (in prompts and hints: 24 px tall) | Keyboard-cap look: `--kc-cream-50` face, `--kc-outline`, `--kc-shadow-edge-sm` in `--kc-cream-300`, `--kc-font-display`; states: capturing (dashed outline, "…", `kc-pulse`), conflict (`--kc-chili-700` outline), empty ("—"); as a button it has the hover and press bounce. |
| `ProgressRing` | `progress` (`--kc-basil-600` arc), `burn` (`--kc-chili-700` arc), `warning` (burn arc plus a "!" in the centre, flashing at 2 Hz), `done` (full ring with a check, fades after 0.6 s); sizes 32 and 44 px | SVG with a cream disc behind it; the fill is set through `setRingValue(el, 0..1)` (writes `stroke-dashoffset`), so per-frame updates do not re-render. |
| `Badge` | `neutral`, `success`, `warning`, `danger`, `slot` (background = a slot colour), `personalBest` (`--kc-yolk-400` with a star and a shine sweep) | `--kc-text-micro`, pill, `--kc-radius-pill`. |

Also in `ui/`: `icons.tsx` (inline SVG icons drawn for this project, 24×24 viewBox, `currentColor`: knife, flame, pot, pan, grill, steamer, plate, bowl, star, crown, copy, gear, check, cross, wifi, wifi-off, back, door (leave), trophy, clock, sound, image, keyboard, globe, fullscreen), `ChefPortrait` (rendered thumbnail when available, otherwise a circle in the chef's colour with a hat silhouette), `ScreenFrame` (screen layout: back button, title, content), `LanguageSwitch` (EN | VI pill).

### Screen layouts (game-design §13)

All screens are centred on the tiled background and work at 1280×720 without scrolling, except History, which scrolls inside its panel.

- **Login / Register:** the "Kitchen Chaos" logo (`--kc-text-hero`, tomato-600 with an ink `--kc-shadow-edge-md`-style text shadow) above a `--kc-w-narrow` `Panel` with a ribbon title. Fields stacked, errors inline under each field, a form-level error above the submit button, the `lg` primary submit, and a link line to the other form. `LanguageSwitch` top-right.
- **Main menu:** logo top-left, greeting ("Hi, Lan!") with the player's `ChefPortrait` top-right next to `LanguageSwitch`. Centre: a "Play" `Panel` with a big `Create room` primary button and a `Join room` row (code `TextField` + secondary `Join`). Below it, four `ghost` `lg` buttons in a 2×2 grid: Profile, Match history, How to play, Settings. `Log out` is a small ghost button bottom-right. The "Your room has closed" notice is a `warning` toast.
- **Lobby:** a header row with the room code chip (big code, copy `IconButton`) and `Leave room` ghost on the right. Then four `PlayerSlot`s in one row (`--kc-w-wide`). Below, two columns: left, "Choose your chef" (a 3×2 grid of chef cards) and the big ready toggle button; right, the map picker (3 level cards with a mini-map, name and blurb; read-only for non-hosts with "The host picks the map") and the difficulty panel for the current player count. Footer: `Start cooking!` (primary `lg`, host only) with a hint line when it is disabled; non-hosts see "Waiting for the host to start…".
- **Game (HUD):** the canvas fills the window. Top-left to top-centre: the order queue (cards side by side, newest on the right, up to 5 fit at 1280 px). Top-right cluster in a `hud` `Panel`: the timer (`--kc-text-h1`, turns `--kc-chili-700` and pulses in the last 30 s), score (`--kc-text-h2`) with a combo chip (`×2` etc., `accent` badge that pops when it rises), the connection badge, and the settings gear. In the world: name tags in the slot colour above each chef, the target outline, the action prompt (key caps + text) above the target, progress rings above stations, stack counts on plate and bowl stacks, speech bubbles ("Nobody ordered that!"), and "+points" pops. Bottom-left for the first 20 s: a controls strip of `KeyCap`s with labels. The countdown fills the centre. The Reconnecting overlay is a `dialog` `Modal` without a close button.
- **Results:** a centred `Panel` (`--kc-radius-xl`) with the level ribbon; a headline that depends on the stars; the team score counting up from 0 over 800 ms (`--kc-text-hero`); `StarRating lg` with each threshold under its star; a 2×2 stat grid (orders served, missed, tips, best combo); the personal-best badge; the saving status line; a row of compact `PlayerSlot`s with each player's served / chopped / washed counts. Footer: `Play again` (primary) and `Back to lobby` (ghost) for the host; others see "Waiting for the host…" and a `Leave room` ghost.
- **Profile:** two columns in `--kc-w-wide`. Left card: big `ChefPortrait`, `@username`, the display-name field with Save, and the chef picker. Right: three stat tiles (matches played, best score, total stars), a "Kitchens" list (one row per level: name, best score, `StarRating sm`, matches played), and "Recent matches" (5 rows) with "See all".
- **Match history:** a `Panel` with a table (date, kitchen, chefs as small portraits, score, stars, served / missed, a personal-best badge), scrolling inside the panel, and `Load more` at the bottom; an empty state with a cheerful line.
- **Settings:** `ScreenFrame` with a `--kc-w-medium` `Panel` and `Tabs`: Sound (three sliders), Graphics (three quality choice cards with a one-line description each, plus a Fullscreen toggle), Controls (a bindings table: action, primary `KeyCap`, alternative `KeyCap`, "Reset to defaults"), Language (two big choice cards: English / Tiếng Việt). The save status sits bottom-right. The in-match overlay shows the same panel in a `hudOverlay` `Modal` with the note "The match keeps going while this is open!" and a `Leave match` danger button.
- **How to play:** `ScreenFrame` with a `--kc-w-medium` scrolling `Panel`: the goal, the controls (`KeyCap`s showing the player's own bindings), the five-step cooking loop as numbered cards with icons, kitchen tips, and the six recipes as cards (icon, name, subtitle, component icons with state badges, container, kitchens where it appears).

## i18n

### Structure

- `apps/web/src/i18n/en.ts` exports `en`, a nested object literal of strings. `apps/web/src/i18n/vi.ts` exports `vi: Messages`, where `Messages` is `en`'s shape with every leaf typed as `string`; a missing or extra key in `vi` is a type error.
- A key is the dotted path to a leaf: `common.save`, `recipe.banh-mi`, `ingredientAs.egg.cooked-fry`. `MessageKey` is the union of all leaf paths.
- Parameters use `{name}` and are replaced literally; numbers are formatted with `Intl.NumberFormat(lang)` before replacing.
- Plurals: a key with children `one` and `other` is a plural group, used through `t.plural(base, count, params)`. Vietnamese has no plural forms, so both its leaves hold the same text.
- Item labels: raw ingredients use `ingredient.<id>`; other states first try `ingredientAs.<id>.<state>-<method>`, then `ingredientAs.<id>.<state>`, then the template `item.withState` with `{state}` = `stateAdj.<state>` and `{name}` = `ingredient.<id>`. Equipment uses `equipment.<id>`.
- Dish names are Vietnamese in both languages (`recipe.<id>` is identical in `en` and `vi`); English players get an English `recipeSubtitle.<id>` under the name on the How-to-play recipe cards and in the difficulty panel tooltip.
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
| `personalBest` | New personal best! | Kỷ lục mới của bạn! |
| `saving` | Saving your result… | Đang lưu kết quả… |
| `saved` | Result saved | Đã lưu kết quả |
| `savingSlow` | Not saved yet. Still trying… | Chưa lưu được, vẫn đang thử tiếp… |
| `team` | The team | Cả đội |
| `stat.delivered` | Served | Đã trả |
| `stat.chopped` | Chopped | Đã thái |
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
| `pb` | Best | Kỷ lục |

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
| `bindings.reset` | Reset to defaults | Về mặc định |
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
| `tips.throw` | Press {throw} to toss a single ingredient to a teammate or onto a counter. | Bấm {throw} để ném một nguyên liệu cho đồng đội hoặc lên quầy. |
| `tips.dash` | Press {dash} to dash past traffic. | Bấm {dash} để lướt qua chỗ đông người. |
| `tips.stars` | Score enough points for 1, 2 or 3 stars. | Ghi đủ điểm để nhận 1, 2 hoặc 3 sao. |
| `recipes.title` | Recipes | Công thức |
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
| `recipe.banh-mi` | Bánh mì | Bánh mì |
| `recipe.fried-rice` | Cơm chiên | Cơm chiên |
| `recipe.pho-bo` | Phở bò | Phở bò |
| `recipe.spring-rolls` | Gỏi cuốn | Gỏi cuốn |
| `recipe.ramen` | Mì ramen | Mì ramen |
| `recipe.curry-rice` | Cơm cà ri | Cơm cà ri |
| `recipeSubtitle.banh-mi` | Grilled pork baguette | Bánh mì thịt nướng |
| `recipeSubtitle.fried-rice` | Egg fried rice | Cơm chiên trứng |
| `recipeSubtitle.pho-bo` | Beef noodle soup | Phở bò tái |
| `recipeSubtitle.spring-rolls` | Fresh shrimp spring rolls | Gỏi cuốn tôm |
| `recipeSubtitle.ramen` | Chicken ramen | Mì ramen gà |
| `recipeSubtitle.curry-rice` | Chicken curry with rice | Cà ri gà ăn với cơm |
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

- **Global:** `app-loading`, `toast` (`data-variant`), `nav-back`, `language-switch-en`, `language-switch-vi`.
- **Login:** `login-identifier`, `login-password`, `login-password-reveal`, `login-submit`, `login-error`, `login-identifier-error`, `login-password-error`, `login-to-register`.
- **Register:** `register-username`, `register-email`, `register-password`, `register-password-reveal`, `register-submit`, `register-error`, `register-username-error`, `register-email-error`, `register-password-error`, `register-to-login`.
- **Main menu:** `menu-greeting`, `menu-create-room`, `menu-join-code`, `menu-join-submit`, `menu-join-error`, `menu-profile`, `menu-history`, `menu-how-to-play`, `menu-settings`, `menu-logout`.
- **Lobby:** `lobby-code`, `lobby-copy-code`, `lobby-slot-<0..3>` (`data-state` = `empty`/`filled`, `data-ready`, `data-host`, `data-connected`, `data-you`, `data-user-id`), `lobby-ready-toggle` (`data-ready`), `lobby-chef-<chefId>` (`aria-pressed`), `lobby-level-<levelId>` (`aria-pressed`, disabled for non-hosts), `lobby-difficulty` (`data-player-count`), `lobby-start`, `lobby-start-hint`, `lobby-leave`, `lobby-error`.
- **Game:** `game-canvas`, `hud-orders`, `hud-order-<orderId>` (`data-recipe`), `hud-score` (`data-score`), `hud-combo` (`data-combo`), `hud-timer` (`data-seconds`), `hud-connection` (`data-status` = `good`/`lagging`/`lost`), `hud-countdown` (`data-n`), `hud-prompt` (`data-e`, `data-space`: the prompt keys, e.g. `take`), `hud-settings`, `bubble-<slot>`, `reconnecting-overlay`.
- **Settings (screen and overlay):** `settings-overlay`, `settings-close`, `settings-tab-<audio|graphics|controls|language>`, `settings-volume-<master|music|sfx>`, `settings-quality-<low|medium|high>` (`aria-pressed`), `settings-fullscreen`, `settings-bind-<action>-<0|1>` (`data-code`), `settings-bind-conflict`, `settings-bind-swap`, `settings-bind-cancel`, `settings-bind-clear`, `settings-bind-reset`, `settings-language-<en|vi>`, `settings-save-status` (`data-status` = `idle`/`saving`/`saved`/`error`), `settings-leave-match`, `settings-leave-confirm`.
- **Results:** `results-score` (`data-score`), `results-stars` (`data-stars`), `results-completed`, `results-failed`, `results-tips`, `results-best-combo`, `results-personal-best`, `results-saving` (`data-status` = `saving`/`saved`/`delayed`), `results-player-<slot>`, `results-play-again`, `results-back-to-lobby`, `results-waiting-host`, `results-leave`.
- **Profile:** `profile-username`, `profile-display-name`, `profile-display-name-save`, `profile-display-name-error`, `profile-chef-<chefId>` (`aria-pressed`), `profile-total-matches`, `profile-best-score`, `profile-total-stars`, `profile-level-<levelId>` (`data-best-score`, `data-stars`, `data-matches`), `profile-recent-<matchId>`, `profile-see-all`.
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
    players: { slot: number; x: number; y: number; facing: number; heldItemId: number | null; connected: boolean }[]; // server-confirmed, tiles, radians
    me: { x: number; y: number; seq: number; ack: number; pending: number }; // predicted
    items: { id: number; def: string; state: string | null; method: string | null; progress: number; loc: ItemLoc }[];
    stations: { id: number; type: string; x: number; y: number; onFire: boolean; plates: number; bowls: number }[];
    target: { kind: "station" | "item"; id: number; x: number; y: number } | null;
    prompt: { e: string | null; space: string | null };  // prompt keys such as "take", "chop"
  };
  result(): MatchResult | null;
  saved(): { matchId: string; personalBest: boolean } | null;
  events(sinceIndex?: number): { index: number; event: GameEvent }[];  // last 200
  stats(): { snapshots: number; corrections: { silent: number; smoothed: number; snapped: number }; inputsSent: number };
}
```

## Tasks

### Task 1: Design tokens, fonts, global styles and the web test setup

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
export const HUD_SAFE_AREA: Readonly<{ top: 148; bottom: 24; side: 24 }>;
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
- `contrastRatio("#3B2A1E", "#FFF8EC")` is 12.95 ± 0.01; `contrastRatio("#FFFFFF", "#C8392C")` is 5.15 ± 0.01.
- Every text pair claimed in the colour table (ink-800 on cream-50/100/200, ink-600 on cream-100/200, white on tomato-600/basil-600/blueberry-600/chili-700, ink on each slot colour and on yolk-400, chili-700 and blueberry-600 on cream-50) is ≥ 4.5; white on tomato-500 and basil-500 is ≥ 3.
- `theme.test.ts` reads `tokens.css` with `import css from "./tokens.css?raw"` and checks each `SLOT_COLORS`, `CHEF_COLORS` and `MAP_COLORS` value equals the matching `--kc-*` value; `slotColor(2)` is `#9ED24A`; `slotColor(4)` throws.

**Done when:** `pnpm --filter @kc/web exec vitest run src/ui` passes; `pnpm dev` shows the foundation page in Baloo 2 / Nunito with no requests to any host other than the dev server (check the Network tab).

### Task 2: i18n runtime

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

**Done when:** `pnpm --filter @kc/web exec vitest run src/i18n` passes and `tsc --noEmit` is clean.

### Task 3: Message catalogues in English and Vietnamese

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

**Done when:** `pnpm --filter @kc/web exec vitest run src/i18n` passes.

### Task 4: UI components I — Panel, Button, IconButton, TextField, Toggle, Slider, Tabs, Badge, KeyCap, icons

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

**Done when:** `pnpm --filter @kc/web exec vitest run src/ui` passes.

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
export interface ToastItem { id: number; variant: "info" | "success" | "warning" | "error"; text: string }
export const useToasts: UseBoundStore<StoreApi<{ items: ToastItem[]; push(v: ToastItem["variant"], text: string): number; dismiss(id: number): void }>>;
// ui
export function ToastHost(): JSX.Element;
export function Modal(p: { open: boolean; onClose(): void; title: string; variant?: "dialog" | "hudOverlay"; closeOnEscape?: boolean; showClose?: boolean; testId?: string; children: ReactNode }): JSX.Element | null;
export function StarRating(p: { stars: 0 | 1 | 2 | 3; size?: "sm" | "md" | "lg"; reveal?: boolean; captions?: readonly [string, string, string] }): JSX.Element;
export function ProgressRing(p: { variant: "progress" | "burn" | "warning" | "done"; size?: 32 | 44; initial?: number; ringRef?: Ref<SVGSVGElement> }): JSX.Element;
export function setRingValue(el: SVGSVGElement, value01: number): void;
export function PlayerSlot(p: { slot: 0 | 1 | 2 | 3; player: { displayName: string; chefId: string; ready: boolean; connected: boolean; userId: string } | null; isHost: boolean; isYou: boolean; variant?: "lobby" | "compact"; extra?: ReactNode; testId?: string }): JSX.Element;
export interface OrderCardData { id: number; recipeId: string; title: string; icon: ReactNode; components: readonly { key: string; icon: ReactNode; state: "raw" | "chopped" | "cooked"; method: "boil" | "fry" | "grill" | "steam" | null }[] }
export function OrderCard(p: { order: OrderCardData; status?: "active" | "served" | "expired"; barRef?: Ref<HTMLDivElement>; testId?: string }): JSX.Element;
export function setOrderBar(el: HTMLDivElement, fractionLeft: number): void; // width + colour class (> 2/3 ok, > 1/3 warn, else danger + urgent)
export function ChefPortrait(p: { chefId: string; size?: number }): JSX.Element; // fallback drawing; Task 21 adds the rendered thumbnail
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

**Done when:** `pnpm --filter @kc/web exec vitest run src/ui src/state/toasts` passes.

### Task 6: REST API client, session store and settings store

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

**Done when:** `pnpm --filter @kc/web exec vitest run src/net/api src/state` passes.

### Task 7: App shell, routes, guards, Login, Register and Main menu

**Difficulty:** medium — screens are built from existing components, with server error mapping and guard redirects.
**Milestone:** 2.7
**Depends on:** Tasks 3, 5, 6; `validation.ts` (server 2.1).
**Files:**
- `apps/web/src/app/App.tsx` (replace the foundation's), `apps/web/src/app/paths.ts`, `apps/web/src/app/routes.tsx`, `apps/web/src/app/guards.tsx`, `apps/web/src/app/guards.test.tsx` (create)
- `apps/web/src/screens/auth/AuthLayout.tsx`, `AuthLayout.module.css`, `LoginScreen.tsx`, `LoginScreen.test.tsx`, `RegisterScreen.tsx`, `RegisterScreen.test.tsx`, `formErrors.ts`, `formErrors.test.ts` (create, under `apps/web/src/screens/auth/`)
- `apps/web/src/screens/menu/MainMenuScreen.tsx`, `MainMenuScreen.module.css`, `MainMenuScreen.test.tsx` (create)
- delete the foundation's placeholder store and scene files if this plan does not list them (see Assumption 1)

**Interfaces:**
- Produces:
```ts
// app/paths.ts
export const PATHS: { login: "/login"; register: "/register"; menu: "/"; lobby: "/lobby"; game: "/game"; results: "/results"; profile: "/profile"; history: "/history"; howToPlay: "/how-to-play"; settings: "/settings" };
// app/guards.tsx
export function RequireAuth(): JSX.Element;   // checking -> app-loading; anonymous -> /login?next=<path>; else <Outlet/>
export function RequireGuest(): JSX.Element;  // authenticated -> next or /
// app/routes.tsx
export function AppRoutes(): JSX.Element;     // later tasks add their <Route> here
// screens/auth/formErrors.ts
export type FormErrors<F extends string> = { form: string | null; fields: Partial<Record<F, string>> };
export function mapApiError<F extends string>(t: T, r: { code: string; fields: Readonly<Record<string, string>> }, fields: readonly F[]): FormErrors<F>;
export function MainMenuScreen(): JSX.Element;
```

**Behaviour:**
- `App` = `BrowserRouter` + `AppRoutes` + `ToastHost`; calls `useSession.getState().bootstrap()` once on mount.
- Login: fields identifier and password; client-side required checks; on submit disables the button (loading), calls `login`; `invalid_credentials` / `too_many_attempts` / `network` → form error (`login-error`); success → navigate to `next` or `/`. Register: validates on blur and on submit with the shared validators (`fieldError.*` text), server errors mapped by `mapApiError` (`username_taken` → username field, `email_taken` → email field, `validation` with `fields` → per field, others → form). Session notices (`expired`, `replaced`, `loggedOut`) show as a toast on the login screen and are cleared.
- Main menu: logo, greeting with `ChefPortrait`, the 2×2 navigation buttons and Log out (layout in "Screen layouts"). The Play panel is added by Task 14. Unknown paths redirect to `/`.

**Tests:**
- Guards in a `MemoryRouter`: anonymous at `/profile` → login screen, and after a successful login it lands on `/profile`; authenticated at `/login` → menu.
- Login: wrong password (fake API 401 `invalid_credentials`) shows `login-error` with the `error.invalid_credentials` text and keeps the identifier.
- Register: username "ab" on blur shows `register-username-error` "At least 3 characters"; server 409 `email_taken` shows `register-email-error`; success navigates to `/`.
- `mapApiError` with `{ code: "validation", fields: { password: "too_common" } }` → `fields.password` = the `too_common` text, `form` = `error.validation` text.
- Main menu: `menu-logout` calls `logout` and shows the login screen with the "See you next shift!" toast; all `data-testid`s from the list are present.

**Done when:** `pnpm --filter @kc/web exec vitest run src/app src/screens` passes, and with `pnpm dev` and the server's auth routes a user can register, log out and log in, and a reload keeps them logged in.

### Task 8: Key bindings and the input sampler

**Difficulty:** hard — held-versus-pressed semantics per tick, suspension rules and default blocking must match `InputMsg` exactly and never leak keys between states.
**Milestone:** 3.6, 6.6
**Depends on:** foundation 1.5.
**Files:**
- `apps/web/src/game/bindings.ts`, `apps/web/src/game/bindings.test.ts` (create)
- `apps/web/src/game/keyLabels.ts`, `apps/web/src/game/keyLabels.test.ts` (create)
- `apps/web/src/game/inputSampler.ts`, `apps/web/src/game/inputSampler.test.ts` (create)

**Interfaces:**
- Produces:
```ts
// bindings.ts
export type BindingAction = "moveUp" | "moveDown" | "moveLeft" | "moveRight" | "interact" | "prepare" | "dash" | "throw" | "openSettings";
export const BINDING_ACTIONS: readonly BindingAction[];   // in the order above (settings table order)
export type KeyPair = readonly [primary: string, secondary: string | null];
export type ResolvedBindings = Readonly<Record<BindingAction, KeyPair>>;
export type StoredKeyBindings = Partial<Record<BindingAction, string[]>>;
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
- Defaults: moveUp `KeyW`/`ArrowUp`, moveDown `KeyS`/`ArrowDown`, moveLeft `KeyA`/`ArrowLeft`, moveRight `KeyD`/`ArrowRight`, interact `KeyE`/null, prepare `Space`/null, dash `ShiftLeft`/`ShiftRight`, throw `KeyQ`/null, openSettings `Escape`/null.
- Reserved (can't be bound): `Tab`, `Escape` (except as openSettings' primary), `F1`–`F12`, `MetaLeft`, `MetaRight`, `OSLeft`, `OSRight`, `ContextMenu`, `PrintScreen`, `CapsLock`, `NumLock`, `ScrollLock`. `resolveBindings` ignores entries that are not arrays of strings, unknown actions, reserved codes and codes already used by an earlier action (the affected action keeps its default); `toStored` writes only actions that differ from the defaults.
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
  - An `openSettings` keydown (non-repeat, not typing, not suspended by `capture`) calls the `onOpenSettings` listeners instead of latching.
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

**Done when:** `pnpm --filter @kc/web exec vitest run src/game/bindings src/game/keyLabels src/game/inputSampler` passes.

### Task 9: Prediction and reconciliation

**Difficulty:** hard — exactness against the server's float state, the quantised snapshot, replay and visual error smoothing are subtle.
**Milestone:** 3.6
**Depends on:** Task 8 (the `InputFrame` type only); `@kc/game-core` `loadLevel`, `stepMovement`, `ChefBody`, `MoveInput`, the collision world (core 3.4); `@kc/game-content` `getLevel("starter-kitchen")`; `@kc/shared` `InputMsg`, `PlayerSnap`, `EnvSnap`.
**Files:**
- `apps/web/src/game/coreAdapter.ts`, `apps/web/src/game/coreAdapter.test.ts` (create)
- `apps/web/src/game/prediction.ts`, `apps/web/src/game/prediction.test.ts` (create)
- `apps/web/src/game/testing/fakeServer.ts` (create; test helper, imported only by tests)

**Interfaces:**
- Produces:
```ts
// coreAdapter.ts — the only file in apps/web that imports movement code from @kc/game-core
export const STEP_S = 1 / 60;
export interface PredictedBody { x: number; y: number; vx: number; vy: number; facing: number; dashT: number; dashCd: number } // core units
export interface PredictionWorld { readonly level: LevelRuntime }   // plus whatever core needs, opaque to callers
export function createPredictionWorld(level: LevelRuntime): PredictionWorld;
export function applyEnvToWorld(world: PredictionWorld, env: readonly EnvSnap[]): void;
export function stepBody(body: PredictedBody, input: InputFrame, world: PredictionWorld): void; // exactly one stepMovement of STEP_S
export function bodyFromOwnSnap(p: PlayerSnap): PredictedBody;      // centi-tiles -> tiles, ticks -> core units, facing byte -> radians
export function copyBody(from: Readonly<PredictedBody>, to: PredictedBody): void;
// prediction.ts
export const KEEP_EPS = 0.02;      // tiles: within this the local prediction is kept untouched
export const SMOOTH_MIN = 0.05;    // tiles: the spec's "nothing visible happens" threshold
export const SNAP_DIST = 1.5;      // tiles
export const SMOOTH_MS = 100;
export type CorrectionKind = "none" | "silent" | "smoothed" | "snapped" | "stale";
export interface Reconciliation { kind: CorrectionKind; error: number; replayed: number }
export class Predictor {
  constructor(opts: { world: PredictionWorld; initial: PredictedBody; firstSeq: number; capacity?: number /* 256 */ });
  readonly current: Readonly<PredictedBody>;
  readonly previous: Readonly<PredictedBody>;
  readonly lastAck: number;
  nextSeq(): number;
  step(input: InputFrame): InputMsg;
  reconcile(own: PlayerSnap, ack: number, nowMs: number): Reconciliation;
  renderPose(alpha: number, nowMs: number, out: { x: number; y: number; facing: number }): void;
  pendingCount(): number;
}
export function buildInputMsg(seq: number, f: InputFrame): InputMsg; // omits false press flags; prep always present
// testing/fakeServer.ts
export class FakeServer {
  constructor(world: PredictionWorld, initial: PredictedBody);
  receive(msg: InputMsg): void; tick(): void;
  body(): Readonly<PredictedBody>; ack(): number;
  ownSnap(): PlayerSnap;                 // quantised exactly like a real snapshot
  teleport(dx: number, dy: number): void;
}
```

**Behaviour:** (`network-protocol.md` §4 "One input is one tick", §5.1–§5.2)
- `step`: `seq = nextSeq()` (starts at `firstSeq`, +1 per call); `previous ← current`; `stepBody(current, input)`; store `{ seq, input }` in a ring buffer (when full, the oldest entry is overwritten); return `buildInputMsg(seq, input)`.
- `reconcile(own, ack, now)`:
  1. If `ack < lastAck` → `stale`, change nothing. Otherwise drop buffered entries with `seq ≤ ack` and set `lastAck`.
  2. `replay ← bodyFromOwnSnap(own)`; apply `stepBody` for each remaining buffered input in order.
  3. `error` = distance between `replay` and `current` (x, y).
  4. `error ≤ KEEP_EPS` → `none`: keep `current`. It is the unquantised state and equals the server's internal state; adopting the replay would feed snapshot rounding (up to 0.005 tile per axis) back in on every snapshot.
  5. `KEEP_EPS < error ≤ SMOOTH_MIN` → `silent`: `current ← replay`, `previous` shifted by the same delta, no visual offset.
  6. `SMOOTH_MIN < error ≤ SNAP_DIST` → `smoothed`: adopt as in 5, plus a render offset `old − new` that decays linearly to 0 over `SMOOTH_MS`.
  7. `error > SNAP_DIST` → `snapped`: adopt, clear any offset.
- `renderPose(alpha, now)`: `lerp(previous, current, alpha)` for x and y, shortest-arc lerp for facing, plus the remaining offset at `now`.
- `buildInputMsg`: `{ seq, mx, my, prep }` plus `dash: true`, `interact: true`, `throw: true` only when set.
- `FakeServer` follows `network-protocol.md` §4 for one player: one queued input per tick (two when more than one is queued; oldest dropped beyond 12); an empty queue repeats the last `mx`, `my`, `prep` without press actions and without advancing `ack`. `ownSnap` rounds `x, y` to centi-tiles, `vx, vy` to centi-tiles/s, dash timers to ticks and facing to a byte.

**Tests:** (world from `loadLevel(getLevel("starter-kitchen"), 2)`, starting at spawn 1)
- **Exact agreement:** a scripted 600-tick input sequence (straight lines, diagonals, wall slides, two dashes, stops) goes to `Predictor.step` and, 6 ticks later, to `FakeServer`; a snapshot every 3rd server tick is reconciled. Every reconciliation is `none`, and once the server has processed the last input, `predictor.current` equals `server.body()` with `toBe` on every field.
- **Forced correction:** at server tick 200, `teleport(0.3, 0)`; the next reconciliation is `smoothed`; `current` equals the body the test computes independently by replaying the pending inputs from the quantised snapshot; `renderPose` at +0 ms is still at the old position, at +50 ms halfway, at +100 ms exactly `current`.
- **Snap:** `teleport(2, 0)` → `snapped`; `renderPose` at +0 ms equals `current`.
- **Silent:** `teleport(0.03, 0)` → `silent`, no offset.
- **Burst of delayed snapshots:** hold delivery for 30 ticks, then deliver the 10 queued snapshots in one go: all reconcile `none`; `pendingCount()` equals `nextSeq() − 1 − lastAck`; a cloned predictor that reconciles only the last of them ends with an identical `current`.
- **Stale ack:** reconcile with ack 50, then with ack 40 → `stale`, nothing changes.
- **Late input on the server** (queue empty for one tick, so the server repeats the last move): the result is `silent` or `smoothed`, and the following snapshots return to `none`.
- **Overflow:** 300 steps without reconciling keep 256 entries; reconciling with an ack older than the oldest kept entry replays what remains without throwing.
- **Rejoin:** `firstSeq = 413` (a keyframe with `ack: 412`) → the first message has `seq: 413`, the next 414.
- `renderPose(0.5)` with no offset is the midpoint of `previous` and `current`; facing 350° → 10° at 0.5 is 0°.
- `buildInputMsg(7, { mx: 1, my: -1, dash: false, interact: true, throw: false, prep: false })` deep-equals `{ seq: 7, mx: 1, my: -1, prep: false, interact: true }`.

**Done when:** `pnpm --filter @kc/web exec vitest run src/game/prediction src/game/coreAdapter` passes.

### Task 10: Tick clock and interpolation buffers

**Difficulty:** hard — clock estimation from arrival times must stay monotonic through stalls and bursts, and interpolation must never extrapolate.
**Milestone:** 3.6
**Depends on:** foundation 1.5.
**Files:**
- `apps/web/src/game/clock.ts`, `apps/web/src/game/clock.test.ts` (create)
- `apps/web/src/game/interpolation.ts`, `apps/web/src/game/interpolation.test.ts` (create)

**Interfaces:**
- Produces:
```ts
// clock.ts
export const TICK_RATE = 60;
export const INTERP_DELAY_TICKS = 6;   // 100 ms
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

**Behaviour:** (`network-protocol.md` §5.3, §5.5; the protocol has no ping event, so the clock is estimated from snapshot arrival times)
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

**Done when:** `pnpm --filter @kc/web exec vitest run src/game/clock src/game/interpolation` passes.

### Task 11: Entity view store

**Difficulty:** hard — keyframe and delta application, consistency detection and the derived indexes are the base of the whole scene.
**Milestone:** 3.6, 4.9
**Depends on:** `@kc/shared` snapshot types (1.6).
**Files:**
- `apps/web/src/game/entityView.ts`, `apps/web/src/game/entityView.test.ts` (create)
- `apps/web/src/game/testing/snapshots.ts` (create; builders for test snapshots and `MatchStart`s)

**Interfaces:**
- Produces:
```ts
export type IngredientState = "raw" | "chopped" | "cooked" | "burnt";
export type CookMethod = "boil" | "fry" | "grill" | "steam";
export const PLAYER_FLAG = { moving: 1, dashing: 2, chopping: 4, washing: 8, spraying: 16, connected: 32 } as const;
export interface PlayerView { slot: number; x: number; y: number; facing: number; flags: number; connected: boolean } // tiles, radians
export type ItemLocView =
  | { t: "held"; slot: number } | { t: "station"; id: number } | { t: "in"; item: number; index: number }
  | { t: "floor"; x: number; y: number } | { t: "fly"; x: number; y: number; dx: number; dy: number }; // tiles
export interface ItemView { id: number; def: string; state: IngredientState | null; method: CookMethod | null; progress: number; burn: number; stack: { plates: number; bowls: number } | null; loc: ItemLocView }
export interface StationView { id: number; type: string; x: number; y: number; onFire: boolean; progress: number; plates: number; bowls: number }
export interface OrderView { id: number; recipeId: string; duration: number; expiresAtTick: number }
export interface ApplyResult {
  applied: boolean; full: boolean; inconsistent: string | null;
  itemsAdded: readonly number[]; itemsRemoved: readonly number[]; itemsChanged: readonly number[];
  stationsChanged: readonly number[]; ordersChanged: boolean; envChanged: boolean; hudChanged: boolean;
}
export class EntityView {
  constructor(stations: readonly { id: number; type: string; x: number; y: number }[]);
  readonly tick: number; readonly hasKeyframe: boolean;
  readonly timeLeft: number; readonly score: number; readonly combo: number;
  readonly players: ReadonlyMap<number, PlayerView>;
  readonly items: ReadonlyMap<number, ItemView>;
  readonly stations: ReadonlyMap<number, StationView>;
  readonly orders: readonly OrderView[];
  readonly env: ReadonlyMap<string, EnvSnap>;
  apply(s: Snapshot): ApplyResult;
  heldBy(slot: number): ItemView | null;
  onStation(stationId: number): ItemView | null;
  contentsOf(itemId: number): readonly ItemView[];   // sorted by loc.index
  floorItems(): readonly ItemView[];
  flyingItems(): readonly ItemView[];
  ownSnap(slot: number): PlayerSnap | null;          // the raw entry from the last applied snapshot, for reconciliation
}
```

**Behaviour:** (Assumption 6 for delta semantics)
- Before the first keyframe, a delta is not applied: `applied: false`, `inconsistent: "delta before keyframe"`.
- A delta whose `tick ≤ view.tick` is ignored (`applied: false`, not inconsistent). A keyframe is always applied.
- Keyframe: players, items, stations' dynamic fields, orders and env are all replaced; items missing from it are reported in `itemsRemoved`.
- Delta: `players` replaced (always all); each `ItemSnap` replaces that item (a new id → `itemsAdded`; an existing one → `itemsChanged` only if a field differs); `removedItems` are deleted (an unknown id → `inconsistent`); each `StationSnap` replaces the station's dynamic fields (absent = false / 0); `orders` present → the whole list is replaced and `ordersChanged`; `env` merged by `id`.
- After applying, every item location is checked: a `held` slot exists in `players`, a `station` id exists, an `in` container exists and is not the item itself or one of its own containers, no slot holds two items, no station holds two items directly. A failure sets `inconsistent` with a short reason (the runtime then asks for `room:resync`).
- Units: `PlayerSnap.x/y` and floor/fly `x, y, dx, dy` ÷ 100; facing byte × 2π/256. `OrderView.expiresAtTick = snapshot.tick + round(timeLeft × 60)`. `hudChanged` is true when `score`, `combo` or `ceil(timeLeft)` changed.
- The indexes behind `heldBy`, `onStation` and `contentsOf` are updated inside `apply`, not rebuilt on each call.

**Tests:**
- Keyframe with 3 items, then a delta removing 1 and adding 1 → `items.size` 3, `itemsRemoved: [old]`, `itemsAdded: [new]`.
- A delta changing only an item's `progress` → `itemsChanged: [id]`; the same item data again at a later tick → `itemsChanged: []`.
- A delta with the same `tick` as the current one → `applied: false`, `inconsistent: null`.
- A delta before any keyframe → `inconsistent`.
- `removedItems: [999]` (unknown) → `inconsistent`.
- `loc: { t: "in", item: 77, index: 0 }` with 77 missing → `inconsistent`; an item inside itself → `inconsistent`.
- Station delta `{ id: 4, onFire: true }`, then `{ id: 4 }` → `onFire` false.
- `orders` absent in a delta → kept; present → replaced with `ordersChanged`; `expiresAtTick` = tick + timeLeft × 60.
- `heldBy(1)` returns the item with `loc { t: "held", slot: 1 }`; after it moves to station 9, `heldBy(1)` is null and `onStation(9)` returns it.
- `contentsOf(plate)` is sorted by index when contents arrive out of order.
- A floor item at `{ x: 350, y: 420 }` → `loc.x` 3.5, `loc.y` 4.2.
- `hudChanged`: `timeLeft` 100.0 → 99.9 gives false (both display 100); 99.9 → 99.0 gives true; a score change gives true.

**Done when:** `pnpm --filter @kc/web exec vitest run src/game/entityView` passes.

### Task 12: Socket client, room store, connection manager and phase routing

**Difficulty:** hard — reconnection, server-driven rejoin, session replacement and phase-based navigation interact in ways that are easy to get subtly wrong.
**Milestone:** 3.6, 3.8
**Depends on:** Tasks 6, 7; `@kc/shared` event maps (1.6).
**Files:**
- `apps/web/src/net/socket.ts` (create)
- `apps/web/src/net/roomClient.ts`, `apps/web/src/net/roomClient.test.ts` (create)
- `apps/web/src/net/connection.ts`, `apps/web/src/net/connection.test.ts` (create)
- `apps/web/src/net/testing/fakeSocket.ts` (create; test helper)
- `apps/web/src/state/room.ts`, `apps/web/src/state/room.test.ts` (create)
- `apps/web/src/app/RoomPhaseRouter.tsx`, `apps/web/src/app/RoomPhaseRouter.test.tsx` (create)
- `apps/web/src/app/App.tsx` (modify: `connection.start()` once, mount `<RoomPhaseRouter />` inside the router)

**Interfaces:**
- Produces:
```ts
// net/socket.ts
export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
export function createGameSocket(): GameSocket; // io({ path: "/socket.io", transports: ["websocket"], parser: msgpackParser, autoConnect: false, withCredentials: true })
// net/roomClient.ts
export type AckResult<T> = { ok: true; value: T } | { ok: false; code: string };
export interface RoomClient {
  create(): Promise<AckResult<RoomState>>; join(code: string): Promise<AckResult<RoomState>>; leave(): Promise<AckResult<null>>;
  setReady(ready: boolean): Promise<AckResult<null>>; setChef(chefId: string): Promise<AckResult<null>>; setLevel(levelId: string): Promise<AckResult<null>>;
  start(): Promise<AckResult<null>>; restart(): Promise<AckResult<null>>; backToLobby(): Promise<AckResult<null>>;
  resync(): Promise<AckResult<{ room: RoomState; keyframe: Snapshot | null }>>;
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
export function selectMyPlayer(s: RoomStoreState, userId: string | undefined): RoomPlayer | null;
export function selectIsHost(s: RoomStoreState, userId: string | undefined): boolean;
// net/connection.ts
export interface MatchSink {
  onMatchStart(m: MatchStart): void; onSnapshot(s: Snapshot): void; onEvents(e: readonly GameEvent[]): void;
  onMatchEnd(r: MatchResult): void; onMatchSaved(s: { matchId: string; personalBests: Readonly<Record<string, boolean>> }): void;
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
- Connect when the session becomes `authenticated`; disconnect and clear the room when it becomes `anonymous`. Status: `connecting` before the first connect, `connected` on `connect`, `reconnecting` on a `disconnect` that Socket.IO will retry, `offline` when the server disconnected us (`io server disconnect`) or the manager gave up.
- `room:state` → `setRoom`. `room:closed { reason }` → room null, `closedNotice` `idle` when `reason === "idle"`, else `closed`, and a warning toast (`menu.roomClosedIdle` / `menu.roomClosed`); the sink's `onRoomLeft` is called.
- **Room gone while away:** after a **re**connect (not the first connect of this page), if the store still has a room and no `room:state` arrives within 3 s, clear the room, set `closedNotice: "closed"`, toast, `onRoomLeft`. The first connect after a page load never shows the notice, because the client keeps no room memory across reloads (`network-protocol.md` §6).
- `session:replaced` → `useSession.getState().expire("replaced")`; `session:expired` → `expire("expired")`; a `connect_error` whose message is `unauthorized` → `expire("expired")`.
- `match:start`, `match:snap`, `match:events`, `match:end`, `match:saved` go to the `MatchSink`; connection changes call `onConnectionChange`. Without a sink they are dropped.
- Room client: each call emits with an ack; it resolves `{ ok: false, code: "timeout" }` after 5 s, and `{ ok: false, code: "offline" }` at once when not connected (nothing emitted). `join` upper-cases the code. A successful `leave` calls `onLeft` (which clears the room and calls the sink's `onRoomLeft`).
- `routeForPhase`: room null and current path in `/lobby`, `/game`, `/results` → `/`; phase `lobby` → `/lobby`; `countdown` or `playing` → `/game`; `results` → `/results`; null when already there. Exception: while the phase is `lobby`, `/settings`, `/how-to-play`, `/profile` and `/history` are allowed (players may browse while waiting) and return null. `RoomPhaseRouter` applies the result with `navigate(path, { replace: true })` whenever the room phase or the path changes.

**Tests:** (`FakeSocket` implements `on`, `off`, `emit` with an ack callback, `connect`, `disconnect`, `connected`, and lets the test fire server events)
- Session `authenticated` → `connect()` called; `anonymous` → `disconnect()` and room cleared.
- `room:state` updates the store; `room:closed { reason: "idle" }` → room null, `closedNotice: "idle"`.
- Reconnect while holding a room and no `room:state` within 3 s (fake timers) → room null, `closedNotice: "closed"`; with a `room:state` at 1 s → room kept, no notice.
- First connect with no `room:state` → no notice.
- `session:replaced` → session `anonymous` with notice `replaced`.
- `roomClient.join("abc234")` emits `room:join` with `{ code: "ABC234" }`; ack `{ ok: false, code: "room_full" }` → `{ ok: false, code: "room_full" }`; no ack in 5 s → `timeout`; while disconnected → `offline`, nothing emitted.
- `match:snap` with a sink → `onSnapshot` gets the payload; without a sink → nothing thrown.
- `routeForPhase`: (lobby, "/") → "/lobby"; (playing, "/lobby") → "/game"; (results, "/game") → "/results"; (null, "/game") → "/"; (lobby, "/settings") → null; (playing, "/settings") → "/game"; (null, "/profile") → null.

**Done when:** `pnpm --filter @kc/web exec vitest run src/net src/state/room src/app/RoomPhaseRouter` passes.

### Task 13: Match runtime, HUD store, audio bridge and debug hook

**Difficulty:** hard — this joins the fixed-step loop, prediction, the clock, the view store, input and sending, and decides exactly when inputs start, pause and stop.
**Milestone:** 3.6, 3.8, 4.11
**Depends on:** Tasks 8, 9, 10, 11, 12; `@kc/game-content` `getLevel`; `@kc/game-core` `loadLevel`; the audio track's `audio` (Assumption 8).
**Files:**
- `apps/web/src/game/runtime.ts`, `apps/web/src/game/runtime.test.ts` (create)
- `apps/web/src/game/matchController.ts`, `apps/web/src/game/matchController.test.ts` (create)
- `apps/web/src/state/matchHud.ts`, `apps/web/src/state/matchHud.test.ts` (create)
- `apps/web/src/game/audioBridge.ts`, `apps/web/src/game/audioBridge.test.ts` (create)
- `apps/web/src/game/debugHook.ts`, `apps/web/src/game/debugHook.test.ts` (create)
- `apps/web/src/app/App.tsx` (modify: create the controller and register it with `connection.setMatchSink`, attach `inputSampler`, `installDebugHook(window, import.meta.env)`, `unlockAudioOnFirstGesture(window)`, `setSettingsApplier` (volumes → `applyVolumes`, key bindings → `inputSampler.setBindings(resolveBindings(...))`), `setUiSoundHandler(uiClickSound)`)

**Interfaces:**
- Produces:
```ts
// runtime.ts
export const MAX_STEPS_PER_FRAME = 15;
export interface ChefFrame { slot: number; x: number; y: number; facing: number; flags: number; connected: boolean; isLocal: boolean; speed: number }
export interface RenderFrame { nowMs: number; serverTick: number; renderTick: number; chefs: ChefFrame[]; flying: Map<number, Pose2D> } // reused every frame
export type RuntimePhase = "countdown" | "playing" | "ended";
export interface RuntimeListener { onApplied?(r: ApplyResult): void; onEvents?(e: readonly GameEvent[]): void }
export class MatchRuntime {
  constructor(opts: { start: MatchStart; myUserId: string; sampler: InputSampler; send: (m: InputMsg) => void; isConnected: () => boolean; requestResync: () => void; nowMs: () => number });
  readonly start: MatchStart; readonly level: LevelRuntime; readonly mySlot: number;
  readonly view: EntityView; readonly clock: TickClock; readonly predictor: Predictor;
  readonly phase: RuntimePhase;
  frame(nowMs: number): RenderFrame;   // the only per-frame entry point
  onSnapshot(s: Snapshot): void;
  onEvents(e: readonly GameEvent[]): void;
  onEnd(r: MatchResult): void;
  onConnectionChange(connected: boolean): void;
  subscribe(l: RuntimeListener): () => void;
  eventLog(sinceIndex?: number): readonly { index: number; event: GameEvent }[]; // last 200
  stats(): { snapshots: number; corrections: { silent: number; smoothed: number; snapped: number }; inputsSent: number };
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
  result: MatchResult | null; saved: { matchId: string; personalBests: Readonly<Record<string, boolean>> } | null;
  overlayOpen: boolean; captureActive: boolean;
  set(p: Partial<Omit<HudState, "set" | "reset">>): void; reset(): void;
}
export const useMatchHud: UseBoundStore<StoreApi<HudState>>;
// audioBridge.ts — the only file that imports ../audio
export function soundsForEvents(events: readonly GameEvent[], mySlot: number): string[]; // pure
export function playEvents(events: readonly GameEvent[], mySlot: number): void;
export function applyVolumes(v: { master: number; music: number; sfx: number }): void;
export function setMusic(mode: "off" | "match" | "matchFast"): void;
export function setLoop(id: string, name: string | null): void;
export function playSound(name: string): void;
export function uiClickSound(): void;
export function unlockAudioOnFirstGesture(target: Pick<Window, "addEventListener" | "removeEventListener">): void;
// debugHook.ts
export function isDebugEnabled(env: { MODE: string; VITE_KC_DEBUG?: string }): boolean;
export function installDebugHook(target: { __kcDebug?: KcDebug }, env: { MODE: string; VITE_KC_DEBUG?: string }): void; // KcDebug as in "Test hooks"
```

**Behaviour:** (`network-protocol.md` §4–§6, `architecture.md` §5)
- Construction: `level = loadLevel(getLevel(start.levelId), start.playerCount)`; `mySlot` from `start.players` by `myUserId`; `view` built from the level's stations and given `start.keyframe`; `predictor` from my `PlayerSnap` in the keyframe with `firstSeq = keyframe.ack + 1`; `clock.onSnapshot(keyframe.tick, now)`. Phase `countdown`, or `playing` at once if `keyframe.tick ≥ startsAtTick` (a rejoin mid-match).
- `onSnapshot(s)`: `clock.onSnapshot`; `view.apply`; if `inconsistent` → `requestResync()` (at most once per second) and stop here; push every other player's pose and every flying item into the interpolation sets at `s.tick`; `applyEnvToWorld`; when playing, `predictor.reconcile(view.ownSnap(mySlot), s.ack, now)` and count the correction kind; the first snapshot with `tick ≥ startsAtTick` switches to `playing` and resets the step accumulator (inputs sent before the server is in `playing` would be dropped and break the replay); write `useMatchHud` only for changed fields (`hudChanged` → score, combo, `timerSeconds = ceil(timeLeft)`; `ordersChanged` → orders); notify listeners.
- `frame(nowMs)`:
  1. If `playing`, connected, and not ended: `acc += nowMs − lastFrameMs`; run `floor(acc / STEP)` steps, at most `MAX_STEPS_PER_FRAME`, dropping the rest of `acc` when capped; each step is `send(predictor.step(sampler.sample()))`. Never send during `countdown`, after `ended`, or while disconnected (Socket.IO would buffer them and flood the server on reconnect; `network-protocol.md` §6.1 says inputs pause).
  2. Fill `RenderFrame`: my chef from `predictor.renderPose(acc / STEP, nowMs)`; other chefs and flying items sampled at `clock.renderTick(nowMs)`; flags and `connected` from the view; `speed` = distance since the previous frame ÷ dt.
  3. Connection: `lost` while disconnected, `lagging` when `msSinceSnapshot > 500`, else `good` (store write only on change).
- `sampler.onFocusLost` → if playing and connected, send one `predictor.step(ZERO_INPUT)` at once (`network-protocol.md` §4).
- `onEvents`: `countdown` events set `useMatchHud.countdown` (0 shows "COOK!" and is cleared after 800 ms); `playEvents`; listeners; event log.
- `onEnd`: phase `ended`, `result` stored, `setMusic("off")`. Music: `match` when playing starts, `matchFast` once `timeLeft ≤ 30`.
- Controller: `onMatchStart` disposes the old runtime, creates a new one, bumps `generation`, resets the HUD store (keeping `overlayOpen`), `sampler.setBlockDefaults(true)`, `sampler.resume("notPlaying")`. `onRoomLeft` and a lost session dispose the runtime, set `runtime: null`, `setBlockDefaults(false)`, `suspend("notPlaying")`. `onMatchSaved` → `useMatchHud.saved`. A rejoin `match:start` simply rebuilds, and `seq` continues from the keyframe's ack.
- `useMatchHud.overlayOpen` / `captureActive` are mirrored into `sampler.suspend/resume("overlay" | "capture")` by a store subscription in the controller.
- `soundsForEvents`: `orderServed` → `serve`, `success`; `orderExpired` → `expired`; `burnWarning` → `burnWarning`; `fireStart` → `fire`; `pickup`, `catch` → `pickup`; `place` → `putdown`; `throw` → `dash`; `countdown` 3/2/1 → `countdownTick`, 0 → `countdownGo`; everything else → nothing. Results fanfares are played by the Results screen.
- Debug hook getters read `useSession`, `useRoom`, `useMatchHud`, `useRuntimeHolder` and the runtime (`target` and `prompt` come from Task 18's `useTargetStore`; until then they are `null`); positions in tiles; results are `structuredClone`d and deep-frozen.

**Tests:** (fake sampler, fake `send`, fake time; `MatchStart` from `testing/snapshots.ts` on the starter kitchen)
- During `countdown`, 1 s of `frame` calls sends nothing.
- After a snapshot with `tick ≥ startsAtTick`: 60 frames 16.667 ms apart send exactly 60 messages with consecutive `seq`; `frame(t)` then `frame(t + 1000)` sends exactly 15.
- The first `seq` is the keyframe's `ack + 1`.
- Disconnected → `frame` sends nothing; HUD `connection: "lost"`.
- No snapshot for 600 ms → `lagging`; the next snapshot → `good`.
- `onFocusLost` while playing → one immediate message with `mx: 0, my: 0, prep: false`.
- `suspend("overlay")` → a message still goes out every tick, all zero.
- A snapshot changing only an item's progress does not call `useMatchHud.set`; a score change writes only `score`.
- Three inconsistent snapshots within one second call `requestResync` once.
- `onEnd` → phase `ended`, no more messages, `result` stored.
- Controller: a second `match:start` disposes the first runtime and bumps `generation`; `onRoomLeft` sets `runtime: null` and `isSuspended()` true.
- `soundsForEvents([{ e: "countdown", n: 0 }, { e: "orderServed", id: 1, slot: 0, base: 20, tip: 12, combo: 1, total: 32 }], 0)` → `["countdownGo", "serve", "success"]`.
- Debug hook: absent for `MODE: "production"`; present for `MODE: "test"` and for `VITE_KC_DEBUG: "1"`; `match()` is null without a runtime; with one, it returns deep-frozen data whose mutation throws in strict mode and leaves the runtime unchanged; `me.seq` grows as messages are sent.

**Done when:** `pnpm --filter @kc/web exec vitest run src/game src/state/matchHud` passes.

### Task 14: Lobby screen and the Play panel

**Difficulty:** medium — a screen built from existing components and the room client, with host-only rules.
**Milestone:** 3.7
**Depends on:** Tasks 5, 7, 12; `@kc/game-content` `CHEFS`, `listLevels`, `getLevel`; `@kc/game-core` `loadLevel`.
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
export function effectivePlayerCount(room: RoomState): 2 | 3 | 4;            // connected players clamped to 2..4
export function pickableLevels(mode: string): readonly string[];            // listLevels() ids, plus "test-kitchen" when mode === "test"
```

**Behaviour:** (`network-protocol.md` §3; layout in "Screen layouts → Lobby")
- Play panel: `Create room` → `roomClient.create()` (loading state; the phase router then opens `/lobby`); the join row uses `TextField kind="code"`, Join is enabled at 6 characters, errors show under the field (`menu-join-error`, `errorMessage`).
- Lobby: code chip with copy (`navigator.clipboard.writeText`, success toast `lobby.codeCopied`); four `PlayerSlot`s from `room.players` by slot; chef picker → `setChef` (optimistic highlight, reverted on error); the ready button toggles `setReady`; the level picker is interactive only for the host → `setLevel`; mini-maps draw the level grid as coloured cells (`MAP_COLORS`) for `effectivePlayerCount` (extra stations included); Start → `start()`; errors → `lobby-error` and an error toast; Leave → `leave()`.
- `startState`: not host → `notHost`; fewer than 2 connected players → `needPlayers`; any connected player not ready → `needReady`; else `canStart`.
- The difficulty panel is added by Task 21; this task leaves a `<section>` with `data-testid="lobby-difficulty"` showing only the level name and blurb.

**Tests:**
- `startState`: host alone → `needPlayers`; host + 1 not ready → `needReady`; both ready → `canStart: true`; a disconnected unready player does not block; non-host → `notHost`.
- `effectivePlayerCount` with 1 connected → 2; with 3 → 3.
- `pickableLevels("production")` excludes `test-kitchen`; `pickableLevels("test")` ends with it.
- Lobby render with a 2-player room (fake stores): `lobby-slot-0` has `data-host="true"`, `lobby-slot-2` `data-state="empty"`; non-host's `lobby-level-*` buttons are disabled; clicking `lobby-chef-basil` calls `setChef("basil")`.
- Play panel: typing "abc2" leaves Join disabled; "abc234" enables it and submits "ABC234"; a `room_not_found` result shows its message.
- `LevelMiniMap` for `starter-kitchen` renders 14 × 10 cells.

**Done when:** `pnpm --filter @kc/web exec vitest run src/screens/lobby src/screens/menu` passes, and with the server from milestone 3 two browsers can create, join by code, pick chefs, ready up and start.

### Task 15: Game screen — canvas, camera, blockout kitchen, chefs, countdown, Reconnecting overlay

**Difficulty:** hard — this sets up the per-frame path (one runtime frame per animation frame, refs only), the camera fit and the reconnect overlay that every later scene task builds on.
**Milestone:** 3.7, 3.8
**Depends on:** Tasks 5, 13, 16 (`scene/coords.ts`); `@kc/game-core` `LevelRuntime`.
**Files:**
- `apps/web/src/screens/game/GameScreen.tsx`, `GameScreen.module.css`, `GameScreen.test.tsx` (create)
- `apps/web/src/screens/game/ReconnectingOverlay.tsx`, `ReconnectingOverlay.test.tsx` (create)
- `apps/web/src/screens/hud/CountdownOverlay.tsx`, `CountdownOverlay.module.css`, `CountdownOverlay.test.tsx` (create)
- `apps/web/src/scene/GameCanvas.tsx` (create)
- `apps/web/src/scene/RuntimeDriver.tsx` (create)
- `apps/web/src/scene/frameBus.ts`, `frameBus.test.ts` (create)
- `apps/web/src/scene/cameraFit.ts`, `cameraFit.test.ts` (create)
- `apps/web/src/scene/CameraRig.tsx` (create)
- `apps/web/src/scene/blockout.ts`, `blockout.test.ts` (create)
- `apps/web/src/scene/LevelBlockout.tsx` (create)
- `apps/web/src/scene/chefObject.ts`, `chefObject.test.ts` (create)
- `apps/web/src/scene/ChefsLayer.tsx` (create)
- `apps/web/src/app/routes.tsx` (modify: `/game` inside `RequireAuth`)

All `scene/*` files are under `apps/web/src/scene/`.

**Interfaces:**
- Consumes: `tileCenter`, `gridToWorld`, `facingToRotationY`, `levelBounds`, `WALL_HEIGHT` from `scene/coords.ts` (Task 16); `MatchRuntime`, `RenderFrame`, `ChefFrame`, `useRuntimeHolder`, `useMatchHud` (Task 13); `useRoom` (Task 12).
- Produces:
```ts
// frameBus.ts — per-frame fan-out outside React
export function publishFrame(f: RenderFrame): void;
export function subscribeFrame(cb: (f: RenderFrame) => void): () => void;
export function latestFrame(): RenderFrame | null;
// cameraFit.ts (pure math, no three)
export interface CameraFit { position: [number, number, number]; target: [number, number, number]; zoom: number }
export function fitOrthoCamera(bounds: ReturnType<typeof levelBounds>, viewport: { width: number; height: number }, safe: { top: number; bottom: number; side: number }, elevationDeg?: number /* 55 */): CameraFit;
export function projectToScreen(fit: CameraFit, viewport: { width: number; height: number }, p: [number, number, number], elevationDeg?: number): [number, number]; // for tests and anchors
// blockout.ts
export function buildBlockoutLevel(level: LevelRuntime): Group;                    // instanced floor, walls, water, gangplank, one box per station type
export function createBlockoutModel(key: string): Object3D;                        // simple coloured shape for any model key (fallback)
// chefObject.ts
export interface ChefObject { root: Object3D; carryAnchor: Object3D; setFrame(c: ChefFrame, dt: number): void; dispose(): void }
export function createBlockoutChef(chefId: string, slot: number): ChefObject;      // capsule in CHEF_COLORS + ring in the slot colour
// components
export function GameScreen(): JSX.Element;
export function GameCanvas(p: { runtime: MatchRuntime }): JSX.Element;
export function RuntimeDriver(p: { runtime: MatchRuntime }): null;                // the one useFrame that calls runtime.frame + publishFrame
export function CameraRig(p: { level: LevelRuntime }): null;
export function CountdownOverlay(): JSX.Element | null;
export function ReconnectingOverlay(): JSX.Element | null;
```

**Behaviour:**
- `GameScreen` reads `useRuntimeHolder`; while the runtime is null it shows `app-loading`. It renders a full-viewport `div[data-testid="game-canvas"]` with `<GameCanvas key={generation} runtime={runtime} />`, then the HUD layer (Task 19 adds it), `CountdownOverlay` and `ReconnectingOverlay`. No React state changes per frame.
- `GameCanvas`: `<Canvas orthographic dpr={[1, 2]} gl={{ antialias: true, powerPreference: "high-performance" }} frameloop="always">` (no shadows yet; Task 22), `RuntimeDriver`, `CameraRig`, `LevelBlockout`, `ChefsLayer`, a hemisphere light and one directional light.
- `RuntimeDriver`: `useFrame(() => publishFrame(runtime.frame(performance.now())), -1)` — negative priority runs it before the default-priority callbacks and leaves rendering automatic (a positive priority would turn automatic rendering off).
- `ChefsLayer`: one `ChefObject` per `start.players` entry, created imperatively in a `useEffect` and added to a `group` ref; one `useFrame` (priority 0) reads the latest frame from the bus and calls `setFrame` on each. Chef positions never touch React state.
- `chefObject.setFrame`: position from `gridToWorld(x, y, 0)`, `rotation.y = facingToRotationY(facing)`, a 2 Hz bob of ±0.04 while `moving`, a dash stretch (scale z 1.15) while `dashing`, greyed material while not `connected`.
- `CameraRig`: on mount and on every size change, applies `fitOrthoCamera(levelBounds(level), size, HUD_SAFE_AREA)` to the default orthographic camera (`position`, `lookAt(target)`, `zoom`, `updateProjectionMatrix()`).
- `fitOrthoCamera`: camera direction from target `(0, sin 55°, cos 55°)` (above and in front, i.e. towards +z, the bottom of the map), distance 50; projects the 8 corners of the bounds onto the camera's right `(1, 0, 0)` and up `(0, cos 55°, −sin 55°)` axes; `zoom = min((W − 2·side) / width, (H − top − bottom) / height)`; then moves the target along the up axis so the box is centred in the safe rectangle rather than in the viewport.
- `CountdownOverlay`: shows `useMatchHud.countdown` 3, 2, 1 as `--kc-text-countdown` digits and 0 as `hud.go` ("COOK!"), each entering with `kc-pop`; `data-testid="hud-countdown"` with `data-n`.
- `ReconnectingOverlay`: a `dialog` `Modal` without a close button, shown while `useRoom.status` is `reconnecting` or `offline` and a runtime exists; after 15 s it adds `game.reconnecting.slow`; `data-testid="reconnecting-overlay"`. When the connection returns, the server's `match:start` rebuilds the scene (Task 13) and the overlay closes.

**Tests:**
- `fitOrthoCamera` for the starter kitchen bounds at 1280×720 and 1920×1080: every corner from `projectToScreen` lies inside the safe rectangle (`top` 148 … `H − 24`, `24` … `W − 24`) and the tighter axis fills at least 98% of the safe size; a 16 × 11 level at 1280×720 also fits.
- `buildBlockoutLevel` for the starter kitchen: the floor `InstancedMesh` has as many instances as floor tiles plus station tiles; walls count = `#` tiles.
- `createBlockoutChef("basil", 2)` ring colour is `SLOT_COLORS.lime`; `setFrame` with `x: 2.5, y: 3.5, facing: 0` → `root.position` (2.5, 0, 3.5) and `rotation.y` π/2.
- `frameBus`: two subscribers both receive a published frame; an unsubscribed one does not.
- `CountdownOverlay` with `countdown: 0` renders "COOK!" (en) / "NẤU!" (vi) and `data-n="0"`; with `null` renders nothing.
- `ReconnectingOverlay`: status `reconnecting` → visible; after 15 s (fake timers) the slow text appears; status `connected` → gone.
- `GameScreen` with no runtime shows `app-loading`; with a runtime it renders `game-canvas` (Canvas mocked with `vi.mock("@react-three/fiber")` returning a `div`).

**Done when:** `pnpm --filter @kc/web exec vitest run src/scene src/screens/game src/screens/hud` passes, and with the milestone-3 server two browsers see each other's capsule chefs move smoothly in the blockout kitchen, the countdown plays, and killing and restarting one browser's network (DevTools offline for 5 s) shows "Reconnecting…" and then resumes.

### Task 16: Scene view-model — model keys, dish lookup, item placement, station indicators, ambient loops, station facing

**Difficulty:** medium — contained pure functions with clear rules, but many cases.
**Milestone:** 4.9
**Depends on:** Task 11; `@kc/game-content` `getRecipe`, `getIngredient`, `getLevel`; `@kc/game-core` `loadLevel`, `LevelRuntime`.
**Files:** under `apps/web/src/game/view/`: `modelKeys.ts`, `modelKeys.test.ts`, `dishLookup.ts`, `dishLookup.test.ts`, `itemPlacement.ts`, `itemPlacement.test.ts`, `stationIndicators.ts`, `stationIndicators.test.ts`, `ambientLoops.ts`, `ambientLoops.test.ts`, `stationFacing.ts`, `stationFacing.test.ts` (create); and `apps/web/src/scene/coords.ts`, `apps/web/src/scene/coords.test.ts` (create; plain numbers, no `three` import, so the view-model stays pure).

**Interfaces:**
- Produces:
```ts
// scene/coords.ts (Assumption 3; models face +z at rotation 0 — Assumption 7)
export const STATION_TOP_Y: Readonly<Record<string, number>>; // 0.9 for every type except stove 0.95, sink 0.85, trash 0.8, serving-window 0.95
export const FLOOR_ITEM_Y = 0.05; export const CARRY_Y = 1.0; export const FLY_Y = 0.9; export const WALL_HEIGHT = 1.2;
export const CHEF_LABEL_Y = 2.1; export const STATION_LABEL_Y = 1.6;
export interface XYZ { x: number; y: number; z: number }      // structurally compatible with three's Vector3
export function tileCenter(tx: number, ty: number): { x: number; z: number };      // (tx + 0.5, ty + 0.5)
export function gridToWorld<T extends XYZ>(x: number, y: number, height: number, out: T): T; // grid x -> world x, grid y -> world z
export function facingToRotationY(facing: number): number;    // PI/2 - facing
export function levelBounds(level: LevelRuntime): { minX: number; maxX: number; minZ: number; maxZ: number; maxY: number }; // maxY = WALL_HEIGHT

// dishLookup.ts — display only; the server decides what is served
export interface ComponentView { def: string; state: IngredientState | null; method: CookMethod | null }
export function exactDish(container: "plate" | "bowl", contents: readonly ComponentView[], menu: readonly RecipeDef[]): string | null;
// modelKeys.ts
export function modelKeyForItem(item: ItemView, view: EntityView, menu: readonly RecipeDef[], has: (key: string) => boolean): string;
export function stationModelKey(type: string): string;   // "station:<type>"
export function tileModelKey(type: string): string;      // "tile:<type>"
// itemPlacement.ts
export interface ItemPlacement { parent: "world" | "chef" | "item"; parentId: number; x: number; y: number; z: number; rotY: number; visible: boolean }
export function containerSlotOffset(containerDef: string, index: number, count: number): { x: number; y: number; z: number };
export function placeItem(item: ItemView, view: EntityView, hiddenByDish: ReadonlySet<number>): ItemPlacement; // world coords for station/floor/fly; local offsets for held/in
// stationIndicators.ts
export type Indicator = { kind: "progress" | "burn" | "warning" | "fire"; value: number }; // value 0..1
export function stationIndicator(stationId: number, view: EntityView): Indicator | null;
// ambientLoops.ts
export interface LoopSpec { id: string; sound: string | null; fx: "steam" | "spatter" | "smoke" | "flames" | null; stationId: number }
export function activeLoops(view: EntityView): ReadonlyMap<string, LoopSpec>;
export function diffLoops(prev: ReadonlyMap<string, LoopSpec>, next: ReadonlyMap<string, LoopSpec>): { start: LoopSpec[]; stop: LoopSpec[] };
// stationFacing.ts
export function stationFacing(level: LevelRuntime, x: number, y: number): number; // radians, towards the adjacent walkable tile
```

**Behaviour:**
- `exactDish`: the contents, as a multiset of `(def, state, method)`, equal the recipe's components exactly; a component without a `method` matches any method; the recipe's `container` must match; returns the recipe id or null.
- `modelKeyForItem`: ingredient → `ingredient:<def>:<state>`, and for `cooked` with a method it returns `ingredient:<def>:cooked:<method>` when `has()` says it exists, else `ingredient:<def>:cooked`; `pot`/`pan`/`steamer` → `cookware:<def>`; `plate`/`bowl` → `dish:<recipeId>` when `exactDish` matches its contents and `has("dish:<id>")`, else `container:<def>`; `extinguisher` → `item:extinguisher`; `dirty-stack` → `item:dirty-stack`; anything else → `item:unknown` (the scene shows a blockout box).
- `placeItem`: `held` → parent `chef` (the chef's carry anchor), offset 0; `station` → world, `tileCenter` + `STATION_TOP_Y[type]`, rotY from `stationFacing`; `in` → parent `item` with `containerSlotOffset`, and `visible: false` when the container shows a dish model (`hiddenByDish`); `floor` → world `(x, FLOOR_ITEM_Y, y)`; `fly` → world `(x, FLY_Y, y)` (the runtime overrides it with the interpolated pose).
- `containerSlotOffset`: plate/bowl: one item at `(0, 0.06, 0)`, more on a circle of radius 0.16 starting at angle 0, y `0.06 + 0.02·index`; pot: circle radius 0.1 at y 0.25; pan: `(0, 0.12, 0)`; steamer: `(±0.12, 0.2, 0)`.
- `stationIndicator` (`game-design.md` §3): fire → `{ fire, 1 }`; sink with `progress > 0` → progress; for the item on the station and, if it is cookware or a container, its contents: any `burn > 0` → the highest burn as `warning` when ≥ 50 (4 s of the 8 s) else `burn`; otherwise any `0 < progress < 100` → `progress` with the **lowest** such value; otherwise null.
- `activeLoops`: per stove whose cookware holds an ingredient with `0 < progress < 100` or `burn > 0`: pot → sound `boil`, fx `steam`; pan → `fry`, `spatter`; steamer → `steam`, `steam`; per grill with an item cooking → `grill`, `smoke`; any item with state `burnt` on a heat station → an extra `smoke` loop without sound; per burning station → `fire`, `flames`. Ids are `"<kind>:<stationId>"`.
- `stationFacing`: checks neighbours in order down (+y), left, right, up and faces the first walkable one (floor or gangplank); a station with none faces down.

**Tests:**
- `exactDish`: fried-rice contents in any order → `"fried-rice"`; one carrot missing → null; the right items on a bowl → null; egg cooked with `boil` where the recipe needs `fry` → null.
- `modelKeyForItem`: chopped pork → `ingredient:pork:chopped`; fried egg with `has` true for the method key → `ingredient:egg:cooked:fry`, false → `ingredient:egg:cooked`; a plate holding all four fried-rice components → `dish:fried-rice`; a plate with two → `container:plate`.
- `placeItem`: a held item → parent `chef`; an item on counter (3, 1) → x 3.5, z 1.5, y 0.9; the second of three items on a plate is on the circle; contents of a dish plate are invisible.
- `stationIndicator`: board with chopping progress 40 → `{ progress, 0.4 }`; pot with two ingredients at 30 and 70 → 0.3; pot with burn 60 → `warning` 0.6; burn 20 → `burn` 0.2; burning counter → `fire`; empty counter → null.
- `activeLoops` + `diffLoops`: a pan starting to fry adds `fry:<id>`; when it finishes cooking and has no burn the loop stops; when it starts burning the loop starts again.
- `stationFacing` for the starter kitchen's top-row crate (2, 1) → facing down (π/2).
- `coords`: `tileCenter(3, 4)` → `{ x: 3.5, z: 4.5 }`; `facingToRotationY(Math.PI / 2)` → 0 (facing +y = +z); `facingToRotationY(0)` → π/2; `levelBounds` of the starter kitchen → x 0…14, z 0…10, maxY 1.2.

**Done when:** `pnpm --filter @kc/web exec vitest run src/game/view` passes.

### Task 17: Kitchen scene with renderer models — level, stations, items, carried items, effects

**Difficulty:** hard — imperative object management (create, swap, reparent, dispose) driven by snapshot changes, async model loading, and the per-frame update path must stay allocation-free.
**Milestone:** 4.9
**Depends on:** Tasks 15, 16; `track-renderer.md` 4.8 (registry, chef models), 6.2 (rig), 6.3 (fx) — until 6.2/6.3 exist the adapter falls back to the blockout chef and no effects.
**Files:**
- `apps/web/src/scene/rendererAdapter.ts`, `rendererAdapter.test.ts` (create)
- `apps/web/src/scene/staticLevel.ts`, `staticLevel.test.ts` (create)
- `apps/web/src/scene/LevelStatic.tsx` (create; replaces `LevelBlockout` in the canvas once the models are ready)
- `apps/web/src/scene/ItemLayer.ts`, `ItemLayer.test.ts` (create)
- `apps/web/src/scene/StationLayer.ts`, `StationLayer.test.ts` (create)
- `apps/web/src/scene/effectsForEvents.ts`, `effectsForEvents.test.ts` (create)
- `apps/web/src/scene/KitchenScene.tsx` (create)
- `apps/web/src/scene/chefObject.ts` (modify: `createChef(chefId, slot, adapter)` using the renderer rig, blockout as fallback)
- `apps/web/src/scene/ChefsLayer.tsx` (modify: carry pose and action triggers)
- `apps/web/src/scene/GameCanvas.tsx` (modify: mount `KitchenScene`)

**Interfaces:**
- Produces:
```ts
// rendererAdapter.ts — the only file that imports @kc/game-renderer
export interface SceneAdapter {
  has(key: string): boolean;
  create(key: string): Promise<Object3D>;               // registry model, or createBlockoutModel(key) when missing
  createChefRig(chefId: string): ChefRigLike | null;   // null when the renderer has no rig yet
  createFx(parent: Object3D, quality: "low" | "medium" | "high"): FxLike | null;
}
export function createSceneAdapter(): SceneAdapter;
export function instanceStatic(template: Object3D, matrices: readonly Matrix4[]): Group; // one InstancedMesh per Mesh in the template
// staticLevel.ts
export function buildStaticLevel(level: LevelRuntime, levelId: string, adapter: SceneAdapter): Promise<Group>;
// ItemLayer.ts
export class ItemLayer {
  constructor(root: Object3D, adapter: SceneAdapter, menu: readonly RecipeDef[]);
  sync(view: EntityView, changes: ApplyResult): void;   // after each applied snapshot
  update(frame: RenderFrame, chefAnchor: (slot: number) => Object3D | null): void; // per frame: held and flying items only
  objectFor(itemId: number): Object3D | null;
  dispose(): void;
}
// StationLayer.ts
export class StationLayer {
  constructor(root: Object3D, level: LevelRuntime, adapter: SceneAdapter, fx: FxLike | null, sound: (id: string, name: string | null) => void);
  sync(view: EntityView, changes: ApplyResult): void;   // stacks, fire tint, ambient loops
  dispose(): void;                                      // stops every loop
}
// effectsForEvents.ts (pure)
export interface FxCall { kind: string; at: { x: number; y: number; z: number } }
export function effectsForEvents(events: readonly GameEvent[], view: EntityView, level: LevelRuntime): FxCall[];
export function KitchenScene(p: { runtime: MatchRuntime }): JSX.Element;
```

**Behaviour:**
- `buildStaticLevel`: floor-type tiles grouped by `tile:<type>` and stations grouped by `station:<type>` are each built once with `adapter.create` and instanced with `instanceStatic` at `tileCenter` with `stationFacing` rotation; `env:<levelId>` added once at the origin. Every mesh `castShadow`/`receiveShadow` = true (stations and walls cast; floor only receives). Until the promise resolves the blockout stays visible.
- `ItemLayer.sync`: `itemsAdded` → create a holder `Group` and start loading `modelKeyForItem`; `itemsChanged` → recompute the key and swap the model only if it changed (raw → chopped), keeping the holder; `itemsRemoved` → remove and dispose the holder (a model promise that resolves after removal is discarded); then re-parent every changed item per `placeItem` (world root, the chef's carry anchor, or the container's holder) and set static transforms. Geometries and materials belong to the renderer's cache and are never disposed here.
- `ItemLayer.update`: only items that are `held` (anchor follows the chef automatically, no work) or `fly` (position from `frame.flying`) are touched; no allocations (preallocated `Vector3`s).
- `StationLayer.sync`: plate/bowl stacks show `min(count, 8)` clean `container:<def>` models stacked 0.04 apart plus nothing else (the count label is Task 18); sink and dirty return show `min(dirty, 6)` `container:<def>:dirty` models; a burning station gets an orange emissive tint; ambient loops from `diffLoops(activeLoops)` → `fx.setLoop` and `sound(id, name)` (the audio bridge's `setLoop`).
- `effectsForEvents`: `chopDone` → `chopFlecks` at the board holding the item; `cookDone` → `sparkle` at its station; `burnt` → `smoke`; `fireOut` → `smoke`; `orderServed` → `confetti` at the serving window nearest the serving chef; others → none.
- `KitchenScene`: owns one `useFrame` (priority 0) that pulls the latest frame from the bus, updates chefs, then `itemLayer.update`, then `fx.update(dt)`. It subscribes to the runtime for `onApplied` (→ `itemLayer.sync`, `stationLayer.sync`) and `onEvents` (→ effects, rig triggers: `pickup`, `place`, `throw`, `catch` for that slot, `serve` on `orderServed`).
- Chefs: `setPose({ speed, dashing, carrying: view.heldBy(slot) !== null, chopping, washing, spraying })` from the flags; `update(dt)` per frame.

**Tests:** (plain `three` objects, a fake `SceneAdapter` whose `create` returns a named `Group` after a microtask)
- `instanceStatic` of a template with 2 meshes and 5 matrices → a group with 2 `InstancedMesh`es of count 5 each.
- `ItemLayer`: keyframe with a held pork → its holder is a child of slot 0's anchor; delta changing it to chopped on a board → the model key swaps to `ingredient:pork:chopped` and the holder moves to the world root at the board; delta removing it → the holder is gone and a late-resolving model is not attached anywhere.
- A plate that becomes a complete fried rice → the plate model is `dish:fried-rice` and its four content holders are invisible.
- A flying item follows `frame.flying` across two `update` calls.
- `StationLayer`: plate stack with `plates: 3` → 3 plate models; later `plates: 1` → 1; a pan that starts frying calls `sound("fry:<id>", "fry")` once and `fx.setLoop` once; `dispose` stops it (`sound(id, null)`).
- `effectsForEvents` for `chopDone` on an item on board 7 → one `chopFlecks` at board 7's top.

**Done when:** `pnpm --filter @kc/web exec vitest run src/scene` passes, and in a real browser a 2-player Fried rice match in the Starter Kitchen shows the renderer's models, carried items in the chefs' hands, cooking loops and effects (screenshots checked as in master task 4.12).

### Task 18: Targeting highlight, action prompts and world-anchored labels

**Difficulty:** hard — the hint rules must mirror `game-design.md` §5 without deciding anything, and the DOM labels must follow 3D positions every frame without React renders.
**Milestone:** 4.9
**Depends on:** Tasks 15, 16; `@kc/game-content` `getIngredient` (transitions) and crate ingredients from `LevelRuntime` (Assumption 13 applies).
**Files:**
- `apps/web/src/game/view/targeting.ts`, `targeting.test.ts` (create)
- `apps/web/src/game/view/prompts.ts`, `prompts.test.ts` (create)
- `apps/web/src/state/target.ts` (create)
- `apps/web/src/scene/TargetHighlight.tsx`, `apps/web/src/scene/highlight.ts`, `highlight.test.ts` (create)
- `apps/web/src/scene/anchors.ts`, `anchors.test.ts` (create)
- `apps/web/src/scene/KitchenScene.tsx` (modify: compute the target each frame, call `anchors.project` last)
- `apps/web/src/screens/hud/WorldLabels.tsx`, `WorldLabels.module.css`, `WorldLabels.test.tsx` (create)
- `apps/web/src/screens/game/GameScreen.tsx` (modify: mount `WorldLabels`)

**Interfaces:**
- Produces:
```ts
// targeting.ts
export const TARGET_RANGE = 1.1;          // units
export const TARGET_HALF_ANGLE = Math.PI / 3; // 60° either side of facing (see "spec issues")
export type Target = { kind: "station"; id: number; x: number; y: number } | { kind: "item"; id: number; x: number; y: number };
export function findTarget(level: LevelRuntime, view: EntityView, chef: { x: number; y: number; facing: number }): Target | null;
// prompts.ts
export type PromptKey = "take" | "pickUp" | "putDown" | "drop" | "takePlate" | "takeBowl" | "takeDirty" | "loadSink" | "putOnStove" | "putOnGrill" | "putOnBoard" | "addTo" | "pourInto" | "scoopFrom" | "serve" | "trash" | "empty" | "chop" | "wash" | "spray";
export interface Prompt { e: PromptKey | null; eParams: { item?: LabelRef; target?: LabelRef }; space: PromptKey | null }
export type LabelRef = { def: string; state: IngredientState | null; method: CookMethod | null } | { station: string };
export function promptFor(target: Target | null, held: ItemView | null, view: EntityView, level: LevelRuntime): Prompt;
// state/target.ts
export const useTargetStore: UseBoundStore<StoreApi<{ target: Target | null; prompt: Prompt; set(t: Target | null, p: Prompt): void }>>; // set() is a no-op when nothing changed
// anchors.ts
export class AnchorRegistry {
  register(id: string, el: HTMLElement, world: (out: Vector3) => boolean): () => void; // world() returns false to hide
  project(camera: Camera, size: { width: number; height: number }): void;           // writes style.transform / visibility
}
export const anchors: AnchorRegistry;
// highlight.ts
export function highlightPlacement(target: Target, level: LevelRuntime): { x: number; y: number; z: number; shape: "tile" | "ring" };
export function WorldLabels(): JSX.Element;
```

**Behaviour:**
- `findTarget`: candidates are station tiles and floor items; a candidate qualifies when its centre is within `TARGET_RANGE` of the chef and the angle between the facing and the direction to it is at most `TARGET_HALF_ANGLE`; pick the smallest angle, then the shortest distance. Runs every frame on the local chef's predicted pose.
- `promptFor` follows the rows of `game-design.md` §5 in order (holding nothing: crate → `take` with the crate's ingredient; station or floor item → `pickUp`; plate stack with plates → `takePlate`; bowl stack → `takeBowl`; dirty return with dishes → `takeDirty`. Holding something: dirty stack + sink → `loadSink`; empty counter → `putDown`; ingredient + empty board/grill that can process it → `putOnBoard`/`putOnGrill`; cookware + empty stove → `putOnStove`; ingredient + cookware → `addTo`; ingredient + plate/bowl → `addTo`; cookware with cooked food + plate/bowl → `pourInto`; plate/bowl + cookware with cooked food → `scoopFrom`; plate/bowl + serving window → `serve`; trash → `trash` for an ingredient, `empty` for containers and cookware; nothing in front → `drop`). Space: a board holding an ingredient with a `chop` transition from its state → `chop`; a sink with dirty dishes → `wash`; holding the extinguisher with a burning station within 2 tiles in front → `spray`. It never checks capacity or recipe validity: it is a hint, and the server decides.
- `KitchenScene` calls `findTarget` + `promptFor` each frame and `useTargetStore.set` (which only notifies on change), places the highlight via a ref, and finally `anchors.project(camera, size)`.
- `TargetHighlight`: a rounded-square outline (tile) or ring (floor item) at the target, white, pulsing opacity 0.6 ↔ 1 at 1.5 Hz, slightly above the surface.
- `WorldLabels` (DOM, `--kc-z-world-labels`, `pointer-events: none`): name tags for each chef (`Badge slot`, `hud.nameTagYou` for me); the prompt above the target (`KeyCap small` with the bound key label + `prompt.*` text with `itemLabel`/`station.*` params; `data-testid="hud-prompt"` with `data-e`/`data-space`); a `ProgressRing` per station whose `stationIndicator` is not null (the set of ringed stations lives in a tiny store updated only when a station gains or loses an indicator or changes kind; ring values are written per frame through `setRingValue`); stack counts `×N` on plate and bowl stacks; a speech bubble `hud.dishRejected` over the chef for 1.5 s on `dishRejected` (`bubble-<slot>`); `+total` score pops at the serving window on `orderServed` (`kc-rise-fade`); a `done` ring for 0.6 s on `chopDone`/`cookDone`.

**Tests:**
- `findTarget`: chef at (2.5, 2.5) facing up (−π/2) below counter (2, 1) → that counter; facing down → null (nothing within range); two stations at 30° and 10° → the 10° one; a floor item at 0.8 ahead beats a station at 1.0 ahead at the same angle.
- `promptFor`: empty hands at the pork crate → `{ e: "take", eParams.item: pork raw }`; holding a plate at the serving window → `serve`; holding raw pork at an empty board → `putOnBoard` and space null; board with raw pork, empty hands → e `pickUp`, space `chop`; holding a pot with cooked rice facing a plate on a counter → `pourInto`; holding an ingredient facing the trash → `trash`; holding a pan at the trash → `empty`; holding the extinguisher facing a burning stove 1.5 tiles ahead → space `spray`; nothing in front while holding → `drop`.
- `useTargetStore.set` with an equal target and prompt does not notify subscribers.
- `AnchorRegistry.project` with an `OrthographicCamera` looking at the origin: an anchor at the target point is placed at the viewport centre; `world()` returning false sets `visibility: hidden`.
- `highlightPlacement` for a station → shape `tile` at the station top; for a floor item → `ring` at floor height.
- `WorldLabels` with a stubbed target store renders `hud-prompt` with `data-e="take"` and the text "Take Pork" in en and "Lấy Thịt heo" in vi.

**Done when:** `pnpm --filter @kc/web exec vitest run src/game/view src/scene src/screens/hud src/state/target` passes, and in a real browser the highlight and prompt follow the chef and match what E and Space then do.

### Task 19: HUD — order queue, score and combo, timer, connection badge, event feedback

**Difficulty:** medium — composed from existing components; the order bars are written per frame through refs.
**Milestone:** 4.9
**Depends on:** Tasks 5, 13, 15; `@kc/game-content` `getRecipe`.
**Files:** under `apps/web/src/screens/hud/`: `Hud.tsx`, `Hud.module.css`, `OrderQueue.tsx`, `OrderQueue.test.tsx`, `orderCardData.tsx`, `orderCardData.test.tsx`, `ScoreBox.tsx`, `ScoreBox.test.tsx`, `TimerBox.tsx`, `TimerBox.test.tsx`, `ConnectionBadge.tsx`, `ConnectionBadge.test.tsx`, `HudFlash.tsx`, `ControlsHint.tsx`, `hudEvents.ts`, `hudEvents.test.ts` (create); `apps/web/src/screens/game/GameScreen.tsx` (modify: mount `Hud`).

**Interfaces:**
- Produces:
```ts
export function Hud(): JSX.Element;
export function buildOrderCardData(t: T, order: OrderView): OrderCardData;   // icons: fallback dots until Task 21
export function orderFraction(order: OrderView, serverTick: number): number;  // clamp((expiresAtTick - serverTick) / (duration * 60), 0, 1)
export interface HudEffects { toasts: { variant: "info" | "warning"; key: MessageKey; params?: Params }[]; flash: boolean; cardStatus: { id: number; status: "served" | "expired" }[]; comboPop: number | null; comboLost: boolean }
export function hudEffectsForEvents(events: readonly GameEvent[], names: ReadonlyMap<number, string>, prevCombo: number): HudEffects;
```

**Behaviour:** (layout in "Screen layouts → Game")
- `OrderQueue` renders `useMatchHud.orders` (re-renders only when the list changes) as `OrderCard`s with `hud-order-<id>`; each card's bar ref is updated from the frame bus with `orderFraction` and `setOrderBar` (green > ⅔, yellow > ⅓, red ≤ ⅓, matching the tip tiers in `game-design.md` §7). A card that leaves the list because of `orderServed` or `orderExpired` stays for 600 ms with the `served`/`expired` status animation.
- `ScoreBox`: score (`hud-score`, `data-score`) and combo chip (`hud-combo`, `data-combo`, shown from ×2; pops when it rises).
- `TimerBox`: `m:ss` from `timerSeconds` (`hud-timer`, `data-seconds`); at ≤ 30 s it turns `--kc-chili-700`, pulses, and shows the `hud.lastSeconds` toast once.
- `ConnectionBadge`: `hud-connection` with `data-status`; good = success badge + wifi icon, lagging = warning, lost = danger + wifi-off.
- `HudFlash`: a full-screen red vignette (`kc-flash-red`) on `orderExpired`.
- `hudEffectsForEvents`: `orderExpired` → flash, card `expired`, combo lost when the previous combo > 1; `orderServed` → card `served`, `comboPop` when `combo` rose; `playerLeft`/`playerBack` → info toasts with the player's name; `fireStart` → a warning toast `hud.fire` (at most once per 5 s).
- `ControlsHint`: bottom-left strip of `KeyCap small` + labels for move, interact, prepare, dash, throw using the current bindings; fades out 20 s after play starts.
- The gear `IconButton` (`hud-settings`) sets `useMatchHud.overlayOpen = true` (Task 23 renders the overlay).

**Tests:**
- `orderFraction`: expires at tick 1000, duration 80 s, server tick 1000 − 2400 → 0.5; past expiry → 0.
- `OrderQueue` with 3 orders renders 3 cards in order; publishing a frame updates a bar's width without re-rendering the component (render-count spy).
- After an `orderServed` event for order 2 and a new list without it, card 2 is still present with `served` for 600 ms (fake timers), then removed.
- `TimerBox` at 95 s → "1:35"; at 30 s it has the danger class.
- `ConnectionBadge` with `lagging` → `data-status="lagging"` and the "Laggy" text.
- `hudEffectsForEvents`: `orderExpired` with previous combo 3 → flash, comboLost; `playerLeft` slot 1 with name "Minh" → toast `hud.playerLeft` `{ name: "Minh" }`.
- `buildOrderCardData` for `fried-rice` → title "Cơm chiên" in both languages and 4 components with states cooked/cooked/chopped/chopped.

**Done when:** `pnpm --filter @kc/web exec vitest run src/screens/hud` passes.

### Task 20: Results screen

**Difficulty:** medium — a screen from existing components with host rules, saving state and the personal-best badge.
**Milestone:** 4.10, 7.4
**Depends on:** Tasks 5, 12, 13.
**Files:** `apps/web/src/screens/results/ResultsScreen.tsx`, `ResultsScreen.module.css`, `ResultsScreen.test.tsx`, `apps/web/src/screens/results/countUp.ts`, `countUp.test.ts` (create); `apps/web/src/app/routes.tsx` (modify: `/results`); `apps/web/src/i18n/en.ts`, `apps/web/src/i18n/vi.ts` (modify: add `results.missed`: "You missed the end of this match." / "Bạn lỡ mất đoạn kết trận này rồi.").

**Interfaces:**
- Produces:
```ts
export function ResultsScreen(): JSX.Element;
export function countUpValue(target: number, elapsedMs: number, durationMs?: number /* 800 */): number; // ease-out, integer, reaches target exactly
export function savingStatus(result: MatchResult | null, saved: { matchId: string } | null, msSinceEnd: number): "saving" | "saved" | "delayed";
```

**Behaviour:** (layout in "Screen layouts → Results"; `database-schema.md` §5 retry wording)
- Reads `useMatchHud.result`, `saved`, the room and the session. Player names and chefs come from the runtime's `start.players` (the runtime stays alive after `match:end` until the next `match:start` or leaving).
- Headline `results.headline.<stars>`; score counts up with `countUpValue`; `StarRating lg reveal` with `results.starThreshold` captions from `result.starThresholds`; stats; `results-personal-best` badge when `saved.personalBests[myUserId]`; saving line `saving` → `saved` when `saved.matchId === result.matchId`, `delayed` (`results.savingSlow`) after 10 s without it.
- Plays `fanfare<stars>` once on mount via `playSound` (nothing for 0 stars).
- Host: `Play again` → `roomClient.restart()`, `Back to lobby` → `backToLobby()` (the phase router navigates). Others: `results-waiting-host` text and `Leave room` → `leave()`. Ack errors → error toast (`errorMessage`).
- No result (a player who reloaded during the results phase only gets `room:state`): show `results.missed` with the same footer buttons.

**Tests:**
- `countUpValue(200, 0)` → 0, `(200, 400)` between 100 and 200, `(200, 800)` → 200, `(200, 5000)` → 200.
- `savingStatus`: no `saved` at 2 s → `saving`; at 11 s → `delayed`; matching `saved` → `saved`; `saved` for another match → `saving`.
- Render as host with a 2-star result → `results-stars` `data-stars="2"`, `results-play-again` enabled, clicking it calls `restart`.
- Render as non-host → no `results-play-again`, `results-waiting-host` shown.
- With `saved.personalBests[me] = true` → `results-personal-best` visible.
- No result → the `results.missed` text.

**Done when:** `pnpm --filter @kc/web exec vitest run src/screens/results` passes, and in a real browser a finished match shows results on every client, the host's Play again starts a new match, and Back to lobby returns everyone to the lobby.

### Task 21: Rendered icons (recipes, ingredients, chefs) and the map difficulty panel

**Difficulty:** medium — an offscreen thumbnail renderer with caching and fallbacks, plus a data panel built from existing components.
**Milestone:** 5.9
**Depends on:** Tasks 14, 17, 19; `@kc/game-core` `selectProfile`; `@kc/game-content` `getLevel`, `getRecipe`; renderer models for every recipe (`dish:<id>`), ingredient state and chef.
**Files:**
- `apps/web/src/scene/thumbnails.ts`, `apps/web/src/scene/thumbnails.test.ts` (create)
- `apps/web/src/scene/useThumbnail.ts` (create)
- `apps/web/src/ui/ModelIcon.tsx`, `ModelIcon.module.css`, `ModelIcon.test.tsx` (create)
- `apps/web/src/ui/ChefPortrait.tsx` (modify: rendered `chef:<id>` thumbnail, fallback kept)
- `apps/web/src/screens/hud/orderCardData.tsx` (modify: `ModelIcon` for `dish:<id>` and `ingredient:<id>:<state>`)
- `apps/web/src/screens/lobby/DifficultyPanel.tsx`, `DifficultyPanel.module.css`, `DifficultyPanel.test.tsx` (create)
- `apps/web/src/screens/lobby/LobbyScreen.tsx` (modify: mount `DifficultyPanel` in `lobby-difficulty`)

**Interfaces:**
- Produces:
```ts
// thumbnails.ts
export interface ThumbnailBackend { render(model: Object3D, size: number): string | null } // returns a PNG data URL
export function createWebGLBackend(): ThumbnailBackend | null;   // null when WebGL is unavailable
export class ThumbnailService {
  constructor(backend: ThumbnailBackend | null, adapter: SceneAdapter, schedule?: (cb: () => void) => void /* requestAnimationFrame */);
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
- One shared `WebGLRenderer` on an offscreen canvas (`alpha: true`, `preserveDrawingBuffer: true`), an orthographic camera at 35° elevation and 30° yaw, a warm key light and a hemisphere fill. The model is centred on its bounding box and scaled to fill 80% of the frame. Results are cached by `key@size` for the session. Rendering happens one model per animation frame so the lobby stays smooth. If the backend is null, every `get` returns null and the fallback stays.
- `DifficultyPanel` (`game-design.md` §8): `selectProfile(getLevel(levelId), playerCount)` → "With N chefs", order interval, max orders, deadline multiplier, star targets (three small `StarRating`s with scores), plates and bowls, an "extra stations" line when the profile has any, the match length (`formatDuration`), and the menu: one row per recipe with `ModelIcon dish:<id>`, the Vietnamese name, the `recipeSubtitle` (en only), and a difficulty badge. `data-testid="lobby-difficulty"` with `data-player-count`.

**Tests:**
- `ThumbnailService` with a fake backend returning `"data:x"` and a manual scheduler: `request` twice for the same key renders once; `get` returns null before the scheduled callback and `"data:x"` after; subscribers are notified once.
- With a null backend, `get` stays null and nothing is scheduled.
- `ModelIcon` shows the fallback until the service has the URL, then an `<img alt>` with it.
- `DifficultyPanel` for `starter-kitchen` with 3 players (real content data) shows "New order every 18 s", "Up to 4 orders at once", stars 90 / 170 / 250 and 2 menu rows (Bánh mì, Cơm chiên), using whatever the content track's data holds for these fields.

**Done when:** `pnpm --filter @kc/web exec vitest run src/scene/thumbnails src/ui/ModelIcon src/screens/lobby` passes, and in a real browser the lobby shows chef portraits, recipe icons and the panel updates when a player joins.

### Task 22: Quality settings in the scene — lighting, shadows, ambient occlusion, particles, pixel ratio

**Difficulty:** medium — presets plus applying them live without remounting the scene.
**Milestone:** 6.4
**Depends on:** Tasks 6, 17.
**Files:**
- `apps/web/src/scene/quality.ts`, `apps/web/src/scene/quality.test.ts` (create)
- `apps/web/src/scene/Lighting.tsx` (create)
- `apps/web/src/scene/lightingPresets.ts`, `apps/web/src/scene/lightingPresets.test.ts` (create)
- `apps/web/src/scene/PostFx.tsx` (create)
- `apps/web/src/scene/QualityApplier.tsx` (create)
- `apps/web/src/scene/GameCanvas.tsx` (modify)

**Interfaces:**
- Produces:
```ts
export interface QualityPreset { shadows: boolean; shadowMapSize: 0 | 1024 | 2048; shadowRadius: number; ao: boolean; dpr: [number, number]; particleScale: number }
export const QUALITY_PRESETS: Readonly<Record<Quality, QualityPreset>>;
export interface LightingPreset { background: string; hemiSky: string; hemiGround: string; hemiIntensity: number; keyColor: string; keyIntensity: number; keyOffset: [number, number, number] }
export function lightingFor(levelId: string): LightingPreset;
export function applyQuality(target: { renderer: { shadowMap: { enabled: boolean }; setPixelRatio(r: number): void }; scene: Object3D; keyLight: { castShadow: boolean; shadow: { mapSize: { set(w: number, h: number): void }; radius: number; map: { dispose(): void } | null } }; fx: { setQuality(q: Quality): void } | null; devicePixelRatio: number }, q: Quality): void;
export function Lighting(p: { level: LevelRuntime; levelId: string }): JSX.Element;
export function PostFx(): JSX.Element | null;
export function QualityApplier(): null;
```

**Behaviour:** (`game-design.md` §11)
- Presets: **low** — no shadows, no AO, dpr `[1, 1]`, particles ×0.4; **medium** — shadows (1024, radius 3), no AO, dpr `[1, 1.5]`, particles ×0.75; **high** — shadows (2048, radius 4), N8AO, dpr `[1, 2]`, particles ×1.
- Canvas: `shadows="percentage"` always (PCF; three r187 removed `PCFSoftShadowMap`, and `shadows` / `shadows="soft"` would log a warning every frame); softness comes from `shadow.radius`. `gl.shadowMap.enabled` follows the preset.
- `applyQuality`: sets `shadowMap.enabled`, `keyLight.castShadow`, the map size and radius (disposing the old shadow map so it is rebuilt), marks every material in the scene `needsUpdate = true` when shadows toggle, sets the pixel ratio to `min(devicePixelRatio, dpr[1])`, and calls `fx.setQuality`. `QualityApplier` runs it whenever `useSettings.value.graphics.quality` changes, without remounting.
- `Lighting`: a hemisphere light and one directional key light whose target is the level centre and position the centre plus `keyOffset`; the shadow camera is orthographic and covers `levelBounds` + 1 tile; `bias −0.0005`, `normalBias 0.02`. Presets: starter-kitchen — background `#F6E7CF`, hemi `#FFF1DC`/`#A07850` 0.9, key `#FFE2B8` 2.2 at (−6, 12, 8); night-market — background `#1E2A4A`, hemi `#3A4A7A`/`#2A2030` 0.6, key `#FFD9A0` 1.4 at (−4, 12, 6); floating-restaurant — background `#BFE3F2`, hemi `#CFE8FF`/`#8A6A48` 0.9, key `#FFE7C4` 2.0 at (−6, 12, 8); anything else uses the starter preset.
- `PostFx` (high only): `<EffectComposer multisampling={4}><N8AO aoRadius={0.6} distanceFalloff={1} intensity={2.5} quality="medium" halfRes color="#3B2A1E" /></EffectComposer>`. Verified in a headless experiment: N8AO from `@react-three/postprocessing` 3.2.2 renders with an orthographic camera under R3F 9.8.2 and three 0.187 without errors.

**Tests:**
- `QUALITY_PRESETS.low.shadows` false, `.high.ao` true, `.medium.shadowMapSize` 1024.
- `applyQuality(fakes, "low")` → `shadowMap.enabled` false, `castShadow` false, pixel ratio 1, `fx.setQuality("low")`; then `"high"` with `devicePixelRatio` 3 → pixel ratio 2, map size 2048, the old map disposed, materials flagged.
- `lightingFor("night-market").background` → `#1E2A4A`; `lightingFor("test-kitchen")` equals the starter preset.

**Done when:** `pnpm --filter @kc/web exec vitest run src/scene/quality src/scene/lightingPresets` passes, and in a real browser switching Low / Medium / High during a match changes shadows and AO at once with no console warnings other than R3F's one-time "THREE.Clock: This module has been deprecated" (R3F 9.8.2 creates a `THREE.Clock`; nothing in this repo can remove it).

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
- Sound: three `Slider`s (0–100% ↔ 0–1) → `useSettings.update`; volumes apply live through the settings applier.
- Graphics: three choice cards (`settings-quality-*`, `aria-pressed`) with the `settings.quality.*Desc` lines; a Fullscreen `Toggle` (not saved; the browser needs a click each time).
- Controls: a table of `BINDING_ACTIONS` with two `KeyCap` buttons each (`settings-bind-<action>-<i>`, `data-code`), labels from `keyLabel` (with `loadLayoutMap()` when available). Clicking starts capture; while capturing, `useMatchHud.captureActive = true` (the sampler is suspended with `capture`), the overlay's `Modal` has `closeOnEscape={false}`, and a window `keydown` listener in the capture phase takes the next key with `preventDefault` + `stopPropagation`. `Escape` cancels; a reserved key shows `settings.bindings.reserved` and keeps capturing; a conflict shows `settings.bindings.conflict` with Swap / Cancel; a free key is assigned. The alternative key of an action can be removed (`settings-bind-clear`); "Reset to defaults" restores `DEFAULT_BINDINGS`. Changes go to `useSettings.update({ keyBindings: toStored(...) })`.
- Language: two cards (`settings-language-en` / `-vi`).
- Save status bottom-right from `useSettings.saveStatus` (`settings-save-status`), with Retry on error.
- `SettingsScreen` = `ScreenFrame` + `SettingsPanel inMatch={false}`.
- `SettingsOverlay`: open while `useMatchHud.overlayOpen`; `hudOverlay` `Modal` with `settings.overlayNote`, the panel, and `Leave match` → a confirm `Modal` → `roomClient.leave()`. Opening sets `overlayOpen` (the sampler sends zero inputs), closing clears it. **The match never pauses:** the runtime keeps stepping, sending and applying snapshots underneath.

**Tests:**
- `captureReducer`: start(throw, 0) + key `KeyR` → bindings with throw `KeyR`, idle; key `KeyE` → conflict with interact 0; then swap → throw `KeyE`, interact `KeyQ`; key `F5` → still capturing with error `reserved`; key `Escape` → idle, bindings null.
- `ControlsTab`: clicking `settings-bind-throw-0` shows "Press a key…", sets `captureActive`; pressing `KeyE` shows `settings-bind-conflict`; `settings-bind-swap` updates both `data-code`s and calls `useSettings.update` once.
- `SettingsOverlay` (with a fake runtime and fake time): while open, `frame()` keeps sending one zero input per tick; a snapshot with a lower `timeLeft` arriving while open changes `hud-timer`; Escape while capturing does not close the overlay; Escape while not capturing does.
- Leave match → confirm → `roomClient.leave` called.
- `toggleFullscreen` calls `requestFullscreen` when off and `exitFullscreen` when on (fake document).

**Done when:** `pnpm --filter @kc/web exec vitest run src/screens/settings src/game/fullscreen` passes, and in a real browser rebinding a key works in the next match, survives a reload (saved per account), and the timer keeps running while the overlay is open.

### Task 24: How to play

**Difficulty:** medium — a content screen from existing components and game data, in both languages.
**Milestone:** 6.7
**Depends on:** Tasks 7, 8, 21; `@kc/game-content` `getRecipe`, `listLevels`, `getLevel`.
**Files:** `apps/web/src/screens/howto/HowToPlayScreen.tsx`, `HowToPlayScreen.module.css`, `HowToPlayScreen.test.tsx`, `apps/web/src/screens/howto/recipeCards.ts`, `recipeCards.test.ts` (create); `apps/web/src/app/routes.tsx` (modify: `/how-to-play`).

**Interfaces:**
- Produces:
```ts
export interface RecipeCardInfo { recipeId: string; container: "plate" | "bowl"; components: readonly { def: string; state: IngredientState; method: CookMethod | null }[]; levels: readonly string[] }
export function recipeCards(): RecipeCardInfo[];   // the six recipes in id-registry order; levels whose menu has it, excluding test-kitchen
export function HowToPlayScreen(): JSX.Element;
```

**Behaviour:** sections in "Screen layouts → How to play" with the `howto.*` text; `{prepare}`, `{throw}`, `{dash}` filled with `keyLabel` of the player's current primary bindings; the controls section lists every `BINDING_ACTIONS` entry with its `KeyCap`s; recipe cards use `ModelIcon` for the dish and ingredients, state badges as on order cards, the container line and `howto.recipes.levels` with `level.<id>` names joined by ", ".

**Tests:**
- `recipeCards()` → 6 entries; `banh-mi` levels `["starter-kitchen", "night-market"]`; `ramen` container `bowl`.
- The screen shows "Bấm Q để ném…" in vi with default bindings, and the new key after rebinding throw to `KeyR` ("Press R to toss…").
- All five `howto-section-*` and six `howto-recipe-*` test ids exist.

**Done when:** `pnpm --filter @kc/web exec vitest run src/screens/howto` passes.

### Task 25: Profile and match history

**Difficulty:** medium — two screens from existing components with paging and a validated edit form.
**Milestone:** 7.4
**Depends on:** Tasks 6, 7, 14 (`ChefPicker`), 21 (`ChefPortrait`); server 7.3.
**Files:** `apps/web/src/screens/profile/ProfileScreen.tsx`, `ProfileScreen.module.css`, `ProfileScreen.test.tsx` (create); `apps/web/src/screens/history/HistoryScreen.tsx`, `HistoryScreen.module.css`, `HistoryScreen.test.tsx`, `apps/web/src/screens/history/useMatchHistory.ts`, `useMatchHistory.test.ts` (create); `apps/web/src/app/routes.tsx` (modify: `/profile`, `/history`).

**Interfaces:**
- Produces:
```ts
export interface HistoryState { items: readonly MatchSummaryDto[]; status: "loading" | "idle" | "error" | "done"; loadMore(): void; retry(): void }
export function useMatchHistory(pageSize?: number /* 20 */, client?: Pick<ApiClient, "listMatches">): HistoryState;
export function ProfileScreen(): JSX.Element;
export function HistoryScreen(): JSX.Element;
```

**Behaviour:** (layouts in "Screen layouts")
- Profile loads `getProfile()` and `listMatches({ limit: 5 })`. Display name: validated with the shared validator on change, saved with `patchProfile` (`profile-display-name-save`, loading state, success toast `profile.updated`, field error on 400), then `useSession.patchUser`. Chef: `ChefPicker` with prefix `profile-chef-`, saved immediately with `patchProfile`, reverted on error. Stats tiles, one row per level from `listLevels()` (levels without progress show `profile.notPlayed`), recent matches with "See all" → `/history`.
- History: `useMatchHistory` loads the first page, `loadMore` appends the next page by `nextCursor`, drops duplicate ids, status `done` when `nextCursor` is null; rows show the date (`formatDate`), level name, chef portraits, score, `StarRating sm`, served / missed, and a `personalBest` badge.

**Tests:**
- `useMatchHistory` with a fake client: first page 20 items + cursor → `idle`; `loadMore` → 40; a page overlapping by one id → no duplicate; `nextCursor: null` → `done`; a failure → `error`, `retry` refetches the same cursor.
- Profile: display name "a" shows the `too_short` error and disables Save; a valid name calls `patchProfile({ displayName })` and updates the session user; clicking `profile-chef-mango` calls `patchProfile({ chefId: "mango" })`.
- A level with progress `{ bestScore: 180, bestStars: 3, matchesCompleted: 4 }` → `profile-level-starter-kitchen` has `data-best-score="180"`, `data-stars="3"`.
- History empty → `history-empty`.

**Done when:** `pnpm --filter @kc/web exec vitest run src/screens/profile src/screens/history` passes.

### Task 26: UI polish and responsiveness pass

**Difficulty:** medium — no new features, but it touches many screens and is checked in a real browser.
**Milestone:** 6.8
**Depends on:** all earlier tasks.
**Files:** `apps/web/src/app/ScreenTransition.tsx`, `ScreenTransition.module.css`, `ScreenTransition.test.tsx` (create); `apps/web/src/app/routes.tsx` (modify: wrap screens); `apps/web/src/i18n/lengths.test.ts` (create); `apps/web/src/app/focusOrder.test.tsx` (create); `apps/web/src/ui/global.css` and the `*.module.css` files under `apps/web/src/ui/` and `apps/web/src/screens/` that the checklist below finds wrong (modify).

**Interfaces:**
- Produces: `export function ScreenTransition(p: { routeKey: string; children: ReactNode }): JSX.Element;` (fade + 12 px rise over `--kc-dur-base`; nothing under reduced motion).

**Behaviour / checklist:**
- Every screen at 1280×720 and 1920×1080, in both languages: nothing clipped, nothing overlapping, no page scrollbar (History scrolls inside its panel), HUD cards and the timer cluster don't cover the kitchen (the camera safe area matches `--kc-hud-top`).
- Vietnamese: no clipped diacritics in display text (check "Đỉnh của chóp!", "Bếp Khoai Môn", "Nhà Hàng Nổi"); no uppercase applied in `vi`.
- Every interactive element has a visible `--kc-ring-focus` when reached by Tab; tab order follows the visual order; dialogs trap focus.
- Hover, press and disabled states match "UI design system → Components"; motion respects `prefers-reduced-motion`.
- No raw hex colours outside `tokens.css` and `theme.ts` (grep).

**Tests:**
- `lengths.test.ts`: every button, tab, badge and prompt string (`common.ok`, `common.cancel`, `common.back`, `common.close`, `common.save`, `common.retry`, `common.copy`, `common.copied`, `menu.play`, `menu.createRoom`, `menu.joinRoom`, `menu.join`, `menu.profile`, `menu.history`, `menu.howToPlay`, `menu.settings`, `menu.logout`, `lobby.setReady`, `lobby.setNotReady`, `lobby.start`, `lobby.leave`, `results.playAgain`, `results.backToLobby`, `results.leaveRoom`, `settings.tab.*`, `settings.bindings.swap`, `settings.bindings.clear`, `settings.bindings.reset`, `prompt.*`, `hud.connection.*`, `lobby.host`, `lobby.ready`, `lobby.notReady`, `history.pb`) is at most 24 characters in both languages, with parameters filled with a 10-character sample.
- `focusOrder.test.tsx`: tabbing through Login reaches identifier, password, reveal, submit, register link in that order; through the main menu, Create room comes first and Log out last.
- `ScreenTransition` with reduced motion stubbed on renders children without the animation class.
- A grep test fails if any `.tsx` or `.module.css` file under `apps/web/src` other than `ui/tokens.css` and `ui/theme.ts` contains `#[0-9a-fA-F]{3,8}\b` colour literals (the lighting presets file is allowed: `scene/lightingPresets.ts`, and the N8AO colour in `scene/PostFx.tsx`).

**Done when:** `pnpm --filter @kc/web exec vitest run` (the whole web suite) passes with no warnings, `pnpm lint` and `tsc --noEmit` are clean, and every item in the checklist was checked in a real browser with screenshots of each screen in both languages at 1280×720.

## Notes on the spec

Things this plan had to decide that the spec documents leave open or get slightly wrong; the orchestrator may want to fold them back into the spec:

1. **Snapshot quantisation vs. exact prediction.** Own-slot positions and velocities arrive rounded to 1/100 tile, so a replay from the snapshot is not bit-exact. The plan keeps the local prediction whenever the replay is within 0.02 tiles (Task 9), which keeps it exactly equal to the server's float state in the normal case.
2. **Move-vector clamp.** "The server clamps the length to 1" only stays exact if client and server clamp the same raw integers with the same function (Assumption 4).
3. **Dash timers** should be integer ticks in `ChefBody`, as they are in `PlayerSnap` (Assumption 5).
4. **Inputs before play.** The server accepts inputs only in `playing`; the protocol should say the client starts its step loop on the first snapshot whose tick ≥ `startsAtTick` (Task 13), or acks would not line up.
5. **No clock-sync message.** `network-protocol.md` §5.5 mentions ping measurements, but there is no ping event; the plan estimates the clock from snapshot arrival times (Task 10).
6. **Room gone while away.** A user with no slot gets nothing on connect, so the client cannot tell "no room" from "slow". The plan waits 3 s after a reconnect (Task 12). An explicit `room:none` event (or an ack on connect) would remove the guess.
7. **Delta semantics** of `ItemSnap`/`StationSnap` (replace vs. merge) and the `EnvSnap`, `PlayerMatchStats` and match-summary shapes are not defined (Assumptions 6, 11).
8. **Targeting angle.** "Within 1.1 units and 60°" doesn't say whether 60° is the whole cone or each side; the plan uses 60° either side and will follow game-core if it differs. Prompts and the exact-dish lookup are display logic that needs the rules table; game-core exporting pure helpers would avoid a second copy (Assumption 13).
9. **Key bindings JSON** needs two keys per action (WASD and arrows) while the schema comment shows one (Assumption 9).
10. **Dish names.** The global constraint keeps dish names Vietnamese, but `game-design.md` §6 uses English names ("Fried rice", "Fresh spring rolls", "Ramen", "Curry rice"). The plan uses Cơm chiên, Gỏi cuốn, Mì ramen and Cơm cà ri everywhere, with English subtitles.
11. **Back to lobby** is host-only in the protocol while §13 lists it for everyone on Results; non-hosts get "Waiting for the host…" and Leave room.
12. **A player who reloads during the results phase** gets only `room:state`, not `match:end`, so the Results screen has a "You missed the end of this match" state (Task 20).
13. **Order timer colours** are not specified beyond "yellow, then red"; the plan uses the tip tiers (⅔ and ⅓).
14. **Library facts (verified 2026-12-10):** three r187 removed `PCFSoftShadowMap` and R3F's `shadows` / `shadows="soft"` still requests it, logging a warning every frame, so the canvas uses `shadows="percentage"` with `shadow.radius`; R3F 9.8.2 logs one "THREE.Clock … deprecated" warning on startup with three 0.187, which "no console errors" checks must tolerate. Escape exits fullscreen in browsers before the page sees it, so in fullscreen the first Escape leaves fullscreen and the second opens Settings.
15. `listLevels()` decides on `NODE_ENV`; in the browser it must not touch `process`, and the web client adds `test-kitchen` itself in test mode (Assumption 12).
