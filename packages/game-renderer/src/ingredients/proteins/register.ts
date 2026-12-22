import { burntModel, ingredientModel, inVessel, registerIngredient } from "../common";
import type { ModelRegistry } from "../../registry";
import { FOOD } from "../../style/palette";
import { shadedModel } from "../helpers";
import { ENAMEL, smallPot } from "../vessels";
import { beefRaw, beefSlices } from "./beef";
import { chickenPieces, chickenRaw } from "./chicken";
import { crispEgg, eggBoiled, eggFried, eggRaw } from "./egg";
import { porkRaw, porkSlices } from "./pork";
import { shrimpModel } from "./shrimp";
import { bonesRaw, broth, sunkBone } from "./soup-bones";

/** Registers every look of pork, beef, chicken, shrimp, egg and soup-bones (blockouts replaced). */
export function registerProteins(registry: ModelRegistry): void {
  registerIngredient(registry, "pork", {
    raw: (ctx) => ingredientModel(ctx, "pork", "raw", porkRaw),
    chopped: (ctx) => ingredientModel(ctx, "pork", "chopped", () => porkSlices(false)),
    cooked: (ctx) => ingredientModel(ctx, "pork", "cooked", () => porkSlices(true)),
    burnt: (ctx) =>
      burntModel(ctx, "pork", () => porkSlices(true), [[FOOD.pork.servedFat, FOOD.pork.burntFat]]),
  });
  registerIngredient(registry, "beef", {
    raw: (ctx) => ingredientModel(ctx, "beef", "raw", beefRaw),
    chopped: (ctx) => ingredientModel(ctx, "beef", "chopped", beefSlices),
    burnt: (ctx) => burntModel(ctx, "beef", beefRaw),
  });
  registerIngredient(registry, "chicken", {
    raw: (ctx) => ingredientModel(ctx, "chicken", "raw", chickenRaw),
    chopped: (ctx) => ingredientModel(ctx, "chicken", "chopped", () => chickenPieces(false)),
    cooked: (ctx) => ingredientModel(ctx, "chicken", "cooked", () => chickenPieces(true)),
    burnt: (ctx) =>
      burntModel(ctx, "chicken", () => chickenPieces(true), [
        [FOOD.chicken.bone, FOOD.chicken.burntBone],
      ]),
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
  const boiled = (ctx: Parameters<typeof ingredientModel>[0]): ReturnType<typeof ingredientModel> =>
    ingredientModel(ctx, "egg", "cooked:boil", eggBoiled);
  registerIngredient(registry, "egg", {
    raw: (ctx) => ingredientModel(ctx, "egg", "raw", eggRaw),
    cooked: boiled,
    "cooked:boil": boiled,
    "cooked:fry": (ctx) => shadedModel(ctx, "egg", "cooked:fry", eggFried, crispEgg),
    burnt: (ctx) => burntModel(ctx, "egg", eggFried, [[FOOD.egg.yolk, FOOD.egg.burntYolk]]),
  });
  registerIngredient(registry, "soup-bones", {
    raw: (ctx) => ingredientModel(ctx, "soup-bones", "raw", bonesRaw),
    cooked: (ctx) =>
      inVessel(
        ingredientModel(ctx, "soup-bones", "cooked", broth),
        ctx,
        smallPot(
          ctx.kit,
          "broth",
          ENAMEL,
          FOOD["soup-bones"].broth,
          sunkBone(0.82, [0, 0.055, 0], 0.5),
        ),
      ),
    burnt: (ctx) => burntModel(ctx, "soup-bones", bonesRaw),
  });
}
