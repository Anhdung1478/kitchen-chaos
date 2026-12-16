import { describe, expect, it } from "vitest";
import * as api from "../index";

/** Every value the plan's "## Public API" lists, by kind. */
const FUNCTIONS = [
  "parseModelKey",
  "formatModelKey",
  "fallbackKeys",
  "modelKeyForItem",
  "getModelMeta",
  "createRendererKit",
  "liquidFor",
  "setCookwareLiquid",
  "setStackCounts",
  "setHeatActive",
  "arrangeContents",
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
  "LEVEL_IDS",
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
});
