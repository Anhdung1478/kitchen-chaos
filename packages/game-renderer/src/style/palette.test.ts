import { describe, expect, it } from "vitest";
import { linearRgb } from "../geometry.js";
import {
  CHEF_IDS,
  INGREDIENT_IDS,
  LEVEL_THEMES,
  SLOT_COLORS,
  type IngredientId,
  type LevelTheme,
} from "../keys.js";
import {
  CHEF_COLOR_HEX,
  CHEF_STYLES,
  FOOD,
  INGREDIENT_COLOR_HEX,
  SLOT_COLOR_HEX,
  THEMES,
} from "./palette.js";
import { CUCUMBER_PAINT, HERBS_HEAP_PAINT } from "./paint-produce.js";
import { PIECE_LAYOUTS } from "./proportions.js";

function distance(a: number, b: number): number {
  return Math.hypot(
    (a >> 16) - (b >> 16),
    ((a >> 8) & 255) - ((b >> 8) & 255),
    (a & 255) - (b & 255),
  );
}

/** Crates per level, from game-design.md section 9. */
const CRATES: Record<LevelTheme, readonly IngredientId[]> = {
  "starter-kitchen": ["bread", "pork", "cucumber", "carrot", "rice", "egg", "onion"],
  "night-market": [
    "bread",
    "pork",
    "cucumber",
    "carrot",
    "beef",
    "herbs",
    "soup-bones",
    "rice-noodles",
    "rice-paper",
    "shrimp",
    "lettuce",
  ],
  "floating-restaurant": [
    "soup-bones",
    "wheat-noodles",
    "egg",
    "chicken",
    "rice",
    "potato",
    "carrot",
    "curry-block",
    "rice-paper",
    "shrimp",
    "lettuce",
    "rice-noodles",
  ],
  "busy-street": INGREDIENT_IDS,
  "sky-balloons": INGREDIENT_IDS,
  "volcano-rim": INGREDIENT_IDS,
  "test-kitchen": INGREDIENT_IDS,
};

/** A `"#rrggbb"` colour of a paint file as the number the other tables hold. */
function asNumber(hex: string): number {
  return Number.parseInt(hex.slice(1), 16);
}

function dominantCooked(id: IngredientId): number | undefined {
  const food: Readonly<Record<string, number>> = FOOD[id];
  return food["cooked"] ?? food["broth"] ?? food["sauce"];
}

describe("palette contrast", () => {
  for (const level of LEVEL_THEMES) {
    it(`${level}: crate ingredients stand out from the counter top`, () => {
      const top = THEMES[level].counterTop;
      for (const id of CRATES[level]) {
        expect(distance(FOOD[id].raw, top), `${id} raw`).toBeGreaterThanOrEqual(45);
        const cooked = dominantCooked(id);
        if (cooked !== undefined)
          expect(distance(cooked, top), `${id} cooked`).toBeGreaterThanOrEqual(45);
      }
    });
  }

  it("keeps the green food lighter than the night market's jade counter", () => {
    const luminance = (hex: number): number => {
      const [r, g, b] = linearRgb(hex);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const counter = luminance(THEMES["night-market"].counterTop) + 0.05;
    // The skin is half stripe, the heap a third each: by the light of the whole, at the size it has in the game.
    for (const [name, colors] of Object.entries({
      cucumber: [CUCUMBER_PAINT.skin, CUCUMBER_PAINT.stripe].map(asNumber),
      herbs: [FOOD.herbs.raw],
      "chopped herbs": [
        HERBS_HEAP_PAINT.choppedDeep,
        HERBS_HEAP_PAINT.chopped,
        HERBS_HEAP_PAINT.choppedLight,
      ].map(asNumber),
    })) {
      const mean = colors.reduce((sum, hex) => sum + luminance(hex), 0) / colors.length;
      expect((mean + 0.05) / counter, name).toBeGreaterThanOrEqual(1.6);
    }
  });

  it("keeps slot colours at least 80 apart", () => {
    for (const [i, a] of SLOT_COLORS.entries()) {
      for (const b of SLOT_COLORS.slice(i + 1)) {
        expect(distance(SLOT_COLOR_HEX[a], SLOT_COLOR_HEX[b]), `${a}/${b}`).toBeGreaterThanOrEqual(
          80,
        );
      }
    }
  });

  it("keeps chef uniforms at least 60 apart", () => {
    for (const [i, a] of CHEF_IDS.entries()) {
      for (const b of CHEF_IDS.slice(i + 1)) {
        expect(
          distance(CHEF_STYLES[a].uniform, CHEF_STYLES[b].uniform),
          `${a}/${b}`,
        ).toBeGreaterThanOrEqual(60);
      }
    }
  });

  it("derives the colour tables", () => {
    for (const id of INGREDIENT_IDS) expect(INGREDIENT_COLOR_HEX[id]).toBe(FOOD[id].raw);
    for (const id of CHEF_IDS) expect(CHEF_COLOR_HEX[id]).toBe(CHEF_STYLES[id].uniform);
  });

  it("has the piece layout sizes", () => {
    expect(PIECE_LAYOUTS.fan4).toHaveLength(4);
    expect(PIECE_LAYOUTS.fan5).toHaveLength(5);
    expect(PIECE_LAYOUTS.fan6).toHaveLength(6);
    expect(PIECE_LAYOUTS.pile6).toHaveLength(6);
    expect(PIECE_LAYOUTS.scatter14).toHaveLength(14);
  });
});
