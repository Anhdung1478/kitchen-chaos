import type { ModelRegistry } from "../../registry";
import { FOOD } from "../../style/palette";
import { inVessel, registerIngredient } from "../common";
import { burntPainted, paintedModel, type PaintedLook } from "../painted";
import { IRON, riceBowl, smallPot } from "../vessels";
import { breadCooked, breadRaw } from "./paint/bread";
import { curryBlock, curryCooked } from "./paint/curry";
import {
  riceNoodlesCooked,
  riceNoodlesRaw,
  wheatNoodlesCooked,
  wheatNoodlesRaw,
} from "./paint/noodles";
import { riceCooked, riceSack } from "./paint/rice";
import { ricePaperStack } from "./paint/rice-paper";

const BREAD_RAW: PaintedLook = { build: breadRaw, material: "matte", layer: "topping", pieces: 1 };
const BREAD_COOKED: PaintedLook = {
  build: breadCooked,
  material: "glossy",
  layer: "topping",
  pieces: 1,
};
const RICE_RAW: PaintedLook = {
  build: riceSack,
  material: "matte",
  light: { reach: 0.08 },
  layer: "topping",
  pieces: 1,
};
/** The painter's ground is the rim of the bowl the heap stands in, not the foot that is hidden in it. */
const RICE_COOKED: PaintedLook = {
  build: riceCooked,
  material: "glossy",
  light: { floor: 0.1, reach: 0.04, shade: 0.5 },
  layer: "base",
  pieces: 1,
};
const RICE_NOODLES_RAW: PaintedLook = {
  build: riceNoodlesRaw,
  material: "matte",
  light: { reach: 0.04, shade: 0.6 },
  layer: "topping",
  pieces: 1,
};
const RICE_NOODLES_COOKED: PaintedLook = {
  build: riceNoodlesCooked,
  material: "glossy",
  light: { reach: 0.02, shade: 0.4 },
  layer: "base",
  pieces: 1,
};
const WHEAT_NOODLES_RAW: PaintedLook = {
  build: wheatNoodlesRaw,
  material: "matte",
  light: { reach: 0.04 },
  layer: "topping",
  pieces: 1,
};
const WHEAT_NOODLES_COOKED: PaintedLook = {
  build: wheatNoodlesCooked,
  material: "glossy",
  light: { reach: 0.03, shade: 0.35 },
  layer: "base",
  pieces: 1,
};
/** Glossy although raw: a sheet of rice paper shines. */
const RICE_PAPER_RAW: PaintedLook = {
  build: ricePaperStack,
  material: "glossy",
  light: { reach: 0.02, shade: 0.6 },
  layer: "base",
  pieces: 1,
};
const CURRY_RAW: PaintedLook = {
  build: curryBlock,
  material: "matte",
  light: { reach: 0.03 },
  layer: "topping",
  pieces: 1,
};
const CURRY_COOKED: PaintedLook = {
  build: curryCooked,
  material: "liquid",
  light: { reach: 0.02, shade: 0.5 },
  layer: "liquid",
  pieces: 1,
};

/** Registers every look of bread, rice, rice-noodles, wheat-noodles, rice-paper and curry-block (blockouts replaced). */
export function registerPantry(registry: ModelRegistry): void {
  registerIngredient(registry, "bread", {
    raw: (ctx) => paintedModel(ctx, "bread", "raw", BREAD_RAW),
    cooked: (ctx) => paintedModel(ctx, "bread", "cooked", BREAD_COOKED),
    burnt: (ctx) => burntPainted(ctx, "bread", "cooked", BREAD_COOKED),
  });
  registerIngredient(registry, "rice", {
    raw: (ctx) => paintedModel(ctx, "rice", "raw", RICE_RAW),
    cooked: (ctx) =>
      inVessel(paintedModel(ctx, "rice", "cooked", RICE_COOKED), ctx, riceBowl(ctx.kit)),
    burnt: (ctx) => burntPainted(ctx, "rice", "cooked", RICE_COOKED),
  });
  registerIngredient(registry, "rice-noodles", {
    raw: (ctx) => paintedModel(ctx, "rice-noodles", "raw", RICE_NOODLES_RAW),
    cooked: (ctx) => paintedModel(ctx, "rice-noodles", "cooked", RICE_NOODLES_COOKED),
    burnt: (ctx) => burntPainted(ctx, "rice-noodles", "cooked", RICE_NOODLES_COOKED),
  });
  registerIngredient(registry, "wheat-noodles", {
    raw: (ctx) => paintedModel(ctx, "wheat-noodles", "raw", WHEAT_NOODLES_RAW),
    cooked: (ctx) => paintedModel(ctx, "wheat-noodles", "cooked", WHEAT_NOODLES_COOKED),
    burnt: (ctx) => burntPainted(ctx, "wheat-noodles", "cooked", WHEAT_NOODLES_COOKED),
  });
  registerIngredient(registry, "rice-paper", {
    raw: (ctx) => paintedModel(ctx, "rice-paper", "raw", RICE_PAPER_RAW),
    burnt: (ctx) => burntPainted(ctx, "rice-paper", "raw", RICE_PAPER_RAW),
  });
  registerIngredient(registry, "curry-block", {
    raw: (ctx) => paintedModel(ctx, "curry-block", "raw", CURRY_RAW),
    // The iron pot without its three flat squares: the melting roux is painted into the sauce instead.
    cooked: (ctx) =>
      inVessel(
        paintedModel(ctx, "curry-block", "cooked", CURRY_COOKED),
        ctx,
        smallPot(ctx.kit, "curry-sauce", IRON, FOOD["curry-block"].sauce),
      ),
    burnt: (ctx) => burntPainted(ctx, "curry-block", "raw", CURRY_RAW),
  });
}
