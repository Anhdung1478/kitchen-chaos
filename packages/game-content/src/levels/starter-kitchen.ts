import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "starter-kitchen",
  nameKey: "level.starter-kitchen",
  grid: [
    "##############",
    "#CbkuCOOCreoC#",
    "#C..........C#",
    "#c.1......2.U#",
    "#B...CCCC...F#",
    "#B...CCCC...G#",
    "#C.3......4.G#",
    "#T..........C#",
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
    "1": {
      orderInterval: 50,
      maxActiveOrders: 2,
      recipeWeights: { "banh-mi": 50, "fried-rice": 50 },
      deadlineMultiplier: 2.0,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [60, 95, 160],
      plateCount: 3,
      bowlCount: 0,
      extraStations: [],
    },
    "2": {
      orderInterval: 22,
      maxActiveOrders: 3,
      recipeWeights: { "banh-mi": 40, "fried-rice": 60 },
      deadlineMultiplier: 1.0,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [105, 170, 340],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    },
    "3": {
      orderInterval: 18,
      maxActiveOrders: 4,
      recipeWeights: { "banh-mi": 50, "fried-rice": 50 },
      deadlineMultiplier: 0.95,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [190, 320, 550],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [{ x: 5, y: 4, symbol: "B" }],
    },
    "4": {
      orderInterval: 15,
      maxActiveOrders: 5,
      recipeWeights: { "banh-mi": 60, "fried-rice": 40 },
      deadlineMultiplier: 0.9,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [270, 450, 755],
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
