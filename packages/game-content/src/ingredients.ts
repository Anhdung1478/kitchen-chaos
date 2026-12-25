import { deepFreeze } from "./freeze";
import { IngredientDefSchema, parseList } from "./schema";
import type { IngredientDef } from "./schema";

const raw: IngredientDef[] = [
  {
    id: "bread",
    nameKey: "ingredient.bread",
    transitions: [{ via: "grill", from: "raw", to: "cooked", seconds: 7 }],
  },
  {
    id: "pork",
    nameKey: "ingredient.pork",
    transitions: [
      { via: "chop", from: "raw", to: "chopped", seconds: 2 },
      { via: "grill", from: "chopped", to: "cooked", seconds: 10 },
    ],
  },
  {
    id: "cucumber",
    nameKey: "ingredient.cucumber",
    transitions: [{ via: "chop", from: "raw", to: "chopped", seconds: 1.5 }],
  },
  {
    id: "carrot",
    nameKey: "ingredient.carrot",
    transitions: [
      { via: "chop", from: "raw", to: "chopped", seconds: 1.5 },
      { via: "boil", from: "chopped", to: "cooked", seconds: 8 },
    ],
  },
  {
    id: "onion",
    nameKey: "ingredient.onion",
    transitions: [{ via: "chop", from: "raw", to: "chopped", seconds: 1.5 }],
  },
  {
    id: "rice",
    nameKey: "ingredient.rice",
    transitions: [{ via: "boil", from: "raw", to: "cooked", seconds: 12 }],
  },
  {
    id: "egg",
    nameKey: "ingredient.egg",
    transitions: [
      { via: "fry", from: "raw", to: "cooked", seconds: 8 },
      { via: "boil", from: "raw", to: "cooked", seconds: 9 },
    ],
  },
  {
    id: "soup-bones",
    nameKey: "ingredient.soup-bones",
    cookedNameKey: "ingredient.soup-bones.cooked",
    transitions: [{ via: "boil", from: "raw", to: "cooked", seconds: 14 }],
  },
  {
    id: "rice-noodles",
    nameKey: "ingredient.rice-noodles",
    transitions: [{ via: "boil", from: "raw", to: "cooked", seconds: 8 }],
  },
  {
    id: "beef",
    nameKey: "ingredient.beef",
    transitions: [{ via: "chop", from: "raw", to: "chopped", seconds: 2.5 }],
  },
  {
    id: "herbs",
    nameKey: "ingredient.herbs",
    transitions: [{ via: "chop", from: "raw", to: "chopped", seconds: 1 }],
  },
  { id: "rice-paper", nameKey: "ingredient.rice-paper", transitions: [] },
  {
    id: "shrimp",
    nameKey: "ingredient.shrimp",
    transitions: [{ via: "steam", from: "raw", to: "cooked", seconds: 10 }],
  },
  {
    id: "lettuce",
    nameKey: "ingredient.lettuce",
    transitions: [{ via: "chop", from: "raw", to: "chopped", seconds: 1.5 }],
  },
  {
    id: "wheat-noodles",
    nameKey: "ingredient.wheat-noodles",
    transitions: [{ via: "boil", from: "raw", to: "cooked", seconds: 10 }],
  },
  {
    id: "chicken",
    nameKey: "ingredient.chicken",
    transitions: [
      { via: "chop", from: "raw", to: "chopped", seconds: 2.5 },
      { via: "boil", from: "chopped", to: "cooked", seconds: 11 },
    ],
  },
  {
    id: "potato",
    nameKey: "ingredient.potato",
    transitions: [
      { via: "chop", from: "raw", to: "chopped", seconds: 2 },
      { via: "boil", from: "chopped", to: "cooked", seconds: 11 },
    ],
  },
  {
    id: "curry-block",
    nameKey: "ingredient.curry-block",
    cookedNameKey: "ingredient.curry-block.cooked",
    transitions: [{ via: "boil", from: "raw", to: "cooked", seconds: 8 }],
  },
];

export const INGREDIENTS: readonly IngredientDef[] = deepFreeze(
  parseList(IngredientDefSchema, raw, "ingredient"),
);
