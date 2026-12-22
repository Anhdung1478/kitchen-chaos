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
    "#CvCCCCC~CUMCXCC#",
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
  },
  menu: [
    "ramen-chicken",
    "ramen",
    "curry-chicken",
    "curry-rice",
    "rolls-shrimp-lettuce",
    "spring-rolls",
  ],
  durationSeconds: 300,
  profiles: {
    "1": {
      orderInterval: 45,
      maxActiveOrders: 2,
      recipeWeights: {
        "ramen-chicken": 22,
        ramen: 10,
        "curry-chicken": 20,
        "curry-rice": 10,
        "rolls-shrimp-lettuce": 28,
        "spring-rolls": 10,
      },
      deadlineMultiplier: 2.0,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [75, 120, 225],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "2": {
      orderInterval: 28,
      maxActiveOrders: 3,
      recipeWeights: {
        "ramen-chicken": 18,
        ramen: 15,
        "curry-chicken": 17,
        "curry-rice": 15,
        "rolls-shrimp-lettuce": 20,
        "spring-rolls": 15,
      },
      deadlineMultiplier: 1.2,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [150, 255, 460],
      plateCount: 3,
      bowlCount: 2,
      extraStations: [],
    },
    "3": {
      orderInterval: 23,
      maxActiveOrders: 4,
      recipeWeights: {
        "ramen-chicken": 13,
        ramen: 20,
        "curry-chicken": 13,
        "curry-rice": 20,
        "rolls-shrimp-lettuce": 14,
        "spring-rolls": 20,
      },
      deadlineMultiplier: 1.1,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [235, 395, 655],
      plateCount: 4,
      bowlCount: 3,
      extraStations: [{ x: 11, y: 4, symbol: "B" }],
    },
    "4": {
      orderInterval: 19,
      maxActiveOrders: 4,
      recipeWeights: {
        "ramen-chicken": 9,
        ramen: 24,
        "curry-chicken": 9,
        "curry-rice": 25,
        "rolls-shrimp-lettuce": 9,
        "spring-rolls": 24,
      },
      deadlineMultiplier: 1.0,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [325, 545, 850],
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
