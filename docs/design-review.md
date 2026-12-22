# Kitchen Chaos — Visual Design Review (Phase 1)

**Date:** 2026-12-20  
**Branch:** `design-refresh` (branched from `f1b717b`)  
**Environment:** Windows, Chromium headless on a dedicated desktop GPU  
**Screenshots:** Stored in git-ignored folders `packages/game-renderer/gallery/shots/` (all gallery presets) and `test-results/design-review/` (`ui/` for all screens in EN & VI at `1280×720`, `1920×1080`, `640×360`; `match/` for all 3 real levels with 4 chefs at Low, Medium, and High quality).

---

## 1. What Works and Should Be Kept

- **Finished 3D dishes (`gallery/shots/dishes-close.png`, `dishes.png`):** All six dishes (`banh-mi`, `fried-rice`, `pho-bo`, `spring-rolls`, `ramen`, `curry-rice`) are genuinely charming, appetizing, and immediately distinguishable at both close-up and gameplay scale. Keep these silhouettes and garnish details.
- **Cookware and station iconography (`gallery/shots/cookware.png`, `station-states.png`, `look-a-fire.png`):** The red enamel pot, bamboo steamer with propped lid, glowing stove ring, glowing grill coals, faceted fire flame, and front-apron station icons (knife, flame, grill waves, drop, plate, bowl, return arrow) communicate function clearly.
- **Floating Restaurant atmosphere (`match/floating-restaurant_high_1280x720.png`, `gallery/shots/level-floating-restaurant.png`):** The strongest of the three levels. Warm timber deck planks, animated blue-teal water with lily pads, lanterns with warm halos, and the moored rowboat feel like a cohesive place.
- **Typography & bilingual care (`ui/how-to-play_en_1280x720.png`, `ui/how-to-play_vi_1280x720.png`):** `Baloo 2 Variable` + `Nunito Variable` pair well for a friendly co-op party game, and Vietnamese diacritics render cleanly without clipping.
- **Quality tiers (Low → Medium → High):** Comparing `match/starter-kitchen_low_1280x720.png`, `medium`, and `high` shows clear, meaningful visual stepping: Medium adds soft grounding shadows and High adds crisp N8AO contact occlusion around counters and chefs.
- **Core HUD structure (`match/starter-kitchen_high_1280x720.png`):** Top-left order cards, top-right timer/score cluster, bottom-left keycap controls strip, and slot-colored chef name tags + ground rings are well-organized and easy to scan.
- **Keyboard focus ring (`ui/menu_focus_en_1280x720.png`):** The double-ring (`cream-50` + `blueberry-600`) is clearly visible and high-contrast on focused buttons.

---

## 2. What Looks Weak, Inconsistent, Unreadable, or Generic

### 2.1 UI Bugs & Layout Defects (Observed Live)
1. **Collapsed/invisible volume slider tracks** (`test-results/design-review/ui/settings-audio_en_1280x720.png`, `match/settings-overlay_en_1280x720.png`): In both the Settings screen and the in-match Settings overlay, the three volume sliders render only as floating white circular knobs next to `80% / 60% / 90%` with **zero visible track or red fill**. Cause: `.slider` has no width/flex growth inside its flex row, so `.track { flex: 1 }` collapses to `0px`.
2. **Broken double-vision logo on Main Menu** (`ui/menu_en_1280x720.png`, `ui/menu_vi_1280x720.png`, `ui/menu_en_640x360.png`): `.logo` applies `text-shadow: var(--kc-shadow-edge-md)` (`0 6px 0`) on 34px display text; the 6px offset detaches the dark shadow from the red letters so it reads like two overlapping copies of "Kitchen Chaos".
3. **Clipped final row in Controls tab** (`ui/settings-controls_en_1280x720.png`): At `1280×720`, the `Settings / Esc` binding row is sliced in half at the bottom of the panel with no scroll indicator, hiding `Reset to defaults`.
4. **Uneven 2×2 menu button wrapping** (`ui/menu_en_1280x720.png`): "Match history" wraps onto two lines while "Profile", "How to play", and "Settings" stay on one line, throwing off the visual balance of the main menu grid.
5. **Ribbon-to-card crowding in Lobby** (`ui/lobby_en_1280x720.png`, `ui/lobby_vi_1280x720.png`): The floating red `Choose your chef` and `Kitchen` ribbons sit only a few pixels below the 4 player-slot borders, creating visual tangency.
6. **Misleading Ready button color polarity** (`ui/lobby_en_1280x720.png`, `ui/lobby_vi_1280x720.png`): Once ready, the button stays bright solid green (`secondary`) while its label changes to `Wait, not yet` / `Khoan, chưa sẵn sàng`—visually signaling "confirm/go" for an un-ready action.
7. **Muddy disabled buttons** (`ui/menu_en_1280x720.png`, `ui/profile_en_1280x720.png`): `opacity: 0.5; filter: saturate(0.4)` turns the basil-green `Join` and `Save` buttons into low-contrast olive-grey blobs.
8. **Overlapping in-match toast** (`match/starter-kitchen_low_1280x720.png`, `match/night-market_low_1280x720.png`): The `30 seconds left!` toast is a wide white bar (~420px) that drops over the top of the kitchen and partially covers the serving window.
9. **Awkward top-right HUD cluster** (`match/starter-kitchen_high_1280x720.png`): `Score 0` sits small in the bottom-left corner with empty cream dead space beside it, and the settings icon reads more like a sun/wheel than a gear.
10. **Small-window vertical overflow on Auth/Menu** (`ui/login_vi_640x360.png`, `ui/menu_en_640x360.png`, `ui/profile_vi_640x360.png`): Known limitation, but tighter vertical spacing at `640×360` can bring primary actions cleanly into view.

