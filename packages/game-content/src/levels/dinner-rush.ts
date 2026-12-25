import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "dinner-rush",
  nameKey: "level.dinner-rush",
  theme: "floating-restaurant",
  grid: [
    "#################",
    "#CbkeCCOOCPCrucC#",
    "#C.............C#",
    "#G.1.........2.U#",
    "#G..CB~~~~~BC..F#",
    "#C..C~~~~~~~C..M#",
    "#X..CB~~~~~BC..U#",
    "#K.3.........4.C#",
    "#D.............C#",
    "#CTCplsvCCCoCCCC#",
    "#################",
  ],
  crates: {
    b: "bread",
    k: "pork",
    e: "egg",
    r: "rice",
    u: "cucumber",
    c: "carrot",
    o: "onion",
    p: "rice-paper",
    l: "lettuce",
    s: "shrimp",
    v: "rice-noodles",
  },
  menu: [
    "banh-mi-pork-egg",
    "rice-pork-egg",
    "fried-rice",
    "rolls-pork-noodles",
    "rolls-shrimp-lettuce",
  ],
  durationSeconds: 300,
  profiles: {
    "1": {
      orderInterval: 45,
      maxActiveOrders: 2,
      recipeWeights: {
        "banh-mi-pork-egg": 15,
        "rice-pork-egg": 15,
        "fried-rice": 18,
        "rolls-pork-noodles": 17,
        "rolls-shrimp-lettuce": 35,
      },
      // Longer for a lone chef than in the other stages (docs/balance.md, "Longer waits alone").
      deadlineMultiplier: 2.64,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [55, 130, 240],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    },
    "2": {
      orderInterval: 22,
      maxActiveOrders: 3,
      recipeWeights: {
        "banh-mi-pork-egg": 18,
        "rice-pork-egg": 18,
        "fried-rice": 19,
        "rolls-pork-noodles": 19,
        "rolls-shrimp-lettuce": 26,
      },
      deadlineMultiplier: 1.65,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [100, 255, 455],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [],
    },
    "3": {
      orderInterval: 14.5,
      maxActiveOrders: 4,
      recipeWeights: {
        "banh-mi-pork-egg": 21,
        "rice-pork-egg": 21,
        "fried-rice": 21,
        "rolls-pork-noodles": 21,
        "rolls-shrimp-lettuce": 16,
      },
      deadlineMultiplier: 1.56,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [140, 355, 690],
      plateCount: 6,
      bowlCount: 0,
      extraStations: [{ x: 15, y: 7, symbol: "F" }],
    },
    "4": {
      orderInterval: 11,
      maxActiveOrders: 5,
      recipeWeights: {
        "banh-mi-pork-egg": 24,
        "rice-pork-egg": 24,
        "fried-rice": 22,
        "rolls-pork-noodles": 24,
        "rolls-shrimp-lettuce": 6,
      },
      deadlineMultiplier: 1.49,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [125, 500, 930],
      plateCount: 7,
      bowlCount: 0,
      extraStations: [
        { x: 15, y: 7, symbol: "F" },
        { x: 1, y: 5, symbol: "G" },
      ],
    },
  },
  environment: [],
  testOnly: false,
};

export const DINNER_RUSH: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "dinner-rush"'),
);
