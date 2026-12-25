# ID registry

The one list of identifiers every package and plan uses. Use these exact strings. If you need an id that isn't here, add it in your plan under "New ids" so the orchestrator can register it; don't invent a variant of an existing one.

## Packages
`@kc/shared`, `@kc/game-content`, `@kc/game-core`, `@kc/game-renderer`, `@kc/server`, `@kc/web`

## Ingredients (18)
`bread`, `pork`, `cucumber`, `carrot`, `onion`, `rice`, `egg`, `soup-bones`, `rice-noodles`, `beef`, `herbs`, `rice-paper`, `shrimp`, `lettuce`, `wheat-noodles`, `chicken`, `potato`, `curry-block`

- States: `raw`, `chopped`, `cooked`, `burnt`
- Cooking methods: `boil`, `fry`, `grill`, `steam`
- Preparation actions (hold Space): `chop`, `wash`, `spray`

## Other items
- Cookware: `pot` (boil, capacity 4), `pan` (fry, capacity 1), `steamer` (steam, capacity 2)
- Containers: `plate`, `bowl`
- Equipment: `extinguisher`, `dirty-stack`

## Stations and tiles
- Station types: `counter`, `crate`, `board`, `stove`, `grill`, `sink`, `dish-rack`, `plate-stack`, `bowl-stack`, `dirty-return`, `serving-window`, `trash`
- Tile types: `floor`, `wall`, `water`, `gangplank`, `road`, `gate`, `plank`
- Map symbols of the tiles: `.` floor, `#` wall, `~` water, `=` gangplank, `:` road, `H` gate, `+` plank
- Map symbols `U`, `F`, `M`, `S` are all a `stove`; they differ only in the cookware that starts on it (`pot`, `pan`, `steamer`, none). Map symbol `X` is a `counter` that starts with the `extinguisher` on it. A lowercase letter is a `crate` whose ingredient comes from the level's legend.
- Station ids start at 1: copy the grid, apply the player-count profile's extra-station overrides (each replaces exactly a plain counter `C`), then scan row by row, then column by column; every station character (plain counters `C` and `X`, lettered stations and lowercase crate letters) gets the next id, the first being 1. Walls, floor, water, the gangplank, road, gates, planks and spawn digits are not stations. See `contracts.md` §2.2.

## Recipes
Families (`RecipeDef.family`): `banh-mi`, `rice`, `pho`, `rolls`, `ramen`, `curry`

Recipe ids and their display names (`recipe.<id>`), per language (ruling; no subtitles), in content order:

| Id | Family | English UI | Vietnamese UI |
|---|---|---|---|
| `banh-mi-pork` | `banh-mi` | Bánh mì pork | Bánh mì thịt |
| `banh-mi-egg` | `banh-mi` | Bánh mì egg | Bánh mì trứng |
| `banh-mi-pork-lettuce` | `banh-mi` | Bánh mì pork & lettuce | Bánh mì thịt xà lách |
| `banh-mi-pork-cucumber` | `banh-mi` | Bánh mì pork & cucumber | Bánh mì thịt dưa chuột |
| `banh-mi-egg-cucumber` | `banh-mi` | Bánh mì egg & cucumber | Bánh mì trứng dưa chuột |
| `banh-mi-veggie` | `banh-mi` | Bánh mì veggie | Bánh mì rau |
| `banh-mi` | `banh-mi` | Bánh mì special | Bánh mì đặc biệt |
| `banh-mi-pork-egg` | `banh-mi` | Bánh mì pork & egg | Bánh mì thịt trứng |
| `rice-egg` | `rice` | Egg rice | Cơm trứng |
| `rice-pork` | `rice` | Grilled pork rice | Cơm thịt nướng |
| `fried-rice-carrot` | `rice` | Carrot fried rice | Cơm chiên cà rốt |
| `fried-rice-onion` | `rice` | Onion fried rice | Cơm chiên hành |
| `rice-pork-cucumber` | `rice` | Pork & cucumber rice | Cơm thịt nướng dưa chuột |
| `fried-rice` | `rice` | Special fried rice | Cơm chiên thập cẩm |
| `rice-pork-egg` | `rice` | Pork & egg rice | Cơm thịt nướng trứng |
| `pho-plain` | `pho` | Phở plain | Phở không người lái |
| `pho-beef` | `pho` | Phở beef | Phở bò |
| `pho-chicken` | `pho` | Phở chicken | Phở gà |
| `pho-bo` | `pho` | Phở beef special | Phở bò đặc biệt |
| `pho-chicken-herbs` | `pho` | Phở chicken special | Phở gà đặc biệt |
| `rolls-shrimp` | `rolls` | Shrimp rolls | Cuốn tôm |
| `rolls-shrimp-lettuce` | `rolls` | Shrimp & lettuce rolls | Cuốn tôm xà lách |
| `rolls-veggie` | `rolls` | Veggie rolls | Cuốn chay |
| `rolls-pork` | `rolls` | Grilled pork rolls | Cuốn thịt nướng |
| `spring-rolls` | `rolls` | Fresh spring rolls | Gỏi cuốn |
| `rolls-pork-noodles` | `rolls` | Pork & noodle rolls | Cuốn thịt nướng bún |
| `ramen-plain` | `ramen` | Plain ramen | Mì nước |
| `ramen-egg` | `ramen` | Egg ramen | Mì trứng |
| `ramen-chicken` | `ramen` | Chicken ramen | Mì gà |
| `ramen-shrimp` | `ramen` | Shrimp ramen | Mì tôm tươi |
| `ramen` | `ramen` | Special ramen | Mì ramen đặc biệt |
| `ramen-shrimp-egg` | `ramen` | Shrimp & egg ramen | Mì tôm trứng |
| `curry-plain` | `curry` | Curry rice | Cơm cà ri |
| `curry-chicken` | `curry` | Chicken curry | Cà ri gà |
| `curry-potato` | `curry` | Potato curry | Cà ri khoai tây |
| `curry-rice` | `curry` | Chicken & potato curry | Cà ri gà khoai tây |
| `curry-veggie` | `curry` | Veggie curry | Cà ri chay |

