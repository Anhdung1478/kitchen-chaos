import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "twin-decks",
  nameKey: "level.twin-decks",
  theme: "floating-restaurant",
  grid: [
    "########~~~~~~~~~",
    "#CngehC#~~~~~~~~~",
    "#C.....#~########",
    "#p.1..C#~#UUMCOC#",
    "#s....C#~#......#",
    "#l...........2.D#",
    "#B..3..........K#",
    "#B.....#~#..4..W#",
    "#CCXCCC#~#C....P#",
    "########~#CCTCCC#",
    "~~~~~~~~~########",
  ],
  crates: {
    n: "soup-bones",
    g: "wheat-noodles",
    e: "egg",
    h: "chicken",
    p: "rice-paper",
    s: "shrimp",
    l: "lettuce",
  },
  menu: ["ramen-plain", "ramen-egg", "ramen-chicken", "rolls-shrimp-lettuce"],
  durationSeconds: 240,
  profiles: {
    "1": {
      orderInterval: 45,
      maxActiveOrders: 2,
      recipeWeights: {
        "ramen-plain": 34,
        "ramen-egg": 28,
        "ramen-chicken": 16,
        "rolls-shrimp-lettuce": 22,
      },
      deadlineMultiplier: 3.08,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [50, 130, 240],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "2": {
      orderInterval: 23,
      maxActiveOrders: 3,
      recipeWeights: {
        "ramen-plain": 30,
        "ramen-egg": 27,
        "ramen-chicken": 20,
        "rolls-shrimp-lettuce": 23,
      },
      deadlineMultiplier: 2.37,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [105, 260, 455],
      plateCount: 3,
      bowlCount: 3,
      extraStations: [],
    },
    "3": {
      orderInterval: 17,
      maxActiveOrders: 4,
      recipeWeights: {
        "ramen-plain": 25,
        "ramen-egg": 26,
        "ramen-chicken": 24,
        "rolls-shrimp-lettuce": 25,
      },
      deadlineMultiplier: 2.21,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [155, 395, 650],
      plateCount: 3,
      bowlCount: 4,
      extraStations: [{ x: 2, y: 8, symbol: "B" }],
    },
    "4": {
      orderInterval: 13.5,
      maxActiveOrders: 5,
      recipeWeights: {
        "ramen-plain": 22,
        "ramen-egg": 25,
        "ramen-chicken": 27,
        "rolls-shrimp-lettuce": 26,
      },
      deadlineMultiplier: 2.14,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [175, 500, 805],
      plateCount: 4,
      bowlCount: 4,
      extraStations: [
        { x: 2, y: 8, symbol: "B" },
        { x: 10, y: 8, symbol: "U" },
      ],
    },
  },
  environment: [],
  testOnly: false,
};

export const TWIN_DECKS: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "twin-decks"'),
);
