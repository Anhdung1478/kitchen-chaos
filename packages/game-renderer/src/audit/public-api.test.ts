import { describe, expect, it } from "vitest";
import * as api from "../index";

/** Every value the plan's "## Public API" lists, by kind. */
const FUNCTIONS = [
  "parseModelKey",
  "formatModelKey",
  "fallbackKeys",
  "modelKeyForItem",
  "filledBreadKey",
  "platedBreadKey",
  "getModelMeta",
  "createRendererKit",
  "liquidFor",
  "setCookwareLiquid",
  "setStackCounts",
  "getStackCounts",
  "setArrivingDish",
  "stackPoint",
  "setHeatActive",
  "arrangeContents",
  "dressBowls",
  "createChef",
  "getChefRig",
  "yawFromGridDirection",
  "buildLevel",
  "inferFacing",
  "tileToWorld",
  "createFxSystem",
  "fxColorFor",
  "createTextFx",
  "createOverlayLayer",
  "createTargetHighlight",
  "createContactShadow",
  "fitGameCamera",
  "pixelsPerTile",
  "createIconStage",
  "createLightingRig",
  "UnknownModelKeyError",
  "ModelNotReadyError",
] as const;
const OBJECTS = [
  "INGREDIENT_IDS",
  "INGREDIENT_STATES",
  "COOK_METHODS",
  "COOKWARE_IDS",
  "CONTAINER_IDS",
  "EQUIPMENT_IDS",
  "STATION_TYPES",
  "TILE_TYPES",
  "RECIPE_IDS",
  "LEVEL_THEMES",
  "CHEF_IDS",
  "SLOT_COLORS",
  "INGREDIENT_LOOKS",
  "ALL_MODEL_KEYS",
  "SLOT_COLOR_HEX",
  "CHEF_COLOR_HEX",
  "INGREDIENT_COLOR_HEX",
  "DIMENSIONS",
  "QUALITY_PRESETS",
  "RENDER_SETTINGS",
] as const;

/**
 * Runtime exports the index has beyond the plan's list (tokens, geometry builders, registrars, test aids). The web
 * track uses none of them today; the package's own gallery and tests do. Listed so that an accidental export fails.
 */
const EXTRA_EXPORTS = [
  "BEVEL",
  "BLEND_RATE",
  "BUDGETS",
  "CHEF_ACTIVITIES",
  "CHEF_BONES",
  "CHEF_GESTURES",
  "CHEF_LOCOMOTIONS",
  "CHEF_STYLES",
  "CHEF_TOOLS",
  "DEFAULT_ANCHORS",
  "FOOD",
  "FX_BURST_KINDS",
  "FX_LOOP_KINDS",
  "FX_MAX_DT",
  "GESTURE_BLEND_RATE",
  "GESTURE_DURATIONS",
  "GLYPHS",
  "HAZARD_IDS",
  "LEVEL_FIXTURES",
  "LAMPS",
  "LIGHTING_COLORS",
  "LIGHTING_PRESETS",
  "LOOK_CAPACITY",
  "MARKS",
  "MATERIAL_SETTINGS",
  "PALETTE",
  "PARTICLE_LOOKS",
  "PIECE_LAYOUTS",
  "POSES",
  "PROP_IDS",
  "RIG_MAX_DT",
  "RIG_MAX_SPEED",
  "RING_COLORS",
  "SEGMENTS",
  "SHADOW_COLOR",
  "STATION_ICON_OUTLINES",
  "TEXT_COUNTDOWN",
  "TEXT_ITEM_CAPACITY",
  "TEXT_ITEM_STROKES",
  "TEXT_POPUP",
  "TEXT_STROKE_CAPACITY",
  "THEMES",
  "THROW_RELEASE_AT",
  "TILE_SIZE",
  "TURN_RATE",
  "VEHICLE_IDS",
  "WALKER_LOOKS",
  "bakeParts",
  "bowlGeometry",
  "buildChefModel",
  "buildShape",
  "charredCopy",
  "createGeometryCache",
  "createLightPools",
  "createMaterialLibrary",
  "createModelRegistry",
  "createParticlePool",
  "createPrng",
  "createPile",
  "deform",
  "floorGeometry",
  "isDynamic",
  "instancedMaterial",
  "layoutFromAscii",
  "layoutStrokeText",
  "linearRgb",
  "markDynamic",
  "meanLuminance",
  "mergeStatic",
  "normalizeGeometry",
  "plateGeometry",
  "recolor",
  "registerChefs",
  "registerCookware",
  "registerDishes",
  "registerStations",
  "setGangplankState",
  "setModelMeta",
  "setSteamerLid",
  "transformed",
  "triangleCount",
  "wallGeometry",
] as const;

describe("the public API", () => {
  const exported = api as Record<string, unknown>;

  it.each(FUNCTIONS)("exports the function %s", (name) => {
    expect(typeof exported[name]).toBe("function");
  });

  it.each(OBJECTS)("exports the object %s", (name) => {
    expect(typeof exported[name]).toBe("object");
  });

  it("exports CAMERA_ELEVATION_DEG as 55", () => {
    expect(exported["CAMERA_ELEVATION_DEG"]).toBe(55);
  });

  it("does not export the gallery", () => {
    expect(Object.keys(exported).filter((k) => /gallery/i.test(k))).toEqual([]);
  });

  it("exports exactly the plan's values plus the listed extras", () => {
    const expected = [...FUNCTIONS, ...OBJECTS, "CAMERA_ELEVATION_DEG", ...EXTRA_EXPORTS].sort();
    expect(Object.keys(exported).sort()).toEqual(expected);
  });
});