## Levels
`first-grill`, `frying-corner`, `starter-kitchen`, `pho-stall`, `steam-corner`, `narrow-alley`, `busy-stalls`, `night-market`, `twin-decks`, `moving-plank`, `boiling-deck`, `slow-simmer`, `wide-water`, `dinner-rush`, `floating-restaurant`, `street-corner`, `crowded-pavement`, `zebra-crossing`, `two-way-street`, `rush-hour`, `first-flight`, `two-planks`, `three-baskets`, `paper-windmill`, `above-the-clouds`, `warm-ground`, `ash-rain`, `hot-stones`, `lava-river`, `crater-kitchen`, and `test-kitchen` (test mode only)

## Themes and chapters
- Themes (a level's look): `starter-kitchen`, `night-market`, `floating-restaurant`, `busy-street`, `sky-balloons`, `volcano-rim`, and `test-kitchen` (the test-only kitchen's).
- Chapters, in order: `starter-kitchen`, `night-market`, `floating-restaurant`, `busy-street`, `sky-balloons`, `volcano-rim`. A chapter's id is its theme. `test-kitchen` belongs to no chapter.

## Chefs and slots
- Chef presets: `tomato`, `basil`, `blueberry`, `mango`, `taro`, `peach`
- Slot colours, slot 0–3: `coral`, `sky`, `lime`, `sun`

## Environment mechanics
`gangplank`, `walkers`, `cars`, `turning-planks`, `eruption`

- Walker looks: `shopper`, `porter`, `tourist`
- Vehicles: `van`, `scooter`
- Hazards (renderer): `ember`, `shadow`, `floor-fire`. Props (renderer): `car-sign`, `turning-plank`
- Game events added with them: `knockedOut`, `chefBack`, `rumble`, `emberLanded`, `floorFireOut`. Player flag: `out`
- Tuning keys: `walkerRadius`, `walkerPushMax`, `carSpeed`, `carWarnSeconds`, `carHitMargin`, `knockoutSeconds`, `plankTurnSeconds`, `rumbleSeconds`, `emberFallSeconds`, `emberStaggerSeconds`, `floorFireSeconds`

## Sounds added with chapters 4 to 6
One-shots: `carHorn`, `carPass`, `knockout`, `chefBack`, `walkerStep`, `plankCreak`, `plankLock`, `rumble`, `emberLand`. Loop: `wind`. A burning floor tile uses the `fire` loop with the key `floorfire:<x>,<y>`. The full list of sound names is in `track-audio.md`, "Public API".

