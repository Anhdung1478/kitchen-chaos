# Renderer Plan

**Goal:** Build `@kc/game-renderer`: a registry of procedural, toy-like Three.js models for every id in `id-registry.md`, the chef animation rig, particle and in-world text effects, progress rings and target highlight, level assembly with merged/instanced static geometry, lighting and quality presets, and a dev gallery to look at all of it.
**Owns:** `packages/game-renderer/**`
**Spec:** `game-design.md` §2 (movement numbers), §3, §4, §9, §10, §11; `architecture.md` §2, §6; `implementation-plan.md` Global Constraints and tasks 4.8, 5.9 (models part), 6.1, 6.2, 6.3, 6.4; `network-protocol.md` §4 (`PlayerSnap.flags`, `ItemSnap`, `StationSnap`, `GameEvent`) as the source of what the web track can feed in.

Every model family is built at its final, polished level of detail the first time. The master plan's "6.1 detail pass" is folded into the family tasks, because building a blockout and then rebuilding it costs twice as much. Each task lists every master-plan milestone it serves. The blockout models from Task 3 let the web track integrate from day one.

## Dependencies to install

Versions checked with `npm view <pkg> version` on 2026-12-10. None of them is a pre-release.

| Workspace package | Section | Package | Version |
|---|---|---|---|
| `@kc/game-renderer` | dependencies | `three` | `0.187.0` |
| `@kc/game-renderer` | dependencies | `@kc/game-content` | `workspace:*` (used only by the Task 21 consistency test) |
| `@kc/game-renderer` | devDependencies | `@types/three` | `0.187.0` |
| `@kc/game-renderer` | devDependencies | `vite` | `8.4.2` (gallery dev server) |
| `@kc/game-renderer` | devDependencies | `playwright` | `1.65.2` (gallery screenshot capture) |

All of these are installed (commit 80bf54e), and Playwright's Chromium is installed. `vitest` (5.1.2) and `typescript` (6.0.3) come from the root workspace. Tasks never run `pnpm add` or `pnpm install` and never edit `package.json`, the lockfile or root configuration.

## Needs from other tracks