### 2.2 UI Identity & Visual Polish Gaps
11. **Generic cream checkerboard & empty margins** (`ui/login_en_1280x720.png`, `ui/menu_en_1280x720.png`, `ui/history_en_1280x720.png`): Every out-of-game screen sits on the same flat cream checkerboard with vast empty margins and no culinary framing, subtle vignettes, or iconography on the 4 main menu buttons.
12. **Harsh wireframe card grid** (`ui/lobby_en_1280x720.png`, `ui/profile_en_1280x720.png`, `ui/settings-graphics_en_1280x720.png`): Stark `#FFFFFF` cards wrapped in heavy `3px` `#3B2A1E` outlines on cream panels look boxy and diagram-like rather than tactile and crafted.
13. **Top-down "hat-only" chef portraits** (`ui/lobby_en_1280x720.png`, `ui/menu_en_1280x720.png`, `ui/profile_en_1280x720.png`): `ChefPortrait` renders chefs from the steep 55° gameplay camera, so avatars mostly show the tops of hats instead of faces/expressions.
14. **Unthemed, blocky Lobby mini-maps** (`ui/lobby_en_1280x720.png`): All three level mini-maps use the same beige/brown `MAP_COLORS` palette—Night Market looks beige instead of a night market, and Floating Restaurant's water barely reads.

### 2.3 3D Environments, Stations & Models
15. **Starter Kitchen lifeless surround & flat counters** (`gallery/shots/level-starter-kitchen.png`, `match/starter-kitchen_high_1280x720.png`): The exterior ground is a huge flat olive-green plane (`0x8a9f68`) with 4 tiny potted plants and a lonely bucket/crate. Inside, merged counter islands (`0xb89c7e`) have zero tile seams or bevel grooves, reading as a single flat cardboard block.
16. **Night Market jarring mustard wall border & overly dark interior** (`gallery/shots/level-night-market.png`, `match/night-market_high_1280x720.png`): The perimeter wall top (`wallTrim: 0xf5b041`) creates a thick, distracting bright yellow picture frame around the kitchen, while the interior floor (`0x2c3350` / `0x323a5a`) is nearly pitch-black so dark stoves, grills, and chef shadows disappear. Outside, string lights are tiny pinpricks with no warm glow pools.
17. **Floating Restaurant featureless sea-glass counter slabs** (`gallery/shots/level-floating-restaurant.png`, `match/floating-restaurant_high_1280x720.png`): Merged counters (`0x8cc4cc`) lack per-tile bevel seams or wooden trim, and the white foam border around the deck looks slightly jagged.
18. **Small/low-contrast ingredients on counters** (`gallery/shots/ingredients-real-scale.png`, `ingredients-night-market.png`, `ingredients-floating.png`):
    - `potato:raw`, `bread:raw`, `pork:cooked`, and `curry-block:raw` blend into Starter Kitchen's tan-brown counters (`0xb89c7e`).
    - `rice:cooked` reads as a tiny white dot easily confused with `egg:raw` at 50px/tile.
    - `shrimp:raw` and `rice-noodles:raw` are small and pale, losing silhouette punch on both Starter Kitchen and Floating Restaurant counters.
    - `carrot:chopped` vs `carrot:cooked` differ mainly by a modest shade shift; slightly stronger shape/sheen differentiation would help.
    - `item:extinguisher` (`gallery/shots/cookware.png`, `match/starter-kitchen_high_1280x720.png`) looks tiny and dark from top-down; a brighter red cylinder with a crisp silver/cream nozzle collar will read instantly in a fire emergency.