## Model keys (renderer registry)
| Key | Meaning |
|---|---|
| `chef:<chefId>` | A chef preset. |
| `ingredient:<id>:<state>` | An ingredient in a state. Every ingredient has a `burnt` look, also ones that are never cooked (fire burns anything on a burning station). |
| `ingredient:<id>:cooked:<method>`, `ingredient:<id>:burnt:<method>` | Optional more specific look (for example `ingredient:egg:cooked:fry`). Lookup tries this first, then falls back to the key without the method. The renderer draws `ingredient:egg:cooked:fry` and `ingredient:egg:cooked:boil`. |
| `cookware:<id>` | `pot`, `pan`, `steamer`. |
| `container:<id>` and `container:<id>:dirty` | `plate`, `bowl`. |
| `item:extinguisher`, `item:dirty-stack` | Equipment. |
| `filled-bread:<cooked\|burnt>:<ids>` | Grilled (or burnt) bread with fillings and no plate: the ids of its fillings in alphabetical order, joined by `+` (`filled-bread:cooked:cucumber+pork`). 15 sets, every part of the fillings of a bánh mì. The renderer lists them itself; content does not ask for them. |
| `plated-bread:<cooked\|burnt>:<ids>` | The same 15 sets on a plate, for bread with fillings that is no dish of the menu: unfinished, or burnt. |
| `dish:<recipeId>` | The finished dish, shown when a container's contents exactly match a recipe. Otherwise the contents are shown as individual ingredient models arranged on the container. |
| `station:<stationType>` | A station. |
| `tile:<tileType>` | A floor, wall, water, gangplank, road, gate or plank tile. |
| `walker:<look>` | A person walking through a street kitchen. |
| `vehicle:<id>` | `van`, `scooter`. |
| `hazard:<id>` | `ember`, `shadow`, `floor-fire`. |
| `prop:<id>` | `car-sign`, `turning-plank`. |
| `env:<theme>` | The decorative surroundings of a kitchen with that theme. |

## i18n keys
`levelBlurb.<levelId>`, `ingredient.<id>`, `ingredient.<id>.cooked` (only `soup-bones` = Broth and `curry-block` = Curry sauce), `recipe.<id>`, `level.<id>`, `chapter.<id>`, `chef.<id>`, `station.<type>`, `cookware.<id>`, `container.<id>`, `item.extinguisher`, `item.dirty-stack`, `method.<method>`, `state.<state>`, `prompt.<InteractRule kind>` and `prompt.chop` / `prompt.wash` / `prompt.spray`, `reject.<RejectReason>`, `bindings.<KeyAction>`, `fieldError.<FieldErrorCode>` (plus `fieldError.username_taken`, `fieldError.email_taken`), `error.<code>` (every REST code in `API_ERROR_CODES` and socket code in `SOCKET_ERROR_CODES`, `contracts.md` §1.3–§1.4). The `nameKey` fields in content data use exactly these keys.

## Protocol ids
- Key actions (`KEY_ACTIONS` in `@kc/shared`): `moveUp`, `moveDown`, `moveLeft`, `moveRight`, `interact`, `prepare`, `dash`, `throw`, `settings`.
- REST error codes: `validation`, `username_taken`, `email_taken`, `invalid_credentials`, `too_many_attempts`, `invalid_reset_code`, `email_not_found`, `mail_unavailable`, `mail_busy`, `unauthorized`, `forbidden_origin`, `payload_too_large`, `not_found`, `internal_error`.
- Socket error codes (`SOCKET_ERROR_CODES`): `unauthorized`, `invalid_payload`, `rate_limited`, `room_not_found`, `room_full`, `match_in_progress`, `already_in_room`, `not_in_room`, `not_host`, `not_enough_players`, `players_not_ready`, `invalid_level`, `invalid_chef`, `wrong_phase`, `too_many_rooms`.
- Field error codes: `required`, `invalid`, `too_short`, `too_long`, `invalid_chars`, `invalid_format`, `same_as_username`, `too_common` (and `username_taken`, `email_taken` in `fields`).
- Socket events, server → client: `room:state`, `room:closed`, `room:none`, `session:replaced`, `session:expired`, `match:start`, `match:snap`, `match:events`, `match:end`, `match:saved`. `room:closed` reason: `idle`.
- Languages `en`, `vi`; graphics qualities `low`, `medium`, `high`.

## Code conventions
- ES modules, TypeScript `strict` with `noUncheckedIndexedAccess`, named exports only (no default exports, except where a tool requires one, such as a config file).
- Tests are Vitest, colocated as `<name>.test.ts` next to the file they test. Server integration tests live in `tests/integration/`, Playwright specs in `tests/e2e/`.
- World units: 1 tile = 1 unit. The grid's `x` runs left to right and `y` top to bottom, matching the ASCII maps. In 3D, grid `x` maps to world `x` and grid `y` to world `z`; world `y` is up.
- Times in data are seconds. The simulation tick is 1/60 s.
