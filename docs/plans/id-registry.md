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
- Station types: `counter`, `crate`, `board`, `stove`, `grill`, `sink`, `plate-stack`, `bowl-stack`, `dirty-return`, `serving-window`, `trash`
- Tile types: `floor`, `wall`, `water`, `gangplank`
- Map symbols `U`, `F`, `M`, `S` are all a `stove`; they differ only in the cookware that starts on it (`pot`, `pan`, `steamer`, none). Map symbol `X` is a `counter` that starts with the `extinguisher` on it. A lowercase letter is a `crate` whose ingredient comes from the level's legend.

## Recipes
`banh-mi`, `fried-rice`, `pho-bo`, `spring-rolls`, `ramen`, `curry-rice`

## Levels
`starter-kitchen`, `night-market`, `floating-restaurant`, and `test-kitchen` (test mode only)

## Chefs and slots
- Chef presets: `tomato`, `basil`, `blueberry`, `mango`, `taro`, `peach`
- Slot colours, slot 0–3: `coral`, `sky`, `lime`, `sun`

## Environment mechanics
`gangplank`

## Model keys (renderer registry)
| Key | Meaning |
|---|---|
| `chef:<chefId>` | A chef preset. |
| `ingredient:<id>:<state>` | An ingredient in a state. |
| `ingredient:<id>:cooked:<method>` | Optional more specific cooked look (for example `ingredient:egg:cooked:fry`). Lookup tries this first, then falls back to `ingredient:<id>:cooked`. |
| `cookware:<id>` | `pot`, `pan`, `steamer`. |
| `container:<id>` and `container:<id>:dirty` | `plate`, `bowl`. |
| `item:extinguisher`, `item:dirty-stack` | Equipment. |
| `dish:<recipeId>` | The finished dish, shown when a container's contents exactly match a recipe. Otherwise the contents are shown as individual ingredient models arranged on the container. |
| `station:<stationType>` | A station. |
| `tile:<tileType>` | A floor, wall, water or gangplank tile. |
| `env:<levelId>` | The decorative surroundings of a level. |

## i18n keys
`ingredient.<id>`, `recipe.<id>`, `level.<id>`, `chef.<id>`, `station.<type>`, `method.<method>`, `state.<state>`, `error.<code>` (error codes from `network-protocol.md`).

## Code conventions
- ES modules, TypeScript `strict` with `noUncheckedIndexedAccess`, named exports only (no default exports, except where a tool requires one, such as a config file).
- Tests are Vitest, colocated as `<name>.test.ts` next to the file they test. Server integration tests live in `tests/integration/`, Playwright specs in `tests/e2e/`.
- World units: 1 tile = 1 unit. The grid's `x` runs left to right and `y` top to bottom, matching the ASCII maps. In 3D, grid `x` maps to world `x` and grid `y` to world `z`; world `y` is up.
- Times in data are seconds. The simulation tick is 1/60 s.
