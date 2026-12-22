import { deepFreeze } from "../freeze";
import { LevelDefSchema, parseEntry, type LevelDef } from "../schema";

const raw = {
  id: "starter-kitchen",
  nameKey: "level.starter-kitchen",
  theme: "starter-kitchen",
  grid: [
    "##############",
    "#CbkuCOOCreCC#",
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
  },
  menu: [
    "banh-mi-pork",
    "banh-mi-egg",
    "banh-mi-pork-cucumber",
    "rice-egg",
    "fried-rice-carrot",
    "rice-pork-cucumber",
  ],
  durationSeconds: 240,
  profiles: {
    "1": {
      orderInterval: 55,
      maxActiveOrders: 2,
      recipeWeights: {
        "banh-mi-pork": 22,
        "banh-mi-egg": 23,
        "banh-mi-pork-cucumber": 10,
        "rice-egg": 23,
        "fried-rice-carrot": 12,
        "rice-pork-cucumber": 10,
      },
      deadlineMultiplier: 2.8,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [40, 65, 130],
      plateCount: 3,
      bowlCount: 0,
      extraStations: [],
    },
    "2": {
      orderInterval: 30,
      maxActiveOrders: 3,
      recipeWeights: {
        "banh-mi-pork": 20,
        "banh-mi-egg": 20,
        "banh-mi-pork-cucumber": 13,
        "rice-egg": 20,
        "fried-rice-carrot": 14,
        "rice-pork-cucumber": 13,
      },
      deadlineMultiplier: 1.6,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [85, 140, 255],
      plateCount: 4,
      bowlCount: 0,
      extraStations: [],
    },
    "3": {
      orderInterval: 19,
      maxActiveOrders: 3,
      recipeWeights: {
        "banh-mi-pork": 17,
        "banh-mi-egg": 17,
        "banh-mi-pork-cucumber": 16,
        "rice-egg": 18,
        "fried-rice-carrot": 16,
        "rice-pork-cucumber": 16,
      },
      deadlineMultiplier: 1.5,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [140, 230, 385],
      plateCount: 5,
      bowlCount: 0,
      extraStations: [{ x: 5, y: 4, symbol: "B" }],
    },
    "4": {
      orderInterval: 16,
      maxActiveOrders: 4,
      recipeWeights: {
        "banh-mi-pork": 14,
        "banh-mi-egg": 14,
        "banh-mi-pork-cucumber": 19,
        "rice-egg": 15,
        "fried-rice-carrot": 19,
        "rice-pork-cucumber": 19,
      },
      deadlineMultiplier: 1.4,
      // From the balance model (docs/balance.md): an estimate, not a playtest. Easy to retune.
      starThresholds: [175, 290, 490],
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