---

## 3. Gameplay Camera Distance Readability

| Element | Current Readability | Assessment |
|---|---|---|
| **Ingredient states (`raw` / `chopped` / `cooked` / `burnt`)** | Mostly good; `burnt` smoke + char reads clearly, `raw` vs `chopped` shape split works well. | **Needs polish** on low-contrast items (`potato:raw`, `bread:raw`, `pork:cooked`, `shrimp:raw`, `rice:cooked`, `rice-noodles:raw`) and `carrot:chopped` vs `cooked`. |
| **Chef identity** | Slot ground rings + colored name tags make slot identity unmistakable. | **Good functionally**, but from 55° top-down, Tomato, Basil, and Taro all have white hats that look similar without the ring/tag; stronger hat silhouettes and collar/shoulder accents will help. |
| **Held items** | `carryScaleIngredient: 1.2` and `carryHeight: 0.64` keep held items clear of counters (`gallery/shots/look-a-carry.png`, `match/starter-kitchen_high_1280x720.png`). | **Good**, though when facing north (`up`), small held items are partially tucked behind the chef's hat. |
| **Station states** | Stove ring glow, grill coals, sink water, and plate/bowl stack counts (`×5`, `×6`) read cleanly (`gallery/shots/station-states.png`). | **Good**, though stoves/grills in Night Market lose body contrast against the near-black floor. |

---

## 4. Do the UI and 3D Scene Feel Like One Game?

**Not yet—there is a noticeable split:**
- **Out-of-game UI** is a flat, bright pastel cream paper world with heavy `3px` cartoon dark-brown outlines on every card and button.
- **3D scenes** have **no outlines**, soft PBR shading, and three very different value keys (muted olive/beige Starter Kitchen, near-black + mustard Night Market, warm timber + teal Floating Restaurant).
- When entering Night Market (`match/night-market_high_1280x720.png`), the bright cream HUD panels (`--kc-cream-100`) and stark white `30 seconds left!` toast jar against the dark blue night scene. Meanwhile, the Lobby mini-maps don't reflect each level's actual palette, so the transition from Lobby to Level feels disconnected.

Unifying the palette warmth, softening the harsh wireframe card borders, matching Lobby mini-map themes to the 3D levels, and giving the 3D scenes richer architectural trim/atmosphere will make the UI and 3D world feel unmistakably like one handcrafted game.

---

## 5. Contrast, Readability & Keyboard Focus

- **Text contrast:** Body text (`#3B2A1E` and `#6E5038` on cream) comfortably exceeds WCAG AA. However, **disabled green buttons** (`Join`, `Save`) drop to low contrast due to `opacity: 0.5; filter: saturate(0.4)` and should use dedicated accessible disabled tokens.
- **3D figure-ground contrast:** Needs improvement on Starter Kitchen (tan ingredients on tan counters) and Night Market (dark stoves/grills/shadows on near-black floor).
- **Keyboard focus:** The `--kc-ring-focus` (`blueberry-600` + `cream-50` halo) is clear and reliable (`ui/menu_focus_en_1280x720.png`). Keep this standard across all redesigned controls.

---

## 6. Prioritised Redesign Plan

