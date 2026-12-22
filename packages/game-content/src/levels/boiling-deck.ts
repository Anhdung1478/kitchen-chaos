import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "boiling-deck",
  nameKey: "level.boiling-deck",
  theme: "floating-restaurant",
  grid: [
    "~~############~~",
    "~#CngeCBBCCCCC#~",
    "#C............C#",
    "#h.1........2.O#",
    "#r...UCUCUC...O#",
    "#s...CUCMCF...W#",
    "#o.3........4.P#",
    "#T............C#",
    "~#CCKDCCXCCCCC#~",
    "~~############~~",
  ],
  crates: {
    n: "soup-bones",
    g: "wheat-noodles",
    e: "egg",
    h: "chicken",
    r: "rice",
    o: "onion",
    s: "shrimp",
  },
  menu: ["ramen-shrimp", "ramen-chicken", "ramen", "fried-rice-onion"],
  durationSeconds: 270,
  profiles: {
    "1": {
      orderInterval: 45,
      maxActiveOrders: 2,
      recipeWeights: {
        "ramen-shrimp": 30,
        "ramen-chicken": 30,
        ramen: 12,
        "fried-rice-onion": 28,
      },
      deadlineMultiplier: 2.49,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [45, 120, 220],
      plateCount: 2,
      bowlCount: 3,
      extraStations: [],
    },
    "2": {
      orderInterval: 23,
      maxActiveOrders: 3,
      recipeWeights: {
        "ramen-shrimp": 27,
        "ramen-chicken": 28,
        ramen: 19,
        "fried-rice-onion": 26,
      },
      deadlineMultiplier: 1.91,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [110, 270, 485],
      plateCount: 3,
      bowlCount: 3,
      extraStations: [],
    },
    "3": {
      orderInterval: 16,
      maxActiveOrders: 4,
      recipeWeights: {
        "ramen-shrimp": 24,
        "ramen-chicken": 25,
        ramen: 27,
        "fried-rice-onion": 24,
      },
      deadlineMultiplier: 1.81,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [170, 425, 700],
      plateCount: 3,
      bowlCount: 4,
      extraStations: [{ x: 6, y: 4, symbol: "U" }],
    },
    "4": {
      orderInterval: 12.5,
      maxActiveOrders: 5,
      recipeWeights: {
        "ramen-shrimp": 21,
        "ramen-chicken": 22,
        ramen: 35,
        "fried-rice-onion": 22,
      },
      deadlineMultiplier: 1.76,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [185, 555, 935],
      plateCount: 3,
      bowlCount: 5,
      extraStations: [
        { x: 6, y: 4, symbol: "U" },
        { x: 7, y: 5, symbol: "M" },
      ],
    },
  },
  environment: [],
  testOnly: false,
};

export const BOILING_DECK: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "boiling-deck"'),
);
