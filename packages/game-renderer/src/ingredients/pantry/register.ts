import type { ModelRegistry } from "../../registry";
import { burntModel, ingredientModel, registerIngredient } from "../common";
import { shadedModel } from "../helpers";
import { baguette } from "./bread";
import { curryBlock, currySauce, swirlSauce } from "./curry-block";
import { riceMound, riceSack } from "./rice";
import { noodleBundle, riceNoodleNest } from "./rice-noodles";
import { riceSheets } from "./rice-paper";
import { noodleBrick, wheatNoodleNest } from "./wheat-noodles";

/** Registers every look of bread, rice, rice-noodles, wheat-noodles, rice-paper and curry-block (blockouts replaced). */
export function registerPantry(registry: ModelRegistry): void {
  registerIngredient(registry, "bread", {
    raw: (ctx) => ingredientModel(ctx, "bread", "raw", () => baguette(false, ctx.kit.geometries)),
    cooked: (ctx) =>
      ingredientModel(ctx, "bread", "cooked", () => baguette(true, ctx.kit.geometries)),
    burnt: (ctx) => burntModel(ctx, "bread", () => baguette(true, ctx.kit.geometries)),
  });
  registerIngredient(registry, "rice", {
    raw: (ctx) => ingredientModel(ctx, "rice", "raw", () => riceSack(ctx.kit.geometries)),
    cooked: (ctx) => ingredientModel(ctx, "rice", "cooked", () => riceMound(ctx.kit.geometries)),
    burnt: (ctx) => burntModel(ctx, "rice", () => riceMound(ctx.kit.geometries)),
  });
  registerIngredient(registry, "rice-noodles", {
    raw: (ctx) => ingredientModel(ctx, "rice-noodles", "raw", noodleBundle),
    cooked: (ctx) => ingredientModel(ctx, "rice-noodles", "cooked", riceNoodleNest),
    burnt: (ctx) => burntModel(ctx, "rice-noodles", riceNoodleNest),
  });
  registerIngredient(registry, "wheat-noodles", {
    raw: (ctx) => ingredientModel(ctx, "wheat-noodles", "raw", noodleBrick),
    cooked: (ctx) => ingredientModel(ctx, "wheat-noodles", "cooked", wheatNoodleNest),
    burnt: (ctx) => burntModel(ctx, "wheat-noodles", wheatNoodleNest),
  });
  registerIngredient(registry, "rice-paper", {
    raw: (ctx) => ingredientModel(ctx, "rice-paper", "raw", riceSheets),
    burnt: (ctx) => burntModel(ctx, "rice-paper", riceSheets),
  });
  registerIngredient(registry, "curry-block", {
    raw: (ctx) => ingredientModel(ctx, "curry-block", "raw", curryBlock),
    cooked: (ctx) => shadedModel(ctx, "curry-block", "cooked", currySauce, swirlSauce),
    burnt: (ctx) => burntModel(ctx, "curry-block", curryBlock),
  });
}
