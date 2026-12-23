import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "ash-rain",
  nameKey: "level.ash-rain",
  theme: "volcano-rim",
  grid: [
    "###############",
    "#CngeUUhCMMCXC#",
    "#.............#",
    "#.1.........2.#",
    "#s..CC~~~CC..C#",
    "#p..BC~~~CB..C#",
    "#l..CC~~~CC..T#",
    "#.3.........4.#",
    "#.............#",
    "#CCPCWCOCCDKCC#",
    "###############",
  ],
  crates: {
    n: "soup-bones",
    g: "wheat-noodles",
    e: "egg",
    h: "chicken",
    s: "shrimp",
    p: "rice-paper",
    l: "lettuce",
  },
  menu: ["ramen-chicken", "ramen-shrimp", "rolls-shrimp-lettuce", "ramen"],
  durationSeconds: 270,
  profiles: {
    "1": {
      orderInterval: 52,
      maxActiveOrders: 2,
      recipeWeights: {
        "ramen-chicken": 27,
        "ramen-shrimp": 18,
        "rolls-shrimp-lettuce": 36,
        ramen: 19,
      },
      deadlineMultiplier: 3.4,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [45, 90, 175],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "2": {
      orderInterval: 29.5,
      maxActiveOrders: 3,
      recipeWeights: {
        "ramen-chicken": 27,
        "ramen-shrimp": 18,
        "rolls-shrimp-lettuce": 36,
        ramen: 19,
      },
      deadlineMultiplier: 2.61,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [80, 205, 370],
      plateCount: 3,
      bowlCount: 3,
      extraStations: [],
    },
    "3": {
      orderInterval: 15.75,
      maxActiveOrders: 4,
      recipeWeights: {
        "ramen-chicken": 27,
        "ramen-shrimp": 18,
        "rolls-shrimp-lettuce": 36,
        ramen: 19,
      },
      deadlineMultiplier: 2.32,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [130, 320, 585],
      plateCount: 4,
      bowlCount: 3,
      extraStations: [{ x: 8, y: 1, symbol: "U" }],
    },
    "4": {
      orderInterval: 12.25,
      maxActiveOrders: 5,
      recipeWeights: {
        "ramen-chicken": 29,
        "ramen-shrimp": 17,
        "rolls-shrimp-lettuce": 34,
        ramen: 20,
      },
      deadlineMultiplier: 2.18,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [175, 440, 835],
      plateCount: 5,
      bowlCount: 4,
      extraStations: [
        { x: 8, y: 1, symbol: "U" },
        { x: 4, y: 4, symbol: "B" },
      ],
    },
  },
  environment: [{ id: "eruption", firstSeconds: 26, everySeconds: 47, embers: [2, 3, 4, 5] }],
  testOnly: false,
};

export const ASH_RAIN: LevelDef = deepFreeze(parseEntry(LevelDefSchema, raw, 'level "ash-rain"'));