| Priority | Item | Scope | Effort |
|---|---|---|---|
| **P0** | Fix broken UI bugs: volume slider track width (`Slider.module.css`), Main Menu detached logo shadow, Controls tab bottom clipping, Lobby ribbon crowding, Ready button polarity, disabled button contrast, compact non-blocking match toast. | `apps/web/src/ui/`, `screens/` | Small (~0.5 day) |
| **P1** | Unify UI design system & visual identity (chosen direction): refresh `tokens.css` / `theme.ts`, replace flat checkerboard with crafted themed backdrop, soften harsh white/black card wireframes, add icons to Main Menu buttons, polish HUD score/timer cluster & gear icon, theme Lobby mini-maps to match each level. | `apps/web/src/ui/`, `screens/` | Medium (~1.5 days) |
| **P1** | Upgrade 3D level environments & counter craft: add per-tile counter bevel seams/trim on merged counters; replace Starter Kitchen's empty olive void with a warm courtyard/patio & fuller props; replace Night Market's mustard wall frame with warm timber/tile stalls, lighter readable indigo stone floor, and glowing lantern pools; refine Floating Restaurant deck trim & water edge. | `packages/game-renderer/src/style/`, `stations/`, `environments/` | Medium-Large (~2 days) |
| **P2** | Improve 3D ingredient, extinguisher & chef readability: boost silhouette/contrast on low-contrast ingredients (`potato`, `bread`, `pork:cooked`, `rice:cooked`, `shrimp:raw`, `rice-noodles`, `carrot:cooked`), make extinguisher punchier, and switch `ChefPortrait` icon stage to a charming front-3/4 camera angle. | `packages/game-renderer/src/ingredients/`, `props/`, `chefs/`, `apps/web/src/scene/` | Medium (~1 day) |
| **P3** | Polish `640×360` small-window density & Vietnamese label wrapping on Lobby chef cards and Auth/Menu screens, plus full gallery + real-GPU verification and `pnpm e2e:prod` / performance check (60 fps Medium on Floating Restaurant). | `apps/web/`, `packages/game-renderer/` | Small-Medium (~0.5–1 day) |

---

## 7. Three Visual Directions for the Owner's Choice

All three directions respect the game's original identity, WCAG AA contrast, zero external assets, CSP rules, and 60 fps Medium performance budget.

### Direction A — Warm Artisanal Street-Kitchen *(Refined Evolution)*
- **Mood:** Sunlit Vietnamese/Asian neighbourhood bistro meets tactile wooden toybox—warm, handcrafted, inviting.
- **Palette:**
  - UI surfaces: Warm parchment `#FFF6E5`, toasted linen `#F7E8CE`, soft biscuit well `#EDD6B3`, deep roasted-espresso ink `#2E1F16`.
  - Accents: Terracotta tomato `#C93B2B`, fresh herb basil `#2C7A42`, golden egg-yolk `#F4B92A`, indigo focus `#2D5FC4`.
  - 3D worlds: Starter Kitchen gets a warm terracotta/stone patio surround and cream-marble counter tops (so brown/tan food pops!); Night Market shifts from harsh mustard+black to warm cedar stall roofs, rich slate-indigo cobbles (`#364066`), and warm amber lantern glow pools; Floating Restaurant gets warm teak counter trim around sea-glass tops.
- **UI treatment:** Soften the harsh 3px black outlines on secondary cards to warm espresso/wood borders (`2px` + layered soft shadow), keep bold tactile 3D drop-edges for primary buttons, add subtle warm vignette + culinary framing on menus, front-3/4 chef portraits.
- **Best if you want:** The closest, most polished evolution of the current warm cozy tone, fixing every rough edge without losing familiarity.

### Direction B — Vibrant Bento Toybox *(Crisp Arcade Polish)*
- **Mood:** Punchy, joyful, high-energy co-op arcade game with unmistakable silhouette clarity and crisp toy-like sheen.
- **Palette:**
  - UI surfaces: Crisp milk-white `#FFFCF5`, warm buttercream `#FFF1D6`, sunny peach tint `#FFE2B8`, rich cocoa-plum ink `#2B1D2E`.
  - Accents: Bright coral-vermilion `#E03E36`, crisp jade `#21884C`, vibrant mango-gold `#FFB81C`, electric sky `#2A72D6`.
  - 3D worlds: Higher saturation and crisp value separation—light cream/mint worktops in Starter Kitchen with a cheerful garden-tile courtyard; lively festival-red & cyan stalls in Night Market over illuminated lantern-lit pavers; bright turquoise water and sunlit honey-teak decks in Floating Restaurant.
- **UI treatment:** Bold rounded pills, crisp high-contrast badges, playful icon-led menu tiles, lively order cards with color-coded recipe header strips, and chunkier, extra-readable ingredient models.
- **Best if you want:** Maximum gameplay pop, arcade energy, and instant visual readability in chaotic 4-player sessions.

