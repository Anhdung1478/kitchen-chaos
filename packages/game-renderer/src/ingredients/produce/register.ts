import { burntModel, ingredientModel, registerIngredient } from "../common";
import type { ModelRegistry } from "../../registry";
import { FOOD } from "../../style/palette";
import { carrotCoins, carrotRaw } from "./carrot";
import { cucumberRaw, cucumberSlices } from "./cucumber";
import { herbsChopped, herbsRaw } from "./herbs";
import { lettuceChopped, lettuceRaw } from "./lettuce";
import { onionChopped, onionRaw } from "./onion";
import { mottlePotato, potatoChunks, potatoRaw } from "./potato";
import { shadedModel } from "./shared";

/** Registers every look of carrot, cucumber, onion, lettuce, herbs and potato (blockouts replaced). */
export function registerProduce(registry: ModelRegistry): void {
  registerIngredient(registry, "carrot", {
    raw: (ctx) => ingredientModel(ctx, "carrot", "raw", carrotRaw),
    chopped: (ctx) => ingredientModel(ctx, "carrot", "chopped", () => carrotCoins(false)),
    cooked: (ctx) => ingredientModel(ctx, "carrot", "cooked", () => carrotCoins(true)),
    burnt: (ctx) =>
      burntModel(ctx, "carrot", () => carrotCoins(true), [
        [FOOD.carrot.leaf, FOOD.carrot.burntLeaf],
        [FOOD.carrot.cookedCore, FOOD.carrot.burntCore],
      ]),
  });
  registerIngredient(registry, "cucumber", {
    raw: (ctx) => ingredientModel(ctx, "cucumber", "raw", cucumberRaw),
    chopped: (ctx) => ingredientModel(ctx, "cucumber", "chopped", cucumberSlices),
    burnt: (ctx) =>
      burntModel(ctx, "cucumber", cucumberRaw, [[FOOD.cucumber.cut, FOOD.cucumber.burntCut]]),
  });
  registerIngredient(registry, "onion", {
    raw: (ctx) => ingredientModel(ctx, "onion", "raw", onionRaw),
    chopped: (ctx) => ingredientModel(ctx, "onion", "chopped", onionChopped),
    burnt: (ctx) => burntModel(ctx, "onion", onionRaw),
  });
  registerIngredient(registry, "lettuce", {
    raw: (ctx) => ingredientModel(ctx, "lettuce", "raw", lettuceRaw),
    chopped: (ctx) => ingredientModel(ctx, "lettuce", "chopped", lettuceChopped),
    burnt: (ctx) =>
      burntModel(ctx, "lettuce", lettuceRaw, [[FOOD.lettuce.rib, FOOD.lettuce.burntRib]]),
  });
  registerIngredient(registry, "herbs", {
    raw: (ctx) => ingredientModel(ctx, "herbs", "raw", herbsRaw),
    chopped: (ctx) => ingredientModel(ctx, "herbs", "chopped", herbsChopped),
    burnt: (ctx) =>
      burntModel(ctx, "herbs", herbsRaw, [
        [FOOD.herbs.raw, FOOD.herbs.burntLeaf],
        [FOOD.herbs.leafLight, FOOD.herbs.burntLeaf],
      ]),
  });
  registerIngredient(registry, "potato", {
    raw: (ctx) => shadedModel(ctx, "potato", "raw", potatoRaw, mottlePotato),
    chopped: (ctx) => ingredientModel(ctx, "potato", "chopped", () => potatoChunks(false)),
    cooked: (ctx) => ingredientModel(ctx, "potato", "cooked", () => potatoChunks(true)),
    burnt: (ctx) =>
      burntModel(ctx, "potato", () => potatoChunks(true), [
        [FOOD.potato.cooked, FOOD.potato.burntFlesh],
      ]),
  });
}
