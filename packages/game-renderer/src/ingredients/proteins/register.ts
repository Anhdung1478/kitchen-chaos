import { Color, type BufferGeometry } from "three";
import type { ModelContext, ModelRegistry } from "../../registry";
import type { RendererKit } from "../../kit";
import { merge } from "../../paint";
import { PAINT_BROTH_POT_FLOOR } from "../../style/paint-proteins";
import { burntModel, inVessel, registerIngredient } from "../common";
import { shadedModel } from "../helpers";
import { burntPainted, paintedModel, type PaintedLook } from "../painted";
import { ENAMEL, smallPot } from "../vessels";
import { beefChopped, beefRaw } from "./paint/beef";
import { bonesInPot, bonesRaw, brothInPot } from "./paint/bones";
import { chickenChopped, chickenCooked, chickenRaw } from "./paint/chicken";
import { eggBoiled, eggFried } from "./paint/egg";
import { porkChopped, porkCooked, porkRaw } from "./paint/pork";
import { toyEggRaw } from "./paint/toy-egg";
import { shrimpModel } from "./shrimp";

/** A look that lies on top of what holds it, as every protein but the broth does. */
const topping = (
  build: () => BufferGeometry,
  material: PaintedLook["material"],
  light: PaintedLook["light"],
  pieces = 1,
): PaintedLook => ({ build, material, light, layer: "topping", pieces });

const PORK_RAW = topping(porkRaw, "matte", { reach: 0.035, shade: 0.75 });
const PORK_CHOPPED = topping(porkChopped, "matte", { reach: 0.02 }, 3);
const PORK_COOKED = topping(porkCooked, "glossy", { reach: 0.02 }, 3);
const BEEF_RAW = topping(beefRaw, "matte", { reach: 0.03 });
const BEEF_CHOPPED = topping(beefChopped, "matte", { reach: 0.012, shade: 0.8 }, 4);
const CHICKEN_RAW = topping(chickenRaw, "matte", { reach: 0.06, shade: 0.7 });
const CHICKEN_CHOPPED = topping(chickenChopped, "matte", { reach: 0.035, shade: 0.8 }, 4);
// The shade is light enough that boiled chicken is clearly brighter than the chopped raw pieces of the same shape.
const CHICKEN_COOKED = topping(chickenCooked, "glossy", { reach: 0.022, shade: 0.85 }, 4);
// The owner chose this raw egg: it brings its own shading and is glossy, unlike every other raw look.
const EGG_RAW = topping(toyEggRaw, "glossy", false);
const EGG_BOILED = topping(eggBoiled, "glossy", { reach: 0.04, shade: 0.8, glow: 0.4 }, 2);
const EGG_FRIED = topping(eggFried, "glossy", { reach: 0.012, shade: 0.6 });
const BONES_RAW = topping(bonesRaw, "matte", { reach: 0.04 });
const BROTH: PaintedLook = {
  build: brothInPot,
  material: "liquid",
  light: { reach: 0.02, shade: 0.5 },
  layer: "liquid",
  pieces: 1,
};

/** The small enamel pot the broth stands in, with the boiled bones that stand in it: both are the vessel. */
function brothPot(kit: RendererKit): BufferGeometry {
  return kit.geometries.get("ingredient:vessel:pot:broth-and-bones", () =>
    merge([
      smallPot(kit, "painted-broth", ENAMEL, new Color(PAINT_BROTH_POT_FLOOR).getHex()).clone(),
      bonesInPot(),
    ]),
  );
}

/** Registers every look of pork, beef, chicken, shrimp, egg and soup-bones (blockouts replaced). */
export function registerProteins(registry: ModelRegistry): void {
  registerIngredient(registry, "pork", {
    raw: (ctx) => paintedModel(ctx, "pork", "raw", PORK_RAW),
    chopped: (ctx) => paintedModel(ctx, "pork", "chopped", PORK_CHOPPED),
    cooked: (ctx) => paintedModel(ctx, "pork", "cooked", PORK_COOKED),
    burnt: (ctx) => burntPainted(ctx, "pork", "cooked", PORK_COOKED),
  });
  registerIngredient(registry, "beef", {
    raw: (ctx) => paintedModel(ctx, "beef", "raw", BEEF_RAW),
    chopped: (ctx) => paintedModel(ctx, "beef", "chopped", BEEF_CHOPPED),
    burnt: (ctx) => burntPainted(ctx, "beef", "raw", BEEF_RAW),
  });
  registerIngredient(registry, "chicken", {
    raw: (ctx) => paintedModel(ctx, "chicken", "raw", CHICKEN_RAW),
    chopped: (ctx) => paintedModel(ctx, "chicken", "chopped", CHICKEN_CHOPPED),
    cooked: (ctx) => paintedModel(ctx, "chicken", "cooked", CHICKEN_COOKED),
    burnt: (ctx) => burntPainted(ctx, "chicken", "cooked", CHICKEN_COOKED),
  });
  registerIngredient(registry, "shrimp", {
    raw: (ctx) => {
      const model = shrimpModel(false);
      return shadedModel(ctx, "shrimp", "raw", model.build, model.shade);
    },
    cooked: (ctx) => {
      const model = shrimpModel(true);
      return shadedModel(ctx, "shrimp", "cooked", model.build, model.shade);
    },
    burnt: (ctx) => burntModel(ctx, "shrimp", shrimpModel(true).build),
  });
  // "cooked" is the fallback look for a method without its own model: it is the boiled egg, sharing its geometry.
  const boiled = (ctx: ModelContext) => paintedModel(ctx, "egg", "cooked:boil", EGG_BOILED);
  registerIngredient(registry, "egg", {
    raw: (ctx) => paintedModel(ctx, "egg", "raw", EGG_RAW),
    cooked: boiled,
    "cooked:boil": boiled,
    "cooked:fry": (ctx) => paintedModel(ctx, "egg", "cooked:fry", EGG_FRIED),
    burnt: (ctx) => burntPainted(ctx, "egg", "cooked:fry", EGG_FRIED),
  });
  registerIngredient(registry, "soup-bones", {
    raw: (ctx) => paintedModel(ctx, "soup-bones", "raw", BONES_RAW),
    cooked: (ctx) =>
      inVessel(paintedModel(ctx, "soup-bones", "cooked", BROTH), ctx, brothPot(ctx.kit)),
    burnt: (ctx) => burntPainted(ctx, "soup-bones", "raw", BONES_RAW),
  });
}