### Direction C — Cozy Night-Bistro & Ceramic *(Warm Dark-Wood & Glazed-Tile Editorial)*
- **Mood:** Upscale cozy bistro menu board—rich espresso-wood frames holding bright glazed ceramic cards, effortlessly bridging both bright daytime kitchens and the Night Market.
- **Palette:**
  - UI surfaces: Warm dark walnut backdrop `#261B16` / `#33241D` with subtle diagonal wood/tile weave, glazed cream ceramic panels `#FFF7EA` and `#F7EAD6`, warm brass borders `#C99A49`, espresso ink `#2C1E16` on cards and warm ivory `#FFF5E4` on dark headers.
  - Accents: Lacquer vermilion `#CF3A2C`, pandan green `#2F8248`, lantern gold `#F5BC38`, porcelain blue `#386FD1`.
  - 3D worlds: Richer warm key lighting and deeper wood/ceramic material contrast; HUD uses sleek translucent espresso-glass frames with cream order slips, looking completely native over Starter Kitchen, Night Market, and Floating Restaurant alike.
- **UI treatment:** High visual drama and unmistakable brand identity—menus feel like an illustrated restaurant menu board rather than a light web app, and dark HUD chrome eliminates the jarring bright-box contrast in Night Market.
- **Best if you want:** A bold, memorable, elevated visual identity where the UI and all three 3D environments feel deeply unified.


---

## 8. Phase 2 — Redesign Summary (Direction A: Warm Artisanal Street-Kitchen)

**Owner choice:** Direction A — Warm Artisanal Street-Kitchen.  
**Branch:** `design-refresh` (based on `f1b717b`), for review and merge into `main`.

### Commits on `design-refresh`

1. `82f7710` — `Add Phase 1 visual design review and three redesign directions`
2. `41faffc` — `Refresh UI with Direction A palette, fix sliders, menu logo, and lobby polish`
3. `ba28588` — `Upgrade 3D level palettes and add per-tile counter bevel seams`
4. `461365d` — `Add front-3/4 chef portrait framing and boost extinguisher and ingredient readability`
5. `41e3428` — `Document Phase 2 Direction A redesign, verification, and open items`
6. `7f4c918` — `Make action prompt semi-transparent and enlarge 3D items and recipe icons`
7. `11d8282` — `Fix null-safe key check in ItemLayer ingredient scaling`
8. `c680e8b` — `Improve ingredient silhouettes and OrderCard icon contrast`
9. `f0b12c8` — `Show held cookware progress ring and recipe ingredient hover tooltips`
10. `7f351f2` — `Animate trash bin lid on discard and wire extinguisher spray FX`
11. `a4249d9` — `Aim extinguisher spray along chef facing and show cookware progress on any cell`
12. `1716fee` — `Add grumble sound on expired orders and vibrate urgent order cards`

The commits after `1716fee` are the review's fix round (see "Fix round after review" below).

### What Changed

