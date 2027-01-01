import type { IngredientLook } from "../../keys";
import type { ModelRegistry } from "../../registry";
import { burntModel, ingredientModel, registerIngredient } from "../common";
import { burntPainted, paintedModel, type PaintedLook } from "../painted";
import { onionChopped, onionRaw } from "./onion";
import { carrotChopped, carrotCooked, carrotRaw } from "./paint/carrot";
import { cucumberChopped, cucumberRaw } from "./paint/cucumber";
import { herbsChopped, herbsRaw } from "./paint/herbs";
import { lettuceChopped, lettuceRaw } from "./paint/lettuce";
import { potatoChopped, potatoCooked, potatoRaw } from "./paint/potato";

/** The painted looks. Every one lies on the topping layer; `pieces` counts the separate things that are seen. */
const LOOKS = {
  carrot: {
    raw: { build: carrotRaw, material: "matte", layer: "topping", pieces: 1 },
    chopped: { build: carrotChopped, material: "matte", layer: "topping", pieces: 6 },
    cooked: {
      build: carrotCooked,
      material: "glossy",
      light: { reach: 0.04 },
      layer: "topping",
      pieces: 7,
    },
  },
  cucumber: {
    raw: { build: cucumberRaw, material: "matte", layer: "topping", pieces: 1 },
    chopped: {
      build: cucumberChopped,
      material: "matte",
      light: { reach: 0.04 },
      layer: "topping",
      pieces: 7,
    },
  },
  lettuce: {
    raw: {
      build: lettuceRaw,
      material: "matte",
      light: { reach: 0.05, shade: 0.6 },
      layer: "topping",
      pieces: 1,
    },
    chopped: {
      build: lettuceChopped,
      material: "matte",
      light: { reach: 0.035, shade: 0.8 },
      layer: "topping",
      pieces: 7,
    },
  },
  herbs: {
    raw: {
      build: herbsRaw,
      material: "matte",
      light: { reach: 0.05, glow: 0.5 },
      layer: "topping",
      pieces: 1,
    },
    chopped: {
      build: herbsChopped,
      material: "matte",
      light: { reach: 0.04, glow: 0.35 },
      layer: "topping",
      pieces: 16,
    },
  },
  potato: {
    raw: {
      build: potatoRaw,
      material: "matte",
      light: { reach: 0.09 },
      layer: "topping",
      pieces: 1,
    },
    chopped: {
      build: potatoChopped,
      material: "matte",
      light: { reach: 0.05 },
      layer: "topping",
      pieces: 5,
    },
    cooked: {
      build: potatoCooked,
      material: "glossy",
      light: { reach: 0.05, shade: 0.7 },
      layer: "topping",
      pieces: 8,
    },
  },
} as const satisfies Record<string, Partial<Record<IngredientLook, PaintedLook>>>;

/** Registers every look of carrot, cucumber, onion, lettuce, herbs and potato (blockouts replaced). */
export function registerProduce(registry: ModelRegistry): void {
  registerIngredient(registry, "carrot", {
    raw: (ctx) => paintedModel(ctx, "carrot", "raw", LOOKS.carrot.raw),
    chopped: (ctx) => paintedModel(ctx, "carrot", "chopped", LOOKS.carrot.chopped),
    cooked: (ctx) => paintedModel(ctx, "carrot", "cooked", LOOKS.carrot.cooked),
    burnt: (ctx) => burntPainted(ctx, "carrot", "cooked", LOOKS.carrot.cooked),
  });
  registerIngredient(registry, "cucumber", {
    raw: (ctx) => paintedModel(ctx, "cucumber", "raw", LOOKS.cucumber.raw),
    chopped: (ctx) => paintedModel(ctx, "cucumber", "chopped", LOOKS.cucumber.chopped),
    burnt: (ctx) => burntPainted(ctx, "cucumber", "raw", LOOKS.cucumber.raw),
  });
  registerIngredient(registry, "onion", {
    raw: (ctx) => ingredientModel(ctx, "onion", "raw", onionRaw),
    chopped: (ctx) => ingredientModel(ctx, "onion", "chopped", onionChopped),
    burnt: (ctx) => burntModel(ctx, "onion", onionRaw),
  });
  registerIngredient(registry, "lettuce", {
    raw: (ctx) => paintedModel(ctx, "lettuce", "raw", LOOKS.lettuce.raw),
    chopped: (ctx) => paintedModel(ctx, "lettuce", "chopped", LOOKS.lettuce.chopped),
    burnt: (ctx) => burntPainted(ctx, "lettuce", "raw", LOOKS.lettuce.raw),
  });
  registerIngredient(registry, "herbs", {
    raw: (ctx) => paintedModel(ctx, "herbs", "raw", LOOKS.herbs.raw),
    chopped: (ctx) => paintedModel(ctx, "herbs", "chopped", LOOKS.herbs.chopped),
    burnt: (ctx) => burntPainted(ctx, "herbs", "raw", LOOKS.herbs.raw),
  });
  registerIngredient(registry, "potato", {
    raw: (ctx) => paintedModel(ctx, "potato", "raw", LOOKS.potato.raw),
    chopped: (ctx) => paintedModel(ctx, "potato", "chopped", LOOKS.potato.chopped),
    cooked: (ctx) => paintedModel(ctx, "potato", "cooked", LOOKS.potato.cooked),
    burnt: (ctx) => burntPainted(ctx, "potato", "cooked", LOOKS.potato.cooked),
  });
}