**Foundation (`m1-foundation.md`, task 1.2; built). As it exists:**
- `packages/game-renderer/package.json` with `"type": "module"`, `"exports": { ".": "./src/index.ts" }`, a `typecheck` script (`tsc --noEmit`), and the dependencies above.
- `packages/game-renderer/tsconfig.json` extends `tsconfig.base.json` (`lib: ["ES2023"]`, `types: []`, `skipLibCheck`) with `include: ["src"]`. It has no DOM lib: `@types/three` compiles thanks to `skipLibCheck`, but code that uses `document` or `window` (the gallery's `src/gallery/main.ts`) needs the DOM lib, which Task 5 adds. Node types are not available, so tests do not import `node:fs` or read `process` (see Task 21).
- No package Vitest config: the root `vitest.config.ts` makes the package the Vitest project `@kc/game-renderer` (environment `node`, default include). All renderer tests are headless: no WebGL context, so only geometry and scene-graph assertions. Test command, from the repository root: `pnpm exec vitest run --project @kc/game-renderer [path]`.
- ESLint: `game-renderer` may not import `@kc/game-core` (rule in `eslint.config.js`); `react` and `@react-three/*` are excluded by this plan's own source-rules test (Task 21). Node globals are enabled for every file, so `gallery/capture.mjs` lints as a Node script.

**Content (`track-content.md`):** only for Task 21's consistency test. The names it assumes are listed under "Assumptions to reconcile".

**Web (`track-web.md`):** the web track consumes exactly the `## Public API` below. It must also do the following:
- Create one `RendererKit` per game canvas (`createRendererKit`). Call `kit.update(dt, camera)` once per frame inside `useFrame`, and call `kit.dispose()` on unmount.
- Frame the camera with `fitGameCamera` (also on resize), so the game and the gallery use exactly the same camera.
- Apply `RENDER_SETTINGS` to the R3F canvas: `gl={{ toneMapping: NeutralToneMapping }}` and `shadows="percentage"`. R3F 9.8.2 maps `shadows={true}` and `"soft"` to `PCFSoftShadowMap`. three r187 removed that map type: it logs `PCFSoftShadowMap has been removed. Using PCFShadowMap instead.` and the console would no longer be clean.
- Apply `QUALITY_PRESETS[q]`: `dpr` capped at `maxPixelRatio`, `shadows` on or off, and when `ao` is not `null`, `<N8AO>` from `@react-three/postprocessing` with the given `aoRadius`, `distanceFalloff`, `intensity`, `quality` and `halfRes`. The web track installs `@react-three/postprocessing` itself (3.2.2 at the time of writing).
- Build a `LevelLayout` from game-core's `LevelRuntime` and call `buildLevel` (the renderer may not import game-core).
- Map item snapshots to model keys with `modelKeyForItem`, and decide `dish:<recipeId>` with game-core's recipe matching. The renderer holds no recipe rules.
- Choose `ChefDriveInput.activity`. `chop`, `wash` and `spray` come straight from `PlayerSnap.flags`. `cook` has no flag, so the web track decides when to show it: suggested rule, for 1.0 s after a `place` event into cookware.
- Keep all 2D UI in the web track: prompts ("E: Take Pork"), name tags, the red expiry flash and every other HTML or CSS overlay.
- Render recipe and ingredient icons with its WebGL renderer, using `createIconStage` (master-plan 5.9 "recipe icons").
- Optional: link to the renderer gallery from a dev menu. Not required, because the gallery runs on its own (Task 5).

**Audio (`track-audio.md`):** none required. `ChefRig.update` returns `footstep`, `chopHit` and `throwRelease` events that the web track may forward to audio.

**Orchestrator:** install the dependencies above and the Playwright Chromium. Two files are append-only and shared by parallel tasks: `packages/game-renderer/src/index.ts` and `packages/game-renderer/src/builtins.ts` (`src/gallery/views/index.ts` is no longer shared: views register themselves). When merging, keep both sides of any conflict in these files.

### Assumptions to reconcile
1. **World coordinates:** grid cell `(x, y)` covers world `[x, x+1] × [y, y+1]` on the `xz` plane, so its centre is `(x + 0.5, 0, y + 0.5)`. A position in tiles `(px, py)` maps to world `(px, 0, py)`. Floors have their top at world `y = 0`. To confirm with `track-core.md` (`level/`, `physics/`).
2. **Facing:** the renderer takes a yaw in radians. The web track converts game-core's facing with `yawFromGridDirection(dx, dy)`, which needs no angle convention.
3. **Station ids:** `LevelStationLayout.id` equals game-core's station id, which `StationSnap.id` also uses (ids start at 1; see contracts §2.2).
4. **Gangplank state:** the web track derives `extension` (0..1) and `warning` (true in the last 1.5 s before it retracts) from `EnvSnap`.
5. **Content names (Task 21 only), as built in `packages/game-content/src/index.ts`:** `CHEFS: readonly ChefDef[]` (`{ id, nameKey, uniformColor, hat, face }`); `listIngredients(): IngredientDef[]` where `IngredientDef` is `{ id, nameKey, cookedNameKey?, transitions: { via: "chop" | CookMethod; from: "raw" | "chopped"; to: "chopped" | "cooked"; seconds }[] }`; `getLevel(id): LevelDef` with `{ id, grid: string[], crates: Record<string, string>, ... }` and `listLevels({ includeTest: true })`; and from `modelKeys.ts`: `requiredModelKeys(): string[]` (97 keys: every key the content can ask for, without the optional method-specific keys) and `ingredientModelKeys(id, state, method): string[]` (most specific first; it puts `ingredient:<id>:<state>:<method>` first for `cooked` **and** `burnt` with a method), plus `chefModelKey`, `cookwareModelKey`, `containerModelKey`, `equipmentModelKey`, `dishModelKey`, `stationModelKey`, `tileModelKey`, `envModelKey`.
6. **Burnt for everything:** §4 Fire says any ingredient on a burning station is burnt, so every ingredient (even cucumber) has a `burnt` look.
7. **test-kitchen:** its grid is defined by the content track; the renderer builds whatever `LevelLayout` it is given.

### New ids
None. Effect kinds, gestures and theme names below are internal to this package (themes reuse level ids).

## Global Constraints

- Change only `packages/game-renderer/**`.
- Import only `three` (with `three/addons/...`) and, in Task 21's test only, `@kc/game-content`. Never `@kc/game-core`, `react` or `@react-three/*`.
- Make everything in code. No loaded models, textures, fonts or network calls. Faces, decals and glyphs are geometry. The only texture is a `DataTexture` the water shader computes on the CPU.
- Colours come only from `src/style/palette.ts`. A test fails on any `0x??????` or `#??????` colour literal in other `src/` files, except `*.test.ts`.
- Materials come only from the `MaterialLibrary`. `new Mesh*Material`, `new ShaderMaterial` and `new PointsMaterial` appear only in `src/materials.ts` and inside `materials.custom(name, create)` callbacks. A test enforces this. **(As built, Milestone 4:** `src/gallery/` is exempt: it is a development tool outside the game's runtime path with its own lifecycle, and the audit asserts that the index and the library import nothing from it.)
- Geometry is built with `src/geometry.ts` builders and cached with `GeometryCache`. Models share geometry and materials, and creating a model instance never allocates a new material or geometry (dynamic `InstancedMesh` counts aside).
- Model conventions: origin at the bottom centre of the footprint, `+y` up, front faces `+z` (towards the camera), 1 unit = 1 tile.
- Colour is per-vertex (`color` attribute, linear values from `THREE.Color`) on a handful of shared materials. This keeps draw calls low and lets tests measure colour.
- `userData` is JSON-safe plain data only. `Object3D.clone` deep-copies it with `JSON.parse(JSON.stringify(...))`. Runtime objects such as rigs are looked up through a `WeakMap`.
- Generators are deterministic: no `Math.random`, only `createPrng(seed)` from `geometry.ts`.
- Before merging geometries, normalise them all to non-indexed geometry with exactly `position`, `normal`, `uv` and `color`. `RoundedBoxGeometry` is non-indexed but Capsule, Lathe and Sphere are indexed, and `mergeGeometries` returns `null` when the two kinds are mixed (verified).
- Tests run in Node with no WebGL and must print nothing: no `console.warn` or `console.log`. Run them from the repository root with `pnpm exec vitest run --project @kc/game-renderer [path]` (repo-relative paths, for example `packages/game-renderer/src/keys.test.ts`).
- TypeScript `strict` and `noUncheckedIndexedAccess`, no `any`, named exports only (the Vite config's default export is the one exception).
- Each task ends with one commit of only its own files. Commit messages carry no trailer. Never `git push`.
- Every task that creates or changes visible models captures its gallery presets (`node packages/game-renderer/gallery/capture.mjs <preset…>`), opens the PNGs, checks the task's "Look checks" and records the result in the commit body. Unit tests can't tell whether a carrot looks like a carrot.

## Public API

The web track codes against exactly this. Every name is exported from `packages/game-renderer/src/index.ts`. The comment on each block names the task that implements it.

```ts
import type {
  Box3, Camera, Color, ColorSpace, DirectionalLight, Fog, Group, HemisphereLight, Material,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, OrthographicCamera, Scene,
  ShadowMapType, ToneMapping, Vector3, BufferGeometry,
} from "three";

// ───────────── ids and model keys (Task 1: src/keys.ts) ─────────────
export const INGREDIENT_IDS: readonly ["bread", "pork", "cucumber", "carrot", "onion", "rice", "egg",
  "soup-bones", "rice-noodles", "beef", "herbs", "rice-paper", "shrimp", "lettuce", "wheat-noodles",
  "chicken", "potato", "curry-block"];
export type IngredientId = (typeof INGREDIENT_IDS)[number];
export const INGREDIENT_STATES: readonly ["raw", "chopped", "cooked", "burnt"];
export type IngredientState = (typeof INGREDIENT_STATES)[number];
export const COOK_METHODS: readonly ["boil", "fry", "grill", "steam"];
export type CookMethod = (typeof COOK_METHODS)[number];
export const COOKWARE_IDS: readonly ["pot", "pan", "steamer"];
export type CookwareId = (typeof COOKWARE_IDS)[number];
export const CONTAINER_IDS: readonly ["plate", "bowl"];
export type ContainerId = (typeof CONTAINER_IDS)[number];
export const EQUIPMENT_IDS: readonly ["extinguisher", "dirty-stack"];
export type EquipmentId = (typeof EQUIPMENT_IDS)[number];
export const STATION_TYPES: readonly ["counter", "crate", "board", "stove", "grill", "sink",
  "dish-rack", "plate-stack", "bowl-stack", "dirty-return", "serving-window", "trash"];
export type StationType = (typeof STATION_TYPES)[number];
export const TILE_TYPES: readonly ["floor", "wall", "water", "gangplank", "road", "gate", "plank"];
export type TileType = (typeof TILE_TYPES)[number];
/** The 37 dishes of Milestone 10: the keys of DISH_TABLE in src/dishes/table.ts, by family. */
export type RecipeId = "banh-mi-pork" | "banh-mi-egg" | "banh-mi" | /* ... */ "curry-veggie";
export const RECIPE_IDS: readonly RecipeId[];
export const LEVEL_THEMES: readonly ["starter-kitchen", "night-market", "floating-restaurant", "busy-street",
  "sky-balloons", "volcano-rim", "test-kitchen"];
export type LevelTheme = (typeof LEVEL_THEMES)[number];
export const WALKER_LOOKS: readonly ["shopper", "porter", "tourist"];
export type WalkerLook = (typeof WALKER_LOOKS)[number];
export const VEHICLE_IDS: readonly ["van", "scooter"];
export type VehicleId = (typeof VEHICLE_IDS)[number];
export const HAZARD_IDS: readonly ["ember", "shadow", "floor-fire"];
export type HazardId = (typeof HAZARD_IDS)[number];
export const PROP_IDS: readonly ["car-sign", "turning-plank"];
export type PropId = (typeof PROP_IDS)[number];
export const CHEF_IDS: readonly ["tomato", "basil", "blueberry", "mango", "taro", "peach"];
export type ChefId = (typeof CHEF_IDS)[number];
export const SLOT_COLORS: readonly ["coral", "sky", "lime", "sun"];
export type SlotColor = (typeof SLOT_COLORS)[number];
export type SlotIndex = 0 | 1 | 2 | 3;

/** One visual look of an ingredient. "cooked:<method>" exists only where the look differs by method. */
export type IngredientLook = "raw" | "chopped" | "cooked" | `cooked:${CookMethod}` | "burnt";
/** Exact table in Task 1. 59 looks in total. */
export const INGREDIENT_LOOKS: Readonly<Record<IngredientId, readonly IngredientLook[]>>;

export type ModelKey = string;
export type ModelFamily = "chef" | "ingredient" | "filled-bread" | "plated-bread" | "cookware" | "container" | "item" | "dish" | "station" | "tile" | "walker" | "vehicle" | "hazard" | "prop" | "env";
export type ParsedModelKey =
  | { readonly family: "chef"; readonly chef: ChefId }
  | { readonly family: "ingredient"; readonly ingredient: IngredientId; readonly state: IngredientState; readonly method: CookMethod | null }
  | { readonly family: "filled-bread" | "plated-bread"; readonly state: "cooked" | "burnt"; readonly fillings: readonly IngredientId[] }
  | { readonly family: "cookware"; readonly cookware: CookwareId }
  | { readonly family: "container"; readonly container: ContainerId; readonly dirty: boolean }
  | { readonly family: "item"; readonly item: EquipmentId }
  | { readonly family: "dish"; readonly recipe: RecipeId }
  | { readonly family: "station"; readonly station: StationType }
  | { readonly family: "tile"; readonly tile: TileType }
  | { readonly family: "walker"; readonly look: WalkerLook }
  | { readonly family: "vehicle"; readonly vehicle: VehicleId }
  | { readonly family: "hazard"; readonly hazard: HazardId }
  | { readonly family: "prop"; readonly prop: PropId }
  | { readonly family: "env"; readonly theme: LevelTheme };
/** null for anything that is not a well-formed key with known ids. */
export function parseModelKey(key: string): ParsedModelKey | null;
export function formatModelKey(parsed: ParsedModelKey): ModelKey;
/** [key, ...fallbacks]: "ingredient:x:cooked:<m>" → ["ingredient:x:cooked:<m>", "ingredient:x:cooked"]; others → [key]. */
export function fallbackKeys(key: ModelKey): readonly ModelKey[];
/** Every key in id-registry.md: 6 chefs + 59 ingredient looks + 30 filled breads + 30 plated breads + 3 cookware + 4 containers + 2 items + 37 dishes + 11 stations + 7 tiles + 3 walkers + 2 vehicles + 3 hazards + 2 props + 7 envs = 206. */
export const ALL_MODEL_KEYS: readonly ModelKey[];
/** "filled-bread:<state>:<ids sorted, joined by +>" for fillings in any order; null when no dish has them together (Milestone 11). */
export function filledBreadKey(state: "cooked" | "burnt", fillings: readonly string[]): ModelKey | null;
/** "plated-bread:<state>:<ids>": the same sandwich on a plate, for what is no finished dish of the kitchen. */
export function platedBreadKey(state: "cooked" | "burnt", fillings: readonly string[]): ModelKey | null;
export interface ItemDescriptor { readonly def: string; readonly state?: IngredientState; readonly method?: CookMethod; readonly dirty?: boolean }
/** Maps an ItemSnap-like value to its key; null for an unknown def. Cooked ingredients get the method key when the method is known. */
export function modelKeyForItem(item: ItemDescriptor): ModelKey | null;

// ───────────── visual language (Task 1: src/style/*) ─────────────
/** sRGB hex colours shared with the web UI, so HUD colours match the 3D world. */
export const SLOT_COLOR_HEX: Readonly<Record<SlotColor, number>>;
export const CHEF_COLOR_HEX: Readonly<Record<ChefId, number>>;
export const INGREDIENT_COLOR_HEX: Readonly<Record<IngredientId, number>>;
export const DIMENSIONS: {
  readonly counterTop: number;          // 0.62: top surface of every counter-type station; items sit here
  readonly stationFootprint: number;    // 0.96 (the body of a non-counter station; counters fill the tile, footprint 0.5)
  readonly wallHeight: { readonly back: number; readonly side: number; readonly front: number }; // 1.3, 0.9, 0.28
  readonly chefHeight: number;          // 1.08 without hat
  readonly carryHeight: number;         // 0.64 (Milestone 6: counter top 0.62 + carryClearance 0.02): bottom of a carried item above the floor, so an item held at a counter clears it
  readonly carryClearance: number;      // 0.02
  readonly carryScale: number;          // 0.85 (Milestone 6): scale of a carried container or cookware
  readonly carryScaleIngredient: number; // 1.2 (Milestone 6): absolute scale of a carried ingredient, readable from above
};

// ───────────── shared types (Task 1: src/types.ts) ─────────────
export type Vec3 = readonly [number, number, number];
export interface Vec3Like { readonly x: number; readonly y: number; readonly z: number }
export type ColorValue = number;                       // sRGB 0xRRGGBB
export type QualityLevel = "low" | "medium" | "high";
export type Facing = 0 | 1 | 2 | 3;                     // 0 = +z (south, towards camera), 1 = +x, 2 = -z, 3 = -x

// ───────────── materials and geometry (Task 2) ─────────────
export interface MaterialStats { readonly created: number; readonly disposed: number }
export interface MaterialLibrary {
  /** vertexColors, roughness 0.82, metalness 0. Most surfaces. */
  readonly matte: MeshStandardMaterial;
  /** vertexColors, roughness 0.35. Cooked food, enamel, glaze. */
  readonly glossy: MeshStandardMaterial;
  /** vertexColors, roughness 0.45, metalness 0.2. Steel without an env map. */
  readonly satin: MeshStandardMaterial;
  /** vertexColors, roughness 0.12. Broth, curry, oil, water surfaces. */
  readonly liquid: MeshStandardMaterial;
  /** vertexColors, transparent, opacity 0.55, depthWrite false. Sink water, glass. */
  readonly translucent: MeshStandardMaterial;
  /** MeshBasicMaterial, vertexColors, toneMapped false. Bulbs, glow, burner and coal heat, badges. */
  readonly unlit: MeshBasicMaterial;
  // Milestone 6: `instancedMaterial(materials, base, withColor = false)` (materials.ts) returns the library material's clone for an InstancedMesh (made on first use, cached by `<base.name>|instanced[-color]`). Instanced meshes never share a material with plain meshes: three compiles a different program for instanced draws, and a shared material made the renderer re-resolve its program whenever the draw order alternated. Used by the plate and bowl stacks, the floating-restaurant props, the fx pools and the highlight hulls.
  /** Black, transparent, opacity 0.28, depthWrite false. Contact shadow discs. */
  readonly shadowBlob: MeshBasicMaterial;
  /** A named singleton made on first use (water, smoke wisp, ring, hull, text). The same name always returns the same instance. */
  custom<T extends Material>(name: string, create: () => T): T;
  /** Shared time uniform (seconds). kit.update advances it; shader materials read it. */
  readonly time: { value: number };
  stats(): MaterialStats;
  dispose(): void;
}
export interface GeometryStats { readonly entries: number; readonly created: number; readonly disposed: number; readonly triangles: number }
export interface GeometryCache {
  /** Returns the cached geometry for id, or builds, normalises and caches it. */
  get(id: string, build: () => BufferGeometry): BufferGeometry;
  peek(id: string): BufferGeometry | undefined;
  stats(): GeometryStats;
  dispose(): void;
}

// ───────────── registry and kit (Task 3) ─────────────
export interface ModelAnchors {
  readonly top?: Vec3;                  // where an item placed on this model sits (stations)
  readonly contents?: readonly Vec3[];  // content slots (cookware, containers)
  readonly contentScale?: number;       // scale applied to models inside
  readonly liquidRadius?: number;       // radius a "liquid" layer is scaled to
  readonly liquidY?: number;            // height of the liquid layer
  readonly fx?: Vec3;                   // effect emission point (steam, spatter, flames, nozzle)
  readonly ring?: Vec3;                 // where the progress ring floats
}
export type ContentLayer = "liquid" | "base" | "topping";
export interface ModelMeta {
  readonly key: ModelKey;
  readonly family: ModelFamily;
  readonly blockout: boolean;
  readonly anchors: ModelAnchors;
  readonly footprint: readonly [number, number];  // promised half-extents in x and z
  readonly layer?: ContentLayer;                   // ingredients only
  readonly pieces?: number;                        // ingredients only: 1 = whole
  readonly dynamic?: boolean;                      // on a child: excluded from static merging
}
export function getModelMeta(object: Object3D): ModelMeta | null;

export interface ModelVariant {
  readonly theme?: LevelTheme;              // default "starter-kitchen"; stations, tiles, env
  readonly ingredient?: IngredientId;    // crate contents
  readonly layout?: LevelLayout;         // env models
}
export interface ResolvedVariant { readonly theme: LevelTheme; readonly ingredient: IngredientId | null; readonly layout: LevelLayout | null }
export interface ModelContext {
  readonly key: ModelKey;               // the resolved key whose factory is running
  readonly parsed: ParsedModelKey;
  readonly variant: ResolvedVariant;
  readonly kit: RendererKit;            // materials, geometries, and registry for composing models
}
/** May be async, so a GLTF loader can register under the same keys later without callers changing. */
export type ModelFactory = (ctx: ModelContext) => Object3D | Promise<Object3D>;
export interface RegisterOptions {
  readonly replace?: boolean;           // default false: registering an existing key throws
  /** "template" (default): build once per (key, theme, ingredient), then clone; clones share geometry and materials.
   *  "fresh": call the factory every time (chefs, envs, anything with per-instance runtime state). */
  readonly mode?: "template" | "fresh";
}
export class UnknownModelKeyError extends Error { readonly key: string }
export class ModelNotReadyError extends Error { readonly key: string }
export interface ModelRegistry {
  /** Throws UnknownModelKeyError if parseModelKey(key) is null. */
  register(key: ModelKey, factory: ModelFactory, options?: RegisterOptions): void;
  has(key: ModelKey): boolean;
  keys(): readonly ModelKey[];
  /** First of fallbackKeys(key) that is registered, else null. */
  resolve(key: ModelKey): ModelKey | null;
  /** Synchronous when the factory is synchronous or the template is preloaded; otherwise a Promise. Unknown key → throws UnknownModelKeyError only while the registry has no blockout; once the kit wires the blockout in, it returns a placeholder instead (a well-formed key gets the blockout, a key that does not parse gets an empty placeholder with `blockout: true` and family `"env"`) and warns in development. */
  create(key: ModelKey, variant?: ModelVariant): Object3D | Promise<Object3D>;
  /** Throws ModelNotReadyError if only an async factory exists and it was not preloaded. */
  createSync(key: ModelKey, variant?: ModelVariant): Object3D;
  /** Runs async "template" factories ahead of time so createSync works. */
  preload(keys: Iterable<ModelKey>, variant?: ModelVariant): Promise<void>;
  isBlockout(key: ModelKey): boolean;
  clearTemplates(): void;
}

export interface KitResource { update?(dt: number, camera: Camera | null): void; dispose(): void }
export interface RendererKit {
  readonly registry: ModelRegistry;
  readonly materials: MaterialLibrary;
  readonly geometries: GeometryCache;
  readonly quality: QualityLevel;
  readonly time: { value: number };     // === materials.time
  readonly disposed: boolean;
  /** Milestone 6. Whether looping decorative motion (twinkle, sway, water, steam) is held still; off by default. */
  readonly reducedMotion: boolean;
  setQuality(quality: QualityLevel): void;
  onQualityChange(listener: (quality: QualityLevel) => void): () => void;
  /** Milestone 6. While on, environments and looping decorative effects hold a steady frame; gameplay effects (fire, burning smoke, progress, score pop-ups) and the gangplank's rock and lamp blink are not affected. */
  setReducedMotion(on: boolean): void;
  onReducedMotionChange(listener: (on: boolean) => void): () => void;
  /** Used by create* functions: the kit updates and disposes the resource; the returned function un-tracks it. */
  own(resource: KitResource): () => void;
  /** Advances time and every owned resource (fx, text, overlays, highlight, level views, water). Call once per frame. */
  update(dt: number, camera: Camera | null): void;
  /** Disposes owned resources, then every cached geometry, material and template. Idempotent. */
  dispose(): void;
}
/** Registers a blockout model for every key in ALL_MODEL_KEYS, then every built-in generator (replace: true). */
export function createRendererKit(options?: { readonly quality?: QualityLevel; readonly reducedMotion?: boolean }): RendererKit; // reducedMotion: Milestone 6, default false

// ───────────── dynamic model controls (Tasks 11, 12, 13) ─────────────
export type LiquidKind = "none" | "water" | "broth" | "curry" | "oil";
/** Presentation only: water if anything is inside a pot or steamer; broth if soup-bones (cooked) are inside; curry if curry-block (cooked) is inside; oil in a pan with anything inside; burnt contents → "none". */
export function liquidFor(holder: CookwareId, contents: readonly { readonly ingredient: IngredientId; readonly state: IngredientState }[]): LiquidKind;
export function setCookwareLiquid(cookware: Object3D, liquid: LiquidKind): void;
/** plate-stack (plates), bowl-stack (bowls), dirty-return, sink, dish-rack, item:dirty-stack (both). Visible count is capped (plates 10, bowls 8; the sink 6 and 4). */
export function setStackCounts(object: Object3D, counts: { readonly plates: number; readonly bowls: number }): void;
/** What it shows now; null for a model without a pile. */
export function getStackCounts(object: Object3D): { plates: number; bowls: number } | null;
/** The world point on which the next dish of a kind would rest: where one on its way there lands. Null without a pile. */
export function stackPoint(object: Object3D, kind: ContainerId, out?: Vector3): Vector3 | null;
/** stove burner glow, grill coal glow, sink water. No-op on other models. */
export function setHeatActive(object: Object3D, active: boolean): void;
/** Parents and positions items (ingredient models) on a container or in cookware, by layer: liquids fill, bases centre (lifted clear of the liquid top when a liquid is present), toppings around. It never removes items that have left; the caller detaches them. */
export function arrangeContents(holder: Object3D, items: readonly Object3D[]): void;

// ───────────── chefs (Tasks 6, 7) ─────────────
export type ChefLocomotion = "idle" | "walk" | "run" | "dash";
export type ChefActivity = "none" | "chop" | "cook" | "wash" | "spray";
export type ChefGesture = "pickUp" | "putDown" | "throw" | "serve" | "catch";
export type ChefAnimEvent =
  | { readonly type: "footstep"; readonly foot: "L" | "R" }
  | { readonly type: "chopHit" }
  | { readonly type: "throwRelease" };
export interface ChefDriveInput {
  readonly speed: number;          // world units/s of the rendered position (predicted or interpolated)
  readonly dashing: boolean;       // PlayerSnap flags: dashing
  readonly activity: ChefActivity; // flags chopping → "chop", washing → "wash", spraying → "spray"; "cook" decided by the caller
  readonly carrying: boolean;      // the chef holds an item
  readonly connected: boolean;     // flags: connected
}
export interface ChefRig {
  readonly chefId: ChefId;
  readonly root: Group;            // origin between the feet; the caller sets root.position; the rig owns the yaw
  readonly carryAnchor: Object3D;  // a carried item's bottom-centre sits here (as built, Milestone 6: [0, 0.64, 0.54]; the rig moves an item back so its near side is no further out than the hands, CARRY_HANDS_Z 0.256)
  readonly locomotion: ChefLocomotion;
  readonly activity: ChefActivity;
  readonly gesture: ChefGesture | null;
  setSlot(slot: SlotIndex | null): void;          // ground ring colour; null hides the ring
  setFacing(yaw: number, immediate?: boolean): void; // smoothed at 18 rad/s unless immediate
  play(gesture: ChefGesture): void;               // a new gesture replaces a running one
  /** Parents item to carryAnchor (position 0, rotation 0, scale 1); returns the previous item, detached. */
  attach(item: Object3D | null): Object3D | null;
  update(dt: number, input: ChefDriveInput): readonly ChefAnimEvent[];
  dispose(): void;
}
export function createChef(kit: RendererKit, chefId: ChefId, options?: { readonly slot?: SlotIndex | null }): ChefRig;
/** For objects made by registry.create("chef:<id>"). */
export function getChefRig(object: Object3D): ChefRig | null;
/** Yaw whose model-forward (+z) points along grid direction (dx, dy): atan2(dx, dy). */
export function yawFromGridDirection(dx: number, dy: number): number;

// ───────────── levels (Task 14) ─────────────
// LevelStationLayout and LevelLayout are declared in packages/game-renderer/src/types.ts; Task 14 imports them.
export interface LevelStationLayout {
  readonly id: number;
  readonly type: StationType;
  readonly x: number; readonly y: number;   // grid cell
  readonly ingredient?: IngredientId;       // crates
  readonly facing?: Facing;                 // default inferFacing(...)
}
export interface LevelLayout {
  readonly theme: LevelTheme;
  readonly width: number; readonly height: number;
  /** Row-major, index y * width + x. A cell holding a station is "floor". */
  readonly tiles: readonly TileType[];
  readonly stations: readonly LevelStationLayout[];
  /** Milestone 12: the car lanes, in the order of setCarWarnings, and the turning planks, in the order of setPlanks. */
  readonly lanes?: readonly LaneLayout[];
  readonly planks?: readonly PlankLayout[];
}
export interface LevelView {
  readonly root: Group;
  readonly layout: LevelLayout;
  readonly bounds: Box3;                    // grid incl. walls; for camera and shadow fitting (env excluded)
  /** The station's dynamic handle: pass to setStackCounts / setHeatActive. Carries ModelMeta (anchors). */
  station(id: number): Object3D;
  /** The full station model at its world transform, not in the scene: give it to TargetHighlight. */
  stationProxy(id: number): Object3D;
  /** World point where an item placed on the station sits. */
  itemAnchor(id: number, out?: Vector3): Vector3;
  /** World point of the progress ring above the station. */
  ringAnchor(id: number, out?: Vector3): Vector3;
  setGangplank(extension: number, warning: boolean): void; // no-op without a gangplank
  /* Milestone 12, what moves. Each can be called every frame, allocates nothing, shows exactly what it is given
     (the rest is hidden) and does nothing in a level without the thing. The pose types are in types.ts. */
  setWalkers(poses: readonly WalkerPose[]): void;   // { look, x, y, angle, walked }
  setCars(poses: readonly CarPose[]): void;         // { vehicle, x, y, angle }
  setCarWarnings(lit: readonly boolean[]): void;    // one flag per lane of layout.lanes
  setPlanks(poses: readonly PlankPose[]): void;     // { angle, joined, warning }, in the order of layout.planks
  setEruption(pose: EruptionPose): void;            // { rumble 0-1, shadows: { x, y, grown }[], fires: { x, y }[] }
  readonly stats: { readonly drawCalls: number; readonly triangles: number };
  dispose(): void;
}
export function buildLevel(kit: RendererKit, layout: LevelLayout): LevelView;
export function inferFacing(layout: LevelLayout, x: number, y: number): Facing;
/** Centre of grid cell (x, y) at floor height. */
export function tileToWorld(x: number, y: number, out?: Vector3): Vector3;

// ───────────── effects (Task 18) ─────────────
export type FxBurstKind = "chopFlecks" | "confetti" | "dashPuff" | "splash" | "steamPuff" | "extinguish" | "sparkle";
export type FxLoopKind = "steam" | "frySpatter" | "grillSmoke" | "smoke" | "flames" | "extinguisherSpray";
export interface FxOptions { readonly color?: ColorValue; readonly scale?: number; readonly direction?: Vec3Like }
export interface FxLoopHandle {
  readonly kind: FxLoopKind;
  readonly active: boolean;
  setPosition(position: Vec3Like): void;
  setDirection(direction: Vec3Like): void;
  setIntensity(intensity: number): void;   // 0..1, scales the emission rate
  stop(): void;                            // stops emitting; live particles finish
}
export interface FxStats { readonly live: number; readonly capacity: number; readonly drawCalls: number }
export interface FxSystem {
  readonly root: Group;                    // add once to the scene
  burst(kind: FxBurstKind, at: Vec3Like, options?: FxOptions): void;
  /** Follows the object's world position (plus its anchors.fx) when given an Object3D. */
  loop(kind: FxLoopKind, at: Vec3Like | Object3D, options?: FxOptions): FxLoopHandle;
  clear(): void;
  stats(): FxStats;
  dispose(): void;
}
export function createFxSystem(kit: RendererKit, options?: { readonly seed?: number }): FxSystem;
export function fxColorFor(ingredient: IngredientId): ColorValue;

// ───────────── in-world text (Task 19) ─────────────
export interface TextFx {
  readonly root: Group;
  /** "+<amount>", with a second line "x<combo>" when combo > 1. */
  scorePopup(at: Vec3Like, amount: number, options?: { readonly combo?: number }): void;
  /** 3, 2, 1, then 0 shows `word` (default "COOK!"; pass the i18n string). Uppercase Latin and Vietnamese diacritics supported. */
  countdown(n: 3 | 2 | 1 | 0, options?: { readonly at?: Vec3Like; readonly word?: string }): void;
  clear(): void;
  dispose(): void;
}
export function createTextFx(kit: RendererKit): TextFx;

// ───────────── overlays (Task 20) ─────────────
export type RingKind = "chop" | "cook" | "wash" | "burn";
export interface RingState { readonly progress: number /* 0..1 */; readonly kind: RingKind }
export interface OverlayLayer {
  readonly root: Group;
  setRing(id: string, at: Vec3Like | null, state?: RingState): void;  // null `at` removes it
  setWarning(id: string, at: Vec3Like | null): void;                   // the "!" badge
  clear(): void;
  dispose(): void;
}
export function createOverlayLayer(kit: RendererKit): OverlayLayer;
export interface TargetHighlight {
  readonly root: Group;                    // add to the scene root (identity transform)
  setTarget(target: Object3D | null): void;
  setSlot(slot: SlotIndex): void;          // outline colour = local player's slot colour
  dispose(): void;
}
export function createTargetHighlight(kit: RendererKit): TargetHighlight;
/** Flat soft disc under floor items, flying items and chefs (most useful at Low quality, where there are no shadows). Shared geometry per radius bucket. */
export function createContactShadow(kit: RendererKit, radius: number): Mesh;

// ───────────── camera, lighting, quality (Task 4) ─────────────
export const CAMERA_ELEVATION_DEG: 55;
export interface CameraFitOptions { readonly margin?: number /* world units, default 0.4 */; readonly hudTop?: number /* fraction, default 0.16 */; readonly hudBottom?: number /* default 0.04 */ }
/** Orthographic camera above and in front (+z) at 55°, fitting bounds into the viewport minus the HUD bands. The fixed pose is always applied first; for a bad viewport (non-positive or non-finite) or empty bounds only the frustum fit is skipped, and the caller refits when the viewport becomes valid. */
export function fitGameCamera(camera: OrthographicCamera, bounds: Box3, viewport: { readonly width: number; readonly height: number }, options?: CameraFitOptions): void;
export function pixelsPerTile(camera: OrthographicCamera, viewportHeight: number): number;
export interface IconStage { readonly scene: Scene; readonly camera: OrthographicCamera; frame(object: Object3D, padding?: number): void; dispose(): void }
/** A square scene with the game's angle and lighting, for rendering recipe and ingredient icons. */
export function createIconStage(kit: RendererKit, theme?: LevelTheme): IconStage;

export interface AoSettings { readonly aoRadius: number; readonly distanceFalloff: number; readonly intensity: number; readonly quality: "performance" | "low" | "medium" | "high" | "ultra"; readonly halfRes: boolean }
export interface QualitySettings {
  readonly shadows: boolean; readonly shadowMapSize: number; readonly shadowRadius: number;
  readonly ao: AoSettings | null; readonly particleScale: number; readonly maxPixelRatio: number; readonly waterWaves: boolean; readonly waterSegments: number; // waterSegments: Milestone 6, low 1 / medium 80 / high 160
}
export const QUALITY_PRESETS: Readonly<Record<QualityLevel, QualitySettings>>;
export const RENDER_SETTINGS: {
  readonly toneMapping: ToneMapping;          // NeutralToneMapping: keeps the saturated palette
  readonly toneMappingExposure: number;       // 1.0
  readonly outputColorSpace: ColorSpace;      // SRGBColorSpace
  readonly shadowMapType: ShadowMapType;      // PCFShadowMap (soft through shadow.radius)
};
export interface LightingRig {
  readonly root: Group;
  readonly key: DirectionalLight;
  readonly fill: HemisphereLight;
  readonly background: Color;
  readonly fog: Fog | null;
  fitShadow(bounds: Box3): void;
  dispose(): void;
}
/** Follows kit quality: shadows, map size and radius. `options.shadows: false` keeps shadows off whatever the quality (the icon stage uses it; its scene has no fog, so icons are colour-true). */
export function createLightingRig(kit: RendererKit, theme: LevelTheme, options?: { readonly shadows?: boolean }): LightingRig;
```

**As built (Milestone 4):** the index also exports 71 further runtime names (for example `BUDGETS`, `FOOD`, `CHEF_STYLES` and other tables and helpers) that the web track does not use; only the package's gallery, tests and internal modules do. They are not part of the contract above. `src/audit/public-api.test.ts` pins the exact list (this section's names plus `EXTRA_EXPORTS`), so an accidental export fails.

### Suggested wiring for the web track (not binding)

| Source | Renderer call |
|---|---|
| Item `held` by slot | `rig.attach(obj)`; `carrying: true` |
| `pickup` / `place` / `throw` / `catch` event | `rig.play("pickUp" / "putDown" / "throw" / "catch")` |
| `orderServed` | `rig.play("serve")` for that slot; `fx.burst("confetti", window)`, `fx.burst("sparkle", window)`, `text.scorePopup(window, total, { combo })` |
| `ChefAnimEvent` `chopHit` | `fx.burst("chopFlecks", boardTop, { color: fxColorFor(id) })` |
| Cookware on an active stove, contents cooking | `fx.loop("steam" / "frySpatter", cookwareObj)`; `setHeatActive(stove, true)` |
| `burnWarning` / item burn > 0 | `overlays.setRing(id, at, { kind: "burn", progress: burn / 100 })`, `overlays.setWarning(id, at)` |
| Item `state === "burnt"` | the burnt model already carries a smoke wisp; add `fx.loop("smoke", obj)` for cookware with burnt contents |
| `StationSnap.onFire` | `fx.loop("flames", stationHandle)` + `fx.loop("smoke", …)`; on `fireOut` `fx.burst("extinguish", at)` |
| Spraying flag | `fx.loop("extinguisherSpray", rig.carryAnchor, { direction: facing })` |
| Dashing flag rising edge | `fx.burst("dashPuff", chefFeet)` |
| `countdown` event | `text.countdown(n, { word: t("match.cook") })` |
| Item lost in water | `fx.burst("splash", at)` |

## Performance budgets

These limits are enforced by tests (Tasks 3, 14 and 21). Triangles are counted from index or position count / 3. Draw calls count visible meshes, `InstancedMesh` and `Points` objects.

| Family | Triangles | Draw calls (standalone) |
|---|---|---|
| Ingredient look | ≤ 1,500 | ≤ 2 (baked mesh + smoke wisp when burnt) |
| Cookware, container, equipment | ≤ 2,500 | ≤ 3 (body, liquid, dynamic stack) |
| Dish | ≤ 5,000 | ≤ 3 |
| Station | ≤ 3,500 | ≤ 5 (it merges into the level's static meshes); applies to the model at rest, the live dishes are budgeted separately (≤ 3,500 triangles, 1 call) |
| Floor or wall tile | ≤ 400 | ≤ 2 |
| Gangplank | ≤ 1,500 | ≤ 3 |
| Chef | ≤ 4,000 | ≤ 9 (body, head, eyes, armL, armR, legL, legR, ring, tool) |
| Environment | ≤ 60,000 | ≤ 16 |
| Level static total (floor, walls, stations, env) | ≤ 180,000 | ≤ 24 |
| Effects (all pools) | capacity-bound | ≤ 6 particle draw calls + 2 text + 3 overlay |
| Frame with 4 chefs, 40 items, effects | ≤ 300,000 | ≤ 140 |

Both frame limits count the scene's objects in a single pass. A real frame draws more on top: the shadows, and at High ambient occlusion and bloom too. So these limits must not be compared with what a browser draws. Measured with four players on the last stage of the Floating Restaurant (1280×720 at High, all passes, 2026-12-25): 282,815 triangles and 142 draw calls at the start, 294,755 and 165 with a fire on all 16 places that can burn there.

## Parallelism map

```
1 ── 2 ── 3 ── 4 ── 5 ──┬── 6 ── 7
                        ├── 8, 9, 10 ─────────┐
                        ├── 11 ──┬────────────┴── 13
                        │        └── 12 ── 14 ──┬── 15
                        │                       ├── 16
                        │                       └── 17
                        ├── 18, 19, 20
                        └───────────────────────────── 21 (after all)
```
- Serial start: 1 → 2 → 3 → 4 → 5. These are the shared foundations: keys and palette, materials and geometry, registry and kit, camera and lighting, then the gallery that every visual task uses to check its look.
- After 5, up to eight agents run in parallel: 6, 8, 9, 10, 11, 18, 19 and 20.
- 7 follows 6. 12 follows 11 (stations reuse the plate, bowl and stack geometry). 13 follows 8, 9, 10 and 11. 14 follows 12. Then 15, 16 and 17 run in parallel. 21 is last.
- The critical path is 1 → 2 → 3 → 4 → 5 → 11 → 12 → 14 → 17 → 21.

---

### Task 1: Ids, model keys and visual-language constants
**Status:** done (84fb182, 68c7d65)
**As built:** as specified, with these differences later tasks rely on (ledger rulings on the Task 1 review):
- `BUDGETS` keys are `ingredient, filled-bread, plated-bread, cookware, container, item, dish, station, tile, chef, env, walker, vehicle, hazard, prop, gangplank, levelStatic, effects, frame`, each entry of the exported type `Budget = { readonly triangles: number | null; readonly drawCalls: number }` (`effects` is `{ triangles: null, drawCalls: 11 }`: capacity-bound, 6 particle + 2 text + 3 overlay). `keyof typeof BUDGETS` is therefore that key list; budget checks must treat `triangles: null` as "no triangle limit".
- `PIECE_LAYOUTS.fan4`, `fan5` and `fan6` are re-centred so their centroid is the origin (mean x and z subtracted, rounded to 4 decimals); `scatter14`, the fans and `pile6` are pinned by `src/style/proportions.test.ts`. `pile6` centre pieces have yaw 20 and 65.
- `DEFAULT_ANCHORS` is typed `Record<ModelFamily, DefaultAnchors>` with a local `DefaultAnchors` interface (`top?`, `contents?`, `contentScale?`, `ring?`), because `ModelAnchors` is a Task 3 type. Task 3 replaces it.
- `ParsedModelKey` accepts a method segment only for state `cooked`. A key can parse while no look exists for it (for example `ingredient:bread:chopped`: bread is a known id and chopped a known state, but bread has no chopped look), and `modelKeyForItem` can return such a key for an impossible item. Nothing registers those keys, so the registry's `resolve` returns `null` for them (Task 3).
- `ALL_MODEL_KEYS` has 206 keys (190 before Milestone 12, 130 before Milestone 11, 99 before Milestone 10): content's 134 `requiredModelKeys()`, the 10 keys of what moves or signals (Milestone 12: `walker:…`, `vehicle:…`, `hazard:…`, `prop:…`) plus 30 filled breads and 30 on a plate (Milestone 11: `filled-bread:<cooked|burnt>:<ids>` and `plated-bread:…`, in `dishes/filled-bread.ts`), `ingredient:egg:cooked:fry` and `ingredient:egg:cooked:boil` (Task 21 checks this).
**Difficulty:** medium. Several constant tables must exactly match the id registry and the art direction, and a contrast test pins the palette.
**Milestone:** 4.8
**Depends on:** Foundation 1.2 (package scaffold).
**Files:**
- `packages/game-renderer/src/keys.ts`, `packages/game-renderer/src/keys.test.ts`
- `packages/game-renderer/src/types.ts`
- `packages/game-renderer/src/style/palette.ts`, `packages/game-renderer/src/style/palette.test.ts`
- `packages/game-renderer/src/style/proportions.ts`
- `packages/game-renderer/src/style/index.ts`
- `packages/game-renderer/src/index.ts` (append: `export * from "./keys.js"; export * from "./types.js"; export * from "./style/index.js";`)

**Interfaces:**
- Consumes: nothing.
- Produces: everything in the Public API sections "ids and model keys", "visual language" and "shared types", plus these internal exports from `style/`: `PALETTE`, `THEMES`, `ThemePalette`, `CHEF_STYLES`, `ChefStyle`, `FOOD`, `BEVEL`, `SEGMENTS`, `MATERIAL_SETTINGS`, `PIECE_LAYOUTS`, `BUDGETS`, `DEFAULT_ANCHORS`.

**Behaviour:**
1. Write the id constants with the exact strings from `id-registry.md`, as `as const` tuples.
2. `INGREDIENT_LOOKS` is exactly:
   ```ts
   bread: ["raw", "cooked", "burnt"],           pork: ["raw", "chopped", "cooked", "burnt"],
   cucumber: ["raw", "chopped", "burnt"],        carrot: ["raw", "chopped", "cooked", "burnt"],
   onion: ["raw", "chopped", "burnt"],           rice: ["raw", "cooked", "burnt"],
   egg: ["raw", "cooked", "cooked:fry", "cooked:boil", "burnt"],
   "soup-bones": ["raw", "cooked", "burnt"],     "rice-noodles": ["raw", "cooked", "burnt"],
   beef: ["raw", "chopped", "burnt"],            herbs: ["raw", "chopped", "burnt"],
   "rice-paper": ["raw", "burnt"],               shrimp: ["raw", "cooked", "burnt"],
   lettuce: ["raw", "chopped", "burnt"],         "wheat-noodles": ["raw", "cooked", "burnt"],
   chicken: ["raw", "chopped", "cooked", "burnt"], potato: ["raw", "chopped", "cooked", "burnt"],
   "curry-block": ["raw", "cooked", "burnt"],
   ```
   That is 59 looks. `cooked` is the state after the ingredient's heat transition in `game-design.md` §3 (pork, carrot, chicken and potato are chopped before they are cooked). `burnt` exists for every ingredient because fire burns anything on a burning station (§4).
3. `parseModelKey`, `formatModelKey` and `fallbackKeys` follow the formats in `id-registry.md` "Model keys". `ingredient:<id>:<state>:<method>` is valid only with state `cooked` and a known method. Containers take an optional `:dirty` suffix. Unknown ids, extra segments or empty segments return `null`.
4. `ALL_MODEL_KEYS` lists, in this order: chefs, ingredient looks (in `INGREDIENT_IDS` order, then look order), filled breads, plated breads, cookware, containers (clean, then dirty), items, dishes, stations, tiles, walkers, vehicles, hazards, props, envs. 206 keys.
5. `modelKeyForItem`:
   - an ingredient def gives `ingredient:<def>:<state ?? "raw">`, plus `:<method>` when `state === "cooked"` and a method is given and the look `cooked:<method>` exists, else plain `cooked`;
   - `pot`, `pan` and `steamer` give `cookware:*`;
   - `plate` and `bowl` give `container:*`, plus `:dirty` when `dirty` is set;
   - `extinguisher` and `dirty-stack` give `item:*`;
   - anything else gives `null`.
6. `src/style/palette.ts` holds these exact sRGB values:
   ```ts
   export const PALETTE = { ink: 0x2b2230, white: 0xfbf7ef, cream: 0xf3e6c8, steel: 0xc9ced6, steelDark: 0x3a3f47,
     wood: 0xb7773f, woodDark: 0x8b5a2b, red: 0xe53935, gold: 0xe0b43a, glow: 0xffcf7a,
     charred: 0x2a211d, ember: 0x5a3a2a, ash: 0x6b6460, smoke: 0x5c5652, steam: 0xffffff,
     water: 0x8fd3e8, grime: 0xb59a72, crumbs: 0x8c6e4a, warning: 0xff4b3e,
     panSteel: 0x7a828d, smear: 0x9a8f5c, smearDark: 0x6e6540, flame: 0xff8a2a } as const; // panSteel, smear, smearDark added in the Milestone 4 readability pass (commit 04497ac); flame is also in palette.ts
   export const SLOT_COLOR_HEX = { coral: 0xff6f61, sky: 0x4fb3ff, lime: 0x9be15d, sun: 0xffd23f } as const;
   export const CHEF_STYLES = {
     tomato:    { uniform: 0xe8423b, skin: 0xffd9b8, hat: 0xfbf7ef, accent: 0xb82f2a },
     basil:     { uniform: 0x45a34a, skin: 0xf0b98f, hat: 0xfbf7ef, accent: 0x2f7d32 },
     blueberry: { uniform: 0x3e6fd8, skin: 0xc98b62, hat: 0x2c4fa8, accent: 0xfbf7ef },
     mango:     { uniform: 0xf5b82e, skin: 0xffd9b8, hat: 0xe07b24, accent: 0x9a5a1e },
     taro:      { uniform: 0x8a5bd6, skin: 0xf0b98f, hat: 0xfbf7ef, accent: 0x4fae3b },
     peach:     { uniform: 0xff7a59, skin: 0xc98b62, hat: 0xff6b6b, accent: 0xff9fb0 } } as const;
   export const FOOD = {
     bread: { raw: 0xe9b872, rawUnder: 0xd9a058, slash: 0xf6dcaa, cooked: 0xc7782f, cookedUnder: 0xa8622a, grillMark: 0x4a2a14 },
     pork: { raw: 0xf4a3a0, fat: 0xfff0e6, marbling: 0xffd6d0, cooked: 0xb5652f, cookedFat: 0xe3b27a, grillMark: 0x4a2a1a },
     cucumber: { raw: 0x2f7d32, stripe: 0x3f9a43, bump: 0x24662a, flesh: 0xcfe9a0, seeds: 0xa8cf6f, stem: 0x8a9a3a },
     carrot: { raw: 0xf26b1d, tip: 0xe85d12, groove: 0xd4550f, flesh: 0xffa149, core: 0xffb766, cooked: 0xd9561a, cookedFlesh: 0xef7f35, leaf: 0x4fae3b },
     onion: { raw: 0x8e3b6e, streak: 0xa8558a, flesh: 0xf1d7ea, tip: 0xc8a27a, root: 0xd8c0a0 },
     rice: { raw: 0xd9c39a, rim: 0xcfb88c, band: 0xc0392b, grain: 0xfbfaf4, cooked: 0xfffdf6 },
     egg: { raw: 0xf6ead7, speckle: 0xe2cfb2, white: 0xffffff, crisp: 0xf3d9a0, yolk: 0xffbf1f, boiledWhite: 0xfdfaf2, boiledYolk: 0xf7c548 },
     "soup-bones": { raw: 0xefe3c6, marrow: 0xd8a483, broth: 0xd9a441, fat: 0xf3cf73 },
     "rice-noodles": { raw: 0xf3f0e6, band: 0xe74c3c, cooked: 0xfbf8ef },
     beef: { raw: 0xc8323c, marbling: 0xffd9d9, rim: 0xf2c2b0, slice: 0xd4505a, sliceEdge: 0xf0b0b0 },
     herbs: { raw: 0x2fa84f, stem: 0x5fbf4a, fleck: 0x3cbf5a, mound: 0x2a9a48, twine: 0xe74c3c },
     "rice-paper": { raw: 0xede0c4, ridge: 0xdccca8 },
     shrimp: { raw: 0xc7aab0, band: 0xb3949c, antenna: 0x8f7a80, cooked: 0xff7a59, cookedStripe: 0xffd1c1, cookedTail: 0xff5a3a },
     lettuce: { raw: 0x8fd14f, inner: 0xc9ef8a, rib: 0xe9f7c8 },
     "wheat-noodles": { raw: 0xf2c75c, wave: 0xe8b847, cooked: 0xf7d77a },
     chicken: { raw: 0xf7b7a6, streak: 0xfbe3dc, bone: 0xf4ead2, cooked: 0xd9a066 },
     potato: { raw: 0xa0703d, mottle: 0x8c5f31, eye: 0x6b4626, flesh: 0xf5dc8c, cooked: 0xf0b84a, cookedSkin: 0x8e5f2e },
     "curry-block": { raw: 0x7a4a22, base: 0x6a3e1c, foil: 0xe0b43a, sauce: 0xc8741d, swirl: 0xa85a14 },
   } as const;
   // Derived, not hand-written: INGREDIENT_COLOR_HEX[id] === FOOD[id].raw and CHEF_COLOR_HEX[id] === CHEF_STYLES[id].uniform.
   export const INGREDIENT_COLOR_HEX: Readonly<Record<IngredientId, number>> = Object.fromEntries(INGREDIENT_IDS.map((id) => [id, FOOD[id].raw])) as Record<IngredientId, number>;
   export const CHEF_COLOR_HEX: Readonly<Record<ChefId, number>> = Object.fromEntries(CHEF_IDS.map((id) => [id, CHEF_STYLES[id].uniform])) as Record<ChefId, number>;
   export interface ThemePalette { floorA: number; floorB: number; floorSide: number; ground: number; wallBody: number; wallTrim: number;
     counterBody: number; counterTop: number; counterPanel: number; stoveBody: number; crateWood: number; accentA: number; accentB: number; background: number }
   export const THEMES: Record<LevelTheme, ThemePalette> = {
     "starter-kitchen":     { floorA: 0xf2dfba, floorB: 0xe9d1a6, floorSide: 0xcfae7c, ground: 0x9cb276, wallBody: 0xf2c9a0, wallTrim: 0x8a4c3a,
                              counterBody: 0xa0643a, counterTop: 0xb89c7e, counterPanel: 0x7f4b28, stoveBody: 0xd7dde4, crateWood: 0xb7773f, accentA: 0xe8423b, accentB: 0x3e6fd8, background: 0x8a9f68 },
     "night-market":        { floorA: 0x2c3350, floorB: 0x323a5a, floorSide: 0x1f2440, ground: 0x262b45, wallBody: 0x1f2440, wallTrim: 0xf5b041,
                              counterBody: 0x5a3b2e, counterTop: 0x3f8f8a, counterPanel: 0x4a3024, stoveBody: 0xb03a2e, crateWood: 0x6b4a33, accentA: 0xe94e4e, accentB: 0x3fa7d6, background: 0x141a33 },
     "floating-restaurant": { floorA: 0xb98552, floorB: 0xa8743f, floorSide: 0x7a4f2c, ground: 0x1f6f8b, wallBody: 0x7b4f2c, wallTrim: 0xe0b43a,
                              counterBody: 0xc9d6dc, counterTop: 0x8cc4cc, counterPanel: 0xaebfc7, stoveBody: 0xeae2d0, crateWood: 0xa8743f, accentA: 0xe74c3c, accentB: 0x3fb5c4, background: 0xf4b183 },
     "test-kitchen":        { floorA: 0xd9dde3, floorB: 0xcfd4da, floorSide: 0xaab2bc, ground: 0xa3abb5, wallBody: 0xe9ecef, wallTrim: 0x4a5260,
                              counterBody: 0xbfc6ce, counterTop: 0x8d97a5, counterPanel: 0xa7b0ba, stoveBody: 0xd7dde4, crateWood: 0xb7773f, accentA: 0xe53935, accentB: 0x4fb3ff, background: 0x959ea9 },
   };
   ```
7. `src/style/proportions.ts` holds these exact values:
   - `DIMENSIONS`: as in the Public API, plus `stationTop: 0.07` and `itemMaxHeight: 0.4`.
   - `BEVEL = { station: 0.05, stationTop: 0.03, item: 0.035, piece: 0.015 }`.
   - `SEGMENTS = { roundedBoxLarge: 2, roundedBoxSmall: 1, radialLarge: 24, radialItem: 16, radialPiece: 10, capsuleCap: 4 }`.
   - `MATERIAL_SETTINGS = { matte: { roughness: 0.82, metalness: 0 }, glossy: { roughness: 0.35, metalness: 0 }, satin: { roughness: 0.45, metalness: 0.2 }, liquid: { roughness: 0.12, metalness: 0 }, translucent: { roughness: 0.25, metalness: 0, opacity: 0.55 }, shadowBlob: { opacity: 0.28 } }`.
   - `PIECE_LAYOUTS`: piece positions `[x, z, yawDeg]` for chopped looks.
     - `fan4`: four points on an arc of radius 0.12, from -45° to 45°.
     - `fan5`: five points on an arc of radius 0.14, from -60° to 60°.
     - `fan6`: six points on an arc of radius 0.15, from -70° to 70°.
     - `pile6`: four on a ring of radius 0.11 at 0°, 90°, 180° and 270°, plus two stacked at the centre (y offsets 0 and 0.06, carried in a fourth element).
     - `scatter14`: fourteen points from `createPrng(7)` inside radius 0.16.
   - `BUDGETS` holds the "Performance budgets" table as numbers.
   - `DEFAULT_ANCHORS: Record<ModelFamily, ModelAnchors>`:
     - stations: top `[0, 0.62, 0]`, ring `[0, 1.15, 0]`;
     - cookware: contents `[[0, 0.2, 0]]`, contentScale 0.55;
     - containers: contents `[[0, 0.03, 0]]`, contentScale 0.6;
     - every other family: `{}`.
8. `style/index.ts` re-exports both files. `types.ts` holds `Vec3`, `Vec3Like`, `ColorValue`, `QualityLevel` and `Facing`.

**Tests:**
- `ALL_MODEL_KEYS` has 206 entries, all unique, and each one round-trips through `parseModelKey` and `formatModelKey`.
- `parseModelKey("ingredient:egg:cooked:fry")` gives `{ family: "ingredient", ingredient: "egg", state: "cooked", method: "fry" }`.
- `parseModelKey("ingredient:egg:raw:fry")`, `"ingredient:tofu:raw"`, `"station:oven"`, `"chef:"` and `"container:plate:clean"` each give `null`.
- `fallbackKeys("ingredient:pork:cooked:grill")` equals `["ingredient:pork:cooked:grill", "ingredient:pork:cooked"]`; `fallbackKeys("station:sink")` equals `["station:sink"]`.
- `modelKeyForItem({ def: "egg", state: "cooked", method: "fry" })` gives `"ingredient:egg:cooked:fry"`; `{ def: "pork", state: "cooked", method: "grill" }` gives `"ingredient:pork:cooked"`; `{ def: "plate", dirty: true }` gives `"container:plate:dirty"`; `{ def: "pot" }` gives `"cookware:pot"`; `{ def: "spoon" }` gives `null`.
- `INGREDIENT_LOOKS` has 18 entries, and every entry contains `raw` and `burnt`.
- Contrast: for each level, every ingredient that level's crates give (from `game-design.md` §9; test-kitchen uses all 18) has an sRGB Euclidean distance of at least 45 from `THEMES[level].counterTop`, for both `FOOD[id].raw` and the dominant cooked colour (`cooked`, `broth` or `sauce` where present).
- The four slot colours are pairwise at least 80 apart, and the six chef uniforms are pairwise at least 60 apart.

**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/keys.test.ts packages/game-renderer/src/style` passes, and `pnpm typecheck` and `pnpm lint` are clean.

### Task 2: Material library, geometry builders and cache
**Status:** done (c8a9621, 11a3f29, bbe931a)
**As built:** as specified, with these differences later tasks rely on:
- `createPrng(seed): () => number` (mulberry32, `[0, 1)`) lives in `src/prng.ts` and is re-exported from `geometry.ts` (so `import { createPrng } from "./geometry.js"` and the package index both work); `style/proportions.ts` imports it from `prng.ts` to avoid an import cycle. Its output is unchanged from Task 1's private generator (the pinned layout tests stay green).
- `normalizeGeometry(g: BufferGeometry, keepGroups = false): BufferGeometry` returns a new non-indexed geometry with exactly `position`, `normal`, `uv` and `color`: it keeps an existing `color`, adds white `color` and zero `uv` when missing, computes normals when missing, and clears `groups` unless `keepGroups` is true (`bakeParts` passes `true` for cylinders with a `capColor`).
- `deform` returns a new normalised geometry and recomputes smooth normals with a 60° crease angle (flat across sharper edges), then its bounding box and sphere.
- `charredCopy(g, seed)`: scaled `(0.92, 0.8, 0.92)` about the bounding-box bottom centre; each vertex is `PALETTE.charred` moved 2.5% (`CHAR_TINT = 0.025`) towards the vertex's **own colour** (so a hint of hue survives), and 8% of vertices (`EMBER_SHARE`, chosen by `createPrng(seed)`) are `PALETTE.ember`. The brief's 25% towards grey could not meet `meanLuminance ≤ 0.05`; the 2.5% value meets it for a white box.
- `triangleCount` counts only visible objects (an invisible object hides its subtree) and multiplies an `InstancedMesh`'s geometry by its `count`.
- `meanLuminance` skips objects named `smoke-wisp` and objects whose `userData.kc.dynamic === true` (it reads `userData.kc` directly, because `getModelMeta` arrives in Task 3).
- `bakeParts([])` throws `Error("bakeParts: no parts to merge")`. `materials.custom(name, …)` after `dispose()` throws. `createSmokeWisp` sets `frustumCulled = false` (the puffs rise outside the rest bounds).
- `GeometryCache` and `GeometryStats` are declared in `geometry.ts`, `MaterialLibrary` and `MaterialStats` in `materials.ts`; `linearRgb` returns `[number, number, number]`.
**Difficulty:** medium. Core infrastructure with subtle points: index normalisation, colour space, disposal accounting and determinism.
**Milestone:** 4.8
**Depends on:** Task 1.
**Files:**
- `packages/game-renderer/src/materials.ts`, `packages/game-renderer/src/materials.test.ts`
- `packages/game-renderer/src/geometry.ts`, `packages/game-renderer/src/geometry.test.ts`
- `packages/game-renderer/src/props/smoke-wisp.ts`, `packages/game-renderer/src/props/smoke-wisp.test.ts`
- `packages/game-renderer/src/index.ts` (append: `export * from "./materials.js"; export * from "./geometry.js";`)

**Interfaces:**
- Consumes: `MATERIAL_SETTINGS`, `PALETTE`, `SEGMENTS` and the types from Task 1. From three: `RoundedBoxGeometry` from `three/addons/geometries/RoundedBoxGeometry.js` (signature `(width, height, depth, segments, radius)`; non-indexed), `mergeGeometries` from `three/addons/utils/BufferGeometryUtils.js`, and `CapsuleGeometry(radius, height, capSegments, radialSegments, heightSegments)`, where `height` is the straight middle section, so the total length is `height + 2 * radius`.
- Produces: `MaterialLibrary`, `MaterialStats`, `GeometryCache`, `GeometryStats` (Public API), and these exports:
  ```ts
  export function createMaterialLibrary(): MaterialLibrary;
  export function createGeometryCache(): GeometryCache;
  export type ShapeSpec =
    | { kind: "roundedBox"; size: Vec3; radius: number; segments?: number }
    | { kind: "capsule"; radius: number; length: number; capSegments?: number; radialSegments?: number }   // length = straight section
    | { kind: "sphere"; radius: number; widthSegments?: number; heightSegments?: number; phiStart?: number; phiLength?: number; thetaStart?: number; thetaLength?: number }
    | { kind: "cylinder"; radiusTop: number; radiusBottom: number; height: number; radialSegments?: number; openEnded?: boolean; thetaStart?: number; thetaLength?: number }
    | { kind: "lathe"; points: readonly (readonly [number, number])[]; segments?: number; phiStart?: number; phiLength?: number }
    | { kind: "tube"; points: readonly Vec3[]; radius: number; radiusEnd?: number; tubularSegments?: number; radialSegments?: number; closed?: boolean }
    | { kind: "extrude"; outline: readonly (readonly [number, number])[]; depth: number; bevel?: number; holes?: readonly (readonly (readonly [number, number])[])[]; curveSegments?: number }
    | { kind: "torus"; radius: number; tube: number; radialSegments?: number; tubularSegments?: number; arc?: number }
    | { kind: "icosahedron"; radius: number; detail?: number }
    | { kind: "geometry"; geometry: BufferGeometry };
  export interface PartSpec {
    shape: ShapeSpec;
    color: ColorValue;                              // whole part
    capColor?: ColorValue;                          // cylinder caps (groups 1 and 2), e.g. cut faces
    gradient?: { axis: "x" | "y" | "z"; from: ColorValue; to: ColorValue };  // overrides color along the axis of the part's own bbox
    position?: Vec3; rotation?: Vec3 /* XYZ radians */; scale?: Vec3 | number;
  }
  export function buildShape(shape: ShapeSpec): BufferGeometry;        // normalised, colour white
  export function bakeParts(parts: readonly PartSpec[]): BufferGeometry; // one merged, normalised, coloured geometry
  export function normalizeGeometry(g: BufferGeometry): BufferGeometry;  // non-indexed; exactly position, normal, uv, color (no other attributes, ever)
  export function recolor(g: BufferGeometry, fn: (rgb: [number, number, number], p: Vec3, i: number) => [number, number, number]): BufferGeometry; // returns a new geometry
  export function charredCopy(g: BufferGeometry, seed: number): BufferGeometry;
  export function deform(g: BufferGeometry, fn: (p: Vec3, i: number) => Vec3): BufferGeometry;   // new geometry, normals recomputed
  export function transformed(g: BufferGeometry, part: Pick<PartSpec, "position" | "rotation" | "scale">): BufferGeometry;
  export function triangleCount(target: BufferGeometry | Object3D): number;
  export function meanLuminance(target: BufferGeometry | Object3D): number;   // area-weighted, linear Rec.709
  export function createPrng(seed: number): () => number;                    // mulberry32, [0, 1)
  export function linearRgb(hex: ColorValue): [number, number, number];
  export function createSmokeWisp(materials: MaterialLibrary, geometries: GeometryCache): Mesh;  // src/props/smoke-wisp.ts
  ```

**Behaviour:**
1. `createMaterialLibrary` makes each shared material once, with the settings from `MATERIAL_SETTINGS`, `vertexColors: true` (except `shadowBlob`), and `name` set to the property name.
   - `unlit` and `shadowBlob` are `MeshBasicMaterial`. `unlit` has `toneMapped: false`; `shadowBlob` has `color: 0x000000`, `transparent: true` and `depthWrite: false`.
   - `custom(name, create)` stores the result by name and returns the stored instance on every later call.
   - `time` is `{ value: 0 }`.
   - `stats()` counts created and disposed materials. `dispose()` disposes every material (shared and custom) once; calling it again does nothing.
2. `createGeometryCache().get(id, build)` calls `build` only on a miss, passes the result through `normalizeGeometry`, computes its bounding box and sphere, and stores it. `stats().triangles` sums the cached geometries. `dispose()` disposes each one and counts them.
3. `normalizeGeometry`:
   - converts indexed geometry to non-indexed;
   - deletes every attribute except `position`, `normal` and `uv`;
   - adds `uv` (zeros) and `color` (white) when missing;
   - computes normals when missing;
   - clears `groups` unless the geometry is a cylinder that carries a `capColor`.
4. `buildShape` maps each kind to its three constructor, with defaults from `SEGMENTS`:
   - roundedBox segments `roundedBoxSmall` when the smallest side is under 0.2, else `roundedBoxLarge`;
   - sphere 16 × 12; cylinder 16; lathe 16; tube 24 × 8; torus 8 × 24; icosahedron detail 1.
   - A tube's `radiusEnd` tapers the radius linearly along the path (deform each ring by its arc-length fraction).
   - An extrude's `bevel` sets `bevelEnabled`, `bevelSize = bevelThickness = bevel` and `bevelSegments = 2`.
5. `bakeParts` builds each part, then:
   - applies `color` (or the `gradient` along the part's own bounding-box axis, or `capColor` on the cylinder groups 1 and 2) as linear values from `new Color(hex)`;
   - applies the transform;
   - merges with `mergeGeometries(list, false)`. It throws an `Error` naming the part index if the result is `null`.
6. `charredCopy(g, seed)` returns `deform`ed geometry scaled `(0.92, 0.8, 0.92)` about the bounding-box bottom centre, with these vertex colours:
   - every vertex: `PALETTE.charred` lerped 25% towards the vertex's own original colour luminance (as grey);
   - every 8% of vertices chosen by `createPrng(seed)`: `PALETTE.ember`.
   - `meanLuminance` of the result is ≤ 0.05.
7. `meanLuminance` uses each triangle's area × the mean of its three vertex colours' luminance (`0.2126 r + 0.7152 g + 0.0722 b`), summed over all meshes of an `Object3D`. It skips objects named `smoke-wisp` and children whose meta has `dynamic: true`.
8. `createSmokeWisp`:
   - one `Mesh` named `smoke-wisp`, with geometry from the cache (id `prop:smoke-wisp`): three small rounded puffs (as built, Milestone 6: spheres of radius 0.05, 7 × 3 segments, in place of the icosahedra) baked at local heights 0, 0.12 and 0.24, coloured `PALETTE.smoke` and shaded like the effects' puffs (the top 1, the underside 0.63);
   - the caller positions the wisp at the model top;
   - its material is `materials.custom("smoke-wisp", …)`, a `ShaderMaterial`. The vertex shader derives each puff's phase from its rest height (`phase = floor(position.y / 0.12 + 0.5) / 3.0`), moves the puff about its own centre up by `fract(uTime * 0.6 + phase) * 0.3`, and scales it by `sin(3.14159 * fract(uTime * 0.6 + phase))`. Its `uTime` uniform **is** `materials.time` (the same object), so there are no per-instance uniforms and no extra attributes;
   - `castShadow` is false.

**Tests:**
- `materials.matte === materials.matte`; `custom("x", f)` called twice runs `f` once; after `dispose()`, every material has fired one `dispose` event (listen with `addEventListener("dispose", …)`) and `stats().disposed === stats().created`.
- `geometries.get("a", build)` called twice builds once; the result has no index and exactly the attributes `position`, `normal`, `uv`, `color`.
- `bakeParts` of a roundedBox, a capsule and a lathe returns one geometry whose triangle count equals the sum of the parts' counts. Baking a non-indexed RoundedBox with an indexed Capsule does not return `null`; this is the case that fails without normalisation.
- A part with `color: 0xff0000` has every vertex colour equal to `[1, 0, 0]` (linear).
- `capColor` on a cylinder colours only the cap vertices.
- `gradient` on the `y` axis gives the bottom vertex the `from` colour and the top vertex the `to` colour.
- `charredCopy` of a white box has `meanLuminance ≤ 0.05`, and its bounding-box height is 0.8 × the original.
- `meanLuminance` of a white unit box is about 1.0, and of a box coloured `0x808080` about 0.216 (±0.01).
- `createPrng(1)` gives the same first five numbers on two runs, all in `[0, 1)`.
- `triangleCount(new RoundedBoxGeometry(1, 1, 1, 2, 0.08))` is 300; `CapsuleGeometry(0.3, 0.4, 4, 12, 1)` has a bounding-box height of 1.0 (verified facts).
- `createSmokeWisp` called twice returns meshes sharing the same geometry and material.

**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/materials.test.ts packages/game-renderer/src/geometry.test.ts packages/game-renderer/src/props` passes, and `pnpm typecheck` and `pnpm lint` are clean.

### Task 3: Model registry, renderer kit, blockouts and model test helpers
**Difficulty:** medium. Async-capable factories, the template/clone semantics, fallback resolution and the shared test helpers every family task uses.
**Milestone:** 4.8
**Depends on:** Tasks 1, 2.
**Files:**
- `packages/game-renderer/src/registry.ts`, `packages/game-renderer/src/registry.test.ts`
- `packages/game-renderer/src/kit.ts`, `packages/game-renderer/src/kit.test.ts`
- `packages/game-renderer/src/meta.ts`
- `packages/game-renderer/src/blockout.ts`, `packages/game-renderer/src/blockout.test.ts`
- `packages/game-renderer/src/builtins.ts` (created here with `export const BUILTIN_REGISTRARS: readonly Registrar[] = [];` and `export type Registrar = (registry: ModelRegistry) => void;`; family tasks append to it)
- `packages/game-renderer/src/testing/model-assertions.ts`, `packages/game-renderer/src/testing/model-assertions.test.ts`
- `packages/game-renderer/src/ingredients/common.ts`, `packages/game-renderer/src/ingredients/common.test.ts` (shared ingredient helpers for Tasks 8–10, which only read them)
- `packages/game-renderer/src/style/proportions.ts` (modify: retype `DEFAULT_ANCHORS` as `Record<ModelFamily, ModelAnchors>`, importing the `ModelAnchors` type from `../meta.js`, and delete the local `DefaultAnchors` interface; the values stay)
- `packages/game-renderer/src/index.ts` (append: `export * from "./registry.js"; export * from "./kit.js"; export * from "./meta.js";`)

**Interfaces:**
- Consumes: Tasks 1 and 2 as built (see their "As built" notes): `BUDGETS` entries are `Budget` (`triangles: number | null`), `createPrng` from `geometry.ts`, `normalizeGeometry(g, keepGroups?)`, `triangleCount`, `meanLuminance`, `charredCopy`.
- Produces: everything in the Public API section "registry and kit", plus these exports:
  - `setModelMeta(object: Object3D, meta: ModelMeta): void`
  - `markDynamic(object: Object3D): void`
  - `createBlockout(ctx: ModelContext): Object3D`
  - `BUILTIN_REGISTRARS`, `Registrar`
  - the test helpers in `src/testing/model-assertions.ts` (not exported from `index.ts`):
  ```ts
  export interface ModelMetrics { box: Box3; size: Vector3; triangles: number; drawCalls: number; materials: ReadonlySet<Material>; geometries: ReadonlySet<BufferGeometry>; meanLuminance: number; signature: string }
  export function measure(object: Object3D): ModelMetrics;   // signature = sorted "geometry.uuid/material.uuid" of every visible non-dynamic mesh
  export function expectFitsFootprint(object: Object3D, halfX: number, halfZ: number, maxY: number): void;
  export function expectOnGround(object: Object3D, tolerance?: number /* 0.005 */): void;
  export function expectWithinBudget(object: Object3D, family: keyof typeof BUDGETS): void;
  export function expectNoNewResources(kit: RendererKit, key: ModelKey, count?: number /* 5 */, variant?: ModelVariant): void;
  export function expectDistinctLooks(looks: Readonly<Record<string, Object3D>>, exemptPairs?: readonly (readonly [string, string])[]): void;
  export function expectIngredientFamily(kit: RendererKit, id: IngredientId, options?: { exemptPairs?: readonly (readonly [string, string])[] }): void;
  export function captureConsole(): { warnings: string[]; restore(): void };
  ```
  and the ingredient helpers in `src/ingredients/common.ts`:
  ```ts
  export interface LookBuild { parts: readonly PartSpec[]; material: "matte" | "glossy" | "liquid"; layer: ContentLayer; pieces: number }
  /** Caches geometry "ingredient:<id>:<look>", grounds it (min y = 0), makes one Mesh with the named shared material, sets meta (family, layer, pieces, footprint [0.25, 0.25]), castShadow true. */
  export function ingredientModel(ctx: ModelContext, id: IngredientId, look: IngredientLook, build: () => LookBuild): Object3D;
  /** charredCopy(source geometry, seed = index of id in INGREDIENT_IDS) with matte, plus createSmokeWisp positioned at the top centre; pieces and layer copied from the source. */
  export function burntModel(ctx: ModelContext, id: IngredientId, source: () => LookBuild): Object3D;
  /** Places copies of a piece on a PIECE_LAYOUTS layout (yaw from the layout, y offset from its 4th element when present). */
  export function pieces(layout: keyof typeof PIECE_LAYOUTS, piece: (i: number) => readonly PartSpec[]): PartSpec[];
  /** Lathe coin with rounded edges: profile (0,0) (r-0.01,0) (r,0.01) (r,h-0.01) (r-0.01,h) (0,h), 16 segments. */
  export function softCoin(radius: number, height: number): ShapeSpec;
  /** Registers "ingredient:<id>:<look>" for every given look (mode "template", replace true); throws if a look is not in INGREDIENT_LOOKS[id]. */
  export function registerIngredient(registry: ModelRegistry, id: IngredientId, looks: Partial<Record<IngredientLook, (ctx: ModelContext) => Object3D>>): void;
  ```

**Behaviour:**
1. Metadata lives in `object.userData.kc` as plain JSON (the same place `meanLuminance` already reads `dynamic` from). `getModelMeta` returns it or `null`. `ModelAnchors`, `ModelMeta` and `ContentLayer` are declared in `meta.ts`.
1a. `resolve(key)` returns the first of `fallbackKeys(key)` that is registered, else `null`. A key that parses but has no look (for example `ingredient:bread:chopped`, see Task 1 "As built") is never registered, so `resolve` returns `null` and `has` returns false. `create` throws `UnknownModelKeyError` only in a registry without a blockout; with the kit's blockout wired in it never throws for an unknown key and returns a placeholder marked `blockout: true` (family `"env"` when the key does not parse), warning in development. Callers that build keys from game data check `resolve(key) !== null` first.
2. `register`:
   - throws `UnknownModelKeyError` for keys that `parseModelKey` rejects;
   - throws `Error("duplicate model key <key>")` for an existing key unless `replace` is set;
   - stores `{ factory, mode }`;
   - a replace drops cached templates for that key.
3. `create(key, variant)`:
   - resolves via `resolve` (throws `UnknownModelKeyError` when unresolved and the registry has no blockout; with the kit's blockout it returns the blockout, or an empty `blockout: true` placeholder of family `"env"` for a key that does not parse, and warns in development) and resolves the variant (`theme` defaults to `"starter-kitchen"`, the rest to `null`).
   - mode `"fresh"`: calls the factory with `ctx` and returns its result.
   - mode `"template"`: the template cache key is `${resolved}|${theme}|${ingredient ?? "-"}`. On a hit it returns `template.clone(true)`. On a miss it calls the factory. A sync result is stored and its clone returned. A Promise is stored as pending, and the function returns a Promise of a clone (two concurrent misses share one factory call).
   - Every returned object gets meta `key` set to the **requested** key (so `ingredient:pork:cooked:grill` stays visible to callers even when it fell back).
4. `createSync` returns `create`'s result if it is not a Promise. Otherwise it throws `ModelNotReadyError`; in that case the promise is still cached, so a later `preload` finishes it.
5. `preload` awaits `create` for each key and variant.
6. `createRendererKit`:
   - builds the library, cache and registry;
   - registers `createBlockout` for every key in `ALL_MODEL_KEYS` (mode `"template"`, except chef and env keys, which use `"fresh"`), then runs every registrar in `BUILTIN_REGISTRARS`, which register with `replace: true`;
   - `isBlockout(key)` is true while the key's factory is still the blockout one;
   - `update(dt, camera)` adds `dt` to `materials.time.value`, then calls `update` on owned resources in insertion order;
   - `setQuality` stores the level and notifies listeners only when it changes;
   - `dispose` disposes owned resources (in reverse order), then the registry templates, geometries and materials, and sets `disposed`. A second call does nothing. `own` after `dispose` throws.
7. `createBlockout` builds a recognisable stand-in from `bakeParts` and `materials.matte`, with meta `blockout: true`, the family's `DEFAULT_ANCHORS`, and a footprint:
   - chef: capsule radius 0.3, length 0.45, standing on y 0, coloured `CHEF_STYLES[id].uniform`, plus a head sphere of radius 0.22 in `skin`;
   - ingredient: rounded box 0.3 × 0.2 × 0.3 in `INGREDIENT_COLOR_HEX[id]`, black for `burnt`, half height for `chopped`;
   - cookware: cylinder radius 0.28, height 0.25, `PALETTE.steelDark`;
   - container: cylinder radius 0.3, height 0.05, `PALETTE.white`, or `PALETTE.grime` when dirty;
   - item: rounded box 0.25 × 0.45 × 0.25 (`PALETTE.red` for the extinguisher, `PALETTE.grime` for the dirty stack);
   - dish: a white plate cylinder plus a mound sphere in a hue picked by `hash(key)`;
   - station: rounded box 0.96 × 0.62 × 0.96 in `THEMES[theme].counterBody`, with a top slab in a hash-picked `PALETTE` hue so the types differ;
   - tile: floor slab 1 × 0.04 × 1 with its top at y 0; wall 1 × 1.3 × 1; water a 1 × 0.02 × 1 slab in `PALETTE.water` with its top at y -0.2; gangplank slab 1 × 0.05 × 0.9;
   - env: an empty `Group`.
8. The helpers:
   - `expectFitsFootprint` uses `Box3.setFromObject(object, true)` (precise) and fails with the measured box in the message.
   - `expectNoNewResources` creates the key `count` times and asserts that `materials.stats().created` and `geometries.stats().created` do not change after the first creation.
   - `expectIngredientFamily` runs, for every look in `INGREDIENT_LOOKS[id]`, the checks listed in Behaviour 9.
   - `captureConsole` replaces `console.warn`, `console.error` and `console.log` until `restore()`.
9. The `expectIngredientFamily` checks:
   - `createSync` works; footprint half-extents ≤ 0.25 × 0.25; max y ≤ 0.4; on the ground; within the `ingredient` budget; no new resources; `meta.layer` set; `meta.pieces ≥ 1`.
   - all looks are pairwise distinct by `signature`, except the given exempt pairs.
   - when both `raw` and `chopped` exist: `chopped.pieces ≥ 3`, `raw.pieces === 1`, and the bounding-box height or footprint area differs by at least 20%.
   - when `cooked` exists together with `raw` or `chopped`: compared with its source look (chopped if present, else raw), the mean luminance differs by ≥ 15% (relative) or the bounding-box size differs by ≥ 20% in some axis, and every mesh of `cooked` uses `glossy` or `liquid`.
   - `burnt`: `meanLuminance ≤ 0.05`, and the look contains an object named `smoke-wisp`. (**As built, Milestone 6:** the burnt look is `charredCopy` of the source geometry: shrunk to (0.88, 0.8, 0.88) about the bottom centre, a lumpy outline (sides pushed in and out by up to 10% of their radius), about 4% of the vertices grey ash flakes and some hot orange ember specks (`PALETTE.emberHot`), matte.)

**Tests:**
- Registering `"station:oven"` throws `UnknownModelKeyError`; registering `"station:sink"` twice without `replace` throws.
- In a fresh `createRendererKit()`, `registry.resolve("ingredient:bread:chopped")` is `null`, and `create` of it returns a placeholder marked `blockout: true` and does not throw (a registry built without a blockout throws `UnknownModelKeyError`).
- `expectWithinBudget` skips the triangle check for a family whose budget has `triangles: null` (`effects`) and still checks draw calls.
- `DEFAULT_ANCHORS` type-checks as `Record<ModelFamily, ModelAnchors>` and `DefaultAnchors` is no longer exported.
- With only `ingredient:egg:cooked` registered, `create("ingredient:egg:cooked:fry")` uses that factory, and the meta key is `ingredient:egg:cooked:fry`.
- In a template-mode entry, two `create` calls run the factory once and give two different objects that share geometry and material.
- In a fresh-mode entry, two calls run the factory twice.
- An async factory: `createSync` throws `ModelNotReadyError`; after `await preload([key])`, `createSync` returns an object.
- Two concurrent `create` calls on a cold async key run the factory once.
- `createRendererKit()`: every key in `ALL_MODEL_KEYS` resolves and `createSync` succeeds for all of them; with an empty `BUILTIN_REGISTRARS`, `isBlockout` is true for every key.
- Every station blockout fits half-extents 0.5 × 0.5 with max y ≤ 1.6 and sits on the ground; every ingredient blockout fits 0.25 × 0.25 with max y ≤ 0.4.
- `kit.update(0.5, null)` twice leaves `kit.time.value === 1`.
- An owned resource gets `update` with `(dt, camera)` and gets `dispose` on `kit.dispose()`; a second `kit.dispose()` calls nothing.
- After creating every key and calling `kit.dispose()`, `geometries.stats().disposed === created` and `materials.stats().disposed === created`.
- The helpers: `expectFitsFootprint` fails for a 1.2-wide box at half-extent 0.5; `expectDistinctLooks` fails for two clones of the same template.
- `common.ts`:
  - `ingredientModel` with a `LookBuild` of one box at y -0.1 gives min y 0;
  - `burntModel` gives `meanLuminance ≤ 0.05` and a child named `smoke-wisp`;
  - `pieces("fan5", …)` gives 5 parts;
  - `registerIngredient(reg, "cucumber", { cooked: f })` throws, because cucumber has no cooked look.

**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/registry.test.ts packages/game-renderer/src/kit.test.ts packages/game-renderer/src/blockout.test.ts packages/game-renderer/src/testing packages/game-renderer/src/style` passes, and `pnpm typecheck` and `pnpm lint` are clean. From this commit on, the web track can render every key (as blockouts).

### Task 4: Camera fit, lighting rigs and quality presets
**Difficulty:** medium. Projection math with HUD bands, and shadow-camera fitting that must hold for all four level sizes.
**Milestone:** 4.8, 6.4
**Depends on:** Tasks 1, 3 (`createLightingRig` and `createIconStage` take a `RendererKit`).
**Files:**
- `packages/game-renderer/src/scene/camera.ts`, `packages/game-renderer/src/scene/camera.test.ts`
- `packages/game-renderer/src/scene/quality.ts`, `packages/game-renderer/src/scene/quality.test.ts`
- `packages/game-renderer/src/scene/lighting.ts`, `packages/game-renderer/src/scene/lighting.test.ts`
- `packages/game-renderer/src/scene/icon-stage.ts`, `packages/game-renderer/src/scene/icon-stage.test.ts`
- `packages/game-renderer/src/scene/index.ts`
- `packages/game-renderer/src/index.ts` (append: `export * from "./scene/index.js";`)

**Interfaces:**
- Consumes: `THEMES`, `QualityLevel` and `LevelTheme` from Task 1; `RendererKit` from Task 3.
- Produces: everything in the Public API section "camera, lighting, quality", plus the internal export `LIGHTING_PRESETS: Readonly<Record<LevelTheme, LightingPreset>>`, where `LightingPreset = { keyColor: number; keyIntensity: number; keyDirection: Vec3; skyColor: number; groundColor: number; fillIntensity: number; fog: { color: number; near: number; far: number } | null }`.

**Behaviour:**
1. `fitGameCamera`:
   - The camera looks at the bounds centre projected to `y = 0`, from the direction `(0, sin 55°, cos 55°)` at a distance of 50, with `up = (0, 1, 0)`. The near plane is 0.1 and the far plane 200.
   - Project the 8 bounding-box corners into camera space and grow the projected extents by `margin` on every side.
   - Let the usable vertical fraction be `f = 1 - hudTop - hudBottom` and the aspect `a = width / height`. The frustum height is `H = max(extentH / f, extentW / a)`. Set `left/right = ∓H·a/2`, `top/bottom = ±H/2` and `zoom = 1`.
   - Shift the camera position along its up vector so the content centre lands at the centre of the usable band (moved by `(hudTop - hudBottom) / 2 · H`). Call `updateProjectionMatrix`.
   - The fixed pose above is always applied first. For a bad viewport or empty bounds only this frustum fit is skipped; the caller refits when the viewport becomes valid.
2. `pixelsPerTile(camera, viewportHeight)` returns `viewportHeight · camera.zoom / (camera.top - camera.bottom)`.
3. `QUALITY_PRESETS` holds exactly:
   - low: shadows false, shadowMapSize 0, shadowRadius 0, ao null, particleScale 0.4, maxPixelRatio 1, waterWaves false, waterSegments 1;
   - medium: shadows true, 1024, radius 3, ao null, particleScale 0.75, maxPixelRatio 1.5, waterWaves true, waterSegments 80;
   - high: shadows true, 2048, radius 4, ao `{ aoRadius: 0.8, distanceFalloff: 0.3, intensity: 2.5, quality: "medium", halfRes: true }`, particleScale 1, maxPixelRatio 2, waterWaves true, waterSegments 160.
4. `RENDER_SETTINGS = { toneMapping: NeutralToneMapping, toneMappingExposure: 1, outputColorSpace: SRGBColorSpace, shadowMapType: PCFShadowMap }`. three r187 removed `PCFSoftShadowMap`; soft PCF comes from `shadow.radius`.
5. `LIGHTING_PRESETS`:

   | Level | Key colour | Key intensity | Key direction | Sky | Ground | Fill | Fog |
   |---|---|---|---|---|---|---|---|
   | starter-kitchen | `0xfff1d6` | 2.6 | (-0.45, 1, 0.6) | `0xfff7ea` | `0xc9a27a` | 1.1 | null |
   | night-market | `0xffd9a0` | 2.0 | (0.2, 1, 0.35) | `0x5b6aa8` | `0x2a2238` | 0.9 | `0x141a33`, near 40, far 90 |
   | floating-restaurant | `0xffd3a1` | 2.4 | (0.6, 0.8, 0.4) | `0xffe3c4` | `0x3f8fa3` | 1.0 | `0xf6c597`, near 45, far 110 |
   | test-kitchen | `0xffffff` | 2.4 | (-0.3, 1, 0.5) | `0xffffff` | `0xbfbfbf` | 1.2 | null |

   `background = THEMES[level].background`. **(As built, Milestone 4:** the key, sky, ground and fog colours of this table live in `LIGHTING_COLORS` in `src/style/palette.ts` (so no colour literal remains in `scene/lighting.ts`), and the contact-shadow colour is `SHADOW_COLOR` there; the values are unchanged. The Starter Kitchen and test-kitchen theme rows above are the values after the readability pass of commit 04497ac: the wall cap (`wallTrim`), counter top, body and panel, floor and ground were changed so that a counter, the wall ring and the floor read apart from above.)
6. `createLightingRig(kit, theme, options?)` (`options.shadows: false` keeps `castShadow` off whatever the quality):
   - a `DirectionalLight` whose position is `target + normalize(keyDirection) · 30`, with its target object added to `root`;
   - a `HemisphereLight`;
   - `castShadow = settings.shadows`, `shadow.mapSize = shadowMapSize`, `shadow.radius = shadowRadius`, `shadow.bias = -0.0005`, `shadow.normalBias = 0.02`;
   - subscribes to `kit.onQualityChange` and re-applies these settings. When the map size changes it disposes `shadow.map` and sets it to `null`, so three re-creates it;
   - `fitShadow(bounds)` centres the target on the bounds, sets the orthographic shadow camera to cover the bounds grown by 1.5 in light space (all 8 corners transformed by the light's view matrix), and calls `updateProjectionMatrix`;
   - owned by the kit; `dispose` removes the listener and disposes the shadow map.
7. `createIconStage(kit, theme)`:
   - a `Scene` with this level's lighting rig, created with `{ shadows: false }`, and no fog (icons are colour-true);
   - a square orthographic camera at the 55° direction;
   - `frame(object, padding = 0.08)` adds the object (removing the previous one, without disposing it) and fits the camera to its bounding box using the same projection as rule 1 with aspect 1 and no HUD bands.

**Tests:**
- For bounds of 14 × 10 (with y up to 1.3) and viewports 1280 × 720, 1920 × 1080 and 1000 × 1000: every corner projects inside NDC x in [-1, 1] and y in [-1 + 2·0.04, 1 - 2·0.16] (with 1e-6 tolerance), and one axis is tight within 2%.
- The same holds for bounds of 16 × 11 and 17 × 10.
- `camera.getWorldDirection` makes a 55° ± 0.01° angle below the horizontal and points towards -z.
- `pixelsPerTile` at 1280 × 720 for the 14 × 10 bounds is between 40 and 70.
- `QUALITY_PRESETS.low.ao === null`, `high.ao!.quality === "medium"`, and `RENDER_SETTINGS.shadowMapType === PCFShadowMap`.
- A lighting rig at quality low has `key.castShadow === false`; after `kit.setQuality("high")`, `castShadow === true`, `mapSize.x === 2048` and `radius === 4`.
- After `fitShadow` on a 14 × 10 box, every box corner lies inside the shadow camera's frustum in light space.
- Creating and disposing a rig leaves no quality listeners.
- `createIconStage(...).frame` of a 0.5 unit box projects all corners into NDC [-1, 1].

**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/scene` passes, and `pnpm typecheck` and `pnpm lint` are clean.

### Task 5: Model gallery and screenshot capture
**Difficulty:** medium. A browser page plus a capture script, and the only way any agent can see the models. It must use the exact game camera, lighting and quality settings.
**Milestone:** 4.8, 4.12 (screenshots)
**Depends on:** Tasks 3, 4. `vite` and `playwright` with Chromium (installed).
**Files:**
- `packages/game-renderer/gallery/index.html`
- `packages/game-renderer/gallery/vite.config.ts`
- `packages/game-renderer/gallery/capture.mjs`
- `packages/game-renderer/gallery/shots/.gitignore` (contents: `*` and `!.gitignore`)
- `packages/game-renderer/src/gallery/main.ts`
- `packages/game-renderer/src/gallery/catalog.ts`, `packages/game-renderer/src/gallery/catalog.test.ts`
- `packages/game-renderer/src/gallery/params.ts`, `packages/game-renderer/src/gallery/params.test.ts`
- `packages/game-renderer/src/gallery/views/types.ts`
- `packages/game-renderer/src/gallery/views/grid.ts`
- Views are registered automatically (`import.meta.glob`): later tasks add one file `src/gallery/views/<name>.view.ts` exporting `export const view: GalleryView` (`chefs-anim`, `level`, `fx`, `overlays`); presets are written with `preset(view, name, params, size?)` from `./preset`.
- `packages/game-renderer/tsconfig.gallery.json` (DOM lib, includes `src/gallery`)
- `packages/game-renderer/tsconfig.json` (modify: it stays without DOM and excludes `src/gallery`; `tsconfig.gallery.json` adds the DOM lib for `src/gallery`, which uses `document`; the `typecheck` script runs both; `capture.mjs` picks a free port in 5181–5199. `gallery/vite.config.ts` and `gallery/capture.mjs` stay outside `include`: Vite and Node load them directly)

**Interfaces:**
- Consumes: the kit, registry, `ALL_MODEL_KEYS`, `parseModelKey`, `INGREDIENT_LOOKS`, `fitGameCamera`, `pixelsPerTile`, `createLightingRig`, `RENDER_SETTINGS` and `QUALITY_PRESETS`.
- Produces:
  ```ts
  // src/gallery/params.ts
  export interface GalleryParams { view: string; family: ModelFamily | "all"; looks: readonly IngredientLook[] | "all"; keys: readonly ModelKey[] | null;
    theme: LevelTheme; quality: QualityLevel; px: number | null; t: number; onCounter: boolean; level: LevelTheme | null }
  export function parseGalleryParams(search: string): GalleryParams;   // defaults: view "grid", family "all", looks "all", theme "starter-kitchen", quality "high", px null (fit), t 0, onCounter false
  export function formatGalleryParams(p: Partial<GalleryParams>): string;
  // src/gallery/catalog.ts
  export interface CatalogCell { key: ModelKey; label: string; col: number; row: number }
  export function catalog(params: GalleryParams): readonly CatalogCell[];   // ingredients: one row per ingredient, one column per look
  // src/gallery/views/types.ts
  export interface GalleryContext { kit: RendererKit; scene: Scene; camera: OrthographicCamera; params: GalleryParams; addLabel(text: string, world: Vector3): void }
  export interface GalleryPreset { name: string; params: string /* query string */; width: number; height: number }
  export interface GalleryView { name: string; presets: readonly GalleryPreset[]; build(ctx: GalleryContext): Promise<Box3> /* content bounds */ }
  // src/gallery/views/<name>.view.ts: each exports `export const view: GalleryView`, collected with import.meta.glob
  ```

**Behaviour:**
1. `vite.config.ts` (default export, allowed for config files) sets `root` to the package directory, `server.port` to 5180 and `strictPort` to true. Open the gallery at `http://localhost:5180/gallery/`. Start it with `pnpm --filter @kc/game-renderer exec vite --config gallery/vite.config.ts`. `index.html` loads `/src/gallery/main.ts` and has a control panel `<div id="panel">` and a label layer `<div id="labels">`.
2. `main.ts`:
   - creates a `WebGLRenderer({ antialias: true })` with `RENDER_SETTINGS` and `shadowMap.enabled` taken from the quality, and a `createRendererKit({ quality })`;
   - builds a `Scene` with `createLightingRig(kit, theme)`, its background and fog;
   - runs the selected view's `build`;
   - calls `fitGameCamera` on the returned bounds. When `px` is set, it instead sets `camera.zoom` so that `pixelsPerTile === px`, to judge readability at the real on-screen size;
   - calls `rig.fitShadow(bounds)`;
   - steps `kit.update(1/60, camera)` until `t` seconds have passed (deterministic, frozen time), renders once, then sets `window.__galleryReady = true` and `window.__galleryPresets = GALLERY_VIEWS.flatMap(v => v.presets)`;
   - with no `t` parameter it animates continuously.
   - The control panel edits `GalleryParams` (view, family, looks checkboxes, theme, quality, px slider 30–120, on-counter toggle) and reloads with the new query string.
   - Labels are HTML elements placed by projecting each cell's world position. This is a dev page, so HTML labels are fine.
3. The grid view lays cells out on a neutral floor (a plain plane in `THEMES[theme].floorA`) at 1.4-unit spacing, and labels each with its key.
   - With `onCounter`, every model is placed on a `station:counter` (theme variant) at its `anchors.top`. This is the real-context readability check.
   - Grid view presets (canvas 1600 × 900, `t=0`):
     - `ingredients-raw`, `ingredients-chopped`, `ingredients-cooked`, `ingredients-burnt` (`px=90`);
     - `ingredients-real-scale` (all looks, on counter, `px=50`, starter);
     - `ingredients-night-market` and `ingredients-floating` (on counter, `px=50`, that theme);
     - `chefs` (`px=90`);
     - `cookware` (cookware, containers and items, `px=90`);
     - `dishes` (`px=90`) and `dishes-real-scale` (`px=50`, on counter);
     - `stations-starter-kitchen`, `stations-night-market`, `stations-floating-restaurant`, `stations-test-kitchen` (stations and tiles, `px=70`).
4. `capture.mjs` (plain Node ESM):
   - starts Vite programmatically (`createServer({ configFile: <path to gallery/vite.config.ts> })`);
   - launches `chromium` with args `["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]` and reads `window.__galleryPresets` from `/gallery/`;
   - for each preset name given on the command line (or `all`), opens a page at the preset size, waits for `__galleryReady` (60 s timeout) and saves `gallery/shots/<name>.png`;
   - records browser console messages of type `error` or `warning`, excluding Chromium's `GL Driver Message … GPU stall due to ReadPixels`, prints them, and exits with code 1 if there are any;
   - exits 1 on an unknown preset name.

**Tests:**
- `parseGalleryParams("?view=grid&family=ingredient&looks=raw,burnt&px=50&theme=night-market")` gives the matching object; unknown values fall back to the defaults; `formatGalleryParams(parseGalleryParams(q))` round-trips.
- `catalog` with family `ingredient` and looks `all` gives 59 cells, with egg on one row and five columns.
- `catalog` with family `station` gives 11 cells.
- Every preset name across `GALLERY_VIEWS` is unique.

**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/gallery` passes, `pnpm typecheck` and `pnpm lint` are clean, and `node packages/game-renderer/gallery/capture.mjs ingredients-raw stations-starter-kitchen chefs` exits 0 and writes three PNGs that show labelled blockouts under the game camera. (Verified in a spike: headless Chromium with SwiftShader renders three r187 WebGL2 with PCF shadows, and Playwright screenshots it.)

### Task 6: Chef models
**Difficulty:** hard. The characters carry the game's identity: they need a strong silhouette at 55° from above, six distinct faces and hats, and a bone hierarchy that the rig in Task 7 can animate without re-modelling.
**Milestone:** 4.8, 6.1
**Depends on:** Tasks 3, 5.
**Files:**
- `packages/game-renderer/src/chefs/parts.ts`
- `packages/game-renderer/src/chefs/hats.ts`
- `packages/game-renderer/src/chefs/faces.ts`
- `packages/game-renderer/src/chefs/chef-model.ts`, `packages/game-renderer/src/chefs/chef-model.test.ts`
- `packages/game-renderer/src/chefs/register.ts`
- `packages/game-renderer/src/chefs/index.ts`
- `packages/game-renderer/src/builtins.ts` (append `registerChefs`)
- `packages/game-renderer/src/index.ts` (append: `export * from "./chefs/index.js";`)

**Interfaces:**
- Consumes: `CHEF_STYLES`, `SLOT_COLOR_HEX`, `PALETTE`, `bakeParts`, the materials, `setModelMeta`.
- Produces:
  ```ts
  export type ChefBone = "body" | "head" | "armL" | "armR" | "legL" | "legR" | "handL" | "handR" | "carry";
  export type ChefTool = "knife" | "ladle" | "brush";
  export interface ChefModel {
    readonly chefId: ChefId; readonly root: Group; readonly yaw: Group;   // root → yaw → bones
    readonly bones: Readonly<Record<ChefBone, Object3D>>;
    readonly eyes: Mesh;                                  // separate mesh so it can blink (scale.y)
    readonly ring: Mesh;
    readonly tools: Readonly<Record<ChefTool, Mesh>>;     // parented to handR, hidden by default
    setRing(slot: SlotIndex | null, connected: boolean): void;
  }
  export function buildChefModel(kit: RendererKit, chefId: ChefId): ChefModel;
  export function registerChefs(registry: ModelRegistry): void;   // "chef:<id>" → buildChefModel(...).root, mode "fresh"
  ```

**Behaviour:**
1. Hierarchy: `root` (at the feet; the caller positions it) → `yaw` (rotation y) → `body` (pivot at the hips, y 0.22). `body` contains the torso mesh, `head` (pivot at the neck, y 0.62 above the floor), `armL` and `armR` (shoulder pivots at x ±0.22, y 0.56, Euler order "YXZ"), and `carry` (local position (0, 0.5, 0.46) relative to the floor, expressed in body space). `legL` and `legR` (hip pivots at x ±0.09, y 0.22) are children of `yaw`, not `body`, so body bob does not move the feet. `handL` and `handR` sit at the end of each arm.
2. The parts are baked into **one geometry per bone** with vertex colours, using `materials.matte`. That gives seven meshes per chef (`body`, `head`, `eyes`, `armL`, `armR`, `legL`, `legR`) plus the ring and the active tool. Geometry ids are `chef:<id>:<bone>`. The `legL` and `legR` geometries are shared by all chefs (`chef:legs`). Measurements, in floor space at rest:
   - **legs:** capsule radius 0.065, straight 0.08 (y 0.04–0.25), trousers `PALETTE.ink` lightened 20%; shoe rounded box 0.11 × 0.07 × 0.16 (radius 0.03) at y 0–0.07, z +0.02, `PALETTE.ink`.
   - **torso:** capsule radius 0.22, straight 0.06, centre y 0.43 (spans y 0.18–0.68), uniform colour; apron: an open cylinder of radius 0.228, height 0.3, `thetaLength` 140° centred on +z, spanning y 0.24–0.54, `PALETTE.white`; apron bib: rounded box 0.18 × 0.14 × 0.02 at y 0.6, z 0.2; pocket: rounded box 0.1 × 0.06 × 0.015 at y 0.34, z 0.235, `PALETTE.cream`; two buttons: spheres of radius 0.015 in `accent` at y 0.62/0.56, x 0.13.
   - **head:** sphere radius 0.25 scaled y 0.92, centre y 0.86 (top 1.09), `skin`; ears: spheres of radius 0.05 at x ±0.24, y 0.85.
   - **arms:** capsule radius 0.055, straight 0.12, hanging from the shoulder (sleeve in the uniform colour for the upper 60%, `skin` below, via `gradient`); hand: sphere radius 0.07, `skin`, at 0.22 below the shoulder.
   - **ring:** flat torus radius 0.38, tube 0.025, at y 0.01 with `materials.unlit`. There are five cached ring geometries (the four slot colours and grey `PALETTE.ash` for disconnected); `setRing` swaps the geometry and `null` hides the ring.
3. Hats (`hats.ts`, baked into the head geometry, all with their top at y ≤ 1.38):
   - tomato: tall classic toque, a cylinder of radius 0.16 and height 0.2 from y 1.02, plus a puff of 4 spheres of radius 0.12 clustered at y 1.24 (top ≈ 1.36), white;
   - basil: short puffy hat, a band (cylinder radius 0.2, height 0.06, y 1.0) plus 5 spheres of radius 0.1 squashed y 0.7 (top ≈ 1.2), white;
   - blueberry: bandana, a torus of radius 0.245 and tube 0.035 around the head at y 0.98 in `hat`, a knot of two spheres (radius 0.04) at the back, and two tails (extruded triangles 0.1 long) hanging back;
   - mango: beret, a sphere of radius 0.24 scaled y 0.3, tilted 15° on z, at y 1.06, with a stalk nub (cylinder 0.02 × 0.04), in `hat`;
   - taro: tall hat with a leaf, a cylinder of radius 0.14 and height 0.24 plus a puff of 3 spheres (top ≈ 1.36), and a leaf (extruded pointed ellipse 0.14 × 0.07, depth 0.01) in `accent` sticking up at 30° from the front-left;
   - peach: headband, a torus of radius 0.25 and tube 0.035 at y 0.95 in `hat`, with a bow (two flattened spheres) at the right side.
4. Faces (`faces.ts`, the eyes mesh, on the head's +z side at y 0.86–0.9, every part in `PALETTE.ink` unless stated):
   - tomato: round eyes, spheres of radius 0.035 at x ±0.08, with white highlight dots of radius 0.01;
   - basil: sleepy eyes, horizontal capsules of radius 0.018 and straight 0.04;
   - blueberry: big smile, a torus arc (radius 0.07, tube 0.015, arc π) below the eyes, plus round eyes;
   - mango: freckles, three dots of radius 0.01 in `accent` on each cheek, plus round eyes;
   - taro: glasses, two torus rings (radius 0.055, tube 0.012) and a bridge capsule, in `accent` darkened 40%, plus round eyes;
   - peach: happy closed eyes (torus arcs, arc π, upside down), plus rosy cheeks (two flattened spheres of radius 0.04 in `accent`).
   - Mouths (tomato, basil, mango, taro, peach) are a small torus arc of radius 0.035 with tube 0.01, in the head geometry.
5. Tools are hidden meshes parented to `handR`:
   - knife: blade extruded from an outline 0.2 × 0.05, `PALETTE.steel`, plus handle `PALETTE.woodDark`;
   - ladle: tube handle plus a hemisphere bowl, `PALETTE.steel`;
   - brush: rounded box handle plus bristles, `PALETTE.cream`.
6. `castShadow` is true on every body mesh and false on the ring.
7. Meta: family `chef`, footprint `[0.4, 0.4]`, anchors `{}`.

**Tests:**
- For each of the 6 chefs: `createSync("chef:<id>")` (or `buildChefModel`) has a bounding box with half-extents ≤ 0.42 in x and z (ring included), min y within 0.005 of 0, and max y ≤ 1.4; it has at most 9 draw calls and at most 4,000 triangles.
- Each chef has the bones `body`, `head`, `armL`, `armR`, `legL`, `legR`, `handL`, `handR` and `carry`.
- The `carry` world position at rest is at y 0.5 ± 0.03 and z 0.46 ± 0.03. (**As built, Milestone 6:** the joint is `[0, DIMENSIONS.carryHeight, 0.54]`, i.e. y 0.64, z 0.54; a test pins that a carried plate, pot or carrot has its lowest point at or above the counter top.)
- The six chefs' head geometries are pairwise different objects; their `legL` geometry is the same object.
- Building all six chefs twice creates no new materials.
- `setRing(2, true)` gives the ring a different geometry than `setRing(0, true)`; `setRing(null, true)` hides it; `setRing(1, false)` uses the grey geometry.
- `meanLuminance` of the head mesh differs between chefs whose `skin` differs.
- The tools start hidden.

**Look checks** (preset `chefs`): each chef reads at a glance from the 55° camera by hat silhouette plus uniform colour; the face is visible; nothing looks like a plain capsule; the head is clearly bigger than the torso; the apron is visible from the front.
**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/chefs` passes, `pnpm typecheck` and `pnpm lint` are clean, `node packages/game-renderer/gallery/capture.mjs chefs` exits 0, and the look checks are recorded in the commit body.

### Task 7: Chef animation rig
**Difficulty:** hard. Layered procedural animation (locomotion, activity, gesture, carry) with smooth blending, distance-driven stride, and deterministic, testable poses.
**Milestone:** 4.8 (carry pose for 4.9), 6.2
**Depends on:** Task 6.
**Files:**
- `packages/game-renderer/src/animation/poses.ts`
- `packages/game-renderer/src/animation/chef-rig.ts`, `packages/game-renderer/src/animation/chef-rig.test.ts`
- `packages/game-renderer/src/animation/index.ts`
- `packages/game-renderer/src/chefs/register.ts` (change: `chef:<id>` now returns `createChef(kit, id).root`)
- `packages/game-renderer/src/gallery/views/chefs-anim.view.ts` (`export const view: GalleryView`, registered automatically)
- `packages/game-renderer/src/index.ts` (append: `export * from "./animation/index.js";`)

**Interfaces:**
- Consumes: `buildChefModel`, `ChefModel` and `ChefBone` (Task 6).
- Produces: the Public API chef section (`ChefLocomotion`, `ChefActivity`, `ChefGesture`, `ChefAnimEvent`, `ChefDriveInput`, `ChefRig`, `createChef`, `getChefRig`, `yawFromGridDirection`), plus `GESTURE_DURATIONS: Readonly<Record<ChefGesture, number>>` and `POSES` (data used by the tests).

**Behaviour:**
1. **Locomotion** (chosen every update):
   - `dashing` → `dash`;
   - else `speed < 0.15` → `idle`;
   - else `speed < 2.6` → `walk`;
   - else `run`.
   - The game has a single move speed (4.2 units/s), so normal movement shows `run`, and `walk` appears while accelerating, sliding along walls or being pushed.
2. **Phase:** the gait phase advances by `distance / stride`, where `distance = speed · dt`, the stride is 0.7 for walk and 1.1 for run, and one cycle is two steps. A `footstep` event fires each time the phase crosses 0.25 (foot `L`) or 0.75 (foot `R`) while walking or running.
3. **Pose targets** (angles in degrees; pitch is rotation about x: a NEGATIVE angle swings a limb (arm or leg) forward, a positive angle tilts the body or head forward):

   | Layer | Legs (hip pitch) | Arms (shoulder pitch) | Body |
   |---|---|---|---|
   | idle | 0 | ±3 sway at 0.8 Hz | bob y = 0.02·sin(2π·1.6t); head roll ±2° at 0.5 Hz |
   | walk | ±28·sin(2π·phase) | ∓22 (counter-swing) | bob 0.035·|sin(2π·phase)|; roll ±4°; lean 4° |
   | run | ±40 | ∓35, elbows bent (shoulder yaw ±8) | bob 0.05; roll ±6°; lean 10° |
   | dash | +35 (tucked back) | +50 back | lean 18°; scale (0.88, 0.9, 1.25) for the dash, then elastic recovery over 0.12 s |
   | carry (upper override) | — | both -100 (Milestone 6; was -75), yaw inward 12°, ±4° bob only | — |
   | chop (activity) | idle legs | R: -100 ↔ -40 at 4 Hz with the knife shown; L: -60 steady | bob 0.01 synced; `chopHit` when R reaches -40 |
   | cook | idle legs | R: -70 with a circular stir (yaw ±15° and pitch ±10°, 90° out of phase, 2 Hz), ladle shown | — |
   | wash | idle legs | both -55, alternating ±12° at 5 Hz, brush shown | lean 8° |
   | spray | idle legs | both -80 locked, ±2° jitter at 12 Hz | lean -4° (recoil) |

4. **Gestures** (upper body, override the activity and carry layers, then blend back). Durations in `GESTURE_DURATIONS`:
   - `pickUp` 0.28 s: body pitch forward 20° and arms reaching -60°, ending in the carry pose;
   - `putDown` 0.24 s: the reverse;
   - `throw` 0.32 s: R arm winds back to +60° over 0–0.12 s, then flings to -110° over 0.12–0.2 s, firing `throwRelease` at 0.16 s, then returns;
   - `serve` 0.35 s: both arms push to -90°, body lean 10°, hop 0.06;
   - `catch` 0.2 s: arms snap to carry, body recoils back 6°.
5. **Blending:** each bone angle eases towards its target as `angle += (target - angle) · (1 - exp(-14 · dt))`. Gestures use their own normalised time with ease-in-out. Priority: gesture > activity > carry > locomotion arms. Legs always follow locomotion, except under an activity while `idle`.
6. **Blinks:** every 3.2 s ± 1.2 s (`createPrng(seed = chef index)`), the eyes' `scale.y` goes to 0.1 for 0.12 s.
7. **Disconnected** (`connected: false`): idle with the head pitched down 20°, the grey ring, no events.
8. `setFacing` sets a target yaw. Each update turns `yaw.rotation.y` towards it by the shortest angle at up to 18 rad/s; `immediate` snaps.
9. `attach` parents the item to `bones.carry` with position and rotation at identity and scales the item by `DIMENSIONS.carryScale` (as built, Milestone 6: 0.85 for containers and cookware, `carryScaleIngredient` 1.2 for ingredients, an absolute value); `detach` resets the item's scale to 1 (never scale `bones.carry` itself). It also detaches the previous item (`removeFromParent`).
10. `getChefRig` uses a module `WeakMap<Object3D, ChefRig>`. `dispose` hides the tools, detaches any carried item without disposing it, and removes `root` from its parent.
11. The gallery view `chefs-anim` shows two chefs (tomato and taro) in a grid of 12 poses frozen at `t`: idle, walk, run, dash, carry while walking, chop, cook, wash, spray, throw at 0.15 s, serve at 0.2 s, pickUp at 0.15 s. Presets: `chefs-anim` (t = 0.3) and `chefs-anim-late` (t = 0.9).

**Tests:** (the rig driven with dt = 1/60)
- 2 s idle: `root.position` stays unchanged, the leg pitch stays within ±1°, and the body bob amplitude is 0.02 ± 0.005.
- Speed 4.2 for 2 s: locomotion `run`, leg pitch peak 40 ± 4°, and `footstep` events alternating L/R at about 4.2/1.1·2 ≈ 7.6 per second (±1).
- Speed 2.0: `walk`, leg peak 28 ± 4°.
- Doubling the speed doubles the number of footsteps over the same time (stride stays constant).
- During dashing, body `scale.z > 1.15`; 0.3 s after dashing ends, it is within 0.02 of 1.
- `carrying: true` while running: both shoulder pitches within 10° of -75° after 0.3 s.
- `activity: "chop"` for 1 s: about 4 `chopHit` events (±1), and the knife is visible; after switching to `none`, the knife is hidden.
- `play("throw")`: exactly one `throwRelease` at 0.16 ± 0.02 s, and `gesture === null` after 0.32 s + blend.
- `play("serve")` during `chop`: the R shoulder follows the serve target, not the chop.
- `setFacing(Math.PI)` from 0: within 0.05 rad after 0.25 s; `immediate` sets it the same frame.
- `attach(a)` then `attach(b)` returns `a` with `a.parent === null`.
- `getChefRig(registry.createSync("chef:basil"))` is not null.
- `connected: false` gives the grey ring and no footstep events while speed > 0.

**Look checks** (presets `chefs-anim` and `chefs-anim-late`): the poses read clearly; arms don't go through the body; the carry pose looks like holding a tray in front; the chop arm is high on the up frame; nothing stretches except the dash.
**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/animation packages/game-renderer/src/chefs` passes, `pnpm typecheck` and `pnpm lint` are clean, `node packages/game-renderer/gallery/capture.mjs chefs-anim chefs-anim-late` exits 0, and the look checks are recorded.

### Task 8: Ingredients, produce (carrot, cucumber, onion, lettuce, herbs, potato)
**Difficulty:** medium. Six similar generators that follow a fixed recipe; the design is given below.
**Milestone:** 4.8 (carrot, onion), 5.9, 6.1
**Depends on:** Tasks 3, 5.
**Files:**
- `packages/game-renderer/src/ingredients/produce/carrot.ts`, `cucumber.ts`, `onion.ts`, `lettuce.ts`, `herbs.ts`, `potato.ts`
- `packages/game-renderer/src/ingredients/produce/register.ts`
- `packages/game-renderer/src/ingredients/produce/produce.test.ts`
- `packages/game-renderer/src/builtins.ts` (append `registerProduce`)

**Interfaces:**
- Consumes: `FOOD`, `PIECE_LAYOUTS`, `bakeParts`, `deform`, `createPrng`; `ingredientModel`, `burntModel`, `pieces`, `softCoin` and `registerIngredient` from `src/ingredients/common.ts` (Task 3); `expectIngredientFamily`.
- Produces: `registerProduce(registry: ModelRegistry): void` in `ingredients/produce/register.ts`. Helpers this family needs beyond `common.ts` live in `ingredients/produce/`; `common.ts` is not edited.

**Behaviour.** Every look:
- has its origin at the bottom centre, fits half-extents 0.25 × 0.25 and height ≤ 0.4;
- has its longest axis along x;
- uses one baked mesh (`matte` for raw and chopped, `glossy` for cooked);
- has `layer: "topping"` unless stated;
- has `burnt` = `burntModel` of the source look named in its entry.

Readability rules:
- raw = whole, one dominant colour block;
- chopped = 3+ separate pieces, flatter, showing the lighter flesh colour on cut faces;
- cooked = clearly darker or warmer and glossy, or reshaped.

1. **carrot**
   - raw: a lathe with profile `(0,0) (0.07,0.02) (0.095,0.08) (0.085,0.2) (0.06,0.3) (0.025,0.37) (0,0.38)` and 14 segments, laid along x, raised so its bottom is at y 0; `gradient` from `raw` (thick end) to `tip`; three groove rings (torus tube 0.006, `groove`) at 30/50/70% of the length; three leaf capsules (radius 0.022, straight 0.11, `leaf`) fanned ±25° out of the thick end and tilted up 20°. Total length ≈ 0.49.
   - chopped: `fan5` of `softCoin(0.07, 0.04)` with the side in `raw` and `capColor` `flesh`, plus a core disc (radius 0.03, `core`) on top; tilts of 10–25° from the layout yaw. Height ≤ 0.08. 5 pieces.
   - cooked (boil): the same coins scaled y 0.85, side `cooked`, cap `cookedFlesh`, glossy.
   - burnt: from cooked.
2. **cucumber**
   - raw: a capsule (radius 0.08, straight 0.3) along x; vertex colours `stripe` wherever `cos(4θ) > 0.6` around the axis, else `raw`; six bump spheres (radius 0.012, `bump`); a stem nub (cylinder 0.02 × 0.02, `stem`) at one end. Height 0.16.
   - chopped: `fan6` of cylinders (radius 0.075, height 0.03, side `raw`, `capColor` `flesh`) with a seed ring (torus radius 0.035, tube 0.006, `seeds`) raised 0.002 on top. 6 pieces.
   - burnt: from raw.
3. **onion** (red onion, upright)
   - raw: a lathe teardrop `(0,0) (0.1,0.03) (0.15,0.1) (0.14,0.18) (0.08,0.26) (0.02,0.31) (0,0.32)`; colour `streak` where `cos(6φ) > 0.5`, else `raw`; a tip cone (radius 0.02, height 0.06, `tip`); a root tuft of 5 tiny capsules (`root`) at the bottom, with the body raised so the tuft rests on y 0. Height ≤ 0.38.
   - chopped: six half-ring arcs lying flat (torus radius 0.07–0.11, tube 0.018, arc π) coloured `raw` on the outer half of the tube and `flesh` on the inner half, plus 4 dice (rounded box 0.04, `flesh`), on `fan6`. Height ≤ 0.06. 10 pieces.
   - burnt: from raw.
4. **lettuce**
   - raw: six cupped leaves, each a sphere patch (radius 0.17, `phiLength` 1.6, `thetaLength` 1.9) rotated in 60° steps and pushed out 0.03, with a wavy rim (`deform`: y += 0.015·sin(12φ) where the vertex is within 0.04 of the rim); `gradient` from `inner` to `raw` upward; an inner core sphere (radius 0.1, `inner`). Footprint ≈ 0.42, height ≈ 0.3.
   - chopped: seven shreds, each an extruded wavy strip 0.12 × 0.06 (depth 0.012) bent by `deform` (y += 0.02·sin(x·30)), alternating `raw`, `inner` and `rib`, on `pile6` plus one on top. 7 pieces.
   - burnt: from raw.
5. **herbs**
   - raw: five stem tubes (radius 0.008, 0.3 long, slightly curved, `stem`) bundled at one end with a twine torus (radius 0.03, tube 0.008, `twine`); each stem carries three leaves extruded from a pointed ellipse (0.08 × 0.045, depth 0.008, `raw`) tilted 30–50°. Lies along x, height ≤ 0.16. The silhouette is a fan of leaves with a red tie, unlike lettuce's ball.
   - chopped: a low mound (sphere radius 0.12 scaled y 0.25, `mound`) with `scatter14` leaf flecks (pointed ellipse 0.04, alternating `raw` and `fleck`) on its surface. Height ≤ 0.08. 15 pieces.
   - burnt: from raw.
6. **potato**
   - raw: a sphere (radius 0.16, 16 × 12) scaled (1.25, 0.8, 1.0); `deform` adds three low-frequency sine lobes (amplitude 0.015, `createPrng(11)` phases); vertex colours mix `raw` and `mottle` by `createPrng(12)` value noise; five eye dots (radius 0.012, `eye`) half sunken. Footprint ≈ 0.4 × 0.32, height ≈ 0.26.
   - chopped: `pile6` of cubes, each a rounded box 0.09 (radius 0.015, `flesh`) with a skin plate (0.09 × 0.012 × 0.09, `raw`) on one face. Height ≤ 0.18. 6 pieces.
   - cooked (boil): the same cubes scaled 0.95 with radius 0.03 (softer), `cooked` with `cookedSkin` plates, glossy.
   - burnt: from cooked.

**Tests:**
- `expectIngredientFamily(kit, id)` passes for each of the six ids.
- The raw carrot's x extent is ≥ 0.44; the chopped carrot has 5 pieces and height ≤ 0.08.
- Cooked carrot `meanLuminance` < chopped carrot `meanLuminance`.
- The potato raw geometry is identical (same vertex positions) across two fresh kits (determinism).
- Onion raw and herbs raw stay within the budget.
- No `0x` colour literal appears in `src/ingredients/produce/**` (read the files with `fs` in the test).

**Look checks** (presets `ingredients-raw`, `ingredients-chopped`, `ingredients-cooked`, `ingredients-burnt`, `ingredients-real-scale`, `ingredients-floating`):
- At 50 px per tile on a counter, each produce item is recognisable: the carrot by its orange cone and green leaves, the cucumber by its long dark-green body, the onion by its purple teardrop, the lettuce by its pale green ball, the herbs by the green fan with a red tie, the potato by its brown lump.
- Chopped clearly reads as "pieces" and cooked as "darker and shinier".
- Burnt is black with smoke.

**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/ingredients/produce` passes, `pnpm typecheck` and `pnpm lint` are clean, the presets above are captured, and the look checks are recorded.

### Task 9: Ingredients, proteins and egg (pork, beef, chicken, shrimp, egg, soup-bones)
**Difficulty:** medium. Same recipe as Task 8, with two special looks: the egg's two cooked methods, and broth as a liquid layer.
**Milestone:** 4.8 (egg), 5.9, 6.1
**Depends on:** Tasks 3, 5.
**Files:**
- `packages/game-renderer/src/ingredients/proteins/pork.ts`, `beef.ts`, `chicken.ts`, `shrimp.ts`, `egg.ts`, `soup-bones.ts`
- `packages/game-renderer/src/ingredients/proteins/register.ts`
- `packages/game-renderer/src/ingredients/proteins/proteins.test.ts`
- `packages/game-renderer/src/builtins.ts` (append `registerProteins`)

**Interfaces:**
- Consumes: `ingredients/common.ts` (Task 3) and the same items as Task 8.
- Produces: `registerProteins(registry: ModelRegistry): void`.

**Behaviour** (the same global rules as Task 8):
1. **pork**
   - raw: slab, a rounded box 0.36 × 0.09 × 0.26 (radius 0.035, `raw`); a fat cap capsule (radius 0.035, straight 0.3, `fat`) along the back long edge; two marbling capsules (radius 0.006, `marbling`) on top. Height ≈ 0.1.
   - chopped: `fan4` of slices, each a rounded box 0.2 × 0.03 × 0.12 (radius 0.012, `raw`) with a fat-edge capsule (radius 0.015, `fat`) along one long side, overlapping like shingles (each next slice +0.01 y). Height ≤ 0.08. 4 pieces.
   - cooked (grill): the same slices in `cooked` with `cookedFat` edges, plus two diagonal grill bars per slice (rounded box 0.012 × 0.004 × 0.12, `grillMark`, raised 0.002), glossy.
   - burnt: from cooked.
2. **beef**
   - raw: steak extruded from a kidney outline (≈ 0.36 × 0.26; 12 points given by `r(θ) = 0.15 + 0.03·cos(2θ) - 0.02·sin(θ)`, x scaled 1.2), depth 0.08, bevel 0.015; vertex colour `rim` within 0.02 of the outline edge, else `raw`; four short wavy marbling tubes (radius 0.006, `marbling`) on the top surface. Height ≈ 0.1.
   - chopped: five pho-thin slices, each extruded from an oval 0.18 × 0.1 (depth 0.015), `slice` with `sliceEdge` at the rim, fanned as shingles (offset 0.05 in x and 0.01 in y). Height ≤ 0.07. 5 pieces.
   - burnt: from raw.
3. **chicken**
   - raw: drumstick. Meat is a lathe `(0,0) (0.11,0.04) (0.12,0.12) (0.07,0.22) (0.035,0.26)` (`raw`) laid along x; the bone is a cylinder (radius 0.022, length 0.14, `bone`) plus two knob spheres (radius 0.035, `bone`). Length ≈ 0.44, height ≈ 0.24.
   - chopped: `pile6` of nuggets, each an icosahedron (radius 0.055, detail 1) scaled (1.2, 0.8, 1.0), `raw`, with a thin `streak` plate on one side. These irregular chunks deliberately differ from the potato's cubes. 6 pieces.
   - cooked (boil): nuggets scaled 0.92 in `cooked`, glossy.
   - burnt: from cooked.
4. **shrimp**
   - raw: the body is a tube along a C-curve (CatmullRom through 6 points on a 260° arc of radius 0.1 in the xz plane), radius 0.045 tapering to `radiusEnd` 0.015, 24 × 8; band colour `band` every 1/6 of the length, else `raw`. The tail is two flattened extruded triangles (`band`); the head is a sphere of radius 0.045 with two antenna tubes (radius 0.004, length 0.12, `antenna`) and two ink eye dots. Lies flat, height ≈ 0.1.
   - cooked (steam): the same geometry recoloured, body `cooked` with `cookedStripe` bands and `cookedTail`, glossy. Grey-pink to bright orange is the strongest state change in the game.
   - burnt: from cooked.
5. **egg** (exempt pair: `["cooked", "cooked:boil"]`)
   - raw: the lathe egg profile `(0,0) (0.07,0.01) (0.1,0.05) (0.105,0.1) (0.09,0.16) (0.055,0.205) (0,0.22)` scaled 1.3 (height ≈ 0.29), 16 segments, upright, `raw`, with four speckles (`speckle`). 1 piece.
   - cooked:fry: the white is extruded from a 12-point wobbly outline (radius 0.17–0.21, `createPrng(21)`), depth 0.02, bevel 0.01, `white`, with `crisp` within 0.02 of the edge; the yolk is a sphere of radius 0.07 scaled y 0.6 (`yolk`) offset (0.02, ·, -0.01). Glossy, footprint ≈ 0.42, height ≈ 0.07. Flat and wide versus the tall raw egg.
   - cooked:boil: two halves, each an ellipsoid half (sphere scaled (0.1, 0.07, 0.13), lower half, `boiledWhite`) with a yolk disc (cylinder radius 0.045, height 0.012) plus a dome cap (`boiledYolk`) on the cut face, side by side, rotated 20°. Glossy. 2 pieces.
   - cooked: the same factory as `cooked:boil` (the fallback look for an unknown method).
   - burnt: from `cooked:fry`.
6. **soup-bones**
   - raw: two bones crossed at 35°. Each is a capsule shaft (radius 0.03, straight 0.28) plus four knob spheres (radius 0.05, two at each end offset ±0.035) in `raw`, with marrow discs (`marrow`) on the shaft ends. The upper bone rests on the lower one. Footprint ≈ 0.44, height ≈ 0.14. 1 piece (one object).
   - cooked (broth): **layer `liquid`**. A puddle lathe `(0,0) (0.2,0) (0.2,0.03) (0.17,0.048) (0,0.05)`, 24 segments, `broth`, with six fat dots (flattened spheres of radius 0.015, `fat`). Uses `materials.liquid`.
   - burnt: from raw (charred bones).

**Tests:**
- `expectIngredientFamily` passes for all six (with the egg's exempt pair).
- `meta.layer` is `liquid` for soup-bones cooked and `topping` for the others.
- Egg `cooked:fry` is wider (x extent ≥ 0.36) and lower (height ≤ 0.1) than egg raw (height ≥ 0.26).
- `create("ingredient:egg:cooked:grill")` falls back to the `cooked` look.
- Shrimp cooked `meanLuminance` differs from raw by ≥ 15%.
- Chicken chopped and potato chopped (when Task 8 is merged; otherwise skip with `it.skipIf(!registry.has(...))`) have different signatures.

**Look checks** (presets as in Task 8 plus `ingredients-night-market`):
- The pork slab with its white fat edge reads as meat; the beef is a deep red steak with marbling; the drumstick silhouette is obvious; the shrimp is a curled C, grey-pink raw and orange when cooked.
- The fried egg (flat white with a yellow dome) is unmistakable next to the boiled halves.
- The broth puddle is amber.

**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/ingredients/proteins` passes, `pnpm typecheck` and `pnpm lint` are clean, the presets are captured, and the look checks are recorded.

### Task 10: Ingredients, pantry, grains and noodles (bread, rice, rice-noodles, wheat-noodles, rice-paper, curry-block)
**Difficulty:** medium. Same recipe; the challenge is telling apart several near-white items (rice, rice noodles, rice paper, egg) by silhouette.
**Milestone:** 4.8 (rice), 5.9, 6.1
**Depends on:** Tasks 3, 5.
**Files:**
- `packages/game-renderer/src/ingredients/pantry/bread.ts`, `rice.ts`, `rice-noodles.ts`, `wheat-noodles.ts`, `rice-paper.ts`, `curry-block.ts`, `noodle-nest.ts`
- `packages/game-renderer/src/ingredients/pantry/register.ts`
- `packages/game-renderer/src/ingredients/pantry/pantry.test.ts`
- `packages/game-renderer/src/builtins.ts` (append `registerPantry`)

**Interfaces:**
- Consumes: `ingredients/common.ts` (Task 3).
- Produces: `registerPantry(registry: ModelRegistry): void`, and `noodleNest(options: { color: ColorValue; radius: number; tube: number; waves: number; seed: number }): PartSpec[]` (reused by Task 13).

**Behaviour:**
1. **bread** (baguette)
   - raw: a capsule (radius 0.07, straight 0.34) along x, scaled y 0.8 (length 0.48, height ≈ 0.11); `gradient` on y from `rawUnder` to `raw`; three diagonal slashes (capsules radius 0.012, straight 0.09, `slash`) lying in the top surface at 35° yaw.
   - cooked (grill): scaled 1.02, `gradient` from `cookedUnder` to `cooked`, slashes in `raw`, and four grill stripes (rounded box 0.012 × 0.004 × 0.16, `grillMark`) across the top at x = -0.15, -0.05, 0.05 and 0.15, rotated 15°. Glossy.
   - burnt: from cooked.
2. **rice**
   - raw: a sack. A lathe `(0,0) (0.15,0.01) (0.17,0.08) (0.16,0.2) (0.12,0.26) (0.13,0.29)` in `raw`; a rolled rim (torus radius 0.125, tube 0.02, `rim`) at y 0.28; a tie band (torus radius 0.155, tube 0.015, `band`) at y 0.2; a grain mound (sphere cap radius 0.12, jittered radially by 0.006 with `createPrng(31)`, `grain`) filling the top. Height ≈ 0.33.
   - cooked (boil): **layer `base`**. A mound, the upper half of a sphere (radius 0.17) scaled y 0.65, jittered by 0.008, `cooked`, glossy. Low dome, versus the tall sack.
   - burnt: from cooked.
3. **rice-noodles**
   - raw: a bundle of 14 straight sticks (cylinders radius 0.008, length 0.4, 4 radial segments) in a tight oval cross-section, colours alternating `raw` and `raw` lightened 4%, tied in the middle by a flattened torus (`band`). Lies along x, height ≈ 0.08.
   - cooked (boil): **layer `base`**. `noodleNest({ color: cooked, radius: 0.15, tube: 0.012, waves: 5, seed: 41 })`: six wavy tubes, each following a spiral of radius 0.05–0.15 with a sine wobble of amplitude 0.015 and 5 waves per turn, 40 × 5 segments, stacked into a mound. Glossy. Height ≈ 0.09.
   - burnt: from cooked.
4. **wheat-noodles**
   - raw: an instant-ramen brick. A rounded box 0.3 × 0.08 × 0.24 (radius 0.03, `raw`) with five wavy tubes (radius 0.014, `wave`) along x on top (sine amplitude 0.01, 8 waves).
   - cooked (boil): **layer `base`**. `noodleNest({ color: cooked, radius: 0.17, tube: 0.016, waves: 9, seed: 42 })`. Yellow, wider and kinkier than the white rice-noodle nest. The 0.17 radius is needed: the colour alone changes luminance by only 13%, so the footprint must differ by ≥ 20% from the 0.24-deep brick.
   - burnt: from cooked.
5. **rice-paper**
   - raw: **layer `base`**. A stack of three discs (cylinder radius 0.2, height 0.012, 24 segments, `raw`), offset ±0.015 and rotated 10°. On the top disc, six raised ridges (rounded box 0.36 × 0.003 × 0.006, `ridge`) in two diagonal directions form a diamond cross-hatch, clipped to the disc by scaling each ridge's length to the chord at its offset. Glossy (rice paper has a sheen) but it is the raw look. Its signature still differs because the geometry differs. Footprint ≈ 0.42, height ≈ 0.045. The only ultra-flat wide disc in the game.
   - burnt: from raw.
6. **curry-block**
   - raw: a chocolate-bar-like block. A base rounded box 0.3 × 0.05 × 0.2 (radius 0.012, `base`) under a 2 × 3 grid of raised segments (rounded box 0.09 × 0.035 × 0.085, radius 0.015, `raw`), plus a gold foil corner (rounded box 0.1 × 0.006 × 0.08, `foil`) under one corner. Height ≈ 0.085.
   - cooked (curry sauce): **layer `liquid`**. A puddle lathe like the broth's, coloured `sauce` with `swirl` where `sin(6θ + 18r) > 0.4`. `materials.liquid`.
   - burnt: from raw.

**Tests:**
- `expectIngredientFamily` passes for all six.
- Layers: rice cooked, rice-noodles cooked, wheat-noodles cooked and rice-paper raw are `base`; curry-block cooked is `liquid`.
- The near-white group (rice raw, rice cooked, rice-noodles raw, rice-noodles cooked, rice-paper raw, egg raw when registered) has pairwise bounding-box size vectors differing by ≥ 20% in some axis, so the silhouettes differ even where the colours are close.
- `noodleNest` with the same seed gives identical geometry.
- Bread cooked `meanLuminance` < bread raw.

**Look checks** (presets as in Task 8): the baguette with its slashes reads as bread; grill stripes show on cooked bread; the rice sack is clearly a sack and cooked rice a white dome; rice paper is a flat round sheet with a diamond pattern; the noodle bundle with its red band reads as dry noodles, the nests as cooked noodles; the curry block is a brown segmented bar with gold foil.
**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/ingredients/pantry` passes, `pnpm typecheck` and `pnpm lint` are clean, the presets are captured, and the look checks are recorded.

### Task 11: Cookware, containers and equipment
**Difficulty:** medium. Seven models with anchors and dynamic parts (liquid, stacks) and the presentation helpers built on them.
**Milestone:** 4.8 (pot, pan, plate), 5.9, 6.1
**Depends on:** Tasks 3, 5.
**Files:**
- `packages/game-renderer/src/cookware/pot.ts`, `pan.ts`, `steamer.ts`, `containers.ts`, `extinguisher.ts`, `dirty-stack.ts`
- `packages/game-renderer/src/cookware/liquid.ts`, `packages/game-renderer/src/cookware/liquid.test.ts`
- `packages/game-renderer/src/cookware/stacks.ts`
- `packages/game-renderer/src/cookware/register.ts`
- `packages/game-renderer/src/cookware/cookware.test.ts`
- `packages/game-renderer/src/cookware/index.ts`
- `packages/game-renderer/src/builtins.ts` (append `registerCookware`)
- `packages/game-renderer/src/index.ts` (append: `export * from "./cookware/index.js";`)

**Interfaces:**
- Consumes: `PALETTE`, `bakeParts`, `recolor`, `createPrng`, the materials, `setModelMeta`, `markDynamic`.
- Produces: the Public API's `LiquidKind`, `liquidFor`, `setCookwareLiquid` and `setStackCounts`, plus:
  ```ts
  export function registerCookware(registry: ModelRegistry): void;
  export function plateGeometry(kit: RendererKit, dirty: boolean): BufferGeometry;   // cached; reused by stations (Task 12) and dishes (Task 13)
  export function bowlGeometry(kit: RendererKit, dirty: boolean): BufferGeometry;
  export function createPile(kit: RendererKit, options: { dirty: boolean; plates: number; bowls: number; apart?: … }): Mesh; // named "stack", marked dynamic; plates and bowls are the most it holds
  ```

**Behaviour:**
1. **pot**
   - A lathe of 24 segments, `outer (0.2,0) (0.27,0.02) (0.28,0.25) (0.3,0.27)`, then the inner wall `(0.265,0.27) (0.255,0.04) (0,0.04)`. Outer `PALETTE.red`, rim and inside `PALETTE.cream` (by vertex position: radius < 0.266 or y > 0.26). Base ring `PALETTE.ink`. Two side handles (torus arc radius 0.05, tube 0.018, arc π, `PALETTE.steelDark`) at x ±0.3, y 0.22. Glossy.
   - Anchors: contents `(±0.08, 0.2, ±0.08)`, contentScale 0.55, liquidRadius 0.25, liquidY 0.2, fx `(0, 0.3, 0)`, ring `(0, 0.75, 0)`.
   - Dynamic child `liquid`: cylinder radius 0.255, height 0.01, at y 0.2; one cached geometry per liquid kind (`water` in `PALETTE.water`, `broth` in `FOOD["soup-bones"].broth`, `curry` in `FOOD["curry-block"].sauce`, `oil` in `FOOD.egg.crisp`); `materials.liquid`; hidden by default.
   - Footprint `[0.37, 0.3]`, height 0.3.
2. **pan**
   - A lathe of 24 segments, `(0.2,0) (0.27,0.015) (0.3,0.07) (0.285,0.075) (0.25,0.02) (0,0.02)`, `PALETTE.steelDark` with an inside of `PALETTE.ink` lightened 10%. Handle: rounded box 0.3 × 0.04 × 0.06 (radius 0.02, `PALETTE.woodDark`) from x 0.28 to 0.58.
   - The whole pan is shifted -0.12 in x so the bounding box is about [-0.42, 0.46].
   - Anchors: contents `[(-0.12, 0.03, 0)]`, contentScale 0.75, liquidRadius 0.25, liquidY 0.022, fx `(-0.12, 0.1, 0)`, ring `(-0.12, 0.6, 0)`. The `liquid` child shows oil.
3. **steamer**
   - Bamboo lathe `(0.24,0) (0.26,0.005) (0.26,0.16) (0.245,0.16) (0.245,0.02) (0,0.02)` in `FOOD.rice.raw`, with two weave bands (torus radius 0.262, tube 0.012) at y 0.04 and 0.12 in `PALETTE.woodDark` lightened 30%, and a slatted floor of 5 thin rounded boxes.
   - Lid: a domed lathe `(0,0.08) (0.12,0.07) (0.25,0.02) (0.26,0)` with a knob torus, propped ajar (hinged at x = -0.26, rotated -25° about z, resting on the left rim) so the contents stay visible from the camera.
   - Anchors: contents `(±0.08, 0.03, 0.02)`, contentScale 0.65, fx `(0.1, 0.22, 0)`, ring `(0, 0.75, 0)`. The `liquid` child is a water ring under the slats (visible only as "water"). Height ≤ 0.35.
4. **plate**
   - A lathe of 32 segments, `(0,0) (0.22,0) (0.26,0.012) (0.32,0.045) (0.335,0.05) (0.32,0.055) (0.26,0.025) (0,0.022)`, `PALETTE.white` with a rim band at radius 0.30–0.335 in `THEMES["starter-kitchen"].accentA` lightened 25%. Glossy.
   - Anchors: contents `[(0,0.025,0), (0.12,0.025,0), (-0.12,0.025,0), (0,0.025,0.12), (0,0.025,-0.12)]`, contentScale 0.6, liquidRadius 0.2, liquidY 0.026.
5. **bowl**
   - A lathe of 32 segments, `(0,0) (0.12,0) (0.14,0.015) (0.25,0.12) (0.27,0.18) (0.255,0.18) (0.235,0.12) (0.13,0.035) (0,0.035)`. Outer `PALETTE.white` with a blue band at y 0.13–0.16 (`CHEF_STYLES.blueberry.uniform`); inside `PALETTE.cream` lightened 50%. Glossy.
   - Anchors: contents `[(0,0.1,0), (0.1,0.13,0), (-0.05,0.13,0.087), (-0.05,0.13,-0.087)]`, contentScale 0.55, liquidRadius 0.22, liquidY 0.12. Height 0.18.
6. **Dirty** containers: the same lathe recoloured by `recolor` with `createPrng(51)` value noise. 35% of the surface mixes 70% towards `PALETTE.grime`, and noise above 0.85 mixes towards `PALETTE.crumbs`. Add four crumb icosahedra (radius 0.015, `crumbs`) and a sauce smear (flattened ellipsoid 0.08 × 0.01 × 0.05, `FOOD["curry-block"].swirl`) on the inner surface. Matte, not glossy, because grime is dull.
7. **extinguisher**
   - A capsule body (radius 0.085, straight 0.22, upright) in `PALETTE.red` on a base ring of `PALETTE.ink`; a label band (cylinder radius 0.087, height 0.08) in `PALETTE.white` at y 0.18; a valve (cylinder radius 0.03, height 0.05, `PALETTE.steel`); a lever (rounded box 0.12 × 0.02 × 0.03, `PALETTE.ink`); a hose tube (radius 0.012) from the valve curving down and forward to a nozzle cone (`PALETTE.ink`) at (0.1, 0.3, 0.12).
   - Anchors: fx = nozzle tip. Height ≤ 0.5.
8. **dirty-stack**: a group with one pile, `createPile(kit, { dirty: true, plates: 10, bowls: 8 })`. Default counts: 3 plates and 1 bowl.
   - **Every pile** (carried, clean stacks, dirty return, sink, dish rack) is one mesh and one draw call, plates and bowls together, in the glossy (clean) or matte (dirty) material that single dishes have. Its geometry is joined once per pair of counts and kept by the kit.
   - Each further dish stands `STACK_STEPS` higher: 0.075, a dirty bowl 0.078. That is at least 2 pixels on the screen in the largest kitchen of a 1280x720 window (52.7 pixels a tile), whichever way the station faces, but for the sink, which draws its dishes at two thirds of their size. `pile-on-screen.test.ts` holds it, and that the station's own parts leave a rim and a line of each dish in sight; it names the piles that a part still crosses (clean plates facing north, the sink). The bowls start above the top plate, or beside the plates where the pile is `apart` (the dish rack).
   - Above 7 clean dishes of a kind, or 9 dirty ones (more than any stage has), a pile packs closer, down to 72% of the step.
   - Only the top dish of each kind is whole. Of the others the pile shows the outside, a bright lip and a dark gap: from the game's camera only what faces up is brightly lit, so the lines between dishes must be light over dark. Every second one is 12% darker.
   - Each dish lies a little askew (0.005, a dirty one 0.006) and 60 degrees on from the one below, so a pile winds up slowly. A dish that leans towards the camera hides some of its own rise, so the lean must stay small. Dirty dishes are also turned by up to 0.3 rad.
9. **Helpers:**
   - `setStackCounts` finds the child named `stack` and gives it the geometry of `min(n, capacity)` dishes of each kind; with none it hides it. A no-op on models without a pile.
   - `setCookwareLiquid` swaps the `liquid` child's geometry and visibility (`none` hides it).
   - `liquidFor`:
     - burnt contents → `none`;
     - pan with contents → `oil`;
     - a cooked soup-bones inside → `broth`;
     - a cooked curry-block inside → `curry`;
     - pot or steamer with any contents → `water`;
     - empty → `none`.

**Tests:**
- Each of the 9 keys (3 cookware, 4 containers, 2 items) fits half-extents 0.5 × 0.5 (pan included), sits on the ground, keeps max y ≤ 0.5, stays within its family's budget (`BUDGETS.cookware`, `.container` or `.item`), and creates no new resources.
- `container:plate` and `container:plate:dirty` have different signatures, and their `meanLuminance` differs by ≥ 15%; the same holds for the bowl.
- The pot has 4 content anchors, the pan 1, the steamer 2, the plate 5 and the bowl 4.
- `setCookwareLiquid(pot, "broth")` shows the liquid with the broth geometry; `"none"` hides it.
- `setStackCounts(dirtyStack, { plates: 12, bowls: 2 })` shows 10 plates and 2 bowls.
- Two clones of `item:dirty-stack` have independent counts.
- `liquidFor` table: `("pot", [])` → none; `("pot", [{rice, raw}])` → water; `("pot", [{soup-bones, cooked}, {rice-noodles, cooked}])` → broth; `("pot", [{curry-block, cooked}])` → curry; `("pan", [{egg, raw}])` → oil; `("pot", [{rice, burnt}])` → none.

**Look checks** (preset `cookware`): the red pot, the dark pan with its handle, and the bamboo steamer with its lid ajar are told apart instantly; dirty plates look grimy without being black; the extinguisher reads as a red extinguisher with a hose.
**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/cookware` passes, `pnpm typecheck` and `pnpm lint` are clean, `capture.mjs cookware` is captured, and the look checks are recorded.

### Task 12: Stations and tiles
**Difficulty:** medium. Eleven stations and four tiles across four themes, with a unique silhouette per station type, icon decals, dynamic parts and anchors.
**Milestone:** 4.8, 5.9, 6.1
**Depends on:** Tasks 3, 5, 11 (`plateGeometry`, `bowlGeometry`, `createPile`).
**Files:**
- `packages/game-renderer/src/stations/counter-body.ts` (shared themed counter base)
- `packages/game-renderer/src/stations/icons.ts`
- `packages/game-renderer/src/stations/counter.ts`, `crate.ts`, `board.ts`, `stove.ts`, `grill.ts`, `sink.ts`, `stacks.ts`, `dirty-return.ts`, `serving-window.ts`, `trash.ts`
- `packages/game-renderer/src/stations/tiles.ts`
- `packages/game-renderer/src/stations/heat.ts`
- `packages/game-renderer/src/stations/register.ts`
- `packages/game-renderer/src/stations/stations.test.ts`, `packages/game-renderer/src/stations/tiles.test.ts`
- `packages/game-renderer/src/stations/index.ts`
- `packages/game-renderer/src/builtins.ts` (append `registerStations`)
- `packages/game-renderer/src/index.ts` (append: `export * from "./stations/index.js";`)

**Interfaces:**
- Consumes: `THEMES`, `PALETTE`, `DIMENSIONS`, `BEVEL`; Task 11's geometry helpers; the registry (crate heaps use `ingredient:<id>:raw`).
- Produces: `setHeatActive` (Public API), plus:
  ```ts
  export function registerStations(registry: ModelRegistry): void;
  export function wallGeometry(kit: RendererKit, theme: LevelTheme, height: number): BufferGeometry;   // used by the level builder
  export function floorGeometry(kit: RendererKit, theme: LevelTheme, alternate: boolean): BufferGeometry;
  export function setGangplankState(gangplank: Object3D, extension: number, warning: boolean, time: number): void;
  export const STATION_ICON_OUTLINES: Readonly<Record<StationType, readonly (readonly [number, number])[] | null>>;
  ```

**Behaviour.** Every station:
- footprint ≤ 0.49 half-extent (a counter-topped station fills the tile exactly: footprint 0.5), origin bottom centre, front `+z`;
- top surface at `DIMENSIONS.counterTop` (0.62) unless stated, with anchors top `[0, top, 0]` and ring `[0, 1.15, 0]` unless stated;
- built with the theme variant's colours (`ctx.variant.theme`);
- matte, unless a part is named satin, glossy or unlit;
- dynamic children (`heat`, `water`, `stack`, `plank`, `warning`) marked with `markDynamic`.

1. **Counter base** (`counter-body.ts`, used by most stations):
   - body: rounded box 0.96 × 0.56 × 0.92 (radius 0.05) in `counterBody`;
   - top slab: 0.98 × 0.07 × 0.98 (radius 0.03) at y 0.55–0.62 in `counterTop`;
   - front recessed panel: 0.72 × 0.34 × 0.02 (radius 0.02) at z 0.46, y 0.1–0.44, in `counterPanel`;
   - toe kick: 0.9 × 0.06 × 0.02 in `PALETTE.ink`.
   - Theme specifics:
     - night-market: a cloth skirt instead of the panel, extruded with a scalloped bottom edge (6 scallops, 0.9 wide), in `accentA`;
     - floating: three vertical plank grooves (0.01 wide, `counterPanel`);
     - test-kitchen: no panel.
2. **Icon decals** (`icons.ts`): an extruded outline 0.16 across (depth 0.012) in `PALETTE.white` on a rounded-square backing 0.22 × 0.22 × 0.01 in `PALETTE.ink`, placed on the body front at (0, 0.36, 0.47). For night-market, place it on the skirt.
   - Outlines (normalised to [-0.5, 0.5]):
     - board: knife (a blade polygon plus a handle rectangle);
     - stove: flame (a teardrop with an inner cut-out);
     - grill: three wavy heat lines (thin extrusions);
     - sink: droplet;
     - plate-stack: circle ring;
     - bowl-stack: half circle;
     - dirty-return: down arrow;
     - serving-window: 5-point star (on the header);
     - trash: X cross;
     - counter and crate: null.
3. **crate**: an open wooden crate in `crateWood`.
   - Each wall is two plank rounded boxes (0.94 × 0.16 × 0.06, radius 0.02) at y 0.08–0.24 and 0.3–0.46. Corner posts are rounded boxes 0.08 × 0.66 × 0.08 in `crateWood` darkened 25%, rising above the rim (they are the silhouette cue). A floor slab sits at y 0.04.
   - Heap: a squashed sphere (radius 0.38, scale y 0.35, top at y 0.5) in the ingredient's raw colour darkened 30%, plus three raw ingredient models (`registry.createSync("ingredient:<id>:raw")`, scaled 0.6, yaws 0°, 120° and 240°, tilted 15°) on top. The ingredient is `variant.ingredient ?? "carrot"`; template caching keys on it.
   - A label plank (0.5 × 0.16 × 0.02, `PALETTE.cream`) on the front.
   - Anchors: top `[0, 0.64, 0]`. Height ≤ 0.7.
4. **board**: the counter base plus a cutting board (rounded box 0.62 × 0.04 × 0.46, radius 0.02, `FOOD.bread.raw` lightened 20%) at y 0.62–0.66, shifted -0.04 in x. A knife lies at the top-right corner: a blade extruded 0.22 × 0.05 (depth 0.008, `PALETTE.steel`, satin) plus a handle (0.1 × 0.025 × 0.03, `PALETTE.woodDark`). Anchors: top `[-0.04, 0.66, 0]`.
5. **stove**:
   - body: rounded box in `stoveBody` (satin); cooktop slab in `PALETTE.steelDark`;
   - burner: torus radius 0.2, tube 0.025, `PALETTE.ink`, at y 0.635;
   - dynamic `heat`: torus radius 0.2, tube 0.02, `materials.unlit`, `PALETTE.warning` blended 50% to `PALETTE.glow`, hidden;
   - an oven door (0.7 × 0.3 × 0.02, `stoveBody` darkened 10%) with a handle capsule, and three knobs (cylinders radius 0.03, `PALETTE.red`) on the front strip at y 0.5.
   - Anchors: top `[0, 0.66, 0]`, fx `[0, 0.8, 0]`.
6. **grill**:
   - a charcoal base (rounded box 0.92 × 0.5 × 0.88, `PALETTE.ink` lightened 8%) and a firebox rim (0.96 × 0.14 × 0.9) from y 0.5 to 0.64;
   - a coal bed of 9 icosahedra (radius 0.05) in `PALETTE.ember` at y 0.58;
   - dynamic `heat`: the same 9 lumps in `materials.unlit` and `PALETTE.warning`, hidden;
   - a grate of 7 bars (capsules radius 0.012, straight 0.8, along x, `PALETTE.steel`, satin) at y 0.64, plus 2 cross bars;
   - side handles (capsules, `PALETTE.steel`).
   - Anchors: top `[0, 0.65, 0]`, fx `[0, 0.7, 0]`.
7. **sink**:
   - the counter base, but the top is four strips around a 0.62 × 0.5 opening (`PALETTE.steel`, satin);
   - a basin of four inner walls and a floor at y 0.42 (`PALETTE.steel` darkened 15%);
   - a faucet tube (radius 0.03) through `(0,0.62,-0.38) (0,1.1,-0.38) (0,1.12,-0.25) (0,1.07,-0.12) (0,0.99,-0.1)` with two tap cylinders, high enough for a full pile under it;
   - dynamic `water`: plane 0.6 × 0.48 at y 0.52, `materials.translucent`, `PALETTE.water`, hidden;
   - a dynamic dirty pile (capacity 6 and 4, scale 0.68) at the basin floor.
   - Beside a **dish-rack** (letter `R`) the two read as one washing place: `buildLevel` finds the neighbour, turns the rack the way its sink faces where the cell ahead can be walked on, and gives both the variant `joined` (the side on which the other stands, seen from the model's own front). A low steel lip then runs round the pair, open where they meet.
   - The rack is a steel draining top, level with the sink's, with five grooves that draw together towards the sink, a wooden rail of six pegs at the back (on the right when the sink is at the back), and a clean pile at scale 0.8, rising as much a dish as elsewhere, with plates and bowls apart (capacity 10 and 8, empty at first). Anchors: top `[0, 0.62, 0]`, ring `[0, 1.2, 0]`.
   - Anchors: top `[0, 0.62, 0]`, ring `[0, 1.2, 0]`, fx `[0, 0.6, 0]`.
8. **plate-stack** and **bowl-stack**: the counter base plus a back rack (two vertical capsules and one bar, `PALETTE.steel`), and a dynamic clean stack: up to 10 plates (default 4) or 8 bowls (default 3) from y 0.62.
9. **dirty-return**:
   - the counter base;
   - a hatch frame extruded from a rounded rectangle 0.7 × 0.385 with a 0.5 × 0.245 hole (depth 0.05, `PALETTE.steel` darkened 20%), standing at z -0.445 from y 0.62 to 1.005. It is this low and this far back so that it hides no more than half a pixel of the pile when the station faces north;
   - a dark opening (a plane in `PALETTE.ink`) with three hanging flap strips (`PALETTE.steelDark`);
   - a drip tray (0.8 × 0.03 × 0.5, `PALETTE.steel`);
   - a dynamic dirty pile (capacity 10 plates and 8 bowls) on the tray.
   - Anchors: top `[0, 0.65, 0.12]`. Height ≤ 1.15.
10. **serving-window**:
    - the counter base with `counterTop` replaced by `PALETTE.gold` (satin) for the pass shelf;
    - two posts (0.08 × 0.8 × 0.08, `PALETTE.woodDark`) at the back corners from 0.62 to 1.42;
    - a header board (0.96 × 0.18 × 0.1, `accentA`) at y 1.32–1.5 with the star icon on its front;
    - a ticket rail capsule under the header with three paper tickets (0.08 × 0.1 × 0.005, `PALETTE.white`);
    - a bell (a lathe dome of radius 0.07 in `PALETTE.gold` plus a button sphere) at the front right of the shelf.
    - Anchors: top `[0, 0.62, 0.08]`, ring `[0, 1.15, 0.2]`. Height ≤ 1.55.
11. **trash**: the only round station.
    - a lathe bin `(0,0) (0.3,0) (0.33,0.55) (0.34,0.58)` in `PALETTE.ink` lightened 25% (night) or `CHEF_STYLES.basil.accent` (other themes), with a lighter band;
    - a domed lid lathe `(0,0.72) (0.2,0.7) (0.34,0.6)`, with a dark slot (rounded box 0.2 × 0.02 × 0.06);
    - a pedal on the front (`PALETTE.ink`), and the X icon on the body.
    - Anchors: top `[0, 0.74, 0]`. Footprint ≤ 0.35.
12. `setHeatActive` toggles the `heat` child (stove, grill) or the `water` child (sink); a no-op elsewhere.
13. **Tiles:**
    - `tile:floor`: a slab 0.98 × 0.04 × 0.98 (radius 0.01) with its top at y 0, in `floorA`. `floorGeometry(…, alternate = true)` uses `floorB`.
      - floating: three planks (0.32 × 0.05 × 0.98, alternating `floorA` and `floorB`, ±4% shade per plank from `createPrng`) on a deck slab down to y -0.35 in `floorSide`;
      - night: pavers with 0.03 grout bevels.
    - `tile:wall`: a rounded box 1 × H × 1 (radius 0.04) in `wallBody`, plus a trim cap (1.02 × 0.06 × 1.02) in `wallTrim`. `wallGeometry(kit, theme, H)` caches by H. Registry default H = 1.3.
      - floating: a railing instead (two posts of 0.08 × H × 0.08 plus two rails of 1 × 0.05 × 0.06 at 0.55·H and H, `wallBody`), with H = 0.55 (front 0.28).
    - `tile:water`: a 1 × 1 quad at y -0.2 in `THEMES[theme].ground` blended with `PALETTE.water`, `materials.liquid`. The floating level uses the shader plane from Task 17 instead.
    - `tile:gangplank`:
      - dynamic `plank` group: three planks along x (0.98 × 0.05 × 0.28, `floorA`), top at y 0;
      - four corner posts (capsules, height 0.35, `floorSide`), and rope rails (tubes of radius 0.012 sagging 0.05, `FOOD.rice.rim`);
      - dynamic `warning`: two lamp spheres (radius 0.04, `materials.unlit`, `PALETTE.gold`) on the posts at the right end, hidden.
      - **As built, Milestone 6:** a dynamic `barrier`: a red and cream bead chain (6 beads of radius 0.08 at y 0.32, sagging 0.04) across both deck edges, shown while `extension < 0.5` (so a half-open plank is still marked unsafe); the lamps are lit steadily while `extension < 0.5` and blink at 2 Hz (on while `floor(4t)` is even) while `warning` is true. The model budget is 4 draw calls (was 3).
      - `setGangplankState(obj, e, w, t)` sets `plank.position.x = (1 - e) · 0.98` and `plank.position.y = -(1 - e) · 0.06` (the planks slide under the right deck), `plank.rotation.z = w ? 0.04 · sin(30t) : 0`, and shows `warning` while `w` is true and `floor(t · 4)` is even.

**Tests:**
- For each station type × each of the 4 themes: `createSync` with `{ theme }` fits half-extents 0.49 × 0.49, sits on the ground, keeps max y ≤ 1.6, has `anchors.top` set, stays within the station budget, and creates no new resources on repeat.
- The 11 stations' signatures are pairwise distinct within a theme.
- `station:counter` signatures differ between the themes.
- Max y: crate ≤ 0.7, dirty-return ≥ 1.0, serving-window ≥ 1.4, trash footprint ≤ 0.35 (the silhouette rules hold).
- `station:crate` with `{ ingredient: "egg" }` differs from `{ ingredient: "carrot" }` (signature), and two creates with `egg` share the template.
- `setHeatActive(stove, true)` makes `heat` visible; on `station:counter` it throws nothing.
- `setStackCounts(plateStack, { plates: 3, bowls: 0 })` sets count 3.
- Tiles: floor min y ≥ -0.36 and max y ≤ 0.001; wall back height 1.3 ± 0.07 (trim included); gangplank `setGangplankState(g, 0, false, 0)` moves the planks by 0.98 in x and `(g, 1, false, 0)` returns them to 0.
- Every dynamic child carries `meta.dynamic === true`.

**Look checks** (presets `stations-starter-kitchen`, `stations-night-market`, `stations-floating-restaurant`, `stations-test-kitchen`): every station type is identifiable without its label at 70 px per tile (stove ring, grill bars, sink faucet arc, round trash, tall serving window with a red header, hatch on the dirty return, crate posts with an ingredient heap); themes read as cream/wood, dark/teal and blue-white/plank; icons are legible.
**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/stations` passes, `pnpm typecheck` and `pnpm lint` are clean, the four station presets are captured, and the look checks are recorded.

### Task 13: Finished dishes and content arrangement
**Difficulty:** medium. It composes existing ingredient geometry into six appetising, distinct dishes and implements the layer-based `arrangeContents`.
**Milestone:** 4.8 (fried-rice), 5.9 (recipe icons), 6.1
**Depends on:** Tasks 8, 9, 10, 11.
**Files:**
- `packages/game-renderer/src/dishes/arrange.ts`, `packages/game-renderer/src/dishes/arrange.test.ts`
- `packages/game-renderer/src/dishes/banh-mi.ts`, `fried-rice.ts`, `pho-bo.ts`, `spring-rolls.ts`, `ramen.ts`, `curry-rice.ts`
- `packages/game-renderer/src/dishes/register.ts`
- `packages/game-renderer/src/dishes/dishes.test.ts`
- `packages/game-renderer/src/dishes/index.ts`
- `packages/game-renderer/src/builtins.ts` (append `registerDishes`)
- `packages/game-renderer/src/index.ts` (append: `export * from "./dishes/index.js";`)

**Interfaces:**
- Consumes: `plateGeometry`, `bowlGeometry` (Task 11); `noodleNest` (Task 10); the cached ingredient geometries via `kit.geometries.peek("ingredient:<id>:<look>")` (after `createSync` of that key); `FOOD`.
- Produces: `arrangeContents` (Public API) and `registerDishes(registry: ModelRegistry): void`.

**Behaviour:**
1. `arrangeContents(holder, items)` reads the holder meta's `contents`, `contentScale`, `liquidRadius` and `liquidY`, then places each item:
   - **liquid** items: at `(0, liquidY, 0)`, scaled in xz by `liquidRadius / 0.2` and in y by 1 (a puddle radius of 0.2 fills the holder);
   - **base** items: at slot 0, scaled `contentScale · 1.15`;
   - **topping** items: in the remaining slots in order, scaled `contentScale`, each rotated by `slotIndex · 72°`;
   - when there are more toppings than slots, extra toppings go to slot 1 and up, raised by 0.04 per overflow;
   - when a base item exists, toppings are raised by 0.03.
   - Items are re-parented to the holder. The function is idempotent: calling it again with the same items gives the same transforms.
2. Dishes are one baked mesh each (glossy) plus the container mesh (the shared plate or bowl geometry). That keeps a dish at ≤ 3 draw calls. Food parts reuse the ingredient look geometries with `transformed`, so no new shapes are needed except the bánh mì's split bread and the spring rolls.
   - **banh-mi** (plate): a split baguette, the cooked bread shape with its top 40% cut away and replaced by a filling strip, laid diagonally. The filling shows grilled pork slices, cucumber sticks (rounded boxes 0.12 × 0.02 × 0.02 in `FOOD.cucumber.raw` with `flesh` caps), carrot shreds (capsules radius 0.008 in `FOOD.carrot.raw`) and herb leaves poking out of the top.
   - **fried-rice** (plate): a rice mound recoloured golden (`FOOD.rice.cooked` blended 35% to `FOOD.egg.yolk`), speckled with carrot dice (`FOOD.carrot.raw`) and onion bits (`FOOD.onion.raw`), with the fried egg on top, tilted 8°.
   - **pho-bo** (bowl): the broth puddle filling the bowl at y 0.12, a white noodle nest partly submerged, beef slices fanned on one side, and the chopped-herbs heap on the other.
   - **spring-rolls** (plate): three rolls, each a capsule (radius 0.05, straight 0.18) in `FOOD["rice-paper"].raw` (glossy, slightly translucent look via a lighter centre band), side by side at 12° offsets. Each roll has two cooked shrimp halves pressed on top (the shrimp geometry scaled 0.6) and lettuce shreds peeking from both ends.
   - **ramen** (bowl): broth, a yellow wavy noodle nest, a boiled-egg half pair, and chicken pieces (cooked nuggets) arranged in quarters.
   - **curry-rice** (plate): a white rice dome on the left half, a curry puddle on the right half (scaled 1.1 × 0.9) with golden potato cubes, carrot coins and chicken nuggets half sunk into the sauce.
3. Dish meta: family `dish`, footprint `[0.36, 0.36]`, anchors `{}`. Every dish fits half-extents 0.36, max y ≤ 0.4.

**Tests:**
- Each of the 6 dish keys: fits, sits on the ground, at most 3 draw calls and at most 5,000 triangles, creates no new resources, and the 6 signatures are pairwise distinct.
- pho-bo and ramen use the bowl geometry; the others use the plate geometry.
- `arrangeContents(plate, [rice cooked, carrot chopped, onion chopped])`: rice at slot 0 with scale 0.69, carrot at slot 1 raised by 0.03.
- `arrangeContents(bowl, [broth])`: broth at `(0, 0.12, 0)` with xz scale 1.1.
- Calling `arrangeContents` twice gives identical transforms.
- Six toppings on a plate: no two share a position.

**Look checks** (presets `dishes` and `dishes-real-scale`): at 50 px per tile each dish is recognisable and they differ from one another (sandwich, golden rice with egg, two different soup bowls with white vs yellow noodles, three rolls, rice-and-curry halves); they look appetising, not like piles of primitives.
**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/dishes` passes, `pnpm typecheck` and `pnpm lint` are clean, the presets are captured, and the look checks are recorded.

**As built (Milestone 10, task 10.2): 37 dishes from six family builders.** This replaces the six dish files and the dish list above.
- `src/dishes/table.ts` is the only list of dishes: `DISH_FAMILIES` (container and base components of each family) and `DISH_TABLE` (each dish's family and what it has besides the base). `RECIPE_IDS`, the model keys, the registrations and the gallery follow from it. A variant that combines components its family's builder already knows is one line there (and its recipe in `@kc/game-content`; the audit compares the two). A new component needs a branch in the builder and its colours in `MARKS` of `dishes.test.ts`.
- One builder per family (`banh-mi.ts`, `rice.ts`, `pho.ts`, `rolls.ts`, `ramen.ts`, `curry.ts`; `build.ts` maps them) gets `has(component)` and places exactly those components. Shared pieces are in `parts.ts`. The cooked rice and rice-noodle ingredients have nothing green on them, because green means herbs or vegetables; loose grains a shade darker (`FOOD.rice.cookedGrain`) keep rice apart from a boiled egg. A test compares each dish with the same dish without one component: the added component must cover at least 100 pixels (10 x 10) of a 56-pixel icon in a plainly different colour (CIE L*a*b* distance 20). Chicken, potato and boiled carrot have a clearer `served` colour in soups and curries. Shrimp in dishes have no antennae and no eyes.
- What tells variants apart: the bánh mì is opened towards the camera, with slabs of pork, fried eggs, a row of cucumber slices, a lettuce frill past the edge, and a bundle of carrot sticks at the right end with the cucumber between it and the pork; fried rice is golden, with its vegetables in a crescent in front of the egg (onion left, carrot right when it has both), and steamed rice is white; ramen, phở and curry keep the noodles or the rice back and give each topping a patch of its own on the open broth or sauce; Phở plain has a wide swirl of its own; rolls with noodles have the front roll cut in two with the cut faces up.
- Cached under `dish:<id>:food`, `dish:<family>:broth` and `dish-part:*`, all built on first use, so a match builds only its own menu.
- Tests (`dishes.test.ts`, with the headless picture of `src/testing/picture.ts`): every component covers at least 24 pixels of a 56 px icon from the game camera; no colour of an absent component; every pair of a family differs in more than 1/16 of the plate; the yolk, grill marks and shrimp stripes stay visible; no dish grows by more than a tenth over its count in `TRIANGLES`, median at most 3,300.
- Gallery: `dishes-<family>` (large), `dishes-all`, `dishes-game-scale`, `dishes-kitchen` and `dishes-kitchen-night` (all 37 on the counters of a level, framed at 1280x720), `dish-icons` (drawn like the game's icons, 56 px) and `dish-icons-large`.
- Busy frame with the new mix of random items (calls / triangles, limits 140 / 300,000): starter-kitchen 117 / 153,230; night-market 129 / 190,021; floating-restaurant 127 / 268,155; test-kitchen 115 / 121,183.

### Task 14: Level builder
**Difficulty:** hard. Static merging by material, instancing, station facing, dynamic handles, highlight proxies, anchors in world space, the gangplank and stats, all within the draw-call budget.
**Milestone:** 4.8, 6.1
**Depends on:** Task 12.
**Files:**
- `packages/game-renderer/src/environments/level-builder.ts`, `packages/game-renderer/src/environments/level-builder.test.ts`
- `packages/game-renderer/src/environments/merge-static.ts`, `packages/game-renderer/src/environments/merge-static.test.ts`
- `packages/game-renderer/src/environments/facing.ts`, `packages/game-renderer/src/environments/facing.test.ts`
- `packages/game-renderer/src/environments/fixtures.ts` (the four layouts from `game-design.md` §9 as ASCII, plus a 7 × 5 test-kitchen stand-in)
- `packages/game-renderer/src/environments/ascii-layout.ts`, `packages/game-renderer/src/environments/ascii-layout.test.ts`
- `packages/game-renderer/src/environments/env-guard.ts` (shared test helper for Tasks 15–17)
- `packages/game-renderer/src/environments/index.ts`
- `packages/game-renderer/src/gallery/views/level.view.ts` (`export const view: GalleryView`, registered automatically)
- `packages/game-renderer/src/index.ts` (append: `export * from "./environments/index.js";`)

**Interfaces:**
- Consumes: `wallGeometry`, `floorGeometry` and `setGangplankState` (Task 12); the registry; `DIMENSIONS`.
- Produces: `LevelStationLayout`, `LevelLayout`, `LevelView`, `buildLevel`, `inferFacing` and `tileToWorld` (Public API), plus:
  ```ts
  export function mergeStatic(root: Object3D): { group: Group; drawCalls: number; triangles: number };  // bakes world transforms, one Mesh per material
  export function layoutFromAscii(theme: LevelTheme, rows: readonly string[], crates: Readonly<Record<string, IngredientId>>): LevelLayout; // dev/test only
  export const LEVEL_FIXTURES: Readonly<Record<LevelTheme, { rows: readonly string[]; crates: Readonly<Record<string, IngredientId>> }>>;
  export function expectEnvRespectsGrid(env: Object3D, layout: LevelLayout): void;   // env-guard.ts, used by tests
  ```

**Behaviour:**
1. `layoutFromAscii` follows the legend in `game-design.md` §4:
   - `#` wall; `.` and `1`–`4` floor; `~` water; `=` gangplank;
   - `C` and `X` counter; `B` board; `U`, `F`, `M`, `S` stove; `G` grill; `K` sink; `R` dish-rack; `P` plate-stack; `W` bowl-stack; `D` dirty-return; `O` serving-window; `T` trash;
   - a lowercase letter is a crate whose ingredient is `crates[letter]`.
   - Station ids follow contracts §2.2: copy the grid, apply the player-count profile's extra-station overrides (each replaces exactly a plain counter `C`), then scan row by row, then column by column; every station character (plain counters `C` and `X`, the lettered stations and lowercase crate letters) gets the next id, **the first being 1**. Walls, floor, water, the gangplank and the spawn digits are not stations. A station cell's tile is `floor`. It throws on an unknown symbol or ragged rows.
   - `layoutFromAscii` is for development, tests and the gallery only and applies no player-count overrides. The game builds its `LevelLayout` from the simulation's `loadLevel(def, playerCount)` runtime, so ids and station types always match `StationSnap.id`.
   - Cookware and the extinguisher are items, which the web track places; the layout holds stations only.
2. `inferFacing(layout, x, y)` faces the first walkable neighbour (floor or gangplank, and not a station cell) in the order south (`y+1`) → 0, east → 1, west → 3, north → 2. With none, it returns 0.
3. `buildLevel(kit, layout)` builds these layers:
   - **(a) Floor:** two `InstancedMesh`es (`floorGeometry` A and B in a checker by `(x + y) % 2`) over every floor and station cell, with `receiveShadow` on. The floating theme also covers the cells under walls (decks under the railings).
   - **(b) Walls:** for each wall cell, `wallGeometry` with height `back` (1.3) if `y === 0`, `front` (0.28) if `y === height - 1`, else `side` (0.9). Floating uses 0.55 and 0.28.
   - **(c) Stations:** `registry.createSync("station:<type>", { theme, ingredient })`, positioned at `tileToWorld(x, y)` and rotated by facing (yaw = `facing · π/2`, mapping 0 → 0, 1 → π/2, 2 → π, 3 → 3π/2). Its dynamic children are detached into a **handle** `Group` with the same transform (that handle is what `station(id)` returns, with the station's meta copied). The remaining static meshes go to the merge set.
   - **(d) Water:** for non-floating levels, `tile:water` quads in the merge set.
   - **(e) Gangplank:** each gangplank cell gets `tile:gangplank` as a live (non-merged) object.
   - **(f) Environment:** `registry.createSync("env:<theme>", { theme, layout })`; its static meshes join the merge set and its dynamic children stay live.
   - **(g)** `mergeStatic` on the merge set. Every merged mesh has `castShadow` and `receiveShadow` on.
4. `mergeStatic`:
   - `updateMatrixWorld`, then group every visible `Mesh` (not `InstancedMesh`, and not marked dynamic) by material;
   - per group: `geometry.clone().applyMatrix4(matrixWorld)`, normalise, `mergeGeometries`;
   - one `Mesh` per material;
   - the merged geometries are owned by the level view and disposed with it (they are not in the kit cache).
5. `stationProxy(id)` lazily creates the full station model (`createSync`, the same variant) with the handle's world transform and `matrixAutoUpdate` off. It is not added to the scene, and is cached per id.
6. `itemAnchor(id)` is the handle's world matrix × `anchors.top`; `ringAnchor(id)` uses `anchors.ring`.
7. `setGangplank(extension, warning)` calls `setGangplankState` on every gangplank object with the kit time.
8. `bounds` is the box `[0, 0, 0]`–`[width, 1.3, height]` (or 0.55 high for floating).
9. `stats` counts the draw calls and triangles under `root`.
10. The `LevelView` is owned by the kit. `dispose` disposes the merged geometries, removes `root` and un-tracks itself.
11. `expectEnvRespectsGrid(env, layout)`: every mesh's world box (for an `InstancedMesh`, every instance's box) that overlaps the xz-rectangle of a non-wall grid cell must have `min.y ≥ 1.4`, or `max.y ≤ 0.001` (ground-level dressing such as the water plane or the apron). Meshes outside the grid rectangle are free.
12. The gallery view `level` builds `layoutFromAscii(LEVEL_FIXTURES[level])` with `buildLevel`, then places one chef blockout or chef on each spawn and a pot, pan and plate on the matching stations (U/F/M and P), to show scale. Presets:
    - `level-starter-kitchen`, `level-night-market`, `level-floating-restaurant`, `level-test-kitchen` (1600 × 900, quality high, `t=1`);
    - `level-floating-restaurant-low` (quality low).

**Tests:**
- `layoutFromAscii` of the Starter Kitchen gives 14 × 10, the right number of stations per type (count them from the §9 grid), a crate at (2,1) with ingredient `bread`, and `tiles[0] === "wall"`.
- An unknown symbol throws.
- `inferFacing` on the Starter Kitchen: the serving window at (6,1) → 0 (south); the board at (1,4) → 1 (east); the stove at (12,3) → 3 (west); the plate stack at (2,8) → 2 (north).
- `mergeStatic` of 10 counter clones gives draw calls equal to the number of distinct materials in one counter, and triangles equal to 10× one counter.
- `buildLevel` for each fixture: `stats.drawCalls ≤ 24` (gangplank, stacks, heat and other dynamic handles excluded from this count but listed separately), `stats.triangles ≤ 180,000`.
- `itemAnchor` of a counter at (5,4) is (5.5, 0.62, 4.5) ± 0.001.
- Every station id resolves with `station(id)` and `stationProxy(id)`.
- `setStackCounts(level.station(plateStackId), { plates: 2, bowls: 0 })` changes the visible count.
- `setGangplank(0.5, false)` moves the floating level's planks.
- `dispose` leaves no merged geometry undisposed and calls the kit's un-track; `kit.dispose()` afterwards does not double-dispose.
- `expectEnvRespectsGrid` rejects a test env containing a 1 × 1 × 1 box at a floor cell.

**Look checks** (presets `level-*`, run after Tasks 15–17 add their envs; with blockout envs at first): the level reads as one coherent toy diorama; walls are tall at the back and low at the front, so nothing at the front is hidden; stations face the floor; the floor checker is visible but quiet.
**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/environments` passes, `pnpm typecheck` and `pnpm lint` are clean, the `level-*` presets are captured, and the look checks are recorded.

### Task 15: Starter Kitchen and test kitchen environments
**Difficulty:** medium. Decorative dressing that must frame the kitchen without ever covering play space.
**Milestone:** 4.8, 6.1
**Depends on:** Task 14.
**Files:**
- `packages/game-renderer/src/environments/starter-kitchen/env.ts`, `packages/game-renderer/src/environments/starter-kitchen/env.test.ts`
- `packages/game-renderer/src/environments/test-kitchen/env.ts`, `packages/game-renderer/src/environments/test-kitchen/env.test.ts`
- `packages/game-renderer/src/environments/starter-kitchen/register.ts`, `packages/game-renderer/src/environments/test-kitchen/register.ts`
- `packages/game-renderer/src/builtins.ts` (append `registerStarterEnv`, `registerTestEnv`)

**Interfaces:**
- Consumes: `LEVEL_FIXTURES`, `layoutFromAscii`, `expectEnvRespectsGrid`, `THEMES`.
- Produces: `registerStarterEnv(registry)` and `registerTestEnv(registry)`. Both use mode `"fresh"` and read `ctx.variant.layout ?? layoutFromAscii(fixture)`.

**Behaviour:**
1. **Starter Kitchen** (`THEMES["starter-kitchen"]`), all baked into a few meshes by material:
   - **Apron ground:** a plane covering the grid plus 8 on every side, at y -0.05, in `ground`, with vertex colours darkening radially towards `ground` × 0.8 at the edges (a vignette that frames the kitchen).
   - **Upper back wall:** a slab from y 1.3 to 2.6 behind the row-0 walls (z -0.2 to 0.2) in `wallBody`, with a picture rail in `wallTrim`.
   - **Window:** a frame extruded from a rounded rectangle 1.4 × 0.9 with four panes (planes in `materials.unlit`, `PALETTE.water` lightened 40%), centred in x at y 1.9.
   - **Shelf:** a plank 3.0 × 0.05 × 0.25 at y 1.7 at the left third, holding six jars (lathe jars of height 0.22) whose lids are coloured from `FOOD.carrot.raw`, `FOOD.herbs.raw`, `FOOD.egg.yolk`, `FOOD.rice.band`, `FOOD.onion.raw` and `CHEF_STYLES.blueberry.uniform`.
   - **Utensil rail:** at the right third, a capsule bar at y 2.0 holding two hanging pans (the pan lathe scaled 0.7, rotated to hang vertically) and a ladle.
   - **Clock:** a cylinder of radius 0.18 in `PALETTE.white` with ink hands, at the far right, y 2.2.
   - **Outside the grid:** potted plants at the four outer corners (a terracotta lathe pot in `FOOD.carrot.groove` plus 5 leaf capsules in `FOOD.carrot.leaf`); a stack of three wooden crates outside the left wall; a mop bucket outside the right wall. Everything in front of the front wall stays below y 0.35.
   - Budget: ≤ 60,000 triangles, ≤ 16 draw calls.
2. **Test kitchen:** the apron ground only (in `THEMES["test-kitchen"].ground`), with no dressing.
3. Every part is static (merged by the level builder) except nothing: the starter env has no animation.

**Tests:**
- `expectEnvRespectsGrid` passes for the starter env on its fixture and for the test env on its fixture.
- Both stay within the env budget.
- The starter env has a mesh whose box reaches y ≥ 2.4 (the upper wall exists) and none in front of the front wall above y 0.35.
- `buildLevel` for both fixtures still meets the Task 14 limits with these envs.

**Look checks** (presets `level-starter-kitchen`, `level-test-kitchen`): cream tiles and wooden counters, warm and cosy; the back wall decorations are visible above the stations; nothing hides a station or a chef.
**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/environments/starter-kitchen packages/game-renderer/src/environments/test-kitchen` passes, `pnpm typecheck` and `pnpm lint` are clean, the presets are captured, and the look checks are recorded.

### Task 16: Night Market environment
**Difficulty:** medium. String lights, awnings and silhouettes that sell a night atmosphere while the play area stays well lit and readable.
**Milestone:** 5.9, 6.1
**Depends on:** Task 14.
**Files:**
- `packages/game-renderer/src/environments/night-market/env.ts`, `packages/game-renderer/src/environments/night-market/env.test.ts`
- `packages/game-renderer/src/environments/night-market/string-lights.ts`, `packages/game-renderer/src/environments/night-market/string-lights.test.ts`
- `packages/game-renderer/src/environments/night-market/register.ts`
- `packages/game-renderer/src/builtins.ts` (append `registerNightMarketEnv`)

**Interfaces:**
- Consumes: as in Task 15.
- Produces: `registerNightMarketEnv(registry)` and `catenary(a: Vec3, b: Vec3, sag: number, segments: number): Vec3[]`.

**Behaviour** (colours from `THEMES["night-market"]`):
1. **Ground:** asphalt plane (grid plus 12) in `ground`, with five puddles (flattened discs in `materials.liquid`, `accentB` darkened 60%) and three manhole covers outside the grid.
2. **Awnings** along the back wall (row 0) over every back-row stall: striped canopies at y 1.4–1.75 projecting 0.45 into row 1.
   - Each canopy is a sloped panel extruded from a scalloped profile (5 scallops per tile).
   - Stripes 0.25 wide alternate `accentA` and `PALETTE.white`, switching to `accentB` and `PALETTE.white` every 4 tiles.
   - The awning bottom edge sits at y ≥ 1.4 (it respects the grid guard).
3. **String lights:**
   - poles (capsules of height 2.8, `PALETTE.steelDark`) at the four grid corners, 0.6 outside the grid, and at the midpoints of the long sides;
   - strands as `catenary` curves between poles, all on the perimeter (**as built, Milestone 5:** four strands, no diagonal string across the grid): two back spans at z -0.5 (corner to the middle pole to the other corner, sag 0.35) and one strand along each side at x -0.6 and x width+0.6 (sag 0.3); the poles are the four corners and the middles of the two long sides (six); the rule, tested: no strand point and no bulb lies inside the level's footprint (margin 0.4);
   - cables are tubes of radius 0.01 in `PALETTE.ink`;
   - bulbs every 0.35 along each strand: one `InstancedMesh` of spheres (radius 0.05, 8 × 6) in `materials.unlit`, with instance colours cycling `PALETTE.glow`, `CHEF_STYLES.peach.accent`, `THEMES["floating-restaurant"].accentB` and `PALETTE.cream` (dynamic).
4. **Lanterns:** six paper lanterns (a lathe of radius 0.16 and height 0.3 in `materials.unlit` `accentA`, with caps in `PALETTE.ink`) hanging from the side poles on 0.3 strings (dynamic).
5. **Background:**
   - three stall facades behind the back wall (z -2.5) in `wallBody`, each with a lit opening (an unlit `PALETTE.glow` quad) and a striped awning;
   - building silhouettes further back (boxes 2–4 wide and 3–6 tall, in `background` lightened 8%), with 12 lit windows (unlit `PALETTE.glow` quads, `InstancedMesh`);
   - a moon: an unlit disc of radius 1.2 in `PALETTE.cream` at (width × 0.8, 9, -14).
6. **Props outside the grid:** stools (cylinders), stacked crates, a stall pot (the pot lathe, unlit glow inside). **As built, Milestone 5:** the pot had no steam (ruling: the environment sat at its 16 draw-call limit); Milestone 6 added the steam column by merging the back poles into the backdrop's draw (item 8).
7. **Animation:** in an owned `update`, the bulbs twinkle: each instance colour is scaled by `0.8 + 0.2·sin(time·(0.5 + 0.7·h) + 6.28·h)` with `h = prng(i)`. Lanterns sway with `rotation.z = 0.05·sin(time·1.3 + i)`. No per-frame allocation.
8. Budget: ≤ 60,000 triangles, ≤ 16 draw calls (as built: 23,400 triangles, 16 draw calls). **As built, Milestone 6:** the stall pot has a steam column (`steam.ts`: one `InstancedMesh` of 6 puffs of radius 0.24 rising 1.1 over 3.6 s on the translucent material; off at low quality, held at a still frame under reduced motion, which also holds the twinkle and the lantern sway); the back poles share the backdrop's draw (no mesh of their own); the test pins exactly 16 meshes.
9. **As built, Milestone 5, deviations from the text above:** the diagonal light string is gone (commit c9198b7); the apron reaches 8 tiles past the grid (shared `apron-ground.ts`), not 12; a backing board carries the awnings; the six lanterns hang from the two side strands (three each); the back strand is built in two spans; the stall pot's steam came in Milestone 6.

**Tests:**
- `catenary` endpoints equal `a` and `b`, the midpoint is lowered by `sag` (±0.001), and it returns `segments + 1` points.
- `expectEnvRespectsGrid` passes on the fixture; the env stays within budget.
- The bulb `InstancedMesh` has count ≥ 60 (as built: 120, derived per strand from its arc length at the 0.35 spacing).
- After `kit.update(0.5)`, at least one bulb's instance colour has changed, and update allocates nothing: call it 100 times and assert `instanceColor.array` is the same object.
- `buildLevel` still meets the Task 14 limits.

**Look checks** (preset `level-night-market`): dark-blue night with warm string lights and striped awnings; the stalls in the play area are still bright and readable; teal counter tops pop against the dark floor; lights don't cover stations.
**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/environments/night-market` passes, `pnpm typecheck` and `pnpm lint` are clean, `capture.mjs level-night-market` is captured, and the look checks are recorded.

### Task 17: Floating Restaurant environment and water shader
**Difficulty:** hard. A custom water `ShaderMaterial` (waves, toon caustics, shore foam from a CPU distance field, horizon fade), quality scaling, pilings from the layout, and floating props.
**Milestone:** 5.9, 6.1
**Depends on:** Task 14.
**Files:**
- `packages/game-renderer/src/environments/floating-restaurant/water.ts`, `packages/game-renderer/src/environments/floating-restaurant/water.test.ts`
- `packages/game-renderer/src/environments/floating-restaurant/shore-field.ts`, `packages/game-renderer/src/environments/floating-restaurant/shore-field.test.ts`
- `packages/game-renderer/src/environments/floating-restaurant/env.ts`, `packages/game-renderer/src/environments/floating-restaurant/env.test.ts`
- `packages/game-renderer/src/environments/floating-restaurant/register.ts`
- `packages/game-renderer/src/builtins.ts` (append `registerFloatingEnv`)

**Interfaces:**
- Consumes: `LevelLayout`, `THEMES`, the materials (`custom`, `time`), `kit.onQualityChange`.
- Produces: `registerFloatingEnv(registry)`, plus:
  ```ts
  export interface ShoreField { data: Uint8Array; width: number; height: number; originX: number; originZ: number; texelsPerTile: number }
  export function computeShoreField(layout: LevelLayout, texelsPerTile?: number /* 8 */, margin?: number /* 2 tiles */): ShoreField;
  export function createWater(kit: RendererKit, layout: LevelLayout): { mesh: Mesh; material: ShaderMaterial; dispose(): void };
  ```

**Behaviour:**
1. `computeShoreField`:
   - covers the grid plus `margin` tiles on every side;
   - "solid" cells are the in-grid cells that are not `water` (decks, walls and station cells; the gangplank counts as solid);
   - each texel stores `min(1, distance in tiles from its centre to the nearest solid cell) · 255` (0 inside solid; **as built, Milestone 5:** a texel inside the gangplank cell measures its distance to the other solid cells only, so the plank cell reads as open water, a gap, when the plank is pulled in);
   - checks only the 5 × 5 neighbouring cells (the distance is clamped at 1 tile, so farther cells never matter).
   - The texture is a `DataTexture` (`RedFormat`, `UnsignedByteType`, linear filtering), owned by the water and disposed with it.
2. `createWater` makes a `Mesh` with a `PlaneGeometry` of 80 × 80 rotated flat at y -0.25, centred on the grid: `QUALITY_PRESETS[q].waterSegments` × the same segments when `waterWaves` (as built, Milestone 6: 80 at medium, 160 at high), else 1 × 1 (low, and under reduced motion): a single quad with the cheap `water-flat:<theme>` shader (the shore tint, a still foam line, the horizon fade; no waves, caustics or sines). It swaps the geometry on a quality change; both geometries live in the kit cache.
   - The material is a `ShaderMaterial` made via `materials.custom("water:<theme>")`. It does not receive shadows and has no lights. Uniforms:
     - `uTime` (the kit time object);
     - `uDeep` = `THEMES[...].ground`, `uShallow` = `accentB`, `uFoam` = `PALETTE.white`, `uFogColor` = `background`, all as linear `Color`;
     - `uShore` (the texture);
     - `uShoreRect` (`originX`, `originZ`, sizeX, sizeZ; **as built, Milestone 5:** the origin is shifted back half a texel, so texel i is centred on `originX + i / texelsPerTile`);
     - `uWaveAmp` (0.03, or 0 at Low);
     - `uCenter`, `uFadeNear` 22, `uFadeFar` 40.
   - Vertex shader: world `y += uWaveAmp · 0.5 · (sin(x·1.3 + t·1.1) + sin(z·1.7 - t·0.9))`; pass the world xz.
   - Fragment shader:
     - `d` = shore sample (1 outside the rect);
     - `base = mix(uShallow, uDeep, smoothstep(0.0, 1.0, d))`;
     - toon caustics: `n = sin(x·3.1 + sin(z·2.3 + t·0.6)·1.4 + t·0.8) · sin(z·2.7 + sin(x·1.9 - t·0.5)·1.2 - t·0.7)`, add `0.12 · step(0.82, n) · (1.0 - 0.5·d)`;
     - foam where `d < 0.12 + 0.04·sin(t·2 + (x+z)·4)` → `uFoam`;
     - horizon fade: mix to `uFogColor` by `smoothstep(uFadeNear, uFadeFar, distance(xz, uCenter))`;
     - output in linear with `#include <colorspace_fragment>`.
3. **Environment** (`THEMES["floating-restaurant"]`):
   - **Water:** as in rule 2 (dynamic, not merged, because it animates).
   - **Pilings:** one `InstancedMesh` (cylinders of radius 0.07 from y -1.2 to -0.05, `floorSide`) at every outer corner of every solid in-grid cell that touches water (a cell with a 4-neighbour that is water or outside the grid), deduplicated.
   - **Lanterns:** on posts (capsules 1.6 tall, `floorSide`) at the 4 outer deck corners and the two ends of the water channel. Each lantern is a lathe of radius 0.12 in unlit `accentA` with `PALETTE.gold` caps. Under each, a glow disc (radius 0.5, `materials.translucent`, `PALETTE.glow`) on the water.
   - **Floating lanterns:** 10 small lanterns (radius 0.08, unlit `PALETTE.glow`) outside the grid. In `update` they drift on slow circles (radius 1–3, period 40–70 s, `createPrng(71)`) and bob at y = -0.22 + 0.02·sin(t + i).
   - **Boat:** a moored boat outside the left deck (hull extruded from a boat outline 1.8 × 0.6, depth 0.35, `PALETTE.woodDark`, rim `PALETTE.cream`).
   - **Lily pads:** 14 extruded notched discs (`FOOD.carrot.leaf`, radius 0.15–0.3) outside the grid, 3 with pink flowers (`CHEF_STYLES.peach.accent`).
   - **Distant shore:** low hills (flattened spheres) in `FOOD.herbs.mound` darkened 30% at 25–35 units away, and an unlit sun disc in `PALETTE.glow` near the horizon behind the decks.
4. The water channel cells inside the grid (`~`) get no floor. The level builder already skips them.
5. Budget: ≤ 60,000 triangles excluding the water plane (≤ 51,200 at high), ≤ 16 draw calls.

**Tests:**
- `computeShoreField` on a 3 × 1 layout `[floor, water, floor]` with texels per tile 8 and margin 0: a texel in the middle of the water cell has value round(0.5 · 255) ± 8; texels in the floor cells are 0.
- On the floating fixture: every texel in a deck cell is 0, and a texel 2 tiles outside the grid is 255.
- The water material has the uniforms `uTime`, `uDeep`, `uShallow`, `uFoam`, `uShore`, `uShoreRect`, `uWaveAmp`, `uFogColor`, `uCenter`, `uFadeNear` and `uFadeFar`, and `uniforms.uTime === kit.time` (shared).
- `kit.setQuality("low")` makes `uWaveAmp.value === 0` and the plane triangle count 2; `"high"` makes 0.03 and 51,200.
- `expectEnvRespectsGrid` passes (the water at y -0.25 is ground-level dressing).
- The pilings instance count is > 0 and every piling lies outside the walkable deck interior: each sits on a cell corner shared with water or the outside.
- After 100 updates, the floating lanterns moved and allocated nothing (the same `instanceMatrix.array`).
- `buildLevel` for the fixture meets the Task 14 limits (water excluded from the static count).
- Disposing the level view disposes the shore texture once.

**Look checks** (presets `level-floating-restaurant` and `level-floating-restaurant-low`): two wooden decks on teal water with bright foam along the deck edges and a visible gangplank; red lanterns; the water fades into the sunset horizon; caustic lines are subtle; at Low the water is flat but still clearly water with foam.
**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/environments/floating-restaurant` passes, `pnpm typecheck` and `pnpm lint` are clean, both presets are captured, and the look checks are recorded.

### Task 18: Particle effects
**Difficulty:** hard. A pooled, allocation-free, deterministic particle system: 6 instanced "looks", 7 bursts and 6 loops with per-kind physics, quality scaling and object following.
**Milestone:** 6.3
**Depends on:** Tasks 3, 5.
**Files:**
- `packages/game-renderer/src/fx/pool.ts`, `packages/game-renderer/src/fx/pool.test.ts`
- `packages/game-renderer/src/fx/kinds.ts`
- `packages/game-renderer/src/fx/fx-system.ts`, `packages/game-renderer/src/fx/fx-system.test.ts`
- `packages/game-renderer/src/fx/index.ts`
- `packages/game-renderer/src/gallery/views/fx.view.ts` (`export const view: GalleryView`, registered automatically)
- `packages/game-renderer/src/index.ts` (append: `export * from "./fx/index.js";`)

**Interfaces:**
- Consumes: the kit (`own`, `quality`, `onQualityChange`), the materials, `createPrng`, `QUALITY_PRESETS`, `getModelMeta`.
- Produces: the Public API effects section, plus:
  ```ts
  export type ParticleLook = "puff" | "spark" | "fleck" | "confetti" | "flame" | "drop";
  export interface ParticlePool { readonly mesh: InstancedMesh; readonly capacity: number; readonly live: number;
    spawn(p: ParticleSpawn): void; step(dt: number): void; clear(): void }
  export interface ParticleSpawn { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number;
    size: number; grow: number; gravity: number; drag: number; spin: number; r: number; g: number; b: number }
  export function createParticlePool(geometry: BufferGeometry, material: Material, capacity: number): ParticlePool;
  ```

**Behaviour:**
1. **Pools:** structure-of-arrays `Float32Array`s sized to the capacity, used as a ring buffer. When full, `spawn` overwrites the oldest particle. There is no allocation after construction.
   - `step(dt)`: integrate the velocity with gravity and `drag` (`v *= exp(-drag·dt)`) and spin, then write the matrices.
   - Size over life: grows from 0 to `size` over the first 20%, then to `size·grow` at 65%, then shrinks to 0 by the end. Particles fade by shrinking, so there is no transparency sorting.
   - Dead particles get a zero-scale matrix. `mesh.count` is set to the highest live index + 1. `frustumCulled = false`.
2. **Looks** (one `InstancedMesh` each, so 6 draw calls), with capacity at High:
   - `puff`: icosahedron radius 1, detail 0, `materials.matte`, white vertex colour tinted by instance colour; 384;
   - `spark`: octahedron, `materials.unlit`; 256;
   - `fleck`: box, `materials.matte`; 128;
   - `confetti`: plane, `materials.unlit`, double-sided via `materials.custom("fx-confetti", …)`; 256;
   - `flame`: cone with 6 segments and a vertex gradient from `PALETTE.warning` (base) to `PALETTE.glow` (tip), `materials.unlit`; 128;
   - `drop`: sphere 6 × 4, `materials.glossy`; 96.
   - `castShadow` is false on all of them.
3. **Burst kinds** (counts × `particleScale`, rounded, at least 1):
   - `chopFlecks`: 6 flecks in `color`, vy 1.4–2.2, outward 0.6–1.2, gravity -9, size 0.035–0.06, life 0.45, spin 8.
   - `confetti`: 40 confetti in the slot colours plus `CHEF_STYLES.taro.uniform`, vy 3–4.5, spread ±1.5, gravity -5, drag 1.5, flutter spin 10, life 1.4–1.8.
   - `dashPuff`: a ring of 6 puffs in `PALETTE.cream`, outward 1.2, size 0.08, grow 1.8, life 0.35.
   - `splash`: 10 drops in `PALETTE.water`, vy 1.8, outward 0.8, gravity -9, life 0.5, plus 3 puffs in white.
   - `steamPuff`: 8 white puffs, vy 0.8, size 0.1, grow 2.2, life 0.9.
   - `extinguish`: 14 white puffs (size 0.14, grow 2.5, life 1.2) plus 6 smoke puffs.
   - `sparkle`: 12 sparks in `PALETTE.gold`, vy 1.5–2.5, gravity -3, life 0.6.
4. **Loop kinds** (rate per second × intensity × `particleScale`, with fractional accumulation):
   - `steam` 6/s: puffs in `PALETTE.steam`, vy 0.9, x drift ±0.1, size 0.08, grow 2.75, life 0.9–1.3.
   - `frySpatter` 10/s sparks (`PALETTE.glow` and `FOOD.egg.yolk`, vy 1.2–2.0, gravity -6, size 0.025–0.04, life 0.35–0.55) plus 2/s small puffs.
   - `grillSmoke` 3/s: light grey puffs (`PALETTE.ash` lightened 30%), vy 0.6, life 1.4.
   - `smoke` 5/s: `PALETTE.smoke` puffs, vy 0.6, size 0.1, grow 3.5, life 1.6–2.2.
   - `flames` 14/s flames (vy 0.8, size 0.12, life 0.5–0.7, x wobble ±0.06) plus 2/s sparks plus 4/s smoke. (**As built, Milestone 6:** the flame particle is 0.24–0.26 in size, grows 1.5× mid-life, lives 0.5–0.7 s, and has a pale gold to white hot core inside the orange cone; the smoke above a fire lifts 0.95 so it does not hide the flames, with puffs of size 0.08; the plain `smoke` loop has puffs of 0.1 growing 3.5×. Fire and smoke keep a minimum particle scale whatever the quality.)
   - `extinguisherSpray` 40/s: white puffs along `direction` at 3.5 u/s with drag 3 and a ±18° spread cone, size 0.06, grow 5, life 0.5–0.7.
5. **Following:** `loop(kind, object)` reads `object.getWorldPosition` plus its meta `anchors.fx` (rotated by the object's world quaternion) each update into a preallocated vector.
6. **Determinism:** all randomness comes from `createPrng(options.seed ?? 1)`.
7. **Lifecycle:** the system is owned by the kit. A quality change updates `particleScale` (it does not resize pools). `stats()` reports live particles, total capacity and 6 draw calls. The particle geometries live in the kit's geometry cache (ids `fx:<look>`), so the kit disposes them. `FxSystem.dispose` removes `root`, clears the pools and un-tracks itself.
8. **Gallery view `fx`:** one cell per burst and per loop kind on a neutral floor, with all fired at time 0 and the loops running. Presets: `fx` (t = 0.45) and `fx-late` (t = 1.2).

**Tests:**
- A pool with capacity 4: spawning 6 leaves live = 4, and the oldest two were overwritten (check their positions).
- After `life` seconds of `step`, live = 0 and `mesh.count === 0`.
- A particle with gravity -9 and vy 0 has y ≈ -0.5·9·t² (±2%) after t = 0.2 with drag 0.
- `burst("confetti")` at high gives 40 live; at low, 16.
- `loop("steam", p)` with intensity 1 for 2 s at high spawns 12 ± 1 particles; after `stop()`, live reaches 0 within 1.3 s and `active === false`.
- `loop("smoke", obj)` follows the object: moving `obj` by +1 in x moves new spawns by +1.
- 1,000 `update` calls with full loops allocate nothing new: pool arrays are the same objects, and `geometries.stats().created` and `materials.stats().created` don't change.
- The same seed gives identical particle positions on two runs.
- `stats().drawCalls === 6`.

**Look checks** (presets `fx` and `fx-late`): steam rises soft and white; the spatter is a quick bright pop; flames read as fire from above (orange to yellow cones, plus smoke); confetti is colourful and festive; the extinguisher spray is a white cone; nothing looks like stray cubes.
**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/fx` passes, `pnpm typecheck` and `pnpm lint` are clean, both presets are captured, and the look checks are recorded.

### Task 19: Stroke-font text, score pop-ups and countdown
**Difficulty:** medium. A tiny geometric font, including Vietnamese diacritics, with layout and two animated uses, all instanced in two draw calls.
**Milestone:** 6.3, 4.9 (countdown)
**Depends on:** Tasks 3, 5.
**Files:**
- `packages/game-renderer/src/text/glyphs.ts`
- `packages/game-renderer/src/text/layout.ts`, `packages/game-renderer/src/text/layout.test.ts`
- `packages/game-renderer/src/text/text-fx.ts`, `packages/game-renderer/src/text/text-fx.test.ts`
- `packages/game-renderer/src/text/index.ts`
- `packages/game-renderer/src/gallery/views/text.view.ts` (`export const view: GalleryView`, registered automatically)
- `packages/game-renderer/src/index.ts` (append: `export * from "./text/index.js";`)

**Interfaces:**
- Consumes: the kit, the materials, `SLOT_COLOR_HEX`, `PALETTE`.
- Produces: `TextFx` and `createTextFx` (Public API), plus:
  ```ts
  export type Stroke = readonly [number, number, number, number];   // x1, y1, x2, y2 in glyph units (cell 4 wide, cap height 6)
  export const GLYPHS: Readonly<Record<string, readonly Stroke[]>>;  // "0"-"9", "A"-"Z", "+", "-", "!", "?", ".", ",", ":", "Đ"
  export const MARKS: Readonly<Record<string, readonly Stroke[]>>;   // U+0300, U+0301, U+0302, U+0303, U+0306, U+0309, U+031B, U+0323
  export interface StrokeTextLayout { strokes: readonly Stroke[]; width: number; height: number }
  export function layoutStrokeText(text: string): StrokeTextLayout;  // uppercased, NFD, centred on (0, 0)
  ```

**Behaviour:**
1. **Glyphs:** chunky strokes on a 4 × 6 grid (cap height 6); curves are approximated with 2–4 straight strokes. The advance is 5 units, a space is 3.
   - Marks: above-marks sit at y 7–8.5 (stacking 1.6 higher when two are present); the dot below sits at y -1.5; the horn attaches at the top-right of O and U.
   - An unknown character renders as `?` and never throws.
2. **Layout** uppercases the text (`toLocaleUpperCase("vi")`), splits it with `normalize("NFD")`, places each base glyph, attaches the following combining marks to it, and centres the whole layout.
3. **Rendering:** each stroke is one instance of a shared capsule (radius 0.5, straight 1, Y axis) scaled to `(thickness, length, thickness)` and rotated to the stroke direction, with thickness 0.9 glyph units.
   - Two `InstancedMesh`es with capacity 768 each: the front in `materials.unlit` with instance colours, and the backing in `materials.unlit` with `PALETTE.ink`, 1.6× thicker and offset 0.03 back towards the camera's far side. The backing gives contrast without an outline post-process. That makes 2 draw calls.
   - The `root` quaternion copies the camera's each update, so text faces the camera.
4. **Score pop-up:** `"+<amount>"` at a cap height of 0.32 world units in `SLOT_COLOR_HEX.sun`; when `combo > 1`, a second line `"x<combo>"` at 0.22 in `SLOT_COLOR_HEX.coral` 0.3 below.
   - It rises 0.9 over 1.1 s, pops in scale 0 → 1.2 → 1 over the first 0.18 s, and shrinks out over the last 0.25 s.
   - At most 8 pop-ups are live; the oldest is reused.
5. **Countdown:** cap height 2.2 world units at `at` (default: the centre of the last `fitShadow`/level bounds if known, else the origin, at y 2.0).
   - 3, 2 and 1 in `PALETTE.white`: punch scale 1.6 → 1.0 over 0.25 s, hold until 0.85 s, shrink out by 1.0 s.
   - 0 shows `word` (default `"COOK!"`) in `SLOT_COLOR_HEX.sun` for 1.4 s with a 0.3 s wobble (rotation z ±0.08).
   - A new countdown call replaces the current one.
6. Owned by the kit. All per-frame work writes into preallocated matrices.

**Tests:**
- `layoutStrokeText("+32")` has width 3 × 5 - 1 units and every stroke inside the bounds.
- `layoutStrokeText("NẤU!")` contains the circumflex and acute strokes above the A (y > 6) in the order of its NFD decomposition.
- `"Đ"` lays out without `?`; `"@"` lays out as `?` without throwing.
- Every glyph in `GLYPHS` has at least one stroke and all coordinates within x [0, 4] and y [-2, 9].
- `scorePopup` with combo 3 increases the front instance count by the strokes of `"+N"` plus `"X3"`; after 1.2 s the count returns to 0.
- `countdown(0, { word: "NẤU!" })`: strokes are visible at 0.5 s and gone after 1.5 s.
- Calling `countdown(3)` then `countdown(2)` shows only the "2" strokes.
- 9 pop-ups leave 8 live.
- 500 updates allocate nothing new.
- `drawCalls === 2`.

**Look checks** (presets `text` at t = 0.3: a pop-up "+32 x3", the countdown "3", and a second canvas with "COOK!" and "NẤU!"): chunky, toy-like, legible letters with a dark backing; the diacritics sit correctly.
**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/text` passes, `pnpm typecheck` and `pnpm lint` are clean, the `text` preset is captured, and the look checks are recorded.

### Task 20: Overlays: progress rings, warning badge, target highlight, contact shadows
**Difficulty:** medium. Instanced shader rings with per-instance progress, camera-facing badges, and an inverted-hull outline that tracks any target without new materials.
**Milestone:** 4.9 (rings and highlight used by the web scene), 6.3
**Depends on:** Tasks 3, 5.
**Files:**
- `packages/game-renderer/src/overlays/rings.ts`, `packages/game-renderer/src/overlays/rings.test.ts`
- `packages/game-renderer/src/overlays/warning.ts`
- `packages/game-renderer/src/overlays/overlay-layer.ts`, `packages/game-renderer/src/overlays/overlay-layer.test.ts`
- `packages/game-renderer/src/overlays/highlight.ts`, `packages/game-renderer/src/overlays/highlight.test.ts`
- `packages/game-renderer/src/overlays/contact-shadow.ts`, `packages/game-renderer/src/overlays/contact-shadow.test.ts`
- `packages/game-renderer/src/overlays/index.ts`
- `packages/game-renderer/src/gallery/views/overlays.view.ts` (`export const view: GalleryView`, registered automatically)
- `packages/game-renderer/src/index.ts` (append: `export * from "./overlays/index.js";`)

**Interfaces:**
- Consumes: the kit, the materials (`custom`, `time`, `shadowBlob`), `SLOT_COLOR_HEX`, `PALETTE`, `getModelMeta`.
- Produces: the Public API overlays section, plus the internal `RING_COLORS: Readonly<Record<RingKind, number>>`.

**Behaviour:**
1. **Rings:** one `InstancedMesh` of a `PlaneGeometry(1, 1)` with capacity 64 and a `ShaderMaterial` (`materials.custom("overlay-ring")`). Instanced attributes: `aProgress` (float), `aColor` (vec3) and `aFlash` (float).
   - The fragment shader uses polar coordinates of the uv: it discards outside the annulus r ∈ [0.3, 0.5]. The track is `PALETTE.ink`. The filled arc runs from 12 o'clock clockwise for `aProgress · 2π` in `aColor`. When `aFlash` = 1, it alternates with white at 4 Hz using `uTime`.
   - The vertex shader uses `instanceMatrix`.
   - World size 0.42. Each update writes the instance matrices as position plus the camera quaternion, so the rings face the camera.
   - `RING_COLORS`: chop `CHEF_STYLES.basil.uniform` lightened 25%, cook `SLOT_COLOR_HEX.sun`, wash `SLOT_COLOR_HEX.sky`, burn `PALETTE.warning` (`aFlash` = 1).
   - Ids map to instance slots through a `Map<string, number>` with a free list. Removing a ring swaps the last instance into the freed slot.
2. **Warning badge:** one `InstancedMesh` (capacity 32) of a baked geometry: a red disc (cylinder of radius 0.16 and height 0.03, `PALETTE.warning`) plus a white "!" (a capsule bar and a dot, `PALETTE.white`) on the front face, in `materials.unlit`.
   - Placed 0.42 above `at`, facing the camera, bobbing ±0.04 at 3 Hz.
   - Pops in with scale 0 → 1.2 → 1 over 0.2 s from when it was set.
3. **Target highlight:** an inverted hull. For each visible `Mesh` under the target (the target itself included; dynamic children too), a hull `Mesh` from a pool that shares the source geometry. Its material is `materials.custom("overlay-hull")`, a `ShaderMaterial` with `side: BackSide` and `depthWrite` on.
   - Vertex: `position + normal · (uWidth / length(modelMatrix[0].xyz))` with `uWidth = 0.025`. The model's own scale is cancelled in the shader, so contents scaled 0.55 get the same 0.025-unit outline, with no per-object uniforms.
   - Colour `uColor` = slot colour; brightness pulses 0.85–1.0 at 2 Hz.
   - Hull meshes have `matrixAutoUpdate = false` and copy the source's `matrixWorld` each update.
   - `setTarget(null)` hides all hulls. Changing target reuses the pool (it grows to the largest needed and never shrinks).
   - `setSlot` changes `uColor`, a single uniform. There is one local player, so one material suffices.
4. **Contact shadow:** `createContactShadow(kit, radius)` makes a `Mesh` of a `CircleGeometry` in the cache bucket `round(radius / 0.05) · 0.05`, rotated flat at y 0.003, with `materials.shadowBlob`, `renderOrder` -1 and `castShadow` false.
5. The `OverlayLayer` and `TargetHighlight` are owned by the kit; disposal un-tracks them. All three overlay kinds make at most 3 draw calls.
6. **Gallery view `overlays`:** a starter counter row with rings at 0.25, 0.5, 0.75 and 1 of each kind, a burn ring with a warning badge, the highlight on a counter, a board and a floor carrot, and contact shadows under three items. Preset: `overlays` (t = 0.3).

**Tests:**
- `setRing("a", p, { kind: "chop", progress: 0.5 })` makes `count === 1` and `aProgress[0] === 0.5`.
- After `setRing("b", …)` and `setRing("a", null)`, count = 1 and the slot holds b's progress.
- The burn kind sets `aFlash` to 1.
- 64 rings fit; the 65th throws an `Error` mentioning the capacity.
- The ring instance matrix rotation equals the camera quaternion after `kit.update(dt, camera)`.
- `setWarning("x", p)` gives count 1 and scale 0 at t = 0 and 1 at t = 0.3 (±0.05).
- `TargetHighlight.setTarget(counterModel)` creates as many hulls as the target has meshes, each sharing its source's geometry and using the single hull material. Switching to a carrot keeps the pool size and hides the extra hulls. `setTarget(null)` hides all.
- `createContactShadow(kit, 0.3)` twice gives the same geometry, and radius 0.31 maps to the same bucket.
- No overlay call creates a material after the first use.

**Look checks** (preset `overlays`): rings are crisp, readable at 50 px per tile and face the camera; burn rings flash; the "!" badge is unmissable; the highlight outline reads clearly in slot colour on stations and items; contact shadows anchor items on the floor.
**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/overlays` passes, `pnpm typecheck` and `pnpm lint` are clean, the `overlays` preset is captured, and the look checks are recorded.

### Task 21: Consistency, budgets and disposal audit
**Difficulty:** medium. Cross-cutting checks over everything, plus reconciling with the real game-content names.
**Milestone:** 4.8, 5.9, 6.1, 6.9 (performance check support)
**Depends on:** all earlier tasks; content track data for every ingredient and level and `modelKeys.ts` (built: content Tasks 2–8).
**Files:**
- `packages/game-renderer/src/audit/coverage.test.ts`
- `packages/game-renderer/src/audit/budgets.test.ts`
- `packages/game-renderer/src/audit/disposal.test.ts`
- `packages/game-renderer/src/audit/source-rules.test.ts`
- `packages/game-renderer/src/audit/content-consistency.test.ts`
- `packages/game-renderer/src/audit/public-api.test.ts`

**Interfaces:**
- Consumes: the whole package; from `@kc/game-content` (test files only) `CHEFS`, `listIngredients`, `listLevels`, `getLevel`, `requiredModelKeys` and `ingredientModelKeys`, exactly as listed in "Assumptions to reconcile" item 5.
- Produces: tests only.
- Test files have no Node types (`types: []`): read source files with `import.meta.glob("../**/*.ts", { query: "?raw", import: "default", eager: true })` (declare the `glob` signature locally on `ImportMeta` if the types are missing), never `node:fs`; read the report flag as `(globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.["KC_BUDGET_REPORT"]`.

**Behaviour:** this task adds no runtime code. It only adds the six test files below. If a test exposes a defect in an earlier task's module, fix that module in this task's commit and name the defect in the commit body.

**Tests:**
1. **Coverage:**
   - for every key in `ALL_MODEL_KEYS`: `kit.registry.isBlockout(key) === false`, and `createSync(key)` succeeds (for env keys, with the fixture layout as the variant);
   - for every station key × theme and every look, `getModelMeta(obj)` is non-null with the right family.
2. **Budgets:** every key is within its family's triangle and draw-call budget (`BUDGETS`); every level fixture's `buildLevel` meets the static limits.
   - Frame budget: a scene with the starter level, 4 `createChef`s, 40 random item models, the fx system after 1 s of all loops, text and overlays stays at ≤ 140 draw calls and ≤ 300,000 triangles.
   - Log a table of the measurements to the test output only when `process.env.KC_BUDGET_REPORT` is set (silent by default).
3. **Disposal:** create a kit; create every key twice; build every level; create the fx, text, overlays, highlight, lighting rig, 4 chefs and the icon stage; run 120 updates; call `kit.dispose()`.
   - Every geometry, material and texture reachable from all of those objects has fired its `dispose` event exactly once (collect them by traversal before disposing).
   - `stats()` shows disposed = created for the geometry cache and the material library.
   - `kit.dispose()` again changes nothing.
4. **Source rules** (read files with `import.meta.glob`, as above):
   - no colour literal (`/0x[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{6}\b/`) in `src/**/*.ts` outside `src/style/` and `*.test.ts`;
   - no `new (MeshStandardMaterial|MeshBasicMaterial|MeshPhongMaterial|MeshLambertMaterial|ShaderMaterial|PointsMaterial)\(` outside `src/materials.ts` or a line inside a `materials.custom(` callback (check that the file contains `materials.custom(` and the `new` is within 3 lines of it);
   - no `Math.random` in `src/`;
   - no import of `@kc/game-core`, `react` or `@react-three`.
5. **Content consistency:**
   - every chef id in content `CHEFS` is in `CHEF_IDS` and vice versa;
   - every content ingredient id is in `INGREDIENT_IDS`, and every state reachable through its transitions has a look (`raw` always; `chopped` if a transition with `via: "chop"` exists; `cooked` if a transition with another `via` exists; `cooked:<m>` keys exist only for methods `m` it has a transition `via: m` for);
   - **model keys against content:** every key of `requiredModelKeys()` (134 since Milestone 12, 128 since Milestone 10, 97 before) is in `ALL_MODEL_KEYS` and resolves in a fresh kit. Every key of `ALL_MODEL_KEYS` that is not in `requiredModelKeys()` must be an optional method-specific look `ingredient:<id>:cooked:<m>` whose ingredient has a transition `via: m`, and the test lists them: today exactly `ingredient:egg:cooked:fry` and `ingredient:egg:cooked:boil` (the egg is the one ingredient with two cook methods and a look per method; content's `requiredModelKeys()` leaves method-specific keys out by design, and `ingredientModelKeys("egg", "cooked", "fry")` asks for the method key first). The filled breads (Milestone 11) are checked on their own: exactly the sets of fillings that the recipes with bread reach. The keys of what moves or signals (Milestone 12: `walker:…`, `vehicle:…`, `hazard:…`, `prop:…`) are excepted too, because a mechanic has no model key in the content. Any other extra renderer key fails the test, so it must be removed or explained here;
   - for every content ingredient, every state it can reach (plus `burnt`) and every method it has, at least one key of `ingredientModelKeys(id, state, method)` resolves in the registry. The renderer never registers `ingredient:<id>:burnt:<method>` (it does not parse, and every ingredient has one `burnt` look), so for burnt food the second key, `ingredient:<id>:burnt`, is the one that resolves;
   - the `LEVEL_FIXTURES` rows and crate legends equal the content level grids (`getLevel(id).grid` and `.crates` for every id in `listLevels({ includeTest: true })`), so the gallery shows the real levels.
6. **Public API:** `src/index.ts` exports every value name listed in this plan's `## Public API` (check `typeof` is `function` or `object` for each).
7. Console: the whole audit runs under `captureConsole()` and asserts zero warnings (for example, three's deprecation messages).

**As built (Milestone 4 and 5):** the audit files are in `packages/game-renderer/src/audit/` (plus `helpers.ts`). The Milestone 5 re-run is complete: no `it.todo` is left, `audit/milestone5.ts` is deleted, all 99 model keys are built, and the busy frame is asserted for every real level with the water counted (calls / triangles, limits 140 / 300,000): starter-kitchen 112 / 141,285; night-market 123 / 181,766 (Milestone 6: 124 calls with the steam column, gangplank model 4 calls, carried items and fire larger; the triangle figures here were not re-measured); floating-restaurant 122 / 257,274 (51,200 of them water at high); test-kitchen 110 / 108,445. Level static totals: starter-kitchen 6 draw calls / 54,539 triangles (after the contrast pass), night-market 15 / 88,972, floating-restaurant 11 / 117,532 without the water plane, test-kitchen 4 / 21,699. The water plane is marked explicitly (`markWaterPlane` sets a `userData` flag on that one mesh in `createWater`; at most one per level, only `env:floating-restaurant` has one) and is excluded only from the static count and the environment's triangle budget, which gives it a budget of its own (51,200 triangles at high). The audit also moved the lighting colours to `LIGHTING_COLORS` and `SHADOW_COLOR`, its source rules add "no textures or loaders" (the one exception is `shore-field.ts`, a single `DataTexture`), and the floating counter top is `0x8cc4cc` (contrast 1.66 against deck A, 2.08 against deck B, with a floating-specific floor of 1.5 where the project's target is 2).

**Done when:** `pnpm exec vitest run --project @kc/game-renderer packages/game-renderer/src/audit` passes, the full `pnpm exec vitest run --project @kc/game-renderer` is green and silent, `pnpm typecheck` and `pnpm lint` are clean, and `node packages/game-renderer/gallery/capture.mjs all` exits 0. A final look over all PNGs (consistent palette, proportions and bevels across families; nothing reads as a raw primitive) is recorded in the commit body.
