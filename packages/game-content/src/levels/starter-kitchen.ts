import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "starter-kitchen",
  nameKey: "level.starter-kitchen",
  grid: [
    "##############",
    "#CbkuCOOCreoC#",
    "#C1........2C#",
    "#c..........U#",
    "#B...CCCC...F#",
    "#B...CCCC...G#",
    "#C..........G#",
    "#T3........4C#",
    "#CPCKCDCXCCCC#",
    "##############",
  ],
  crates: {
    b: "bread",
    k: "pork",
    u: "cucumber",
    c: "carrot",
    r: "rice",
    e: "egg",
    o: "onion",
  },
  menu: ["banh-mi", "fried-rice"],
  durationSeconds: 240,
  profiles: {
    "2": {
      orderInterval: 22,
      maxActiveOrders: 3,
      recipeWeights: { "banh-mi": 40, "fried-rice": 60 },
      deadlineMultiplier: 1.0,
      starThresholds: [60, 120, 180],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    },
    "3": {
      orderInterval: 18,
      maxActiveOrders: 4,
      recipeWeights: { "banh-mi": 50, "fried-rice": 50 },
      deadlineMultiplier: 0.95,
      starThresholds: [90, 170, 250],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [{ x: 5, y: 4, symbol: "B" }],
    },
    "4": {
      orderInterval: 15,
      maxActiveOrders: 5,
      recipeWeights: { "banh-mi": 60, "fried-rice": 40 },
      deadlineMultiplier: 0.9,
      starThresholds: [110, 210, 310],
      plateCount: 6,
      bowlCount: 0,
      extraStations: [
        { x: 5, y: 4, symbol: "B" },
        { x: 8, y: 5, symbol: "G" },
      ],
    },
  },
  environment: [],
  testOnly: false,
};

export const STARTER_KITCHEN: LevelDef = deepFreeze(
  parseEntry(LevelDefSchema, raw, 'level "starter-kitchen"'),
);
