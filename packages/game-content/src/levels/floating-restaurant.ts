import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "floating-restaurant",
  nameKey: "level.floating-restaurant",
  theme: "floating-restaurant",
  grid: [
    "#################",
    "#CngehrC~CUUUMOC#",
    "#t......C......C#",
    "#C.BB.1.~.2....K#",
    "#y......C..CC..D#",
    "#p......=..CC..W#",
    "#s.BB.3.~.4....P#",
    "#l......C......T#",
    "#CvkCCCC~CUMGXCC#",
    "#################",
  ],
  crates: {
    n: "soup-bones",
    g: "wheat-noodles",
    e: "egg",
    h: "chicken",
    r: "rice",
    t: "potato",
    y: "curry-block",
    p: "rice-paper",
    s: "shrimp",
    l: "lettuce",
    v: "rice-noodles",
    k: "pork",
  },
  menu: ["ramen", "ramen-shrimp-egg", "curry-rice", "spring-rolls", "rolls-pork-noodles"],
  durationSeconds: 300,
  profiles: {
    "1": {
      orderInterval: 45,
      maxActiveOrders: 2,
      recipeWeights: {
        ramen: 22,
        "ramen-shrimp-egg": 23,
        "curry-rice": 12,
        "spring-rolls": 29,
        "rolls-pork-noodles": 14,
      },
      // Longer for a lone chef than in the other stages (docs/balance.md, "Longer waits alone").
      deadlineMultiplier: 3.25,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [55, 95, 195],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "2": {
      orderInterval: 22,
      maxActiveOrders: 3,
      recipeWeights: {
        ramen: 21,
        "ramen-shrimp-egg": 21,
        "curry-rice": 18,
        "spring-rolls": 22,
        "rolls-pork-noodles": 18,
      },
      deadlineMultiplier: 1.57,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [85, 210, 400],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "3": {
      orderInterval: 14,
      maxActiveOrders: 4,
      recipeWeights: {
        ramen: 19,
        "ramen-shrimp-egg": 20,
        "curry-rice": 21,
        "spring-rolls": 20,
        "rolls-pork-noodles": 20,
      },
      deadlineMultiplier: 1.43,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [130, 325, 630],
      plateCount: 4,
      bowlCount: 3,
      extraStations: [{ x: 11, y: 4, symbol: "B" }],
    },
    "4": {
      orderInterval: 10.5,
      maxActiveOrders: 5,
      recipeWeights: {
        ramen: 17,
        "ramen-shrimp-egg": 18,
        "curry-rice": 24,
        "spring-rolls": 18,
        "rolls-pork-noodles": 23,
      },
      deadlineMultiplier: 1.38,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [90, 415, 830],
      plateCount: 5,
      bowlCount: 3,
      extraStations: [
        { x: 11, y: 4, symbol: "B" },
        { x: 12, y: 4, symbol: "U" },
      ],
    },
  },
  environment: [
    { id: "gangplank", extendedSeconds: 10, retractedSeconds: 8, startsExtended: true },
  ],
  testOnly: false,
};

export const FLOATING_RESTAURANT: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "floating-restaurant"'),
);