- **UI bug fixes & Direction A design system (`apps/web/src/ui/`, `screens/`):**
  - Fixed collapsed `0px`-wide volume slider tracks in `Slider.module.css` (both `/settings` and the in-match Settings overlay now show full red progress bars).
  - Fixed the detached double-vision drop shadow on the Main Menu `Kitchen Chaos` logo (`--kc-shadow-logo-sm: 0 3px 0`).
  - Added leading icons (`trophy`, `clock`, `knife`, `gear`) and balanced single-line sizing to the Main Menu 2×2 button grid so `Match history` no longer wraps awkwardly.
  - Replaced the sun-like settings icon in `icons.tsx` with a toothed cogwheel (redrawn in the fix round from computed geometry, so it is this project's own drawing).
  - Updated `tokens.css` and `theme.ts` to the Direction A palette (warm parchment `#FFF6E5`, toasted linen `#F7E8CE`, soft biscuit `#EDD6B3`, deep espresso `#2E1F16`, terracotta tomato `#C93B2B`, fresh basil `#2C7A42`, golden yolk `#F4B92A`, accessible disabled button tokens `--kc-disabled-*`, soft `--kc-card-border` / `--kc-shadow-card`), plus a subtle warm radial vignette in `global.css` and stamped bistro-badge panel ribbons.
  - Fixed Lobby Ready button polarity (`ghost` when already ready for `Wait, not yet`, `secondary` green for `I'm ready!`), increased ribbon clearance above the columns, softened non-selected card and slot borders (keeping bold espresso outline on your own slot), and themed `LevelMiniMap` per level (`LEVEL_MAP_THEMES`) so Starter Kitchen, Night Market, and Floating Restaurant preview their real palettes.
  - Made toasts slimmer (`340px` max width, tighter padding) so in-match warnings (`30 seconds left!`) sit above the serving window without obstructing it, and balanced the HUD score row.
- **3D levels & per-tile counter craft (`packages/game-renderer/src/style/palette.ts`, `stations/counter-body.ts`, `stations/counter.ts`):**
  - Added a subtle per-tile inset worktop pad (`topInsetPart`, 10 triangles per counter, no extra draw calls: it is merged with the counter) so merged counter islands and runs show crisp artisanal tile seams on every level.
  - **Starter Kitchen:** replaced the flat olive-green exterior with a sunlit sandstone courtyard (`0xc9a882` / `0xb08f6b`), warmed walls to cream-plaster + baked terracotta (`0x9e5942`), and upgraded counter tops to sage-limestone (`0x9fa89e`) so warm/brown ingredients pop cleanly.
  - **Night Market:** replaced the jarring mustard-yellow wall cap with deep mahogany-espresso (`0x2a1814`) and brightened the indigo cobble floor (`0x353e61` / `0x3c476e`) so stoves, grills, and shadows read clearly while keeping all luminance tier ratios ≥ 1.5.
  - **Floating Restaurant:** warmed cabinet bodies (`0xd8cdb8` / `0xb5a68e`) to harmonize with the golden timber deck and sea-glass tops.
- **3D readability & chef portraits (`packages/game-renderer/src/scene/icon-stage.ts`, `cookware/extinguisher.ts`, `style/palette.ts`):**
  - Updated `createIconStage` to frame `chef` models from a charming front-3/4 portrait angle so chef faces, eyes, smiles, glasses, aprons, and hats read clearly in Lobby, Main Menu, Profile, and History avatars (non-chef models keep the overhead game camera).
  - Made `item:extinguisher` chunkier with a gold collar and a wider white band for instant top-down recognition (the collar and the valve were hidden inside the body until the fix round).
  - Refined `pork:cooked`, `shrimp:raw/cooked`, and `potato:raw/cooked` colors for stronger counter contrast while passing all protein/palette contrast tests.

**What the later seven commits changed (`7f4c918` to `1716fee`):**

- **Items and ingredients:** ingredients lying on a station or on the floor are drawn at 1.35 times their size (`apps/web/src/scene/ItemLayer.ts`). Bread, rice noodles, wheat noodles, herbs, lettuce, beef and pork have bolder shapes.
- **Order cards:** larger ingredient cells (32 px, 26 px with five components) on a tinted backing, a 60 px round dish backing, and a hover tooltip with the ingredient and its preparation step. An urgent card gets a red border and shakes (no shake under reduced motion).
- **World labels:** the action prompt became smaller and translucent. Cookware that is held, on a counter or on the floor shows a progress ring for its contents.
- **Trash bin:** the lid swings open and shut when something is thrown away, with a puff. It is a live node of its own (`lid`), so each trash station costs one draw call more than before.
- **Extinguisher:** spraying shows the spray effect from the chef's hands along the direction it faces.
- **Sound:** an expired order plays a customer's grumble instead of the two-pulse buzzer (`docs/plans/track-audio.md`, `expired`).

**Fix round after review:**

- The action prompt has no element opacity or blur any more: its face is 85% cream, so ink on it is 10.5:1 even over black. It is painted above stack counts and progress rings, which used to cover its words (the "×2" of the plates over "Throw away" at the Night Market trash bin); bubbles, score pops and name tags stay above it.
- Order-card tooltips are as wide as their card and never cut by the edge of the queue; badges are no longer covered by the next cell. The preparation step is also in the icon's accessible name, and the tooltip is hidden from screen readers.
- Rings off the heat show the burn timer a vessel keeps, and cooking progress is the mean of everything in the vessel, on and off the heat.
- The trash lid is outlined with the rest of the bin (one more outline draw call while it is the target), the outline follows the open lid, and the lid stays shut under reduced motion.
- Chef portraits are centred and about 15% larger in their circles.
- A compact toast is 32 px high in the layout numbers as in the CSS; translucent page, panel and prompt colours are tokens.

**Second fix round, from a pass in a real browser at `a825b04`:**

- Order-card icons are drawn on fast displays too. The icon service waited for 8 ms of idle time, which a 165 Hz frame (6 ms) never has, so the cards stayed plain circles for the whole match. The idle time it asks for now follows how often frames really come; at 60 Hz and on slow machines nothing changes.
- The ring of a carried vessel moves out from behind a name tag, so it shows in all four directions, burn warning included.
- The action prompt is never placed under a name tag: where a tag is in the way above the target and the chef below it, the prompt goes just over the tag (or beside it) instead.
- An expired order's card leaves with an empty timer bar, a served one with the time it had left; both used to show a full bar.

### Before / After Screenshot References

- **Main Menu:** `test-results/design-review/ui/menu_en_1280x720.png` → `test-results/design-review-after/ui/menu_en_1280x720.png`
- **Audio Sliders (Settings & In-Match Overlay):** `test-results/design-review/ui/settings-audio_en_1280x720.png` → `test-results/design-review-after/ui/settings-audio_en_1280x720.png`; `match/settings-overlay_en_1280x720.png` → `design-review-after/match/settings-overlay_en_1280x720.png`
- **Lobby (Front-3/4 Portraits, Themed Mini-Maps, Ready Polarity):** `test-results/design-review/ui/lobby_en_1280x720.png` → `test-results/design-review-after/ui/lobby_en_1280x720.png`
- **Levels (Starter Kitchen, Night Market, Floating Restaurant):** `test-results/design-review/match/*_high_1280x720.png` → `test-results/design-review-after/match/*_high_1280x720.png` and `packages/game-renderer/gallery/shots/level-*.png`
- **Ingredients & Extinguisher:** `packages/game-renderer/gallery/shots/ingredients-real-scale.png`, `extinguisher.png`

### Verification Results

Final gate on commit `67589ad` (2026-12-22; only this paragraph was added after it): ESLint, typecheck and Prettier clean; unit 363 files / 6,551 tests, integration 297, end-to-end 24 and `pnpm e2e:prod` 3 all pass. A real-browser pass with four players at `a825b04` led to the second fix round; its fixes were checked again in a browser.

The numbers below are those of commit `41e3428`, before the later seven commits and the fix round:

- `pnpm typecheck`: **PASS** (0 errors across all packages + gallery tsconfig)
- `pnpm exec eslint .`: **PASS** (0 errors)
- `pnpm exec prettier --check .`: **PASS**
- `pnpm test --maxWorkers=6`: **362 files / 6,504 tests PASSED** (all renderer budget, contrast, source-rule, disposal, and web token/raw-colour/ARIA tests green)
- `pnpm e2e:prod`: **3 / 3 PASSED** (15.5 s; production Rollup bundle, strict CSP with 0 violations, Secure cookie, WebSocket match start)

### New or Changed Vietnamese Strings

Three keys were added in both languages, for the preparation step of an ingredient on an order card. Nothing else in the UI copy changed.

| Key | Vietnamese | English |
|---|---|---|
| `recipeStep.raw` | "Để nguyên" (the owner's wording; "Dùng sống" before the fix round) | "Use raw" |
| `recipeStep.chop` | "Thái ({board})" | "Chop ({board})" |
| `recipeStep.chopAndCook` | "Thái → {cook}" | "Chop → {cook}" |

### Open Items

- **60 fps single-tab benchmark:** In the 4-context automated capture script, headless Chromium throttled all four concurrent WebGL tabs to 30 Hz (`33.3 ms` vsync); so no single-tab figure was measured. The renderer changes add about 10 triangles per counter (~400 in total on the Floating Restaurant), slightly heavier ingredient models, one draw call per trash station (its live lid) and no new shaders, so no visible cost is expected; a manual single-window FPS check is still to be done.
- **Controls tab `Reset to defaults` button at `1280×720`:** Tightening table row padding brought the full `Settings / Esc` row into view; the `Reset to defaults` button immediately below still peeks at the bottom edge of the scrollable tabpanel.
- **Small-window (`640×360`) vertical scrolling:** Auth and Main Menu still scroll vertically at `640×360` as documented in `docs/known-limitations.md`.
