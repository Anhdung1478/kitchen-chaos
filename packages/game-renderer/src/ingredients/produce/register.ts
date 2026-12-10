import { burntModel, ingredientModel, registerIngredient } from "../common";
import type { ModelRegistry } from "../../registry";
import { carrotCoins, carrotRaw } from "./carrot";
import { cucumberRaw, cucumberSlices, stripeCucumber } from "./cucumber";
import { herbsChopped, herbsRaw } from "./herbs";
import { lettuceChopped, lettuceRaw } from "./lettuce";
import { onionChopped, onionRaw, streakOnion } from "./onion";
import { mottlePotato, potatoCubes, potatoRaw } from "./potato";
import { fixBurntNormals, shadedModel } from "./shared";

/** Registers every look of carrot, cucumber, onion, lettuce, herbs and potato (blockouts replaced). */
export function registerProduce(registry: ModelRegistry): void {
  registerIngredient(registry, "carrot", {
    raw: (ctx) => ingredientModel(ctx, "carrot", "raw", carrotRaw),
    chopped: (ctx) => ingredientModel(ctx, "carrot", "chopped", () => carrotCoins(false)),
    cooked: (ctx) => ingredientModel(ctx, "carrot", "cooked", () => carrotCoins(true)),
    burnt: (ctx) => fixBurntNormals(burntModel(ctx, "carrot", () => carrotCoins(true))),
  });
  registerIngredient(registry, "cucumber", {
    raw: (ctx) => shadedModel(ctx, "cucumber", "raw", cucumberRaw, stripeCucumber),
    chopped: (ctx) => ingredientModel(ctx, "cucumber", "chopped", cucumberSlices),
    burnt: (ctx) => fixBurntNormals(burntModel(ctx, "cucumber", cucumberRaw)),
  });
  registerIngredient(registry, "onion", {
    raw: (ctx) => shadedModel(ctx, "onion", "raw", onionRaw, streakOnion),
    chopped: (ctx) => ingredientModel(ctx, "onion", "chopped", onionChopped),
    burnt: (ctx) => fixBurntNormals(burntModel(ctx, "onion", onionRaw)),
  });
  registerIngredient(registry, "lettuce", {
    raw: (ctx) => ingredientModel(ctx, "lettuce", "raw", lettuceRaw),
    chopped: (ctx) => ingredientModel(ctx, "lettuce", "chopped", lettuceChopped),
    burnt: (ctx) => fixBurntNormals(burntModel(ctx, "lettuce", lettuceRaw)),
  });
  registerIngredient(registry, "herbs", {
    raw: (ctx) => ingredientModel(ctx, "herbs", "raw", herbsRaw),
    chopped: (ctx) => ingredientModel(ctx, "herbs", "chopped", herbsChopped),
    burnt: (ctx) => fixBurntNormals(burntModel(ctx, "herbs", herbsRaw)),
  });
  registerIngredient(registry, "potato", {
    raw: (ctx) => shadedModel(ctx, "potato", "raw", potatoRaw, mottlePotato),
    chopped: (ctx) => ingredientModel(ctx, "potato", "chopped", () => potatoCubes(false)),
    cooked: (ctx) => ingredientModel(ctx, "potato", "cooked", () => potatoCubes(true)),
    burnt: (ctx) => fixBurntNormals(burntModel(ctx, "potato", () => potatoCubes(true))),
  });
}
